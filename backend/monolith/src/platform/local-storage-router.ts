import { Router } from "express";
import { ProblemError } from "../http/problem.ts";
import type { LocalDiskStorage } from "./local-storage.ts";

/**
 * The "bucket" endpoint for signed URLs. Mounted before authentication: the signature is the permission,
 * exactly like a cloud pre-signed URL. Only PUT with a valid, unexpired signature is accepted.
 */
export function localStorageRouter(storage: LocalDiskStorage) {
  const router = Router();
  router.put("/v1/storage/objects/:key", async (req, res, next) => {
    try {
      const encoded = typeof req.params.key === "string" ? req.params.key : "";
      const objectKey = Buffer.from(encoded, "base64url").toString("utf8");
      const q = req.query as Record<string, unknown>;
      const [ct, size, expires, sig] = ["ct", "size", "expires", "sig"].map((k) => (typeof q[k] === "string" ? (q[k] as string) : ""));
      if (!ct || !size || !expires || !sig || !storage.verify(["PUT", objectKey, ct, size, expires], sig)) {
        throw new ProblemError(403, "invalid-signature", "Upload link is not valid");
      }
      if (Number(expires) < Math.floor(Date.now() / 1000)) throw new ProblemError(403, "expired", "Upload link has expired");
      if ((req.header("content-type") ?? "").split(";")[0]?.trim() !== ct) throw new ProblemError(400, "content-type", `Content-Type must be ${ct}`);
      const written = await storage.write(objectKey, req, Number(size));
      res.status(201).json({ objectKey, sizeBytes: written });
    } catch (error) {
      next(error);
    }
  });
  /** One part of a resumable upload (SSOT 141.5). Same rules: the signature is the permission. */
  router.put("/v1/storage/parts/:key", async (req, res, next) => {
    try {
      const encoded = typeof req.params.key === "string" ? req.params.key : "";
      const objectKey = Buffer.from(encoded, "base64url").toString("utf8");
      const q = req.query as Record<string, unknown>;
      const [upload, part, size, expires, sig] = ["upload", "part", "size", "expires", "sig"].map((k) => (typeof q[k] === "string" ? (q[k] as string) : ""));
      if (!upload || !part || !size || !expires || !sig || !storage.verify(["PART", objectKey, upload, part, size, expires], sig)) {
        throw new ProblemError(403, "invalid-signature", "Upload link is not valid");
      }
      if (Number(expires) < Math.floor(Date.now() / 1000)) throw new ProblemError(403, "expired", "Upload link has expired");
      const written = await storage.writePart(objectKey, upload, Number(part), req, Number(size));
      // S3 returns the part's ETag in a header; the local store does the same so clients need no special case.
      res.setHeader("etag", `"${part}-${written}"`);
      res.status(200).json({ partNumber: Number(part), sizeBytes: written });
    } catch (error) {
      next(error);
    }
  });
  return router;
}
