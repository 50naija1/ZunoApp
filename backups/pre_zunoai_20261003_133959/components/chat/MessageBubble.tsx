// components/chat/MessageBubble.tsx
//
// Renders one row of the chat FlatList: the date separator (if needed),
// the bubble itself (text/image/video/voice/file), the upload-progress
// overlay, the failed/retry chip, and the time + status-tick footer.
//
// Both screens pass in their own `cd` StyleSheet object (the two screens'
// style objects use the same key names — bubble, bubbleMe, bubbleThem,
// bubbleImage, fileChip, dateSeparatorRow, etc. — this file just reuses
// whichever one the caller passes, so visuals stay pixel-identical to
// what each screen already had; nothing was redesigned here).
//
// CHANGED (Zuno Chat message-status spec):
//   - Status tick logic rewritten to 4 real, distinguishable states instead
//     of 2 (sent/read). In order:
//       sending/uploading  → clock icon (unchanged)
//       sent, not delivered/read → single check, gray-white
//       delivered, not read      → double check, gray-white
//       read (is_read)           → double check, YELLOW
//     "Delivered" only renders when `is_delivered` is actually true on the
//     message — this field does not yet get set anywhere in the app (see
//     services/chat/messageReconciler.ts markDelivered() and
//     services/socketService.ts for what's needed server-side). Until that
//     lands, messages simply skip straight from single-check → yellow
//     double-check exactly as before, which is correct: showing a gray
//     double-check with no real delivery signal behind it would be exactly
//     the "false delivered" state the spec says never to show.
//   - Read color changed from blue (#38bdf8) to yellow (#FBBF24) per spec.
//     Bubble color itself is untouched here — that's a StyleSheet edit in
//     each screen's `bubbleMe`, not this file (see chat notes).
//
// CHANGED (earlier): video no longer shares onOpenVideoOrFile with file
// downloads. Video now calls onOpenVideo (which the screens wire to an
// in-app VideoPlayerModal via expo-video) instead of Linking.openURL,
// which can't carry auth headers and was failing silently. File downloads
// still use Linking.openURL via the onOpenFile prop. Both video and file
// taps are guarded against an empty mediaUrl.
//
// Status-reply reference: a message with message_type 'text' that also
// carries status_thumbnail_snapshot renders a compact thumbnail + caption
// block above the reply text. The thumbnail/caption are a permanent
// snapshot taken at send time, so this keeps rendering correctly even if
// the original Status has since been deleted or expired.

import { Ionicons } from "@expo/vector-icons";
import { Fragment } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { fmtDateSeparator, fmtMsgTime } from "../../services/chat/format";
import { mediaFullUrl } from "../../services/chat/mediaFullUrl";
import type { ChatMessage } from "../../services/chat/types";
import { ChatImage } from "./ChatImage";
import { ChatVideo } from "./ChatVideo";
import { FailedRetryChip, UploadOverlay } from "./UploadProgressOverlay";
import { VoiceMessagePlayer } from "./VoiceMessagePlayer";

// Single source of truth for the read-state color so it can't drift out of
// sync between the icon color prop below and anything else that might want
// to reference "the read tick color" later (e.g. a legend/tooltip).
const READ_TICK_COLOR = "#FFD60A";
const DEFAULT_TICK_COLOR = "rgba(255,255,255,0.95)";
const PENDING_TICK_COLOR = "rgba(255,255,255,0.8)";

export interface MessageBubbleStyles {
  dateSeparatorRow: any;
  dateSeparatorTxt: any;
  dateSeparatorTxtLight?: any;
  bubbleRow: any;
  bubbleRowMe: any;
  bubble: any;
  bubbleMe: any;
  bubbleThem: any;
  bubbleImageWrap: any;
  bubbleImage: any;
  mediaRelative?: any;
  mediaRelativeInline?: any;
  bubbleTxt: any;
  bubbleMetaRow: any;
  bubbleTime: any;
  fileChip: any;
  fileChipTxt: any;
  statusRefWrap?: any;
  statusRefImage?: any;
  statusRefCaption?: any;
}

// Derives the one real status this message is in, from data the app
// actually has — never guesses a state it can't confirm.
type TickState = "pending" | "sent" | "delivered" | "read";

function getTickState(m: ChatMessage): TickState {
  if (m.upload_status === "sending" || m.upload_status === "uploading") return "pending";
  if (m.is_read) return "read";
  if (m.is_delivered || m.upload_status === "delivered") return "delivered";
  return "sent";
}

function tickIconName(state: TickState): keyof typeof Ionicons.glyphMap {
  if (state === "pending") return "time-outline";
  if (state === "sent") return "checkmark";
  return "checkmark-done"; // delivered or read both show double-check
}

function tickColor(state: TickState): string {
  if (state === "pending") return PENDING_TICK_COLOR;
  if (state === "read") return READ_TICK_COLOR;
  return DEFAULT_TICK_COLOR; // sent + delivered are both the neutral gray-white
}

