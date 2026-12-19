import { useMemo } from "react";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { ApiCall } from "@pi/web-auth/api";
import { createCustomerApi } from "@pi/web-auth/customer";
import { useCall, type Call } from "@pi/mobile-kit/api";
import { ApiError, offlineError } from "@pi/mobile-kit/api-core";
import { kit } from "@pi/mobile-kit/config";
import { accessToken } from "@pi/mobile-kit/tokens";

type Method = "GET" | "POST" | "PUT" | "DELETE";

/** The phone's API caller in the shape the web apps' customer client expects, so both use the same endpoints. */
function adapt(call: Call): ApiCall {
  return async <T,>(path: string, init: { method?: string; body?: unknown; as?: "json" | "blob" } = {}) => {
    // Files are downloaded to the phone instead (downloadReport): no Blob round trip in React Native.
    if (init.as === "blob") throw new ApiError(400, "Files are downloaded to the phone, not read into memory.", null);
    return { data: await call<T>(path, { method: (init.method ?? "GET") as Method, body: init.body }), etag: null };
  };
}

/** The customer endpoints (same client as the Figma and v0 websites: @pi/web-auth/customer). */
export function useCustomerApi() {
  const call = useCall();
  return useMemo(() => createCustomerApi(adapt(call)), [call]);
}

/** Downloads a file with the customer's token into the cache and opens the share sheet (save, print, send). */
export async function downloadAndShare(path: string, fileName: string, title: string, mimeType?: string): Promise<void> {
  const { apiUrl } = kit();
  const token = await accessToken();
  if (!apiUrl || !token) throw offlineError();
  const dir = new Directory(Paths.cache, "downloads");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  let file: File;
  try {
    file = await File.downloadFileAsync(`${apiUrl}${path}`, new File(dir, fileName.replace(/[^\w.-]/g, "_")), {
      headers: { authorization: `Bearer ${token}`, ...(mimeType ? { accept: mimeType } : {}) },
      idempotent: true,
    });
  } catch {
    throw new ApiError(0, "The file could not be downloaded. Check the connection and try again.", "offline");
  }
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: title });
}

/** The report PDF. */
export function downloadReport(propertyId: string, title: string): Promise<void> {
  return downloadAndShare(`/v1/properties/${encodeURIComponent(propertyId)}/report.pdf`, `${propertyId}.pdf`, title, "application/pdf");
}
