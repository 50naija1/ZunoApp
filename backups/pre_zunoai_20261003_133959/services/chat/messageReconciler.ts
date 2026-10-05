// services/chat/messageReconciler.ts
//
// This file is the actual fix for the "message disappears for ~30 seconds"
// bug. The root cause was always the same shape, in three different places:
//
//   1. The 4-second poll did `setMessages(next)` — a full replace using
//      whatever the server returned *at that instant*. If a message was
//      still uploading, the server didn't know about it yet, so it wasn't
//      in `next`, so it vanished from the array until a *later* poll found
//      it (once the upload had finished and the server had saved it).
//
//   2. Socket.IO listeners appended blindly with no de-duplication against
//      messages that were about to be (or already had been) confirmed by
//      the REST response for the same send.
//
//   3. Failed uploads were removed from state entirely (`setMessages(prev
//      => prev.filter(...))`), so a flaky network didn't just delay a
//      message — it destroyed it.
//
// Every function here works the same way: never delete a message the user
// is still waiting on. A message only ever leaves the array if the user
// explicitly deletes it (existing deleteMessage flow, untouched).
//
// CHANGED (Zuno Chat message-status spec): added markDelivered(), the
// counterpart to markFailed/markRetrying for a real delivery confirmation.
// It's unused by either screen today — there is no event that calls it yet.
// It exists so the one new socket listener (onMessageDelivered, see
// socketService.ts) has somewhere to plug in the moment the server starts
// relaying that event, without another round of reconciler changes.
// shouldSkipUpdate now also diffs is_delivered so a future delivered flag
// flowing in through mergeServerMessages triggers a re-render correctly.

import { isTempId } from "./idGenerator";
import type { ChatMessage } from "./types";

function isPendingOrFailed(m: ChatMessage): boolean {
  return (
    m.upload_status === "sending" ||
    m.upload_status === "uploading" ||
    m.upload_status === "failed" ||
    // Back-compat: a message with no upload_status but a temp id (e.g.
    // one created before this reconciler existed, or restored from local
    // persistence) is treated as still-pending too.
    (isTempId(m.public_id) && m.upload_status !== "sent")
  );
}

function sortByCreatedAt(list: ChatMessage[]): ChatMessage[] {
  return [...list].sort((a, b) => {
    const ta = new Date(a.created_at).getTime() || 0;
    const tb = new Date(b.created_at).getTime() || 0;
    return ta - tb;
  });
}

/**
 * Merge a freshly-fetched server message list into current state.
 * Used by the 4-second poll AND the initial conversation load.
 *
 * Server messages are the source of truth for anything already confirmed
 * (read receipts, edits, etc.). Anything still pending/failed on the client
 * — i.e. not yet acknowledged by the server — is preserved and appended in
 * chronological order instead of being wiped.
 */
export function mergeServerMessages(
  prev: ChatMessage[],
  serverMessages: ChatMessage[]
): ChatMessage[] {
  const serverIds = new Set(serverMessages.map(m => m.public_id));
  const stillPending = prev.filter(
    m => isPendingOrFailed(m) && !serverIds.has(m.public_id)
  );
  if (stillPending.length === 0) return serverMessages;
  return sortByCreatedAt([...serverMessages, ...stillPending]);
}

/**
 * Returns true if merging would actually change anything visible, so
 * callers can skip a re-render (mirrors the previous prevLast/nextLast
 * shortcut, but comparing the real merged result instead of guessing from
 * just the last two items).
 */
export function shouldSkipUpdate(prev: ChatMessage[], merged: ChatMessage[]): boolean {
  if (prev.length !== merged.length) return false;
  for (let i = 0; i < prev.length; i++) {
    if (
      prev[i].public_id !== merged[i].public_id ||
      prev[i].is_read !== merged[i].is_read ||
      prev[i].is_delivered !== merged[i].is_delivered ||
      prev[i].upload_status !== merged[i].upload_status ||
      prev[i].upload_progress !== merged[i].upload_progress
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Insert or update a single incoming message (from a Socket.IO event).
 * De-duplicates by client_id first (covers "our own send echoed back
 * before the REST response arrived"), then by public_id.
 */
export function upsertIncomingMessage(
  prev: ChatMessage[],
  incoming: ChatMessage
): ChatMessage[] {
  const matchIdx = prev.findIndex(
    m =>
      (incoming.client_id && m.client_id === incoming.client_id) ||
      m.public_id === incoming.public_id
  );
  if (matchIdx === -1) {
    return sortByCreatedAt([...prev, incoming]);
  }
  const next = [...prev];
  next[matchIdx] = { ...next[matchIdx], ...incoming, upload_status: "sent" };
  return next;
}

/** Swap an optimistic message for the server's confirmed version. */
export function reconcileWithServerResponse(
  prev: ChatMessage[],
  clientId: string,
  serverMessage: ChatMessage
): ChatMessage[] {
  return prev.map(m =>
    m.client_id === clientId || m.public_id === clientId
      ? { ...serverMessage, client_id: clientId, upload_status: "sent" as const }
      : m
  );
}

/** Update just the progress percentage of a message still uploading. */
export function updateProgress(
  prev: ChatMessage[],
  clientId: string,
  progress: number
): ChatMessage[] {
  return prev.map(m =>
    m.client_id === clientId
      ? { ...m, upload_status: "uploading" as const, upload_progress: progress }
      : m
  );
}

/**
 * NEW: Mark a message delivered — the recipient's client now has it.
 * Not called anywhere yet. Wire this up to socketService.onMessageDelivered
 * once the server relays that event (see socketService.ts for the exact
 * addition needed — it's the same shape as the existing "typing" relay).
 * Deliberately does NOT touch is_read — delivered and read are independent,
 * per spec item 17 ("ONLINE ≠ READ" applies just as much to delivered ≠ read).
 */
export function markDelivered(
  prev: ChatMessage[],
  publicId: string
): ChatMessage[] {
  return prev.map(m =>
    m.public_id === publicId && !m.is_read
      ? { ...m, is_delivered: true, upload_status: m.upload_status === "sent" ? "delivered" as const : m.upload_status }
      : m
  );
}

/** Mark a message failed WITHOUT removing it — this is the core UX fix. */
export function markFailed(
  prev: ChatMessage[],
  clientId: string,
  errorMessage: string
): ChatMessage[] {
  return prev.map(m =>
    m.client_id === clientId || m.public_id === clientId
      ? { ...m, upload_status: "failed" as const, error_message: errorMessage }
      : m
  );
}

/** Reset a failed message back to sending/uploading right before a retry. */
export function markRetrying(
  prev: ChatMessage[],
  clientId: string,
  kind: "sending" | "uploading"
): ChatMessage[] {
  return prev.map(m =>
    m.client_id === clientId || m.public_id === clientId
      ? { ...m, upload_status: kind, upload_progress: 0, error_message: undefined }
      : m
  );
}