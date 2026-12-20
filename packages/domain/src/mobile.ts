/**
 * Mobile apps (SSOT 141.5): app version checks, the device list, and resumable uploads in parts.
 * Pure rules shared by the API and the apps.
 */

export const MOBILE_APPS = ["inspector", "customer"] as const;
export type MobileApp = (typeof MOBILE_APPS)[number];
export const MOBILE_PLATFORMS = ["android", "ios"] as const;
export type MobilePlatform = (typeof MOBILE_PLATFORMS)[number];

/** Which audience may use which app: inspectors are staff, the customer app is for customers. */
export const APP_AUDIENCE: Record<MobileApp, "staff" | "customer"> = { inspector: "staff", customer: "customer" };

const VERSION = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;

export const isVersion = (v: string) => VERSION.test(v);

/** Compares two "major.minor.patch" versions: negative, zero or positive. Throws on anything else. */
export function compareVersions(a: string, b: string): number {
  const pa = VERSION.exec(a);
  const pb = VERSION.exec(b);
  if (!pa || !pb) throw new Error(`Not a version: ${pa ? b : a}`);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  return 0;
}

export type AppVersionPolicy = { minimumVersion: string; latestVersion: string };

export type AppUpdate = "NONE" | "AVAILABLE" | "REQUIRED";

/** REQUIRED below the minimum (the app must update before it can be used), AVAILABLE below the latest. */
export function appUpdate(current: string, policy: AppVersionPolicy): AppUpdate {
  if (compareVersions(current, policy.minimumVersion) < 0) return "REQUIRED";
  if (compareVersions(current, policy.latestVersion) < 0) return "AVAILABLE";
  return "NONE";
}

/** A phone or tablet a person signed in on. Removing it stops its notifications and signs that app out. */
export type Device = {
  id: string;
  userId: string;
  /** Chosen by the app on first launch and kept for the installation. */
  installationId: string;
  app: MobileApp;
  platform: MobilePlatform;
  appVersion: string;
  /** What the person sees in their device list, e.g. "Pixel 8". */
  name: string;
  /** Expo, FCM or APNs token; null until the person allows notifications. Never shown back in full. */
  pushToken: string | null;
  status: "ACTIVE" | "REMOVED";
  createdAt: string;
  lastSeenAt: string;
  removedAt: string | null;
  removedBy: string | null;
};

export type DeviceInput = { installationId: string; app: MobileApp; platform: MobilePlatform; appVersion: string; name: string; pushToken: string | null };

/** What is wrong with a device check-in, or an empty list. */
export function deviceProblems(input: DeviceInput, audience: "staff" | "customer" | "partner"): string[] {
  const problems: string[] = [];
  if (!/^[A-Za-z0-9-]{8,64}$/.test(input.installationId)) problems.push("The installation id must be 8–64 letters, digits or dashes.");
  if (!isVersion(input.appVersion)) problems.push("The app version must look like 1.4.2.");
  if (input.name.trim().length === 0 || input.name.length > 60) problems.push("The device name must be 1–60 characters.");
  if (input.pushToken !== null && (input.pushToken.length < 10 || input.pushToken.length > 400)) problems.push("The notification token is not valid.");
  if (APP_AUDIENCE[input.app] !== audience) problems.push(`The ${input.app} app is not for this account.`);
  return problems;
}

/** The device as its owner sees it: the notification token reduced to whether there is one. */
export const deviceView = (d: Device) => {
  const { pushToken, userId: _userId, ...rest } = d;
  return { ...rest, notifications: pushToken !== null };
};

/**
 * Resumable uploads: the file goes up in parts, so a weak connection loses one part, not the whole file.
 * 5 MiB is the smallest part S3-compatible storage accepts (except the last one).
 */
export const UPLOAD_PART_BYTES = 5 * 1024 * 1024;
/** Photos and short videos from the inspector app. Single-request uploads stay at 25 MB. */
export const RESUMABLE_MAX_BYTES = 200 * 1024 * 1024;

export const partCount = (sizeBytes: number) => Math.max(1, Math.ceil(sizeBytes / UPLOAD_PART_BYTES));

/** Size of one part (1-based), or null when the part number is outside the file. */
export function partSize(sizeBytes: number, partNumber: number): number | null {
  const count = partCount(sizeBytes);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > count) return null;
  return partNumber < count ? UPLOAD_PART_BYTES : sizeBytes - UPLOAD_PART_BYTES * (count - 1);
}

/** Part numbers still missing, given the parts storage already has. */
export function missingParts(sizeBytes: number, uploaded: { partNumber: number; sizeBytes: number }[]): number[] {
  const have = new Map(uploaded.map((p) => [p.partNumber, p.sizeBytes]));
  const missing: number[] = [];
  for (let n = 1; n <= partCount(sizeBytes); n++) if (have.get(n) !== partSize(sizeBytes, n)) missing.push(n);
  return missing;
}


/** Thumbnails made on the phone (SSOT 141.5): small JPEGs, so evidence lists load quickly on mobile data. */
export const THUMBNAIL_MAX_BYTES = 256 * 1024;

/** JPEG files start with FF D8 FF. */
export const isJpeg = (firstBytes: Uint8Array) => firstBytes.length >= 3 && firstBytes[0] === 0xff && firstBytes[1] === 0xd8 && firstBytes[2] === 0xff;

/** Inspection videos (SSOT 141.3): short clips, sent in resumable parts like photos. */
export const VIDEO_MAX_SECONDS = 60;
/** Clips are read into memory to check them before upload, so they are kept small. */
export const VIDEO_MAX_BYTES = 80 * 1024 * 1024;
export const VIDEO_CONTENT_TYPES = ["video/mp4", "video/quicktime"] as const;
export const isVideoType = (contentType: string) => (VIDEO_CONTENT_TYPES as readonly string[]).includes(contentType);
