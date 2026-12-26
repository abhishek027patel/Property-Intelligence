import { randomUUID } from "node:crypto";
import type { DeviceStore } from "./device-store.ts";
import { isStaff } from "./domain/access.ts";
import { appUpdate, compareVersions, deviceProblems, deviceView, isVersion, MOBILE_APPS, MOBILE_PLATFORMS, type AppVersionPolicy, type Device, type DeviceInput, type MobileApp, type MobilePlatform } from "./domain/mobile.ts";
import { auditHeader, changed, invalid, notFound, Problem, type Actor, type FieldError, type Router } from "./http.ts";

/** Minimum and latest version per app, and where to update it. The same settings as the monolith's (config.ts). */
export type MobileConfig = Record<MobileApp, AppVersionPolicy & { androidUrl: string | null; iosUrl: string | null }>;

export function mobileConfig(env: Record<string, string | undefined>): MobileConfig {
  const one = (app: "INSPECTOR" | "CUSTOMER") => {
    const get = (name: string) => env[`MOBILE_${app}_${name}`]?.trim() || null;
    const minimumVersion = get("MIN_VERSION") ?? "0.0.0", latestVersion = get("LATEST_VERSION") ?? minimumVersion;
    for (const v of [minimumVersion, latestVersion]) if (!isVersion(v)) throw new Error(`MOBILE_${app}_MIN_VERSION and MOBILE_${app}_LATEST_VERSION must look like 1.4.2`);
    if (compareVersions(latestVersion, minimumVersion) < 0) throw new Error(`MOBILE_${app}_LATEST_VERSION is below MOBILE_${app}_MIN_VERSION`);
    return { minimumVersion, latestVersion, androidUrl: get("ANDROID_URL"), iosUrl: get("IOS_URL") };
  };
  return { inspector: one("INSPECTOR"), customer: one("CUSTOMER") };
}

const audienceOf = (actor: Actor): "staff" | "customer" | "partner" =>
  actor.roles.includes("customer") ? "customer" : actor.roles.includes("vendor") ? "partner" : isStaff(actor.roles) ? "staff" : "customer";

const isApp = (v: unknown): v is MobileApp => (MOBILE_APPS as readonly unknown[]).includes(v);
const isPlatform = (v: unknown): v is MobilePlatform => (MOBILE_PLATFORMS as readonly unknown[]).includes(v);

/** The check-in as the app sends it (checkInSchema in the monolith). */
function checkIn(b: Record<string, unknown>): DeviceInput {
  const errors: FieldError[] = [];
  const need = (field: string, good: boolean) => { if (!good) errors.push({ field, code: "invalid", message: "Missing or not valid" }); };
  const words = (v: unknown, least: number, most: number) => typeof v === "string" && v.length >= least && v.length <= most;
  need("installationId", words(b.installationId, 1, 64));
  need("app", isApp(b.app));
  need("platform", isPlatform(b.platform));
  need("appVersion", words(b.appVersion, 1, 20));
  need("name", words(b.name, 0, 60));
  need("pushToken", b.pushToken === null || words(b.pushToken, 0, 400));
  if (errors.length) throw invalid(errors);
  const { installationId, app, platform, appVersion, name, pushToken } = b as DeviceInput;
  return { installationId, app, platform, appVersion, name, pushToken };
}

