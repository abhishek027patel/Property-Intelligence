import { createHash, randomUUID } from "node:crypto";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type { Design } from "../../domain/design.ts";
import { clearedImage, DESIGN_IMAGE_CONSENT, DESIGN_IMAGE_LIMIT, DESIGN_IMAGE_PURPOSES, shownImage, type DesignImage, type DesignImagePurpose } from "../../domain/design-images.ts";
import { cleanImage, IMAGE_LIMITS } from "../../domain/image-file.ts";
import { param, parse, requireRole, type Actor } from "../../http/middleware.ts";
import { conflict, notConfigured, notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import type { ObjectStorage } from "../../platform/integrations.ts";
import type { MalwareScanner } from "../../platform/malware.ts";
import { findEvery, type AggregateStore } from "../../platform/store.ts";
import { refused, scanFile } from "../../platform/upload-check.ts";

const uploadQuery = z.object({ purpose: z.enum(Object.keys(DESIGN_IMAGE_PURPOSES) as [DesignImagePurpose, ...DesignImagePurpose[]]), consent: z.string().max(80) });

/**
 * Photos kept with a design (design-images.ts). They come through the API, not a signed link: the Studio's pages may only
 * talk to their own address, and nothing is stored before it was checked and cleaned. Off with the Studio, and refused
 * when no virus scanner is set up. Purposes and sizes may be logged; what is in a photo, or its name, never is.
 */
export function designImagesRouter(deps: { enabled: boolean; designs: AggregateStore<Design>; images: AggregateStore<DesignImage>; storage: ObjectStorage; scanner: MalwareScanner }) {
  const router = Router(), path = "/v1/designs/:designId/images";
  const gate = (_req: Request, _res: Response, next: NextFunction) => next(deps.enabled ? undefined : notFound("This page"));
  const own = async (res: Response, designId: string) => {
    const d = await deps.designs.get(designId);
    if (!d || d.data.ownerId !== (res.locals.actor as Actor).id || d.data.state !== "ACTIVE") throw notFound(`Design ${designId}`);
    return d.data;
  };
  const active = async (designId: string) => (await findEvery(deps.images, { designId, state: "ACTIVE" })).map((i) => i.data);
  const one = async (res: Response, designId: string, id: string) => {
    await own(res, designId);
    const i = await deps.images.get(id);
    if (!i || i.data.designId !== designId || i.data.state !== "ACTIVE") throw notFound("Photo");
    return i;
  };

  router.get(path, gate, requireRole("customer"), async (req, res) => {
    const d = await own(res, param(req, "designId"));
    res.json({ available: deps.scanner.provider !== "not-configured", limit: DESIGN_IMAGE_LIMIT, consent: DESIGN_IMAGE_CONSENT, images: (await active(d.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(shownImage) });
  });

  // Who may send comes before the bytes are read.
  const mayAdd = async (req: Request, res: Response, next: NextFunction) => {
    const { consent } = parse(uploadQuery, req.query);
    if (consent !== DESIGN_IMAGE_CONSENT.version) throw new ProblemError(422, "consent-needed", "Your agreement is needed", "Read how we keep photos and agree first.", [{ field: "consent", code: "required", message: "Agree to how we keep photos." }]);
    if (deps.scanner.provider === "not-configured") throw notConfigured("Virus scanning");
    const d = await own(res, param(req, "designId"));
    if ((await deps.images.count({ designId: d.id, state: "ACTIVE" })) >= DESIGN_IMAGE_LIMIT) throw conflict(`A design can keep ${DESIGN_IMAGE_LIMIT} photos. Delete one first.`);
    next();
  };
  router.post(path, gate, requireRole("customer"), mayAdd, express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: IMAGE_LIMITS.bytes, inflate: false }), async (req, res) => {
    const d = await own(res, param(req, "designId")), { purpose, consent } = parse(uploadQuery, req.query);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw refused("Send a JPG, PNG or WebP picture.");
    // The scan sees the file as it came; what is kept is the cleaned copy.
    await scanFile(deps.scanner, req.body);
    const clean = cleanImage(req.body);
    if ("problem" in clean) throw refused(clean.problem);
    const bytes = Buffer.from(clean.bytes), sha256 = createHash("sha256").update(bytes).digest("hex"), same = (await active(d.id)).find((i) => i.sha256 === sha256);
    if (same) return void res.json(shownImage(same));
    const id = `IMG-${randomUUID()}`, at = new Date().toISOString(), image: DesignImage = { id, designId: d.id, ownerId: d.ownerId, purpose, objectKey: `designs/${d.id}/images/${id}`, type: clean.type, width: clean.width, height: clean.height, bytes: bytes.length, sha256, consent: { version: consent, at }, createdAt: at, state: "ACTIVE" };
    // The record first: a file without one could never be found again to delete it.
    const saved = await deps.images.save(id, image, 0);
    try {
      await deps.storage.put(image.objectKey, image.type, bytes);
      // The design may have been deleted meanwhile; then its photo must not outlive it.
      await own(res, d.id);
    } catch (e) {
      await deps.storage.delete(image.objectKey).catch(() => undefined);
      await deps.images.save(id, clearedImage(image), saved.version);
      throw e;
    }
    auditDetail(res, { action: "Photo added to a design; the owner agreed to how it is kept", entityType: "design", entityId: d.id, after: { purpose, consent } });
    res.status(201).json(shownImage(image));
  });

  router.get(`${path}/:imageId/content`, gate, requireRole("customer"), async (req, res) => {
    const { data } = await one(res, param(req, "designId"), param(req, "imageId")), stream = await deps.storage.read(data.objectKey);
    if (!stream) throw notFound("Photo");
    res.setHeader("content-type", data.type).setHeader("content-length", data.bytes).setHeader("cache-control", "private, no-store").setHeader("content-disposition", "inline");
    stream.on("error", () => res.destroy()).pipe(res);
  });

  router.delete(`${path}/:imageId`, gate, requireRole("customer"), async (req, res) => {
    const i = await one(res, param(req, "designId"), param(req, "imageId"));
    await deps.storage.delete(i.data.objectKey);
    await deps.images.save(i.id, clearedImage(i.data), i.version);
    auditDetail(res, { action: "Photo deleted from a design by the owner", entityType: "design", entityId: i.data.designId });
    res.status(204).end();
  });
  return router;
}

/** Deletes the files, then what is known about them. A file that cannot be deleted stops here, so it can be tried again. */
export async function deleteDesignImages(deps: { images: AggregateStore<DesignImage>; storage: ObjectStorage }, match: { designId: string } | { ownerId: string }, pseudonym?: string): Promise<void> {
  for (const i of await findEvery(deps.images, match)) {
    if (i.data.objectKey) await deps.storage.delete(i.data.objectKey);
    if (i.data.state === "ACTIVE" || pseudonym) await deps.images.save(i.id, { ...clearedImage(i.data), ...(pseudonym ? { ownerId: pseudonym } : {}) }, i.version);
  }
}
