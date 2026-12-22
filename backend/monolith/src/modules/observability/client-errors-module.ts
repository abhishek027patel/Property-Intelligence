import { Router } from "express";
import { z } from "zod";
import { recordClientError } from "../../platform/metrics.ts";

/**
 * Browser error reports from the web apps (each app's /client-errors route forwards them). Public and before sign-in,
 * like the site settings; the per-address request limit applies. The apps scrub reports before sending
 * (packages/web-auth/src/client-errors.ts); this checks the shape again and logs one JSON line per report.
 */
const reportSchema = z.object({
  app: z.enum(["figma", "v0", "workforce", "partners", "studio"]),
  kind: z.enum(["render", "global", "unhandled"]),
  name: z.string().max(80),
  message: z.string().max(300),
  digest: z.string().regex(/^[\w-]{1,64}$/).nullable(),
  path: z.string().max(200).regex(/^\/[^?#]*$/),
});

export function clientErrorsRouter() {
  const router = Router();
  router.post("/v1/client-errors", (req, res) => {
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(204).end();
      return;
    }
    const r = parsed.data;
    recordClientError(r.app, r.kind);
    console.error(JSON.stringify({ level: "error", msg: "client error", correlationId: res.locals.correlationId, ...r }));
    res.status(202).end();
  });
  return router;
}
