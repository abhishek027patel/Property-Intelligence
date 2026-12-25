import { CircuitOpenError } from "./circuit-breaker.ts";
import { notSent, refusedForNow } from "./notifiers.ts";

/**
 * Push notifications to the mobile apps (SSOT 141.5 #2), behind a port like every other integration.
 * PUSH_PROVIDER=expo sends through Expo's push service, which delivers to FCM (Android) and APNs (iOS) using the
 * credentials set up in the Expo project. Without a provider, messages are only logged (never faked).
 */
export type PushMessage = { to: string; title: string; body: string; data: Record<string, string> };
/** Per message: delivered to the push service, and whether the token is dead (app removed: stop using it). */
export type PushResult = { to: string; ok: boolean; unregistered: boolean };

export interface PushSender {
  send(messages: PushMessage[]): Promise<PushResult[]>;
}

export class LogPushSender implements PushSender {
  readonly sent: PushMessage[] = [];
  async send(messages: PushMessage[]): Promise<PushResult[]> {
    this.sent.push(...messages);
    if (messages.length && process.env.NODE_ENV !== "test") {
      console.log(JSON.stringify({ level: "info", msg: "push not sent (no provider configured)", count: messages.length }));
    }
    return messages.map((m) => ({ to: m.to, ok: true, unregistered: false }));
  }
}

const EXPO_URL = "https://exp.host/--/api/v2/push/send";
/** Expo accepts up to 100 messages per request. */
const BATCH = 100;

type Ticket = { status: "ok" | "error"; details?: { error?: string } };

export class ExpoPushSender implements PushSender {
  private readonly o: { accessToken: string | null; fetch: typeof fetch; url: string };
  constructor(o: { accessToken: string | null; fetch?: typeof fetch; url?: string }) {
    this.o = { accessToken: o.accessToken, fetch: o.fetch ?? fetch, url: o.url ?? EXPO_URL };
  }

  async send(messages: PushMessage[]): Promise<PushResult[]> {
    const results: PushResult[] = [];
    for (let i = 0; i < messages.length; i += BATCH) {
      const batch = messages.slice(i, i + BATCH);
      const res = await this.o.fetch(this.o.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(this.o.accessToken ? { authorization: `Bearer ${this.o.accessToken}` } : {}),
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify(batch.map((m) => ({ to: m.to, title: m.title, body: m.body, data: m.data, sound: "default", priority: "high", channelId: "jobs" }))),
      }).catch((error: unknown) => { throw error instanceof CircuitOpenError && i === 0 ? notSent("Expo push") : error; });
      if (i === 0 && refusedForNow(res.status)) throw notSent("Expo push"); // later batches: the first went out already
      if (!res.ok) throw new Error(`Expo push returned ${res.status}`);
      const tickets = ((await res.json()) as { data?: Ticket[] }).data ?? [];
      batch.forEach((m, n) => {
        const t = tickets[n];
        results.push({ to: m.to, ok: t?.status === "ok", unregistered: t?.details?.error === "DeviceNotRegistered" });
      });
    }
    return results;
  }
}
