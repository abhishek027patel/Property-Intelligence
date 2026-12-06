import { ProblemError } from "../http/problem.ts";
import type { Notification, Notifier } from "./integrations.ts";

/**
 * Notification providers (NOTIFY_EMAIL_PROVIDER, NOTIFY_WHATSAPP_PROVIDER). Plain HTTPS, no SDKs. Keys come only
 * from environment variables; errors and logs never include keys or message contents (they hold personal data).
 */

type Fetch = typeof fetch;

async function send(f: Fetch, provider: string, url: string, headers: Record<string, string>, body: unknown): Promise<void> {
  let res: Response;
  try {
    res = await f(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ProblemError(504, "notification-unreachable", `${provider} did not respond`);
  }
  if (!res.ok) throw new ProblemError(502, "notification-failed", `${provider} rejected the message (${res.status})`);
}

export type EmailProvider = "resend" | "sendgrid" | "postmark";

export class EmailNotifier implements Notifier {
  readonly provider: EmailProvider;
  private readonly o: { apiKey: string; from: string; fetch: Fetch };
  constructor(provider: EmailProvider, options: { apiKey: string; from: string; fetch?: Fetch }) {
    this.provider = provider;
    this.o = { ...options, fetch: options.fetch ?? fetch };
  }
  async send(n: Notification): Promise<void> {
    if (n.channel !== "email") return;
    const { apiKey, from } = this.o;
    switch (this.provider) {
      case "resend":
        return send(this.o.fetch, "Resend", "https://api.resend.com/emails", { authorization: `Bearer ${apiKey}` }, { from, to: [n.to], subject: n.subject, text: n.text });
      case "sendgrid":
        return send(this.o.fetch, "SendGrid", "https://api.sendgrid.com/v3/mail/send", { authorization: `Bearer ${apiKey}` }, {
          personalizations: [{ to: [{ email: n.to }] }], from: { email: from }, subject: n.subject, content: [{ type: "text/plain", value: n.text }],
        });
      case "postmark":
        return send(this.o.fetch, "Postmark", "https://api.postmarkapp.com/email", { "x-postmark-server-token": apiKey, accept: "application/json" }, { From: from, To: n.to, Subject: n.subject, TextBody: n.text, MessageStream: "outbound" });
    }
  }
}

/** Meta WhatsApp Cloud API, approved templates only (business-initiated messages). */
export class WhatsAppCloudNotifier implements Notifier {
  readonly provider = "whatsapp-cloud";
  private readonly o: { token: string; phoneNumberId: string; apiVersion: string; language: string; fetch: Fetch };
  constructor(options: { token: string; phoneNumberId: string; apiVersion?: string; language?: string; fetch?: Fetch }) {
    this.o = { ...options, apiVersion: options.apiVersion ?? "v21.0", language: options.language ?? "en", fetch: options.fetch ?? fetch };
  }
  async send(n: Notification): Promise<void> {
    if (n.channel !== "whatsapp") return;
    await send(this.o.fetch, "WhatsApp", `https://graph.facebook.com/${this.o.apiVersion}/${encodeURIComponent(this.o.phoneNumberId)}/messages`, { authorization: `Bearer ${this.o.token}` }, {
      messaging_product: "whatsapp",
      to: n.to.replace(/[^\d]/g, ""),
      type: "template",
      template: { name: n.whatsappTemplate, language: { code: this.o.language }, components: [{ type: "body", parameters: n.whatsappParams.map((text) => ({ type: "text", text })) }] },
    });
  }
}

/** Sends each message to every configured channel provider; one failing channel does not stop the others. */
export class MultiNotifier implements Notifier {
  readonly sent: Notification[] = [];
  private readonly targets: Notifier[];
  constructor(targets: Notifier[]) {
    this.targets = targets;
  }
  async send(n: Notification): Promise<void> {
    const results = await Promise.allSettled(this.targets.map((t) => t.send(n)));
    const failed = results.filter((r) => r.status === "rejected");
    if (failed.length === 0) this.sent.push(n);
    else if (process.env.NODE_ENV !== "test") {
      console.error(JSON.stringify({ level: "error", msg: "notification failed", channel: n.channel, template: n.template, error: String((failed[0] as PromiseRejectedResult).reason) }));
    }
  }
}
