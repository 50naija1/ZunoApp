// components/chat/VoiceMessagePlayer.tsx
// Previously duplicated identically in both screens. Single copy now.

import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

function fmtVoiceDuration(secs?: number | null) {
  const s = Math.max(0, Math.round(secs || 0));
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

export function VoiceMessagePlayer({
  uri,
  durationSecs,
  isMe,
  mutedTextColor,
}: {
  uri: string;
  durationSecs?: number | null;
  isMe: boolean;
  mutedTextColor: string;
}) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  const isPlaying = !!status?.playing;

  const toggle = async () => {
    try {
      if (isPlaying) {
        player.pause();
      } else {
        if (status?.didJustFinish || (status?.currentTime ?? 0) >= (status?.duration ?? 0) - 0.05) {
          await player.seekTo(0);
        }
        player.play();
      }
    } catch {}
  };

  const shownSecs = durationSecs || Math.round(status?.duration || 0);

  return (
    <TouchableOpacity onPress={toggle} style={vp.row} activeOpacity={0.75}>
      <View style={[vp.playBtn, isMe && vp.playBtnMe]}>
        <Ionicons name={isPlaying ? "pause" : "play"} size={15} color="#fff" style={isPlaying ? {} : { marginLeft: 2 }} />
      </View>
      <View style={vp.track}>
        <View style={[vp.trackFill, { width: `${status?.duration ? Math.min(100, ((status.currentTime || 0) / status.duration) * 100) : 0}%` }]} />
      </View>
      <Text style={[vp.durationTxt, { color: isMe ? "#fff" : mutedTextColor }]}>{fmtVoiceDuration(shownSecs)}</Text>
    </TouchableOpacity>
  );
}

const vp = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 170, paddingVertical: 2 },
  playBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.25)", alignItems: "center", justifyContent: "center" },
  playBtnMe: { backgroundColor: "rgba(255,255,255,0.3)" },
  track: { flex: 1, height: 3, backgroundColor: "rgba(255,255,255,0.25)", borderRadius: 2, overflow: "hidden" },
  trackFill: { height: 3, backgroundColor: "#fff", borderRadius: 2 },
  durationTxt: { fontSize: 11, fontWeight: "700" },
});