// screens/ForgotPasswordFlow.tsx
// Artisan "Forgot password?" flow, shown as a full-screen modal on the login page.
// request -> waiting (spinner, live) -> new password (with eye) -> done

import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Animated,
    Easing,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { socketService } from "../services/socketService";

const API = "https://zuno.ng/api/password-reset";
const ORANGE = "#FF6B00";

type Phase = "request" | "waiting" | "newpass" | "done" | "rejected" | "expired";

export default function ForgotPasswordFlow({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>("request");
  const [identifier, setIdentifier] = useState("");
  const [requestId, setRequestId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showPw2, setShowPw2] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const spin = useRef(new Animated.Value(0)).current;

  // Start from a clean screen every time the flow opens
  useEffect(() => {
    if (visible) {
      setPhase("request"); setIdentifier(""); setRequestId(""); setError("");
      setPw(""); setPw2(""); setShowPw(false); setShowPw2(false); setLoading(false);
    }
  }, [visible]);

  // Spinning ring while waiting
  useEffect(() => {
    if (phase !== "waiting") return;
    spin.setValue(0);
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [phase]);

  // Live approval (socket) + backup check every 4 seconds + countdown
  useEffect(() => {
    if (phase !== "waiting" || !requestId) return;

    socketService.waitForReset(requestId);
    const offApproved = socketService.onResetApproved(() => setPhase("newpass"));
    const offRejected = socketService.onResetRejected(() => setPhase("rejected"));

    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${API}/status/${requestId}`);
        const data = await res.json();
        if (!data.success) return;
        if (data.status === "approved") setPhase("newpass");
        else if (data.status === "rejected") setPhase("rejected");
        else if (data.status === "expired") setPhase("expired");
      } catch {}
    }, 4000);

    const tick = setInterval(() => {
      setSecondsLeft(s => {
        if (s <= 1) { setPhase("expired"); return 0; }
        return s - 1;
      });
    }, 1000);

    return () => {
      offApproved(); offRejected();
      clearInterval(poll); clearInterval(tick);
      socketService.stopWaitingForReset();
    };
  }, [phase, requestId]);

  const sendRequest = async () => {
    if (!identifier.trim()) { setError("Enter your email or phone number."); return; }
    setLoading(true); setError("");
    try {
      const res = await fetch(`${API}/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setRequestId(data.requestId);
        setSecondsLeft((data.expiresInMinutes || 15) * 60);
        setPhase("waiting");
      } else {
        setError(data.message || "Could not send your request.");
      }
    } catch {
      setError("Could not connect. Check your internet.");
    }
    setLoading(false);
  };

  const cancelRequest = async () => {
    if (requestId) {
      fetch(`${API}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId }),
      }).catch(() => {});
    }
    onClose();
  };

  const savePassword = async () => {
    if (pw.length < 6) { setError("Password must be at least 6 characters."); return; }
    if (pw !== pw2) { setError("The two passwords do not match."); return; }
    setLoading(true); setError("");
    try {
      const res = await fetch(`${API}/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, newPassword: pw }),
      });
      const data = await res.json();
      if (data.success) setPhase("done");
      else setError(data.message || "Could not change your password.");
    } catch {
      setError("Could not connect. Check your internet.");
    }
    setLoading(false);
  };

  const mm = String(Math.floor(secondsLeft / 60));
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {phase === "request" && (
            <>
              <TouchableOpacity style={s.back} onPress={onClose} accessibilityLabel="Back">
                <Ionicons name="arrow-back" size={20} color="#fff" />
              </TouchableOpacity>
              <Text style={s.title}>Forgot password?</Text>
              <Text style={s.sub}>Enter your email or phone number. Your request goes to the admin for approval.</Text>
              <Text style={s.label}>EMAIL OR PHONE</Text>
              <TextInput
                style={s.input}
                placeholder="your@email.com"
                placeholderTextColor="#aaa"
                autoCapitalize="none"
                value={identifier}
                onChangeText={v => { setIdentifier(v); setError(""); }}
              />
              {!!error && <Text style={s.error}>{error}</Text>}
              <TouchableOpacity style={s.btn} onPress={sendRequest} disabled={loading} activeOpacity={0.85}>
                {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>Request reset</Text>}
              </TouchableOpacity>
            </>
          )}

          {phase === "waiting" && (
            <View style={s.center}>
              <View style={s.ringBox}>
                <View style={s.ringBase} />
                <Animated.View style={[s.ringArc, { transform: [{ rotate }] }]} />
                <Ionicons name="lock-closed" size={34} color={ORANGE} />
              </View>
              <Text style={s.bigTitle}>Please wait for approval</Text>
              <Text style={s.sub2}>The admin has been notified. This screen updates by itself.</Text>
              <View style={s.card}>
                <Text style={s.rowDone}>✓  Request sent</Text>
                <Text style={s.rowDone}>✓  Admin notified</Text>
                <Text style={s.rowNow}>●  Waiting for approval</Text>
              </View>
              <Text style={s.timer}>Request expires in {mm}:{ss}</Text>
              <TouchableOpacity style={s.ghost} onPress={cancelRequest} activeOpacity={0.8}>
                <Text style={s.ghostTxt}>Cancel request</Text>
              </TouchableOpacity>
            </View>
          )}

          {phase === "newpass" && (
            <>
              <View style={s.badge}><Text style={s.badgeTxt}>✓  Approved by admin</Text></View>
              <Text style={s.title}>Create new password</Text>
              <Text style={s.sub}>Choose a password you have not used before.</Text>

              <Text style={s.label}>NEW PASSWORD</Text>
              <View style={s.passWrap}>
                <TextInput
                  style={s.passInput}
                  placeholder="New password"
                  placeholderTextColor="#aaa"
                  secureTextEntry={!showPw}
                  autoCapitalize="none"
                  value={pw}
                  onChangeText={v => { setPw(v); setError(""); }}
                />
                <TouchableOpacity style={s.eye} onPress={() => setShowPw(!showPw)} accessibilityLabel="Show or hide password">
                  <Ionicons name={showPw ? "eye-off" : "eye"} size={20} color="#888" />
                </TouchableOpacity>
              </View>

              <Text style={s.label}>CONFIRM PASSWORD</Text>
              <View style={s.passWrap}>
                <TextInput
                  style={s.passInput}
                  placeholder="Confirm password"
                  placeholderTextColor="#aaa"
                  secureTextEntry={!showPw2}
                  autoCapitalize="none"
                  value={pw2}
                  onChangeText={v => { setPw2(v); setError(""); }}
                />
                <TouchableOpacity style={s.eye} onPress={() => setShowPw2(!showPw2)} accessibilityLabel="Show or hide password">
                  <Ionicons name={showPw2 ? "eye-off" : "eye"} size={20} color="#888" />
                </TouchableOpacity>
              </View>

              {!!error && <Text style={s.error}>{error}</Text>}
              <TouchableOpacity style={s.btn} onPress={savePassword} disabled={loading} activeOpacity={0.85}>
                {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>Continue</Text>}
              </TouchableOpacity>
            </>
          )}

          {phase === "done" && (
            <View style={s.center}>
              <View style={[s.ringBox, { borderRadius: 60 }]}>
                <Ionicons name="checkmark-circle" size={84} color="#22c55e" />
              </View>
              <Text style={s.bigTitle}>Password changed</Text>
              <Text style={s.sub2}>You can now log in with your new password.</Text>
              <TouchableOpacity style={[s.btn, { alignSelf: "stretch" }]} onPress={onClose} activeOpacity={0.85}>
                <Text style={s.btnTxt}>Back to login</Text>
              </TouchableOpacity>
            </View>
          )}

          {(phase === "rejected" || phase === "expired") && (
            <View style={s.center}>
              <View style={s.ringBox}>
                <Ionicons name={phase === "rejected" ? "close-circle" : "time"} size={84} color="#ef4444" />
              </View>
              <Text style={s.bigTitle}>{phase === "rejected" ? "Request declined" : "Request expired"}</Text>
              <Text style={s.sub2}>
                {phase === "rejected"
                  ? "The admin did not approve this request. Contact support if you need help."
                  : "The admin did not respond in time. You can send a new request."}
              </Text>
              <TouchableOpacity
                style={[s.btn, { alignSelf: "stretch" }]}
                onPress={() => { setPhase("request"); setError(""); }}
                activeOpacity={0.85}>
                <Text style={s.btnTxt}>Try again</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.ghost} onPress={onClose} activeOpacity={0.8}>
                <Text style={s.ghostTxt}>Back to login</Text>
              </TouchableOpacity>
            </View>
          )}

        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root:      { flex: 1, backgroundColor: "#0a0a0a" },
  scroll:    { flexGrow: 1, paddingHorizontal: 20, paddingTop: 56, paddingBottom: 40 },
  center:    { flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 40 },
  back:      { width: 42, height: 42, borderRadius: 12, backgroundColor: "#161616", borderWidth: 1, borderColor: "#2a2a2a", alignItems: "center", justifyContent: "center", marginBottom: 28 },
  title:     { color: "#fff", fontSize: 28, fontWeight: "bold", marginBottom: 8 },
  sub:       { color: "#9a9a9a", fontSize: 14, lineHeight: 21, marginBottom: 24 },
  label:     { color: "#9a9a9a", fontSize: 11, fontWeight: "bold", letterSpacing: 0.8, marginBottom: 6, marginTop: 4 },
  input:     { backgroundColor: "#fff", borderRadius: 12, padding: 14, color: "#000", fontSize: 15, marginBottom: 14, borderWidth: 1, borderColor: "#ddd" },
  passWrap:  { position: "relative", justifyContent: "center", marginBottom: 14 },
  passInput: { backgroundColor: "#fff", borderRadius: 12, padding: 14, paddingRight: 46, color: "#000", fontSize: 15, borderWidth: 1, borderColor: "#ddd" },
  eye:       { position: "absolute", right: 14, padding: 6 },
  error:     { color: "#ef4444", fontSize: 14, textAlign: "center", marginBottom: 12 },
  btn:       { backgroundColor: ORANGE, borderRadius: 14, paddingVertical: 17, alignItems: "center", marginTop: 8, marginBottom: 10 },
  btnTxt:    { color: "#0a0a0a", fontWeight: "bold", fontSize: 16 },
  ghost:     { paddingVertical: 14, paddingHorizontal: 28, borderRadius: 14, borderWidth: 1, borderColor: "#333", marginTop: 18, alignItems: "center" },
  ghostTxt:  { color: "#fff", fontSize: 15 },

  ringBox:   { width: 120, height: 120, alignItems: "center", justifyContent: "center", marginBottom: 28 },
  ringBase:  { position: "absolute", width: 120, height: 120, borderRadius: 60, borderWidth: 6, borderColor: "#262626" },
  ringArc:   { position: "absolute", width: 120, height: 120, borderRadius: 60, borderWidth: 6, borderColor: "transparent", borderTopColor: ORANGE },
  bigTitle:  { color: "#fff", fontSize: 24, fontWeight: "bold", textAlign: "center", marginBottom: 8 },
  sub2:      { color: "#9a9a9a", fontSize: 14, lineHeight: 21, textAlign: "center", marginBottom: 24, maxWidth: 300 },
  card:      { alignSelf: "stretch", backgroundColor: "#151515", borderRadius: 14, borderWidth: 1, borderColor: "#262626", padding: 16, gap: 8 },
  rowDone:   { color: "#fff", fontSize: 14 },
  rowNow:    { color: ORANGE, fontSize: 14, fontWeight: "bold" },
  timer:     { color: "#9a9a9a", fontSize: 13, marginTop: 16 },
  badge:     { alignSelf: "flex-start", backgroundColor: "#0f2a18", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 20, marginTop: 20 },
  badgeTxt:  { color: "#6ee79a", fontSize: 13, fontWeight: "bold" },
});