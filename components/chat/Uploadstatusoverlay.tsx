// components/chat/UploadStatusOverlay.tsx
// Shared visual for "still going" / "failed, tap to retry" states, used by
// every message type (image, video, voice, file, text). Keeps that UI
// consistent instead of each bubble type inventing its own.

import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { UploadStatus } from "../../services/chat/types";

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