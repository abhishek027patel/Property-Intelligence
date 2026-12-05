/** Runtime configuration from environment variables. No secrets have defaults. */

export type Config = {
  port: number;
  storage: "memory" | "postgres";
  databaseUrl: string | null;
  authMode: "dev-header" | "disabled";
  seedSampleData: boolean;
  /** External integrations: all unset until providers are chosen (see README). */
  llm: { provider: string | null; apiKey: string | null; model: string | null };
  objectStorage: { bucket: string | null; region: string | null };
  eventBroker: { brokers: string | null };
  paymentGateway: { provider: string | null };
};

function env(name: string): string | null {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : null;
}

export function loadConfig(): Config {
  const storage = env("STORAGE") ?? "memory";
  if (storage !== "memory" && storage !== "postgres") throw new Error(`STORAGE must be "memory" or "postgres", got "${storage}"`);
  const databaseUrl = env("DATABASE_URL");
  if (storage === "postgres" && !databaseUrl) throw new Error("STORAGE=postgres needs DATABASE_URL");
  const authMode = env("AUTH_MODE") ?? "dev-header";
  if (authMode !== "dev-header" && authMode !== "disabled") throw new Error(`AUTH_MODE must be "dev-header" or "disabled"`);

  return {
    port: Number(env("PORT") ?? 8080),
    storage,
    databaseUrl,
    authMode,
    seedSampleData: (env("SEED_SAMPLE_DATA") ?? "true") === "true",
    llm: { provider: env("LLM_PROVIDER"), apiKey: env("LLM_API_KEY"), model: env("LLM_MODEL") },
    objectStorage: { bucket: env("OBJECT_STORAGE_BUCKET"), region: env("OBJECT_STORAGE_REGION") },
    eventBroker: { brokers: env("KAFKA_BROKERS") },
    paymentGateway: { provider: env("PAYMENT_PROVIDER") },
  };
}
