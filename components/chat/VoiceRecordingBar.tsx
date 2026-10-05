// components/chat/VoiceRecordingBar.tsx
//
// Premium WhatsApp-style recording bar: animated waveform, live timer,
// a trash button to cancel, and an orange send button to finish & send.
// Replaces the old plain "Recording 0:07 · Cancel" text row, and replaces
// the whole input row while recording (not shown alongside it).
//
// FIX (this version): the two call sites (GuestMessagesScreen.tsx and
// MessagesScreen.tsx) were already passing a `bottomPadding` prop so the
// bar would sit above the Android nav bar / home-gesture area, exactly
// like the input row does. But this component never declared that prop,
// so it was silently dropped by React and the bar always fell back to a
// flat `paddingVertical: 10`, which is why it sank down and got clipped
// behind the Android system nav bar instead of floating above it.
// Now `bottomPadding` is accepted and applied as `paddingBottom` on the
// row, overriding the base vertical padding — same pattern your input
// row already uses for its own bottom safe-area padding.
//
// Note: the waveform bars animate on a decorative loop, not real mic
// input levels — getting true audio metering would need extra native
// wiring. This still reads as a live, premium recording indicator.

import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { fmtVoiceDuration } from "../../services/chat/format";

const BAR_COUNT = 26;

export function VoiceRecordingBar({
  seconds,
  onCancel,
  onSend,
  isLight,
  bottomPadding,
}: {
  seconds: number;
  onCancel: () => void;
  onSend: () => void;
  isLight?: boolean;
  bottomPadding?: number;
}) {
  const bars = useRef(
    Array.from({ length: BAR_COUNT }, () => new Animated.Value(0.3 + Math.random() * 0.7))
  ).current;

  useEffect(() => {
    const anims = bars.map((bar, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(bar, {
            toValue: 0.25 + Math.random() * 0.75,
            duration: 260 + Math.random() * 260,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
            delay: i * 16,
          }),
          Animated.timing(bar, {
            toValue: 0.25 + Math.random() * 0.75,
            duration: 260 + Math.random() * 260,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: false,
          }),
        ])
      )
    );
    anims.forEach(a => a.start());
    return () => anims.forEach(a => a.stop());
  }, []);

  return (
    <View
      style={[
        s.row,
        isLight && s.rowLight,
        // This is the actual fix: without this, the row always used the
        // flat paddingVertical:10 below and had no extra bottom safe-area
        // padding, so on Android it sat right at the very edge of the
        // screen and got swallowed by the 3-button/gesture nav bar.
        typeof bottomPadding === "number" && { paddingBottom: bottomPadding },
      ]}
    >
      <TouchableOpacity style={s.trashBtn} onPress={onCancel} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Ionicons name="trash-outline" size={20} color="#ef4444" />
      </TouchableOpacity>

      <View style={[s.waveBox, isLight && s.waveBoxLight]}>
        <View style={s.dot} />
        <Text style={[s.timer, isLight && s.timerLight]}>{fmtVoiceDuration(seconds)}</Text>
        <View style={s.wave}>
          {bars.map((bar, i) => (
            <Animated.View
              key={i}
              style={[
                s.bar,
                { height: bar.interpolate({ inputRange: [0, 1], outputRange: [4, 22] }) },
              ]}
            />
          ))}
        </View>
      </View>

      <TouchableOpacity style={s.sendBtn} onPress={onSend} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Ionicons name="send" size={18} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  row:        { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, borderTopWidth: 1, borderTopColor: "#222", backgroundColor: "#000" },
  rowLight:   { borderTopColor: "#e5e7eb", backgroundColor: "#fff" },
  trashBtn:   { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(239,68,68,0.12)", alignItems: "center", justifyContent: "center" },
  waveBox:    { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#1a1a1a", borderRadius: 24, paddingHorizontal: 14, height: 46 },
  waveBoxLight: { backgroundColor: "#f3f4f6" },
  dot:        { width: 8, height: 8, borderRadius: 4, backgroundColor: "#ef4444" },
  timer:      { color: "#fff", fontSize: 13, fontWeight: "700", minWidth: 34 },
  timerLight: { color: "#111827" },
  wave:       { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, overflow: "hidden" },
  bar:        { width: 2.5, borderRadius: 2, backgroundColor: "#f97316" },
  sendBtn:    { width: 46, height: 46, borderRadius: 23, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
});