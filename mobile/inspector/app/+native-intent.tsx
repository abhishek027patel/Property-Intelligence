import { appPathFor } from "@/lib/links-core";

/** Links opened from outside the app: a job link opens that job, anything else the job list. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return appPathFor(new URL(path, "https://app.invalid").pathname);
  } catch {
    return "/";
  }
}