export function mobileRoutes(router: Router, devices: DeviceStore, config: MobileConfig, now: () => string = () => new Date().toISOString()): void {
  /** Before sign-in: is this app version still supported? The app asks on every start (SSOT 141.5). No personal data. */
  router.route("GET", "/v1/app-config", "public", ({ query }) => {
    const app = query.get("app"), platform = query.get("platform"), version = query.get("version");
    const errors = [["app", isApp(app)], ["platform", isPlatform(platform)], ["version", version === null || isVersion(version)]].filter(([, good]) => !good).map(([field]) => ({ field: String(field), code: "invalid", message: "Missing or not valid" }));
    if (errors.length || !isApp(app) || !isPlatform(platform)) throw invalid(errors);
    const policy = config[app];
    return {
      status: 200, headers: { "cache-control": "public, max-age=300" },
      body: { app, platform, minimumVersion: policy.minimumVersion, latestVersion: policy.latestVersion, update: version ? appUpdate(version, policy) : null, updateUrl: platform === "android" ? policy.androidUrl : policy.iosUrl },
    };
  });

  /** Every app start: registers the installation, or updates its version and notification token. */
  router.route("POST", "/v1/me/devices", "signed-in", async ({ actor, body }) => {
    const input = checkIn(body);
    const problems = deviceProblems(input, audienceOf(actor));
    if (problems.length) throw new Problem(422, "invalid-device", "Device not accepted", problems.join(" "));
    const at = now();
    // Two check-ins of one phone at the same moment: the second finds what the first saved.
    for (let n = 0; n < 3; n++) {
      const existing = await devices.find(actor.id, input.installationId, input.app);
      // Removed from the device list: the app must sign out and forget its tokens.
      if (existing?.data.status === "REMOVED") throw new Problem(410, "device-removed", "This device was removed from your account", "Sign in again to use it.");
      const next: Device = existing
        ? { ...existing.data, platform: input.platform, appVersion: input.appVersion, name: input.name.trim(), pushToken: input.pushToken, lastSeenAt: at }
        : { id: `DEV-${randomUUID()}`, userId: actor.id, ...input, name: input.name.trim(), status: "ACTIVE", createdAt: at, lastSeenAt: at, removedAt: null, removedBy: null };
      // A notification address belongs to a phone, not to a person: whoever signed in on it before gets no more messages here.
      if (next.pushToken) for (const other of await devices.withToken(next.pushToken)) if (other.data.id !== next.id && !(await devices.save({ ...other.data, pushToken: null }, other.version))) throw changed();
      if (await devices.save(next, existing?.version ?? 0)) return { status: existing ? 200 : 201, body: deviceView(next) };
    }
    throw changed();
  });

  router.route("GET", "/v1/me/devices", "signed-in", async ({ actor }) => ({
    status: 200, body: (await devices.ofUser(actor.id)).map((d) => d.data).sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)).map(deviceView),
  }));

  /** No more notifications to it, and the app there signs out at its next check-in. */
  router.route("DELETE", "/v1/me/devices/{deviceId}", "signed-in", async ({ actor, params }) => {
    const id = params.deviceId ?? "", stored = await devices.get(id);
    if (!stored || stored.data.userId !== actor.id) throw notFound(`Device ${id}`);
    if (stored.data.status !== "ACTIVE") return { status: 204 };
    if (!(await devices.save({ ...stored.data, status: "REMOVED", pushToken: null, removedAt: now(), removedBy: actor.id }, stored.version))) throw changed();
    return { status: 204, headers: auditHeader({ action: "Device removed", entityType: "device", entityId: id, before: { status: "ACTIVE" }, after: { status: "REMOVED", app: stored.data.app, platform: stored.data.platform } }) };
  });

  /* This service's part of a customer's data export and account deletion, asked for by document-service. */
  router.route("GET", "/internal/privacy/customers/{customerId}", "internal", async ({ params }) => ({ status: 200, body: { devices: (await devices.ofUser(params.customerId ?? "")).map((d) => deviceView(d.data)) } }));

  router.route("POST", "/internal/privacy/customers/{customerId}/erase", "internal", async ({ params, body }) => {
    if (typeof body.requestId !== "string" || !/^DEL-[A-Z0-9]{8}$/.test(body.requestId)) throw invalid([{ field: "requestId", code: "invalid", message: "Invalid request id" }]);
    const mine = await devices.ofUser(params.customerId ?? "");
    for (const { data: d, version } of mine) {
      const gone: Device = { ...d, userId: `deleted:${body.requestId}`, installationId: d.id, name: "Deleted device", pushToken: null, status: "REMOVED", removedAt: d.removedAt ?? now(), removedBy: d.removedBy && d.removedBy !== d.userId ? d.removedBy : "privacy" };
      if (!(await devices.save(gone, version))) throw changed(); // document-service asks again; what is done stays done
    }
    return { status: 200, body: { devicesErased: mine.length } };
  });
}
