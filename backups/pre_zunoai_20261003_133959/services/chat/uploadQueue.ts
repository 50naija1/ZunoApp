// services/chat/uploadQueue.ts
//
// Replaces the old inline upload logic that lived in each screen's
// `uploadMedia`. Two things changed on purpose:
//
//  1. Real upload progress. `fetch()` cannot report upload progress at all,
//     and `FileSystem.uploadAsync` (legacy) doesn't expose it either — it
//     only resolves once the whole thing is done. So:
//       - Web now uses XMLHttpRequest, which exposes `upload.onprogress`.
//       - Native now uses `FileSystem.createUploadTask`, which takes a
//         progress callback and reports real bytes-sent/bytes-expected.
//     No progress is faked — if a platform ever can't report it, the caller
//     just won't receive progress ticks (the spec says use real progress
//     only, never fake it).
//
//  2. This function never throws for "expected" failure — it always
//     resolves with { success:false, ... } so the caller (uploadMedia in
//     each screen) can mark the message failed and keep it on screen,
//     instead of the message being deleted in a catch block.

import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";

export interface UploadOptions {
  url: string;
  token: string;
  localUri: string;
  mimeType: string;
  fileName: string;
  durationSecs?: number;
  onProgress?: (pct: number) => void;
}

export interface UploadResult {
  success: boolean;
  status: number;
  data: any;
  error?: string;
}

export async function uploadMediaFile(opts: UploadOptions): Promise<UploadResult> {
  const { url, token, localUri, mimeType, fileName, durationSecs, onProgress } = opts;
  if (Platform.OS === "web") {
    return uploadWeb(url, token, localUri, mimeType, fileName, durationSecs, onProgress);
  }
  return uploadNative(url, token, localUri, mimeType, fileName, durationSecs, onProgress);
}

function uploadWeb(
  url: string,
  token: string,
  localUri: string,
  mimeType: string,
  fileName: string,
  durationSecs: number | undefined,
  onProgress?: (pct: number) => void
): Promise<UploadResult> {
  return fetch(localUri)
    .then(r => r.blob())
    .then(
      blob =>
        new Promise<UploadResult>(resolve => {
          const formData = new FormData();
          formData.append("media", blob, fileName);
          if (durationSecs) formData.append("duration_secs", String(Math.round(durationSecs)));

          const xhr = new XMLHttpRequest();
          xhr.open("POST", url);
          xhr.setRequestHeader("Authorization", `Bearer ${token}`);

          xhr.upload.onprogress = e => {
            if (e.lengthComputable && onProgress) {
              onProgress(Math.round((e.loaded / e.total) * 100));
            }
          };

          xhr.onload = () => {
            let data: any = {};
            try {
              data = JSON.parse(xhr.responseText);
            } catch {}
            resolve({
              success: xhr.status >= 200 && xhr.status < 300 && !!data.success,
              status: xhr.status,
              data,
              error: !data.success ? data.message : undefined,
            });
          };
          xhr.onerror = () => resolve({ success: false, status: 0, data: {}, error: "Network error during upload" });
          xhr.ontimeout = () => resolve({ success: false, status: 0, data: {}, error: "Upload timed out" });

          xhr.send(formData);
        })
    )
    .catch((err: any) => ({
      success: false,
      status: 0,
      data: {},
      error: err?.message || "Could not read the selected file",
    }));
}

async function uploadNative(
  url: string,
  token: string,
  localUri: string,
  mimeType: string,
  fileName: string,
  durationSecs: number | undefined,
  onProgress?: (pct: number) => void
): Promise<UploadResult> {
  try {
    const parameters: Record<string, string> = {};
    if (durationSecs) parameters.duration_secs = String(Math.round(durationSecs));

    const task = FileSystem.createUploadTask(
      url,
      localUri,
      {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: "media",
        mimeType: mimeType || "application/octet-stream",
        parameters,
        headers: { Authorization: `Bearer ${token}` },
      },
      progressData => {
        if (onProgress && progressData.totalBytesExpectedToSend > 0) {
          onProgress(
            Math.round((progressData.totalBytesSent / progressData.totalBytesExpectedToSend) * 100)
          );
        }
      }
    );

    const result = await task.uploadAsync();
    if (!result) return { success: false, status: 0, data: {}, error: "Upload produced no result" };

    let data: any = {};
    try {
      data = JSON.parse(result.body);
    } catch {}
    return {
      success: result.status >= 200 && result.status < 300 && !!data.success,
      status: result.status,
      data,
      error: !data.success ? data.message : undefined,
    };
  } catch (err: any) {
    return { success: false, status: 0, data: {}, error: err?.message || "Could not reach server" };
  }
}