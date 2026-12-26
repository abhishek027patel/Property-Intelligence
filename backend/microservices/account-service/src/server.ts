import { accountsConfig, notificationConfig, signInAdmin } from "../../../monolith/src/config.ts";
import type { Account, ArchivedPerson } from "../../../monolith/src/domain/accounts.ts";
import { staffAccounts } from "../../../monolith/src/modules/accounts/account-kinds.ts";
import { createAccounts } from "../../../monolith/src/modules/accounts/accounts-module.ts";
import { CircuitBreaker, guardedFetch } from "../../../monolith/src/platform/circuit-breaker.ts";
import { createPool, migrate } from "../../../monolith/src/platform/db.ts";
import { createEmail, createSignInRemovers, createStaffDirectory, type Http } from "../../../monolith/src/platform/integrations.ts";
import { peers, serviceUrls } from "../../../monolith/src/platform/service-kit.ts";
import { MemoryOutbox, MemoryStore, PgStore } from "../../../monolith/src/platform/store.ts";
import { createApp, retrySignIns } from "./app.ts";
import { accountSource, PEERS, remoteAudit, vendorKind, type WaitingEntry } from "./peers.ts";

const env = (name: string) => process.env[name]?.trim() || null;
const log = (level: "info" | "warn" | "error", msg: string, more: object = {}) => console[level](JSON.stringify({ level, msg, ...more }));

const url = env("DATABASE_URL"), pool = url ? createPool(url, { poolMax: Number(env("DB_POOL_MAX") ?? 5) }) : null;
if (!pool && process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is needed");
if (pool) await migrate(pool, "service", new URL("../migrations/", import.meta.url));
else log("warn", "DATABASE_URL not set; accounts are kept in memory only");
const outbox = new MemoryOutbox(); // only for the memory stores; this service has no events
const store = <T>(table: string) => (pool ? new PgStore<T>(pool, `account.${table}`) : new MemoryStore<T>(outbox));
const stores = { accounts: store<Account>("accounts"), archive: store<ArchivedPerson>("archive") };

const internalToken = env("INTERNAL_TOKEN") ?? "", ask = peers(PEERS, serviceUrls(env("SERVICE_URLS")), internalToken);
const breakers = new Map<string, CircuitBreaker>();
const http: Http = (service) => guardedFetch(breakers.get(service) ?? breakers.set(service, new CircuitBreaker(service)).get(service)!);

const internal = env("OIDC_INTERNAL_URL"), admin = (prefix: string, audience: string, realm: string, clientId: string) => signInAdmin(prefix, env(`OIDC_${audience}_ISSUER`), env(`OIDC_${audience}_INTERNAL_URL`) ?? internal, realm, clientId);
const signIns = createSignInRemovers({ signInAdmin: { customer: admin("CUSTOMER_ADMIN", "CUSTOMER", "pi-customers", "pi-customer-admin"), vendor: admin("PARTNER_ADMIN", "PARTNER", "pi-partners", "pi-partner-admin") } }, http);
const email = createEmail({ notifications: notificationConfig() }, http);
const audit = remoteAudit(ask.gateway, store<WaitingEntry>("audit"));

const { enabled, rules } = accountsConfig();
const address = (name: string, local: string) => (env(name) ?? local).replace(/\/$/, "");
const accounts = enabled
  ? createAccounts({
      ...stores, rules, email, audit,
      appUrls: { customer: address("CUSTOMER_APP_URL", "http://localhost:3000"), vendor: address("PARTNER_APP_URL", "http://localhost:3003"), staff: address("STAFF_APP_URL", "http://localhost:3002") },
      kinds: [vendorKind(ask.documents), staffAccounts(createStaffDirectory({ staffAdmin: admin("STAFF_ADMIN", "STAFF", "pi-staff", "pi-staff-admin") }, http))],
    })
  : null;
accounts?.connect(accountSource(ask.documents, ask.inspection, () => accounts));

const app = createApp({ internalToken, stores, accounts, emailConnected: email !== null, signIns, documents: ask.documents });
const port = Number(env("PORT") ?? 8088);
const server = app.listen(port, () => log("info", "listening", { port, unusedAccounts: enabled ? "on" : "off" }));

const stopAccounts = accounts?.start();
const later = (what: string, work: () => Promise<void>, everyMs: number) => setInterval(() => void work().catch((error: unknown) => log("error", `${what}; will retry`, { error: String(error) })), everyMs).unref();
const timers = [later("sign-ins not checked", () => retrySignIns({ signIns, documents: ask.documents, accounts }), 6 * 60 * 60 * 1000), later("audit entries not handed over", audit.sendWaiting, 10 * 60 * 1000)];

async function stop() {
  stopAccounts?.();
  timers.forEach(clearInterval);
  server.close();
  await pool?.end();
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
