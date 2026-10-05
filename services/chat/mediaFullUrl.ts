// services/chat/mediaFullUrl.ts
// Single shared implementation — previously duplicated (with tiny drifts)
// across GuestMessagesScreen.tsx and MessagesScreen.tsx. Both screens now
// import this instead of defining their own copy.

const ORIGIN = "https://zuno.ng"; // media files are served from the static root, not /api

export function mediaFullUrl(path?: string | null): string {
  if (!path) return "";
  if (
    path.startsWith("http") ||
    path.startsWith("file://") ||
    path.startsWith("content://") ||
    path.startsWith("blob:") ||
    path.startsWith("data:")
  ) {
    return path;
  }
  return ORIGIN + (path.startsWith("/") ? path : "/" + path);
}