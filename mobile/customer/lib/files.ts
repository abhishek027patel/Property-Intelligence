import { useEffect, useState } from "react";
import { Directory, File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import { digest, CryptoDigestAlgorithm } from "expo-crypto";
import { fetch as expoFetch } from "expo/fetch";
import type { DocumentType } from "@pi/domain/documents";
import type { PropertyDocument } from "@pi/domain/property";
import type { Call } from "@pi/mobile-kit/api";
import { ApiError, offlineError } from "@pi/mobile-kit/api-core";
import { kit } from "@pi/mobile-kit/config";
import { accessToken } from "@pi/mobile-kit/tokens";

const cacheDir = (name: string) => {
  const dir = new Directory(Paths.cache, name);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

const PROTECTED = /^\/v1\/evidence\/[\w-]+\/content$/;

/**
 * An evidence photo, fetched with the customer's token into the phone's cache (never a public link) and shown from
 * there. Null while loading or when it cannot be fetched.
 */
export function useProtectedImage(contentPath: string | undefined, variant: "full" | "thumb" = "thumb"): { uri: string | null; failed: boolean } {
  const [state, setState] = useState<{ uri: string | null; failed: boolean }>({ uri: null, failed: false });
  useEffect(() => {
    const { apiUrl } = kit();
    if (!contentPath || !apiUrl || !PROTECTED.test(contentPath)) return;
    let live = true;
    // Phones load the small version (made on the inspector's phone); the server sends the full file when there is none.
    const target = new File(cacheDir("evidence"), `${contentPath.split("/")[3]}.${variant}.img`);
    if (target.exists) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- whether the file is on the phone is known only by looking
      setState({ uri: target.uri, failed: false });
      return;
    }
    void (async () => {
      try {
        const token = await accessToken();
        if (!token) throw offlineError();
        const f = await File.downloadFileAsync(`${apiUrl}${contentPath}${variant === "thumb" ? "?variant=thumb" : ""}`, target, { headers: { authorization: `Bearer ${token}` }, idempotent: true });
        if (live) setState({ uri: f.uri, failed: false });
      } catch {
        if (live) setState({ uri: null, failed: true });
      }
    })();
    return () => {
      live = false;
    };
  }, [contentPath, variant]);
  return state;
}

export const DOCUMENT_MIME = ["application/pdf", "image/jpeg", "image/png"] as const;
const MAX_BYTES = 25 * 1024 * 1024;

export type PickedDocument = { uri: string; name: string; mimeType: (typeof DOCUMENT_MIME)[number]; size: number };

/** The phone's file picker, limited to what the document store accepts (PDF, JPEG, PNG up to 25 MB). */
export async function pickDocument(): Promise<{ ok: true; file: PickedDocument } | { ok: false; message: string | null }> {
  const r = await DocumentPicker.getDocumentAsync({ type: [...DOCUMENT_MIME], copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return { ok: false, message: null };
  const mime = DOCUMENT_MIME.find((m) => m === a.mimeType);
  if (!mime) return { ok: false, message: "Upload a PDF, JPEG or PNG." };
  const size = a.size ?? new File(a.uri).size;
  if (size > MAX_BYTES) return { ok: false, message: "Files up to 25 MB." };
  return { ok: true, file: { uri: a.uri, name: a.name, mimeType: mime, size } };
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Signed link → upload → the server checks size and SHA-256 (same steps as the websites). */
export async function uploadDocument(call: Call, propertyId: string, type: DocumentType, file: PickedDocument, documentDate: string | null): Promise<PropertyDocument> {
  const bytes = await new File(file.uri).bytes();
  const sha256 = hex(await digest(CryptoDigestAlgorithm.SHA256, bytes));
  const slot = await call<{ documentId: string; uploadUrl: string }>(`/v1/properties/${encodeURIComponent(propertyId)}/documents/uploads`, {
    method: "POST",
    body: { type, fileName: file.name.slice(0, 200), contentType: file.mimeType, sizeBytes: bytes.length, sha256, documentDate },
  });
  let res: Response;
  try {
    res = await expoFetch(slot.uploadUrl, { method: "PUT", headers: { "content-type": file.mimeType }, body: bytes });
  } catch {
    throw offlineError();
  }
  if (!res.ok) throw new ApiError(res.status, `The upload was refused (${res.status}). Try again.`, null);
  return call<PropertyDocument>(`/v1/documents/${encodeURIComponent(slot.documentId)}/complete`, { method: "POST" });
}
