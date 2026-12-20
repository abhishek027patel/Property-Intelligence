import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { randomUUID } from "expo-crypto";
import type { CapturedPhoto } from "@pi/domain/inspection";
import { VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS } from "@pi/domain/mobile";

/**
 * Photos and short videos (SSOT 141.3): taken with the phone's camera for one checklist item, stamped with the
 * capture time, kept at full size in the app's own storage until uploaded and checked. Photos keep a small preview,
 * which is also uploaded as the evidence thumbnail.
 */
const folder = () => {
  const dir = new Directory(Paths.document, "photos");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

const extension = (p: Pick<CapturedPhoto, "media">) => (p.media ? (p.media.contentType === "video/quicktime" ? ".mov" : ".mp4") : ".jpg");

/** The full-size file of a photo or video on this phone. */
export const mediaFile = (p: Pick<CapturedPhoto, "id" | "media">) => new File(folder(), `${p.id}${extension(p)}`);
export const thumbnailFile = (photoId: string) => new File(folder(), `${photoId}.thumb.jpg`);

export type TakeResult = { ok: true; photo: CapturedPhoto } | { ok: false; reason: "denied" | "cancelled" | "failed" | "too-large"; message: string };

const stamp = (iso: string) => iso.slice(0, 19).replace(/[:T]/g, "-");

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
    new File(full.uri).move(mediaFile({ id }));
    const context = ImageManipulator.manipulate(mediaFile({ id }).uri);
    context.resize({ width: 320 });
    const preview = await (await context.renderAsync()).saveAsync({ compress: 0.6, format: SaveFormat.JPEG });
    const thumb = thumbnailFile(id);
    new File(preview.uri).move(thumb);
    return { ok: true, photo: { id, name: `${itemId}-${stamp(capturedAt)}.jpg`, thumbnail: thumb.uri, capturedAt, evidenceId: null } };
  } catch {
    return { ok: false, reason: "failed", message: "The photo could not be saved. Check the phone's free space and try again." };
  }
}

/**
 * A short clip (up to VIDEO_MAX_SECONDS) for something a photo cannot show: a dripping pipe, a sagging ceiling
 * fan, water flow. Records sound, so the app asks inspectors not to film people or conversations.
 */
export async function recordVideo(itemId: string): Promise<TakeResult> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return { ok: false, reason: "denied", message: "Allow camera access in the phone's settings to record inspection videos." };
  const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ["videos"], videoMaxDuration: VIDEO_MAX_SECONDS, videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium });
  const asset = shot.canceled ? null : shot.assets[0];
  if (!asset) return { ok: false, reason: "cancelled", message: "" };
  const capturedAt = new Date().toISOString();
  try {
    const source = new File(asset.uri);
    const sizeBytes = asset.fileSize ?? source.size ?? 0;
    if (sizeBytes > VIDEO_MAX_BYTES) {
      if (source.exists) source.delete();
      return { ok: false, reason: "too-large", message: `That clip is too large (${Math.round(sizeBytes / 1_048_576)} MB). Record a shorter clip, up to ${VIDEO_MAX_BYTES / 1_048_576} MB.` };
    }
    const contentType = asset.mimeType === "video/quicktime" || asset.uri.toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4";
    const id = randomUUID();
    const media = { kind: "video" as const, contentType, durationSeconds: Math.round((asset.duration ?? 0) / 1000), sizeBytes } as const;
    source.move(mediaFile({ id, media }));
    return { ok: true, photo: { id, name: `${itemId}-${stamp(capturedAt)}${contentType === "video/quicktime" ? ".mov" : ".mp4"}`, thumbnail: "", capturedAt, evidenceId: null, media } };
  } catch {
    return { ok: false, reason: "failed", message: "The video could not be saved. Check the phone's free space and try again." };
  }
}

/** After a checked upload the full-size copy is no longer needed on the phone; a photo's preview stays. */
export function discardFullSize(p: Pick<CapturedPhoto, "id" | "media">) {
  const f = mediaFile(p);
  if (f.exists) f.delete();
}

export function discardPhoto(photo: CapturedPhoto) {
  discardFullSize(photo);
  const t = thumbnailFile(photo.id);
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
