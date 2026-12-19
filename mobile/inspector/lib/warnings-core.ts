/** Field warnings (SSOT 141.3): a long inspection needs battery, and full-size photos need space. */
export const LOW_BATTERY = 0.2;
export const LOW_SPACE_BYTES = 500 * 1024 * 1024;

export function fieldWarnings(battery: { level: number | null; lowPower: boolean }, freeBytes: number | null): string[] {
  const out: string[] = [];
  if (battery.level !== null && battery.level >= 0 && battery.level < LOW_BATTERY) {
    out.push(`Battery at ${Math.round(battery.level * 100)}%. Your work is saved on the phone; charge before a long inspection.`);
  } else if (battery.lowPower) {
    out.push("Battery saver is on: photos may upload only when the app is open.");
  }
  if (freeBytes !== null && freeBytes < LOW_SPACE_BYTES) {
    out.push(`Only ${Math.max(0, Math.round(freeBytes / (1024 * 1024)))} MB free. Photos wait on the phone until uploaded; free some space or connect to upload.`);
  }
  return out;
}
