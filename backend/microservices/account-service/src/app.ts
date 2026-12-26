import express, { type Express } from "express";
import { z } from "zod";
import type { Account, ArchivedPerson, ArchiveInput } from "../../../monolith/src/domain/accounts.ts";
import { isRole } from "../../../monolith/src/domain/access.ts";
import { correlationId, errorHandler, notFoundHandler, parse, requestLog } from "../../../monolith/src/http/middleware.ts";
import { accountsRouter, type Accounts } from "../../../monolith/src/modules/accounts/accounts-module.ts";
import type { Integrations } from "../../../monolith/src/platform/integrations.ts";
import { describeForAudit, internalOnly, signedIn, type Ask } from "../../../monolith/src/platform/service-kit.ts";
import type { AggregateStore } from "../../../monolith/src/platform/store.ts";
import type { Audience } from "./peers.ts";

export type Deps = {
  internalToken: string;
  stores: { accounts: AggregateStore<Account>; archive: AggregateStore<ArchivedPerson> };
  /** Null while ACCOUNT_LIFECYCLE_ENABLED is not true. Removing sign-ins works either way. */
  accounts: Accounts | null;
  emailConnected: boolean;
  signIns: NonNullable<Integrations["signIns"]>;
  documents: Ask;
};

const id = z.string().min(1).max(200), audience = z.enum(["customer", "vendor"]);
const contact = { name: z.string(), email: z.string().nullable(), phone: z.string().nullable() };
const material: z.ZodType<ArchiveInput> = z.object({
  requestId: z.string().regex(/^DEL-[A-Z0-9]{8}$/), name: z.string(), email: z.string().nullable(), phone: z.string().nullable().optional(),
  business: z.object({ vendorId: z.string(), name: z.string(), gstin: z.string().nullable(), cities: z.array(z.string()) }).optional(),
  bookings: z.array(z.object({ jobId: z.string(), accessContact: z.string(), ...contact })),
  properties: z.array(z.object({ id: z.string(), address: z.string() })),
  payments: z.array(z.object({ jobId: z.string(), kind: z.enum(["PAYMENT", "REFUND"]), amountInr: z.number(), recordedAt: z.string() })),
}) as z.ZodType<ArchiveInput>;

const log = (msg: string, error: unknown) => console.error(JSON.stringify({ level: "error", msg, error: error instanceof Error ? error.message : String(error) }));

export function createApp(deps: Deps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(correlationId);
  app.use(requestLog);
  app.get("/healthz", (_req, res) => { res.json({ status: "ok" }); });
  app.use(express.json({ limit: "2mb" }));
  app.use("/internal", internalOnly(deps.internalToken));
  app.use(internalRoutes(deps));
  app.use("/v1", signedIn, describeForAudit);
  app.use(accountsRouter({ ...deps.stores, service: deps.accounts, emailConnected: deps.emailConnected }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

function internalRoutes(deps: Deps) {
  const router = express.Router(), { accounts, signIns } = deps;

  /** The gateway tells once a day that somebody used their account. */
  router.post("/internal/visits", (req, res) => {
    const who = parse(z.object({ id, name: z.string().max(300), email: z.string().max(320).nullable(), roles: z.array(z.string()).max(20) }), req.body);
    accounts?.visit({ ...who, roles: who.roles.filter(isRole) });
    res.json({ recorded: accounts !== null });
  });

  /** document-service, before it erases anything. */
  router.post("/internal/archive", async (req, res) => {
    const body = parse(z.object({ id, material }), req.body);
    await accounts?.lockAway(body.id, body.material);
    res.json({ kept: accounts !== null });
  });

  /** Somebody asked for deletion: they get a message. */
  router.post("/internal/accounts/asked", async (req, res) => {
    const who = parse(z.object({ id, audience, name: z.string(), email: z.string().nullable() }), req.body);
    await accounts?.askedForDeletion(who);
    res.json({ told: accounts !== null });
  });

  /** Everything is erased: the last message, and the sign-in. `again`: the sign-in was used for a new account since. */
  router.post("/internal/deletions/finished", async (req, res) => {
    const who = parse(z.object({ id, audience, again: z.boolean().default(false) }), req.body);
    await accounts?.markDeleted(who.id);
    res.json(await removeSignIn(signIns, who));
  });

  router.post("/internal/sign-ins/remove", async (req, res) => {
    res.json(await removeSignIn(signIns, parse(z.object({ id, audience, again: z.boolean() }), req.body)));
  });
  return router;
}

/** `connected`: this realm has its admin client. `problem`: why Keycloak did not do it. */
export async function removeSignIn(signIns: Deps["signIns"], who: { id: string; audience: Audience; again: boolean }): Promise<{ connected: boolean; removed: boolean; problem: string | null }> {
  const remover = signIns[who.audience];
  if (!remover || who.again) return { connected: Boolean(remover), removed: false, problem: null };
  try {
    await remover.remove(who.audience === "vendor" ? who.id.slice("vendor:".length) : who.id);
    return { connected: true, removed: true, problem: null };
  } catch (error) {
    log("sign-in not removed after a deletion; will retry", error);
    return { connected: true, removed: false, problem: error instanceof Error ? error.message : "Keycloak did not answer." };
  }
}

/** Sign-ins that are still there although the person's data is erased. */
export async function retrySignIns(deps: Pick<Deps, "signIns" | "documents" | "accounts">): Promise<void> {
  const { left } = (await deps.documents("GET", "/internal/deletions/sign-ins-left")) as { left: { requestId: string; id: string; audience: Audience; again: boolean; closedAt: string }[] };
  for (const r of left) {
    if (!r.again) await deps.accounts?.markDeleted(r.id, r.closedAt); // in case this service was away when the deletion finished
    if ((await removeSignIn(deps.signIns, r)).removed) await deps.documents("POST", "/internal/deletions/sign-in-removed", { requestId: r.requestId });
  }
}
