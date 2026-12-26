/** Runtime configuration from environment variables. No secrets have defaults. */
import { LLM_PROVIDERS, type LlmProviderName } from "./platform/llm-providers.ts";
import { databaseUrls, envName, type DatabaseUrls } from "./platform/databases.ts";
import type { MobileConfig } from "./modules/mobile/mobile-module.ts";
import { ACCOUNT_RULES, accountRuleProblems, type AccountRules } from "./domain/accounts.ts";
import { compareVersions, isVersion } from "./domain/mobile.ts";

export type SignInAdmin = { baseUrl: string | null; realm: string; clientId: string; clientSecret: string | null };

export type Config = {
  port: number;
  storage: "memory" | "postgres";
  databaseUrl: string | null;
  /** One URL per business area (ADR-005): DATABASE_URL_<AREA>, else DATABASE_URL. Null unless STORAGE=postgres. */
  databases?: DatabaseUrls | null;
  /** dev-header: trust X-Actor-* headers (development only). oidc: verify Keycloak access tokens (ADR-004). */
  authMode: "dev-header" | "oidc" | "disabled";
  oidc: {
    /** Staff realm, e.g. http://localhost:8180/realms/pi-staff */
    staffIssuer: string | null;
    /** Customer realm, e.g. http://localhost:8180/realms/pi-customers. Its tokens only ever get the customer role. */
    customerIssuer: string | null;
    audience: string;
    /** Same Keycloak reached from inside the network, when the public issuer URL does not resolve there. */
    internalBaseUrl: string | null;
    /**
     * Each audience has its own Keycloak with its own database (ADR-005): where to reach each one inside the network
     * (OIDC_STAFF_INTERNAL_URL, OIDC_CUSTOMER_INTERNAL_URL; both fall back to internalBaseUrl). Optional so hand-built
     * test configs run without them.
     */
    staffInternalBaseUrl?: string | null;
    customerInternalBaseUrl?: string | null;
    /** Partner realm (vendors, SSOT 37), its own Keycloak: OIDC_PARTNER_ISSUER, OIDC_PARTNER_INTERNAL_URL. Its tokens only ever get the vendor role. */
    partnerIssuer?: string | null;
    partnerInternalBaseUrl?: string | null;
  };
  /** Browser origins allowed to call the API (CORS). */
  corsOrigins: string[];
  seedSampleData: boolean;
  /** External integrations: all unset until providers are chosen (see README). */
  /** Any supported provider (src/platform/llm-providers.ts); none set = AI answers are "not configured". */
  llm: { provider: LlmProviderName | null; apiKey: string | null; model: string | null; baseUrl: string | null };
  /**
   * Where evidence and document files live — the deployer's choice:
   * "local" = this server's disk (default) · "s3" = any S3-compatible cloud bucket (AWS S3, Cloudflare R2, MinIO,
   * DigitalOcean Spaces, Backblaze B2, Google Cloud Storage interop) · "none" = uploads return 503.
   */
  objectStorage: {
    provider: "local" | "s3" | "none";
    localDir: string;
    publicBaseUrl: string;
    signingKey: string | null;
    bucket: string | null;
    region: string | null;
    endpoint: string | null;
    accessKeyId: string | null;
    secretAccessKey: string | null;
    forcePathStyle: boolean;
  };
  /**
   * Virus check for uploaded files: MALWARE_SCANNER=clamav with CLAMAV_HOST (and CLAMAV_PORT, 3310), or "off" for
   * development. Unset: documents are accepted unchecked with a warning at startup, Studio photos are refused.
   * Optional so hand-built test configs stay short.
   */
  malware?: { provider: "clamav" | "off" | null; host: string; port: number };
  eventBroker: { brokers: string | null };
  /** Online payment: "razorpay" or none (operations record payments manually). */
  paymentGateway: { provider: "razorpay" | null; keyId: string | null; keySecret: string | null; webhookSecret: string | null };
  /** Customer messages. Unset providers = logged only (never sent). */
  notifications: {
    email: { provider: "resend" | "sendgrid" | "postmark" | null; apiKey: string | null; from: string | null };
    whatsapp: { provider: "whatsapp-cloud" | null; token: string | null; phoneNumberId: string | null; apiVersion: string | null; language: string | null };
  };
  /** Customer site address, for links back from payment pages and notifications. */
  customerAppUrl: string;
  /** Where vendors and staff sign in, for links in e-mails. */
  partnerAppUrl?: string;
  /** The Design Studio's address, for links in messages about quotes. Null: they point to the customer site. */
  studioAppUrl?: string | null;
  staffAppUrl?: string;
  /**
   * Staff accounts in Keycloak (Admin · Staff): the pi-staff-admin client's secret, copied from Keycloak into the
   * environment. Unset = the page explains how to connect it. Optional so hand-built test configs stay short.
   */
  staffAdmin?: SignInAdmin;
  /** Clients that may remove sign-ins in the customers' and the partners' realm, after a deletion. */
  signInAdmin?: { customer: SignInAdmin; vendor: SignInAdmin };
  /** Mobile apps (SSOT 141.5): supported versions and store links. Optional so hand-built test configs stay short. */
  mobile?: MobileConfig;
  /** Push to the mobile apps: PUSH_PROVIDER=expo (Expo push service; EXPO_ACCESS_TOKEN if the project requires it). */
  push?: { provider: "expo" | null; accessToken: string | null };
  /**
   * Request limits (packages/domain/src/rate-limits.json). On unless RATE_LIMITS=off. Optional so hand-built test configs
   * run without them; loadConfig always sets it.
   * trustedProxies: whose X-Forwarded-For to believe (Express "trust proxy"); by default the private networks an ingress
   * and the web apps' servers run in. "none" when the API faces the internet directly.
   * store: where counters live. "postgres" shares them between copies of the API (default with STORAGE=postgres);
   * "memory" keeps them per copy.
   */
  rateLimits?: { enabled: boolean; trustedProxies: string; store?: "memory" | "postgres" | "redis" };
  /** Request counters and the cache of public reads (ADR-007). Null: PostgreSQL counts and nothing is cached. */
  redisUrl?: string | null;
  /**
   * Database connections per database per copy of the API (DB_POOL_MAX; default 20 with one shared database, 5 per
   * database when each area has its own) and the longest a statement may run (DB_STATEMENT_TIMEOUT_MS, default 15 s).
   * Copies × pool × databases on one server must stay under its max_connections (or put PgBouncer in front).
   * Optional so hand-built test configs run without them.
   */
  database?: { poolMax: number; statementTimeoutMs: number };
  /**
   * AI release gates (SSOT 25). Features run only with a passing evaluation (packages/domain/src/ai-release.json)
   * unless AI_ALLOW_UNEVALUATED=true, which is for development and tests only, never production.
   */
  ai?: { allowUnevaluated: boolean };
  /** Accounts nobody uses (accounts.ts): off unless ACCOUNT_LIFECYCLE_ENABLED=true. Optional so hand-built test configs stay short. */
  accounts?: { enabled: boolean; rules: AccountRules };
  /**
   * Design Studio (SSOT 137): open since 26 Dec 2026 (owner); STUDIO_ENABLED=false closes it. While closed, its routes answer 404. Optional so hand-built
   * test configs stay short; loadConfig always sets it.
   */
  studio?: { enabled: boolean; /** AI changes per customer per day (DESIGN_AI_DAILY_LIMIT, 40). */ aiDailyLimit?: number; /** Photo-quality images: the worker's token, and images per customer per day. */ render?: { token: string | null; perDay: number } };
};

