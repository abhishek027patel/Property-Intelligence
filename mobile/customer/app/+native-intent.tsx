import { appPathFor } from "@/lib/links-core";

/**
 * Links opened from outside the app (the website, a notification, another app): website paths are mapped to the
 * same screen in the app. Anything else opens My properties.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const url = new URL(path, "https://app.invalid");
    return appPathFor(url.pathname) ?? "/";
  } catch {
    return "/";
  }
}
