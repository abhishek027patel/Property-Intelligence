import type { Readable } from "node:stream";
import type { Config } from "../config.ts";
import { CircuitBreaker, guardedFetch } from "./circuit-breaker.ts";
import { notConfigured } from "../http/problem.ts";
import { LocalDiskStorage } from "./local-storage.ts";
import { S3Storage } from "./s3-storage.ts";
import { RazorpayGateway } from "./razorpay.ts";
import { EmailNotifier, MultiNotifier, WhatsAppCloudNotifier } from "./notifiers.ts";
import type { SignInAdmin } from "../config.ts";
import { KeycloakAdmin, keycloakRemover, type SignInRemover } from "./keycloak-admin.ts";
import { KeycloakStaffDirectory, NotConfiguredStaffDirectory, type StaffDirectory } from "./staff-directory.ts";
import { createLlmProvider } from "./llm-providers.ts";
import { ClamAvScanner, NoScanner, type MalwareScanner } from "./malware.ts";
import { ExpoPushSender, LogPushSender, type PushSender } from "./push.ts";

/**
 * Ports for external services. Each has a "not configured" implementation that fails clearly (HTTP 503)
 * instead of faking results. Add a real adapter next to it and select it in `createIntegrations`.
 * Keys come only from environment variables — never from code or the repository.
 */

/* ---------------- LLM (SSOT 24–28) ---------------- */

/** A file sent with a message (document review, photo understanding). Every supported provider reads PDFs and images. */
export type LlmAttachment = { mediaType: "application/pdf" | "image/jpeg" | "image/png"; base64: string; name: string };

export type LlmMessage = { role: "system" | "user" | "assistant"; content: string; attachments?: LlmAttachment[] };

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
/** One part of a resumable upload already in storage. `etag` is what storage needs to join the parts. */
export type StoredPart = { partNumber: number; sizeBytes: number; etag: string };

/** Pre-signed upload model: clients upload straight to storage, the API never proxies large files in. */
export interface ObjectStorage {
  readonly provider: string;
  createUploadSlot(objectKey: string, contentType: string, sizeBytes: number): Promise<UploadSlot>;
  /** Size and SHA-256 of a stored object, or null if it is not there. */
  stat(objectKey: string): Promise<StoredObject | null>;
  read(objectKey: string): Promise<Readable | null>;
  /** Writes a file the API holds itself: one it checked, or a cleaned copy of one. */
  put(objectKey: string, contentType: string, bytes: Uint8Array): Promise<void>;
  /** Removes an object; no error if it is already gone (erasure requests, SSOT 59). */
  delete(objectKey: string): Promise<void>;
  /**
   * Resumable uploads in parts (SSOT 141.5): start, a signed link per part (asked for again whenever one expires),
   * the parts already there (to resume), then join them into the object, or abandon them.
   */
  startMultipart(objectKey: string, contentType: string): Promise<{ uploadId: string }>;
  createPartSlot(objectKey: string, uploadId: string, partNumber: number, sizeBytes: number): Promise<UploadSlot>;
  listParts(objectKey: string, uploadId: string): Promise<StoredPart[]>;
  completeMultipart(objectKey: string, uploadId: string, parts: StoredPart[]): Promise<void>;
  abortMultipart(objectKey: string, uploadId: string): Promise<void>;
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
  async put(): Promise<void> {
    throw notConfigured("Object storage");
  }
  async delete(): Promise<void> {
    throw notConfigured("Object storage");
  }
  async startMultipart(): Promise<{ uploadId: string }> {
    throw notConfigured("Object storage");
  }
  async createPartSlot(): Promise<UploadSlot> {
    throw notConfigured("Object storage");
  }
  async listParts(): Promise<StoredPart[]> {
    throw notConfigured("Object storage");
  }
  async completeMultipart(): Promise<void> {
    throw notConfigured("Object storage");
  }
  async abortMultipart(): Promise<void> {
    throw notConfigured("Object storage");
  }
}

/* ---------------- Payments ---------------- */

