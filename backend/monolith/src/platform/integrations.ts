import type { Config } from "../config.ts";
import { notConfigured } from "../http/problem.ts";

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

export interface ObjectStorage {
  createUploadSlot(objectKey: string, contentType: string, sizeBytes: number): Promise<UploadSlot>;
}

export class NotConfiguredStorage implements ObjectStorage {
  async createUploadSlot(): Promise<UploadSlot> {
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
  if (config.llm.provider) {
    console.warn(`LLM_PROVIDER=${config.llm.provider} is set but no adapter is implemented yet; AI stays disabled.`);
  }
  return {
    llm: new NotConfiguredLlm(),
    storage: new NotConfiguredStorage(),
    payments: new NotConfiguredPayments(),
    notifier: new LogNotifier(),
  };
}