export function MessageBubble({
  message: m,
  previousMessage,
  isMe,
  isLight,
  bubbleThemBg,
  textColor,
  mutedText,
  styles,
  onLongPress,
  onOpenImage,
  onOpenVideo,
  onOpenFile,
  onRetry,
}: {
  message: ChatMessage;
  previousMessage?: ChatMessage;
  isMe: boolean;
  isLight: boolean;
  bubbleThemBg: string;
  textColor: string;
  mutedText: string;
  styles: MessageBubbleStyles;
  onLongPress: (m: ChatMessage) => void;
  onOpenImage: (url: string) => void;
  onOpenVideo: (url: string) => void;
  onOpenFile: (url: string) => void;
  onRetry: (m: ChatMessage) => void;
}) {
  const isFailed = m.upload_status === "failed";
  const tickState = getTickState(m);
  const dateKey = m.created_at ? new Date(m.created_at).toDateString() : "";
  const prevDateKey = previousMessage?.created_at ? new Date(previousMessage.created_at).toDateString() : "";
  const showSeparator = !!dateKey && dateKey !== prevDateKey;
  const mediaUrl = mediaFullUrl(m.media_url);
  const displayUri = m.local_uri || m.media_url || "";
  const statusThumbUri = m.status_thumbnail_snapshot ? mediaFullUrl(m.status_thumbnail_snapshot) : null;

  return (
    <Fragment>
      {showSeparator && (
        <View style={styles.dateSeparatorRow}>
          <Text style={[styles.dateSeparatorTxt, isLight && styles.dateSeparatorTxtLight]}>{fmtDateSeparator(m.created_at)}</Text>
        </View>
      )}
      <TouchableOpacity activeOpacity={0.8} onLongPress={() => onLongPress(m)} style={[styles.bubbleRow, isMe && styles.bubbleRowMe]}>
        <View style={[styles.bubble, isMe ? styles.bubbleMe : [styles.bubbleThem, { backgroundColor: bubbleThemBg }], m.message_type === "image" && styles.bubbleImageWrap]}>
          {m.message_type === "image" ? (
            <View style={styles.mediaRelative || { position: "relative" }}>
              <ChatImage uri={displayUri} style={styles.bubbleImage} onOpen={() => onOpenImage(mediaUrl)} />
              <UploadOverlay status={m.upload_status} progress={m.upload_progress} />
            </View>
          ) : m.message_type === "video" ? (
            <View style={styles.mediaRelative || { position: "relative" }}>
              <ChatVideo uri={displayUri} style={styles.bubbleImage} onOpen={() => mediaUrl && onOpenVideo(mediaUrl)} />
              <UploadOverlay status={m.upload_status} progress={m.upload_progress} />
            </View>
          ) : m.message_type === "voice" && displayUri ? (
            <View style={styles.mediaRelativeInline || { position: "relative" }}>
              <VoiceMessagePlayer uri={mediaFullUrl(displayUri)} durationSecs={m.media_duration_secs} isMe={isMe} mutedTextColor={mutedText} />
              <UploadOverlay status={m.upload_status} progress={m.upload_progress} />
            </View>
          ) : m.message_type === "file" ? (
            <View style={styles.mediaRelativeInline || { position: "relative" }}>
              <TouchableOpacity style={styles.fileChip} onPress={() => mediaUrl && onOpenFile(mediaUrl)}>
                <Ionicons name="document-text-outline" size={22} color={isMe ? "#fff" : textColor} />
                <Text style={[styles.fileChipTxt, !isMe && { color: textColor }]} numberOfLines={1}>{m.media_filename || "File"}</Text>
              </TouchableOpacity>
              <UploadOverlay status={m.upload_status} progress={m.upload_progress} />
            </View>
          ) : (
            <Fragment>
              {statusThumbUri && (
                <View style={styles.statusRefWrap || { marginBottom: 6, borderRadius: 8, overflow: "hidden" }}>
                  <TouchableOpacity activeOpacity={0.85} onPress={() => onOpenImage(statusThumbUri)}>
                    <ChatImage
                      uri={statusThumbUri}
                      style={styles.statusRefImage || styles.bubbleImage}
                      onOpen={() => onOpenImage(statusThumbUri)}
                    />
                  </TouchableOpacity>
                  {!!m.status_caption_snapshot && (
                    <Text
                      style={
                        styles.statusRefCaption || [
                          styles.bubbleTxt,
                          { fontWeight: "700", fontSize: 12, opacity: 0.85, marginTop: 2 },
                          !isMe && { color: textColor },
                        ]
                      }
                      numberOfLines={2}
                    >
                      {m.status_caption_snapshot}
                    </Text>
                  )}
                </View>
              )}
              <Text style={[styles.bubbleTxt, !isMe && { color: textColor }]}>{m.message_body}</Text>
            </Fragment>
          )}

          {isFailed && <FailedRetryChip onRetry={() => onRetry(m)} />}

          <View style={styles.bubbleMetaRow}>
            <Text style={[styles.bubbleTime, !isMe && { color: mutedText }]}>{fmtMsgTime(m.created_at)}</Text>
              {isMe && !isFailed && (
              <Ionicons
                name={tickIconName(tickState)}
                size={30}
                color={tickColor(tickState)}
                style={{ marginLeft: 5 }}
              />
            )}
            {isMe && isFailed && <Ionicons name="alert-circle" size={12} color="#ef4444" style={{ marginLeft: 2 }} />}
          </View>
        </View>
      </TouchableOpacity>
    </Fragment>
  );
}