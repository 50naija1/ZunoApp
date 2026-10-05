// components/chat/UploadProgressOverlay.tsx
// Shared visual for "still sending/uploading" and "failed, tap to retry"
// states. Used by MessageBubble.tsx for every message type (image, video,
// voice, file, text) so the behavior and look is identical everywhere
// instead of each bubble type inventing its own spinner/error UI.

import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { UploadStatus } from "../../services/chat/types";

/** Spinner + optional % overlay, shown ON TOP of a media bubble (image/video/voice/file) while it's sending. */
export function UploadOverlay({
  status,
  progress,
}: {
  status?: UploadStatus;
  progress?: number;
}) {
  if (status !== "uploading" && status !== "sending") return null;
  return (
    <View style={s.progressWrap} pointerEvents="none">
      <ActivityIndicator color="#fff" size="small" />
      {typeof progress === "number" && progress > 0 && (
        <Text style={s.progressTxt}>{progress}%</Text>
      )}
    </View>
  );
}

/** "Failed to send · Retry" chip, shown BELOW a bubble's content when a send/upload failed. Never deletes the message — retry re-sends the same one. */
export function FailedRetryChip({ onRetry }: { onRetry: () => void }) {
  return (
    <TouchableOpacity style={s.failedWrap} onPress={onRetry} activeOpacity={0.85}>
      <Ionicons name="alert-circle" size={14} color="#ef4444" />
      <Text style={s.failedTxt}>Failed to send</Text>
      <Text style={s.retryTxt}>Retry</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  progressWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
    borderRadius: 12,
    gap: 4,
  },
  progressTxt: { color: "#fff", fontSize: 11, fontWeight: "700" },
  failedWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
    alignSelf: "flex-start",
  },
  failedTxt: { color: "#ef4444", fontSize: 11, fontWeight: "700" },
  retryTxt: { color: "#f97316", fontSize: 11, fontWeight: "800", textDecorationLine: "underline", marginLeft: 2 },
});