function env(name: string): string | null {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : null;
}

/** Keycloak's base URL and realm come from the issuer (…/realms/pi-staff), unless set explicitly (<PREFIX>_KEYCLOAK_URL, _REALM, _CLIENT_ID). */
export function signInAdmin(prefix: string, issuer: string | null, internalBaseUrl: string | null, realm: string, clientId: string): SignInAdmin {
  const match = issuer?.match(/^(https?:\/\/.+?)\/realms\/([^/]+)\/?$/);
  return {
    baseUrl: (env(`${prefix}_KEYCLOAK_URL`) ?? internalBaseUrl ?? match?.[1] ?? null)?.replace(/\/$/, "") ?? null,
    realm: env(`${prefix}_REALM`) ?? match?.[2] ?? realm,
    clientId: env(`${prefix}_CLIENT_ID`) ?? clientId,
    clientSecret: env(`${prefix}_CLIENT_SECRET`),
  };
}

function llmConfig(): Config["llm"] {
  const provider = env("LLM_PROVIDER");
  if (provider && !(LLM_PROVIDERS as string[]).includes(provider)) throw new Error(`LLM_PROVIDER must be one of ${LLM_PROVIDERS.join(", ")}, got "${provider}"`);
  const model = env("LLM_MODEL");
  if (provider && !model) throw new Error("LLM_PROVIDER is set but LLM_MODEL is not (model names come from configuration, not code)");
  return { provider: provider as LlmProviderName | null, apiKey: env("LLM_API_KEY"), model, baseUrl: env("LLM_BASE_URL") };
}

