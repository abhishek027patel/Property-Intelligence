/** Runtime configuration from environment variables. No secrets have defaults. */

export type Config = {
  port: number;
  storage: "memory" | "postgres";
  databaseUrl: string | null;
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
  };
  /** Browser origins allowed to call the API (CORS). */
  corsOrigins: string[];
  seedSampleData: boolean;
  /** External integrations: all unset until providers are chosen (see README). */
  llm: { provider: string | null; apiKey: string | null; model: string | null };
  /** "local" = files on this server's disk (current choice); "none" = uploads return 503. Cloud adapters later. */
  objectStorage: { provider: "local" | "none"; localDir: string; publicBaseUrl: string; signingKey: string | null; bucket: string | null; region: string | null };
  eventBroker: { brokers: string | null };
  paymentGateway: { provider: string | null };
};

function env(name: string): string | null {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : null;
}

function storageProvider(value: string): "local" | "none" {
  if (value !== "local" && value !== "none") throw new Error(`OBJECT_STORAGE_PROVIDER must be "local" or "none", got "${value}"`);
  return value;
}

export function loadConfig(): Config {
  const storage = env("STORAGE") ?? "memory";
  if (storage !== "memory" && storage !== "postgres") throw new Error(`STORAGE must be "memory" or "postgres", got "${storage}"`);
  const databaseUrl = env("DATABASE_URL");
  if (storage === "postgres" && !databaseUrl) throw new Error("STORAGE=postgres needs DATABASE_URL");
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
    authMode,
    oidc: { staffIssuer, customerIssuer, audience: env("OIDC_AUDIENCE") ?? "pi-api", internalBaseUrl: env("OIDC_INTERNAL_URL") },
    corsOrigins: (env("CORS_ORIGINS") ?? "http://localhost:3000,http://localhost:3001,http://localhost:3002").split(",").map((o) => o.trim()).filter(Boolean),
    seedSampleData: (env("SEED_SAMPLE_DATA") ?? "true") === "true",
    llm: { provider: env("LLM_PROVIDER"), apiKey: env("LLM_API_KEY"), model: env("LLM_MODEL") },
    objectStorage: {
      provider: storageProvider(env("OBJECT_STORAGE_PROVIDER") ?? "local"),
      localDir: env("OBJECT_STORAGE_LOCAL_DIR") ?? "./data/objects",
      /** Address clients use to reach this API (upload links point here). */
      publicBaseUrl: env("PUBLIC_API_URL") ?? `http://localhost:${env("PORT") ?? 8080}`,
      signingKey: env("OBJECT_STORAGE_SIGNING_KEY"),
      bucket: env("OBJECT_STORAGE_BUCKET"),
      region: env("OBJECT_STORAGE_REGION"),
    },
    eventBroker: { brokers: env("KAFKA_BROKERS") },
    paymentGateway: { provider: env("PAYMENT_PROVIDER") },
  };
}