export type PaymentLink = { id: string; url: string; expiresAt: string | null };
export type PaymentWebhookEvent = { kind: "PAID"; linkId: string; jobId: string; amountInr: number; paymentId: string; method: string | null };

/** Online payment (PAYMENT_PROVIDER). Manual recording by operations always remains available. */
export interface PaymentGateway {
  readonly provider: string;
  createPaymentLink(input: { jobId: string; amountInr: number; description: string; customer: { name: string; email: string | null }; callbackUrl: string }): Promise<PaymentLink>;
  /** Stops a link from being paid (booking cancelled, or paid another way). Throws when the provider refuses or does not answer. */
  cancelPaymentLink(linkId: string): Promise<void>;
  /** Checks the provider's signature on the raw webhook body. */
  verifyWebhook(rawBody: Buffer, signature: string | undefined): boolean;
  parseWebhook(body: unknown): PaymentWebhookEvent | null;
}

export class NotConfiguredPayments implements PaymentGateway {
  readonly provider = "none";
  async createPaymentLink(): Promise<PaymentLink> {
    throw notConfigured("Payment gateway");
  }
  async cancelPaymentLink(): Promise<void> {}
  verifyWebhook(): boolean {
    return false;
  }
  parseWebhook(): PaymentWebhookEvent | null {
    return null;
  }
}

/* ---------------- Notifications (email / SMS / WhatsApp) ---------------- */

export type Notification = {
  channel: "email" | "whatsapp";
  to: string;
  template: string;
  subject: string;
  text: string;
  whatsappTemplate: string;
  whatsappParams: string[];
  jobId: string;
};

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
  /** Virus check for uploads; optional so hand-built tests need not name one. */
  scanner?: MalwareScanner;
  payments: PaymentGateway;
  notifier: Notifier;
  /** E-mail alone, for messages that must arrive: it throws when one could not be sent. Null: no provider. */
  email?: Notifier | null;
  /** Staff accounts (Admin · Staff); optional so tests that do not use it need not build one. */
  staff?: StaffDirectory;
  /** Removes sign-ins after a deletion; missing for a realm without its admin client (staff then do it by hand). */
  signIns?: { customer?: SignInRemover; vendor?: SignInRemover };
  /** Push to the mobile apps; optional for the same reason. */
  push?: PushSender;
  /** One per connected service, by the name the Integrations page uses. */
  breakers?: Partial<Record<Service, CircuitBreaker>>;
};

export type Service = "File storage" | "AI model" | "Online payment" | "Email" | "WhatsApp" | "Phone notifications" | "Staff accounts" | "Customer and vendor sign-ins" | "Virus check";

export function createIntegrations(config: Config): Integrations {
  if (config.objectStorage.provider === "local" && !config.objectStorage.signingKey && process.env.NODE_ENV !== "test") {
    console.warn(JSON.stringify({ level: "warn", msg: "OBJECT_STORAGE_SIGNING_KEY not set: upload links stop working after a restart" }));
  }
  const m = config.malware ?? { provider: null, host: "", port: 0 };
  if (!m.provider && config.objectStorage.provider !== "none" && process.env.NODE_ENV !== "test") console.warn(JSON.stringify({ level: "warn", msg: "MALWARE_SCANNER not set: uploaded documents are not checked for viruses, and photos in the Design Studio are refused" }));
  const breakers: Partial<Record<Service, CircuitBreaker>> = {};
  const breaker = (service: Service) => (breakers[service] ??= new CircuitBreaker(service));
  const http = (service: Service) => guardedFetch(breaker(service));
  return {
    breakers,
    scanner: createScanner(m, breaker("Virus check")),
    llm:
      config.llm.provider && config.llm.model
        ? createLlmProvider(config.llm.provider, { model: config.llm.model, apiKey: config.llm.apiKey, baseUrl: config.llm.baseUrl, fetch: http("AI model") })
        : new NotConfiguredLlm(),
    storage: createStorage(config, http),
    payments: createPayments(config, http),
    notifier: createNotifier(config, http),
    email: createEmail(config, http),
    staff: createStaffDirectory(config, http),
    signIns: createSignInRemovers(config, http),
    push: createPush(config, http),
  };
}