export const pushConfig = (): NonNullable<Config["push"]> => ({ provider: env("PUSH_PROVIDER") === "expo" ? "expo" : null, accessToken: env("EXPO_ACCESS_TOKEN") });

export function notificationConfig(): Config["notifications"] {
  const email = env("NOTIFY_EMAIL_PROVIDER");
  if (email && !["resend", "sendgrid", "postmark"].includes(email)) throw new Error(`NOTIFY_EMAIL_PROVIDER must be resend, sendgrid or postmark, got "${email}"`);
  if (email && (!env("NOTIFY_EMAIL_API_KEY") || !env("NOTIFY_EMAIL_FROM"))) throw new Error("NOTIFY_EMAIL_PROVIDER needs NOTIFY_EMAIL_API_KEY and NOTIFY_EMAIL_FROM");
  const wa = env("NOTIFY_WHATSAPP_PROVIDER");
  if (wa && wa !== "whatsapp-cloud") throw new Error(`NOTIFY_WHATSAPP_PROVIDER must be whatsapp-cloud, got "${wa}"`);
  if (wa && (!env("WHATSAPP_TOKEN") || !env("WHATSAPP_PHONE_NUMBER_ID"))) throw new Error("NOTIFY_WHATSAPP_PROVIDER needs WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID");
  return {
    email: { provider: email as Config["notifications"]["email"]["provider"], apiKey: env("NOTIFY_EMAIL_API_KEY"), from: env("NOTIFY_EMAIL_FROM") },
    whatsapp: { provider: wa as "whatsapp-cloud" | null, token: env("WHATSAPP_TOKEN"), phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID"), apiVersion: env("WHATSAPP_API_VERSION"), language: env("WHATSAPP_TEMPLATE_LANGUAGE") },
  };
}

function paymentConfig(): Config["paymentGateway"] {
  const provider = env("PAYMENT_PROVIDER");
  if (provider && provider !== "razorpay") throw new Error(`PAYMENT_PROVIDER must be "razorpay" or unset, got "${provider}"`);
  const cfg = { provider: provider as "razorpay" | null, keyId: env("RAZORPAY_KEY_ID"), keySecret: env("RAZORPAY_KEY_SECRET"), webhookSecret: env("RAZORPAY_WEBHOOK_SECRET") };
  if (provider === "razorpay") {
    const missing = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"].filter((n) => !env(n));
    if (missing.length) throw new Error(`PAYMENT_PROVIDER=razorpay needs ${missing.join(", ")}`);
  }
  return cfg;
}

/** Also used by account-service, like the next two. */
export function accountsConfig(): NonNullable<Config["accounts"]> {
  const rules: AccountRules = {
    inactiveDays: Number(env("ACCOUNT_INACTIVE_DAYS") ?? ACCOUNT_RULES.inactiveDays),
    deleteAfterDays: Number(env("ACCOUNT_DELETE_AFTER_DAYS") ?? ACCOUNT_RULES.deleteAfterDays),
    archiveDays: Number(env("ACCOUNT_ARCHIVE_DAYS") ?? ACCOUNT_RULES.archiveDays),
    billingYears: Number(env("ACCOUNT_BILLING_YEARS") ?? ACCOUNT_RULES.billingYears),
  };
  const problems = accountRuleProblems(rules);
  if (problems.length) throw new Error(`ACCOUNT_* settings: ${problems.join(" ")}`);
  return { enabled: env("ACCOUNT_LIFECYCLE_ENABLED") === "true", rules };
}

export const studioConfig = () => ({ enabled: env("STUDIO_ENABLED") !== "false", aiDailyLimit: Number(env("DESIGN_AI_DAILY_LIMIT") ?? 40), render: renderConfig() });
function renderConfig() {
  const token = env("RENDER_WORKER_TOKEN");
  if (token && token.length < 32) throw new Error("RENDER_WORKER_TOKEN must be at least 32 characters (openssl rand -hex 32)");
  return { token, perDay: positiveInt("DESIGN_RENDER_DAILY_LIMIT", 5) };
}

export function malwareConfig(): NonNullable<Config["malware"]> {
  const provider = env("MALWARE_SCANNER"), host = env("CLAMAV_HOST");
  if (provider && provider !== "clamav" && provider !== "off") throw new Error(`MALWARE_SCANNER must be "clamav", "off" or unset, got "${provider}"`);
  if (provider === "clamav" && !host) throw new Error("MALWARE_SCANNER=clamav needs CLAMAV_HOST");
  if (provider === "off" && process.env.NODE_ENV === "production") throw new Error("MALWARE_SCANNER=off is for development only");
  return { provider: provider as "clamav" | "off" | null, host: host ?? "", port: positiveInt("CLAMAV_PORT", 3310) };
}

export function objectStorageConfig(): Config["objectStorage"] {
  return {
    provider: storageProvider(env("OBJECT_STORAGE_PROVIDER") ?? "local"),
    localDir: env("OBJECT_STORAGE_LOCAL_DIR") ?? "./data/objects",
    /** Address clients use to reach this API (upload links point here). */
    publicBaseUrl: env("PUBLIC_API_URL") ?? `http://localhost:${env("PORT") ?? 8080}`,
    signingKey: env("OBJECT_STORAGE_SIGNING_KEY"),
    bucket: env("OBJECT_STORAGE_BUCKET"),
    region: env("OBJECT_STORAGE_REGION"),
    endpoint: env("OBJECT_STORAGE_ENDPOINT"),
    accessKeyId: env("OBJECT_STORAGE_ACCESS_KEY_ID"),
    secretAccessKey: env("OBJECT_STORAGE_SECRET_ACCESS_KEY"),
    forcePathStyle: env("OBJECT_STORAGE_FORCE_PATH_STYLE") === "true",
  };
}

function storageProvider(value: string): "local" | "s3" | "none" {
  if (value !== "local" && value !== "s3" && value !== "none") throw new Error(`OBJECT_STORAGE_PROVIDER must be "local", "s3" or "none", got "${value}"`);
  if (value === "s3") {
    const missing = ["OBJECT_STORAGE_BUCKET", "OBJECT_STORAGE_REGION", "OBJECT_STORAGE_ACCESS_KEY_ID", "OBJECT_STORAGE_SECRET_ACCESS_KEY"].filter((n) => !env(n));
    if (missing.length) throw new Error(`OBJECT_STORAGE_PROVIDER=s3 needs ${missing.join(", ")}`);
  }
  return value;
}

/**
 * MOBILE_<APP>_MIN_VERSION blocks older apps until they update; MOBILE_<APP>_LATEST_VERSION offers an update;
 * MOBILE_<APP>_ANDROID_URL / _IOS_URL are the store links. Defaults accept every version.
 */
function mobileConfig(): MobileConfig {
  const one = (app: "INSPECTOR" | "CUSTOMER") => {
    const minimumVersion = env(`MOBILE_${app}_MIN_VERSION`) ?? "0.0.0";
    const latestVersion = env(`MOBILE_${app}_LATEST_VERSION`) ?? minimumVersion;
    for (const [name, v] of [["MIN", minimumVersion], ["LATEST", latestVersion]] as const) {
      if (!isVersion(v)) throw new Error(`MOBILE_${app}_${name}_VERSION must look like 1.4.2`);
    }
    if (compareVersions(latestVersion, minimumVersion) < 0) throw new Error(`MOBILE_${app}_LATEST_VERSION is below MOBILE_${app}_MIN_VERSION`);
    return { minimumVersion, latestVersion, androidUrl: env(`MOBILE_${app}_ANDROID_URL`), iosUrl: env(`MOBILE_${app}_IOS_URL`) };
  };
  return { inspector: one("INSPECTOR"), customer: one("CUSTOMER") };
}

function positiveInt(name: string, fallback: number): number {
  const raw = env(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive whole number, got "${raw}"`);
  return value;
}

/** Redis when there is one, else PostgreSQL, else this copy's memory. */
function rateLimitStore(storage: string, redis: boolean): "memory" | "postgres" | "redis" {
  const value = env("RATE_LIMIT_STORE") ?? (redis ? "redis" : storage === "postgres" ? "postgres" : "memory");
  if (value !== "memory" && value !== "postgres" && value !== "redis") throw new Error(`RATE_LIMIT_STORE must be "memory", "postgres" or "redis", got "${value}"`);
  if (value === "postgres" && storage !== "postgres") throw new Error("RATE_LIMIT_STORE=postgres needs STORAGE=postgres");
  if (value === "redis" && !redis) throw new Error("RATE_LIMIT_STORE=redis needs REDIS_URL");
  return value;
}

export function loadConfig(): Config {
  const storage = env("STORAGE") ?? "memory";
  if (storage !== "memory" && storage !== "postgres") throw new Error(`STORAGE must be "memory" or "postgres", got "${storage}"`);
  const production = process.env.NODE_ENV === "production";
  if (storage === "memory" && production && env("ALLOW_MEMORY_STORAGE") !== "true") {
    throw new Error("Without a database everything is lost at the next restart. In production set STORAGE=postgres (or ALLOW_MEMORY_STORAGE=true for a demo).");
  }
  const databaseUrl = env("DATABASE_URL");
  const areaUrls = databaseUrls(env, databaseUrl);
  if (storage === "postgres" && !areaUrls.urls) throw new Error(`STORAGE=postgres needs DATABASE_URL, or a URL per area: ${areaUrls.missing.map(envName).join(", ")}`);
  // Production keeps each business area in its own database with its own login (ADR-005).
  if (storage === "postgres" && process.env.NODE_ENV === "production" && areaUrls.shared.length && env("ALLOW_SHARED_DATABASE") !== "true") {
    throw new Error(`In production each area needs its own database: set ${areaUrls.shared.map(envName).join(", ")} (or ALLOW_SHARED_DATABASE=true for a demo).`);
  }
  const authMode = env("AUTH_MODE") ?? "dev-header";
  if (authMode !== "dev-header" && authMode !== "oidc" && authMode !== "disabled") throw new Error(`AUTH_MODE must be "dev-header", "oidc" or "disabled"`);
  const staffIssuer = env("OIDC_STAFF_ISSUER");
  const customerIssuer = env("OIDC_CUSTOMER_ISSUER");
  if (authMode === "oidc" && !staffIssuer && !customerIssuer) throw new Error("AUTH_MODE=oidc needs OIDC_STAFF_ISSUER and/or OIDC_CUSTOMER_ISSUER");
  if (process.env.NODE_ENV === "production" && authMode !== "oidc" && env("ALLOW_DEV_AUTH") !== "true") {
    throw new Error(`AUTH_MODE=${authMode} trusts the caller. In production use AUTH_MODE=oidc (or set ALLOW_DEV_AUTH=true for a demo with sample data only).`);
  }

  return {
    port: Number(env("PORT") ?? 8080),
    storage,
    databaseUrl,
    databases: storage === "postgres" ? areaUrls.urls : null,
    authMode,
    oidc: {
      staffIssuer,
      customerIssuer,
      audience: env("OIDC_AUDIENCE") ?? "pi-api",
      internalBaseUrl: env("OIDC_INTERNAL_URL"),
      staffInternalBaseUrl: env("OIDC_STAFF_INTERNAL_URL") ?? env("OIDC_INTERNAL_URL"),
      customerInternalBaseUrl: env("OIDC_CUSTOMER_INTERNAL_URL") ?? env("OIDC_INTERNAL_URL"),
      partnerIssuer: env("OIDC_PARTNER_ISSUER"),
      partnerInternalBaseUrl: env("OIDC_PARTNER_INTERNAL_URL") ?? env("OIDC_INTERNAL_URL"),
    },
    corsOrigins: (env("CORS_ORIGINS") ?? "http://localhost:3000,http://localhost:3001,http://localhost:3002,http://localhost:3003,http://localhost:3004").split(",").map((o) => o.trim()).filter(Boolean),
    seedSampleData: (env("SEED_SAMPLE_DATA") ?? (production ? "false" : "true")) === "true",
    llm: llmConfig(),
    objectStorage: objectStorageConfig(),
    malware: malwareConfig(),
    eventBroker: { brokers: env("KAFKA_BROKERS") },
    paymentGateway: paymentConfig(),
    notifications: notificationConfig(),
    customerAppUrl: (env("CUSTOMER_APP_URL") ?? "http://localhost:3000").replace(/\/$/, ""),
    partnerAppUrl: (env("PARTNER_APP_URL") ?? "http://localhost:3003").replace(/\/$/, ""),
    studioAppUrl: env("STUDIO_APP_URL")?.replace(/\/$/, "") ?? null,
    staffAppUrl: (env("STAFF_APP_URL") ?? "http://localhost:3002").replace(/\/$/, ""),
    staffAdmin: signInAdmin("STAFF_ADMIN", staffIssuer, env("OIDC_STAFF_INTERNAL_URL") ?? env("OIDC_INTERNAL_URL"), "pi-staff", "pi-staff-admin"),
    signInAdmin: {
      customer: signInAdmin("CUSTOMER_ADMIN", customerIssuer, env("OIDC_CUSTOMER_INTERNAL_URL") ?? env("OIDC_INTERNAL_URL"), "pi-customers", "pi-customer-admin"),
      vendor: signInAdmin("PARTNER_ADMIN", env("OIDC_PARTNER_ISSUER"), env("OIDC_PARTNER_INTERNAL_URL") ?? env("OIDC_INTERNAL_URL"), "pi-partners", "pi-partner-admin"),
    },
    rateLimits: { enabled: env("RATE_LIMITS") !== "off", trustedProxies: env("TRUSTED_PROXIES") ?? "loopback, linklocal, uniquelocal", store: rateLimitStore(storage, env("REDIS_URL") !== null) },
    redisUrl: env("REDIS_URL"),
    // Connections per database: 20 with one shared database, 5 per database when areas have their own.
    database: { poolMax: positiveInt("DB_POOL_MAX", areaUrls.urls && new Set(Object.values(areaUrls.urls)).size > 1 ? 5 : 20), statementTimeoutMs: positiveInt("DB_STATEMENT_TIMEOUT_MS", 15_000) },
    ai: { allowUnevaluated: env("AI_ALLOW_UNEVALUATED") === "true" },
    studio: studioConfig(),
    accounts: accountsConfig(),
    mobile: mobileConfig(),
    push: pushConfig(),
  };
}
