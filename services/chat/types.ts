// services/chat/types.ts
// Shared message shape used by both GuestMessagesScreen and MessagesScreen.
// The server-facing fields match the existing Zuno `messages` table exactly
// (public_id, sender_type, message_type, message_body, media_*, is_read,
// created_at) — nothing here changes what the backend expects or returns.
//
// Everything below `// client-only fields` never gets sent to the server
// and is stripped away naturally once a message is confirmed (we just stop
// setting it). This is what powers optimistic UI: a message can exist and
// render fully before the server has ever seen it.
//
// CHANGED (Zuno Chat message-status spec):
//   - Added `is_delivered` alongside the existing `is_read`, mirroring its
//     naming/shape exactly. This is a STUB until the backend actually sets
//     it — see the note in messageReconciler.ts / socketService.ts for the
//     one new socket event ("message_delivered") the server needs to relay
//     (identical pattern to how "typing" is already relayed) before this
//     field ever becomes true. Until then it will simply stay undefined and
//     MessageBubble falls back to sent → read with no fake delivered tick.
//   - Added "delivered" to UploadStatus for the same reason — unused until
//     the server confirms it, but the type is ready.

export type UploadableKind = "image" | "video" | "voice" | "file";
export type MessageType = UploadableKind | "text" | "system" | "job_update";

export type UploadStatus =
  | "sending" // text message in flight
  | "uploading" // media upload in progress
  | "sent" // confirmed by server (or loaded from server originally)
  | "delivered" // NEW: recipient's device has the message (needs server relay — see socketService.ts)
  | "failed"; // send/upload failed — message stays visible, retry available

export interface ChatMessage {
  public_id: string; // server id once confirmed; "temp_..." while pending
  client_id?: string; // stable local id, set on every optimistic message
  sender_type: "guest" | "artisan" | "system";
  message_type: MessageType;
  message_body: string;
  media_url?: string | null;
  media_mime?: string | null;
  media_duration_secs?: number | null;
  media_filename?: string | null;
  is_read?: number | boolean;
  is_delivered?: number | boolean; // NEW — see note above
  created_at: string;

  // Status-reply reference — set only when this message originated from
  // replying to a Status. Thumbnail/caption are a permanent snapshot, not
  // a live lookup, so they survive the Status being deleted later.
  status_id?: number | null;
  status_interaction_type?: "reply" | null;
  status_thumbnail_snapshot?: string | null;
  status_caption_snapshot?: string | null;

  // client-only fields — never persisted, never expected from the server
  upload_status?: UploadStatus;
  upload_progress?: number; // 0-100
  error_message?: string;
  local_uri?: string; // original local file, used for preview + retry
  retry_kind?: UploadableKind;
  retry_mime?: string;
  retry_filename?: string;
  retry_duration_secs?: number;
  retry_text?: string; // for failed text messages
}