export const createPush = (config: Pick<Config, "push">, http: Http): PushSender =>
  config.push?.provider === "expo" ? new ExpoPushSender({ accessToken: config.push.accessToken, fetch: http("Phone notifications") }) : new LogPushSender();

export type Http = (service: Service) => typeof fetch;

/** This and the next are also used by account-service. */
export function createSignInRemovers(config: Pick<Config, "signInAdmin">, http: Http): NonNullable<Integrations["signIns"]> {
  const of = (a: SignInAdmin | undefined, secretName: string) =>
    a?.baseUrl && a.clientSecret ? keycloakRemover(new KeycloakAdmin({ baseUrl: a.baseUrl, realm: a.realm, clientId: a.clientId, clientSecret: a.clientSecret }, secretName, http("Customer and vendor sign-ins"))) : undefined;
  return { customer: of(config.signInAdmin?.customer, "CUSTOMER_ADMIN_CLIENT_SECRET"), vendor: of(config.signInAdmin?.vendor, "PARTNER_ADMIN_CLIENT_SECRET") };
}

export function createStaffDirectory(config: Pick<Config, "staffAdmin">, http: Http): StaffDirectory {
  const s = config.staffAdmin;
  return s?.baseUrl && s.clientSecret ? new KeycloakStaffDirectory({ baseUrl: s.baseUrl, realm: s.realm, clientId: s.clientId, clientSecret: s.clientSecret }, http("Staff accounts")) : new NotConfiguredStaffDirectory();
}

export const createScanner = (m: NonNullable<Config["malware"]>, breaker: CircuitBreaker): MalwareScanner => (m.provider === "clamav" ? new ClamAvScanner({ host: m.host, port: m.port }, breaker) : new NoScanner(m.provider ?? "not-configured"));

/** Also used by design-service. */
export function createStorage(config: Pick<Config, "objectStorage">, http: Http): ObjectStorage {
  const o = config.objectStorage;
  if (o.provider === "local") return new LocalDiskStorage({ root: o.localDir, publicBaseUrl: o.publicBaseUrl, signingKey: o.signingKey });
  if (o.provider === "s3" && o.bucket && o.region && o.accessKeyId && o.secretAccessKey) {
    return new S3Storage({ bucket: o.bucket, region: o.region, accessKeyId: o.accessKeyId, secretAccessKey: o.secretAccessKey, endpoint: o.endpoint, forcePathStyle: o.forcePathStyle, fetch: http("File storage") });
  }
  return new NotConfiguredStorage();
}

function createPayments(config: Config, http: Http): PaymentGateway {
  const p = config.paymentGateway;
  if (p.provider === "razorpay" && p.keyId && p.keySecret && p.webhookSecret) {
    return new RazorpayGateway({ keyId: p.keyId, keySecret: p.keySecret, webhookSecret: p.webhookSecret, fetch: http("Online payment") });
  }
  return new NotConfiguredPayments();
}

export function createEmail(config: { notifications: Pick<Config["notifications"], "email"> }, http: Http): Notifier | null {
  const { provider, apiKey, from } = config.notifications.email;
  return provider && apiKey && from ? new EmailNotifier(provider, { apiKey, from, fetch: http("Email") }) : null;
}

export function createNotifier(config: Pick<Config, "notifications">, http: Http): Notifier {
  const n = config.notifications;
  const targets: Notifier[] = [];
  const email = createEmail(config, http);
  if (email) targets.push(email);
  if (n.whatsapp.provider === "whatsapp-cloud" && n.whatsapp.token && n.whatsapp.phoneNumberId) {
    targets.push(new WhatsAppCloudNotifier({ token: n.whatsapp.token, phoneNumberId: n.whatsapp.phoneNumberId, apiVersion: n.whatsapp.apiVersion ?? undefined, language: n.whatsapp.language ?? undefined, fetch: http("WhatsApp") }));
  }
  return targets.length ? new MultiNotifier(targets) : new LogNotifier();
}
