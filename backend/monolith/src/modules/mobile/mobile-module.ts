import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { param, parse, type Actor } from "../../http/middleware.ts";
import { notFound, ProblemError } from "../../http/problem.ts";
import { auditDetail } from "../../platform/audit.ts";
import type { AggregateStore } from "../../platform/store.ts";
import { isStaff } from "../../domain/access.ts";
import { appUpdate, deviceProblems, deviceView, MOBILE_APPS, MOBILE_PLATFORMS, type AppVersionPolicy, type Device, type MobileApp } from "../../domain/mobile.ts";

/** Minimum and latest version per app, and where to update it (store links). From configuration. */
export type MobileConfig = Record<MobileApp, AppVersionPolicy & { androidUrl: string | null; iosUrl: string | null }>;

const audienceOf = (actor: Actor): "staff" | "customer" | "partner" =>
  actor.roles.includes("customer") ? "customer" : actor.roles.includes("vendor") ? "partner" : isStaff(actor.roles) ? "staff" : "customer";

/**
 * Before sign-in: is this app version still supported? The app asks on every start and blocks use when an
 * update is required (SSOT 141.5 #5). No personal data.
 */
export function appConfigRouter(config: MobileConfig) {
  const router = Router();
  router.get("/v1/app-config", (req, res) => {
    const q = parse(
      z.object({ app: z.enum(MOBILE_APPS), platform: z.enum(MOBILE_PLATFORMS), version: z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/).optional() }),
      req.query,
    );
    const policy = config[q.app];
    res.setHeader("cache-control", "public, max-age=300");
    res.json({
      app: q.app,
      platform: q.platform,
      minimumVersion: policy.minimumVersion,
      latestVersion: policy.latestVersion,
      update: q.version ? appUpdate(q.version, policy) : null,
      updateUrl: q.platform === "android" ? policy.androidUrl : policy.iosUrl,
    });
  });
  return router;
}

const checkInSchema = z.object({
  installationId: z.string().min(1).max(64),
  app: z.enum(MOBILE_APPS),
  platform: z.enum(MOBILE_PLATFORMS),
  appVersion: z.string().min(1).max(20),
  name: z.string().max(60),
  pushToken: z.string().max(400).nullable(),
});

/** The signed-in person's devices (SSOT 141.5 #8): check in, list, remove a lost or old phone. */
export function devicesRouter(deps: { devices: AggregateStore<Device> }) {
  const router = Router();

  /** Every app start: registers the installation or updates its version and notification token. */
  router.post("/v1/me/devices", async (req, res) => {
    const actor = res.locals.actor as Actor;
    const body = parse(checkInSchema, req.body);
    const problems = deviceProblems(body, audienceOf(actor));
    if (problems.length) throw new ProblemError(422, "invalid-device", "Device not accepted", problems.join(" "));
    const now = new Date().toISOString();
    const existing = (await deps.devices.find({ userId: actor.id, installationId: body.installationId, app: body.app }, { limit: 1 }))[0];
    if (existing?.data.status === "REMOVED") {
      // Removed from the device list: the app must sign out and forget its tokens.
      throw new ProblemError(410, "device-removed", "This device was removed from your account", "Sign in again to use it.");
    }
    const next: Device = existing
      ? { ...existing.data, platform: body.platform, appVersion: body.appVersion, name: body.name.trim(), pushToken: body.pushToken, lastSeenAt: now }
      : { id: `DEV-${randomUUID()}`, userId: actor.id, ...body, name: body.name.trim(), status: "ACTIVE", createdAt: now, lastSeenAt: now, removedAt: null, removedBy: null };
    // A notification address belongs to a phone, not to a person: whoever signed in on it before gets no more messages here.
    if (next.pushToken) {
      for (const other of await deps.devices.find({ pushToken: next.pushToken })) if (other.id !== next.id) await deps.devices.save(other.id, { ...other.data, pushToken: null }, other.version);
    }
    const saved = await deps.devices.save(next.id, next, existing?.version ?? 0);
    res.status(existing ? 200 : 201).json(deviceView(saved.data));
  });

  router.get("/v1/me/devices", async (_req, res) => {
    const actor = res.locals.actor as Actor;
    const mine = (await deps.devices.find({ userId: actor.id })).map((d) => d.data);
    res.json(mine.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)).map(deviceView));
  });

  /** Removes a device: no more notifications to it, and the app there signs out at its next check-in. */
  router.delete("/v1/me/devices/:deviceId", async (req, res) => {
    const actor = res.locals.actor as Actor;
    const id = param(req, "deviceId");
    const stored = await deps.devices.get(id);
    if (!stored || stored.data.userId !== actor.id) throw notFound(`Device ${id}`);
    if (stored.data.status === "ACTIVE") {
      const next: Device = { ...stored.data, status: "REMOVED", pushToken: null, removedAt: new Date().toISOString(), removedBy: actor.id };
      await deps.devices.save(id, next, stored.version);
      auditDetail(res, { action: "Device removed", entityType: "device", entityId: id, before: { status: "ACTIVE" }, after: { status: "REMOVED", app: next.app, platform: next.platform } });
    }
    res.status(204).end();
  });

  return router;
}
