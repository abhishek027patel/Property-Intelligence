/**
 * Android app links (SSOT 141.4): proves the customer app may open this site's property links. Read at request
 * time; 404 until ANDROID_CERT_SHA256 (the signing certificate's SHA-256, comma-separated for several) is set.
 */
export const dynamic = "force-dynamic";

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function GET() {
  const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? "").split(",").map((f) => f.trim().toUpperCase()).filter((f) => FINGERPRINT.test(f));
  if (!fingerprints.length) return new Response("Not configured", { status: 404 });
  const body = [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: process.env.ANDROID_APP_PACKAGE?.trim() || "com.propertyintelligence.app", sha256_cert_fingerprints: fingerprints } }];
  return Response.json(body, { headers: { "cache-control": "public, max-age=3600" } });
}
