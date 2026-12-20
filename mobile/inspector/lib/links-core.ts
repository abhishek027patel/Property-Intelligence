/** Deep links (SSOT 141.3): a job link opens that job; anything else opens the job list. Pure, so it is tested. */
export function appPathFor(path: string): string {
  const clean = path.split(/[?#]/)[0]?.replace(/\/+$/, "") || "/";
  // The staff site's inspector pages (/inspector/jobs/ID) and the app's own (pi-inspector://jobs/ID).
  const m = /^(?:\/inspector)?\/jobs\/([A-Za-z0-9-]{3,64})(?:\/(inspect|rooms))?$/.exec(clean);
  if (m) return m[2] ? `/jobs/${m[1]}/${m[2]}` : `/jobs/${m[1]}`;
  return clean === "/settings" ? "/settings" : "/";
}
