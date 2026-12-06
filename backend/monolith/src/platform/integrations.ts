import type { Readable } from "node:stream";
import type { Config } from "../config.ts";
import { notConfigured } from "../http/problem.ts";
import { LocalDiskStorage } from "./local-storage.ts";

/**
 * Ports for external services. Each has a "not configured" implementation that fails clearly (HTTP 503)
 * instead of faking results. Add a real adapter next to it and select it in `createIntegrations`.
 * Keys come only from environment variables — never from code or the repository.
 */

/* ---------------- LLM (SSOT 24–28) ---------------- */

export type LlmMessage = { role: "system" | "user" | "assistant"; content: string };

export type LlmRequest = {
  feature: string; // e.g. "assistant", "report-draft"
  promptVersion: string;
  messages: LlmMessage[];
  maxOutputTokens: number;
};

export type LlmResponse = {
  text: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
};

export interface LlmProvider {
  readonly name: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}

export class NotConfiguredLlm implements LlmProvider {
  readonly name = "not-configured";
  async complete(): Promise<LlmResponse> {
    throw notConfigured("AI model provider");
  }
}

/* ---------------- Object storage for evidence and documents (SSOT 52, 72) ---------------- */

export type UploadSlot = { uploadUrl: string; expiresAt: string; objectKey: string };
export type StoredObject = { sizeBytes: number; sha256: string };

/** Pre-signed upload model: clients upload straight to storage, the API never proxies large files in. */
export interface ObjectStorage {
  readonly provider: string;
  createUploadSlot(objectKey: string, contentType: string, sizeBytes: number): Promise<UploadSlot>;
  /** Size and SHA-256 of a stored object, or null if it is not there. */
  stat(objectKey: string): Promise<StoredObject | null>;
  read(objectKey: string): Promise<Readable | null>;
}

export class NotConfiguredStorage implements ObjectStorage {
  readonly provider = "none";
  async createUploadSlot(): Promise<UploadSlot> {
    throw notConfigured("Object storage");
  }
  async stat(): Promise<StoredObject | null> {
    throw notConfigured("Object storage");
  }
  async read(): Promise<Readable | null> {
    throw notConfigured("Object storage");
  }
}

/* ---------------- Payments ---------------- */

export interface PaymentGateway {
  createPaymentLink(jobId: string, amountInr: number): Promise<{ url: string }>;
}

export class NotConfiguredPayments implements PaymentGateway {
  async createPaymentLink(): Promise<{ url: string }> {
    throw notConfigured("Payment gateway");
  }
}

/* ---------------- Notifications (email / SMS / WhatsApp) ---------------- */

export type Notification = { channel: "email" | "sms" | "whatsapp"; to: string; template: string; data: Record<string, unknown> };

export interface Notifier {
  send(notification: Notification): Promise<void>;
}

/** Logs what would be sent, without the recipient's contact details. */
export class LogNotifier implements Notifier {
  readonly sent: Notification[] = [];
  async send(notification: Notification): Promise<void> {
    this.sent.push(notification);
    if (process.env.NODE_ENV !== "test") {
      console.log(JSON.stringify({ level: "info", msg: "notification not sent (no provider configured)", channel: notification.channel, template: notification.template }));
    }
  }
}

export type Integrations = {
  llm: LlmProvider;
  storage: ObjectStorage;
  payments: PaymentGateway;
  notifier: Notifier;
};

export function createIntegrations(config: Config): Integrations {
  if (config.objectStorage.provider === "local" && !config.objectStorage.signingKey && process.env.NODE_ENV !== "test") {
    console.warn(JSON.stringify({ level: "warn", msg: "OBJECT_STORAGE_SIGNING_KEY not set: upload links stop working after a restart" }));
  }
  if (config.llm.provider) {
    console.warn(`LLM_PROVIDER=${config.llm.provider} is set but no adapter is implemented yet; AI stays disabled.`);
  }
  return {
    llm: new NotConfiguredLlm(),
    storage:
      config.objectStorage.provider === "local"
        ? new LocalDiskStorage({ root: config.objectStorage.localDir, publicBaseUrl: config.objectStorage.publicBaseUrl, signingKey: config.objectStorage.signingKey })
        : new NotConfiguredStorage(),
    payments: new NotConfiguredPayments(),
    notifier: new LogNotifier(),
  };
}
