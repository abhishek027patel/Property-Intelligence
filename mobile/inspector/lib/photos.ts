import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import type { CapturedPhoto } from "@pi/domain/inspection";

/**
 * Photos (SSOT 141.3): taken with the phone's camera for one checklist item, stamped with the capture time, kept at
 * full size in the app's own storage until uploaded and checked, with a small preview for the screens.
 */
const folder = () => {
  const dir = new Directory(Paths.document, "photos");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

export const fullSize = (photoId: string) => new File(folder(), `${photoId}.jpg`);

export type TakeResult = { ok: true; photo: CapturedPhoto } | { ok: false; reason: "denied" | "cancelled" | "failed"; message: string };

export async function takePhoto(itemId: string): Promise<TakeResult> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return { ok: false, reason: "denied", message: "Allow camera access in the phone's settings to take inspection photos." };
  const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.85, exif: false });
  const asset = shot.canceled ? null : shot.assets[0];
  if (!asset) return { ok: false, reason: "cancelled", message: "" };
  const capturedAt = new Date().toISOString();
  try {
    const id = randomUUID();
    // Re-encode as JPEG (the evidence store accepts it everywhere) and keep a 320 px preview.
    const full = await (await ImageManipulator.manipulate(asset.uri).renderAsync()).saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
    new File(full.uri).move(fullSize(id));
    const context = ImageManipulator.manipulate(fullSize(id).uri);
    context.resize({ width: 320 });
    const preview = await (await context.renderAsync()).saveAsync({ compress: 0.6, format: SaveFormat.JPEG });
    const thumb = new File(folder(), `${id}.thumb.jpg`);
    new File(preview.uri).move(thumb);
    return { ok: true, photo: { id, name: `${itemId}-${capturedAt.slice(0, 19).replace(/[:T]/g, "-")}.jpg`, thumbnail: thumb.uri, capturedAt, evidenceId: null } };
  } catch {
    return { ok: false, reason: "failed", message: "The photo could not be saved. Check the phone's free space and try again." };
  }
}

/** After a checked upload the full-size copy is no longer needed on the phone; the preview stays. */
export function discardFullSize(photoId: string) {
  const f = fullSize(photoId);
  if (f.exists) f.delete();
}

export function discardPhoto(photo: CapturedPhoto) {
  discardFullSize(photo.id);
  const t = new File(folder(), `${photo.id}.thumb.jpg`);
  if (t.exists) t.delete();
}

/** Free space on the phone, or null if the system does not say. */
export const freeSpace = (): number | null => {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return null;
  }
};
