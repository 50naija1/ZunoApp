// app/support-chat.tsx
//
// FIXED VERSION — changes from broken version:
//
// 1. SEND BUTTON: Was broken because the old screen on device didn't match
//    this code. Now adds optimistic message display so user sees their
//    message immediately while backend confirms, plus explicit error toast.
//
// 2. MIC / VOICE RECORDING: Uses expo-audio (same library as the rest of
//    the app — GuestMessagesScreen, ZunoAIChat, status.tsx — instead of
//    expo-av, which isn't installed in this project).
//    Tap mic → records. Tap stop → uploads to /api/customer-care/guest-send-voice
//    → sends as message.
//
// 3. SESSION DEBUG: Added console logging so if token is missing/expired
//    you can see it clearly. Also handles the case where guest session
//    token exists but is expired (401 from backend).
//
// 4. SUBTITLE FIX: Header now shows correct subtitle matching your design.
//
// 5. KEYBOARD FIX: KeyboardAvoidingView now comes from
//    react-native-keyboard-controller instead of react-native, and no
//    longer passes `undefined` as the Android behavior (which meant the
//    composer never moved at all on Android). Padding also now drops its
//    extra nav-bar clearance once the keyboard is visible, matching the
//    same fix already applied to the other chat screens.
//
// 6. AUDIO LIBRARY FIX (this pass): expo-av isn't installed anywhere in
//    this project (bundler error: "Unable to resolve expo-av") — the rest
//    of the app uses expo-audio instead. Recording logic rewritten to use
//    useAudioRecorder / AudioModule / RecordingPresets, matching
//    GuestMessagesScreen.tsx exactly.
//
// Backend endpoints used (all existing or new in customerCare.js):
//   POST /api/customer-care/guest-start        (existing)
//   GET  /api/customer-care/guest-messages/:id (existing)
//   POST /api/customer-care/guest-send         (existing)
//   POST /api/customer-care/guest-send-voice   (NEW — added to customerCare.js)

import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AudioModule, RecordingPresets, useAudioRecorder } from "expo-audio";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Keyboard,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const API = "https://zuno.ng/api";
const SESSION_KEY = "zuno_guest_session";
const DASHBOARD_ROUTE = "/dashboard";

type SupportMessage = {
  id?: number;
  public_id: string;
  sender_type: "guest" | "admin";
  message_body: string;
  created_at: string;
  message_type?: string;
  media_url?: string;
};

type SendState = "idle" | "sending" | "failed";

export default function SupportChatScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [startError, setStartError] = useState(false);
  const [startErrorMsg, setStartErrorMsg] = useState("");
  const [input, setInput] = useState("");
  const [sendState, setSendState] = useState<SendState>("idle");
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const listRef = useRef<FlatList>(null);

  // ── Voice recording state ──────────────────────────────────────────────
  const [isRecording, setIsRecording] = useState(false);
  const [isUploadingVoice, setIsUploadingVoice] = useState(false);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recordStartRef = useRef(0);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const pulseLoop = useRef<Animated.CompositeAnimation | null>(null);

  const startPulse = () => {
    pulseLoop.current = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.25, duration: 500, easing: Easing.ease, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 500, easing: Easing.ease, useNativeDriver: true }),
      ])
    );
    pulseLoop.current.start();
  };

  const stopPulse = () => {
    pulseLoop.current?.stop();
    pulseAnim.setValue(1);
  };

  const goBack = useCallback(() => {
    try {
      // @ts-ignore
      if (router.canGoBack && router.canGoBack()) router.back();
      else router.replace(DASHBOARD_ROUTE);
    } catch {
      router.replace(DASHBOARD_ROUTE);
    }
  }, [router]);

  // ── Keyboard visibility tracking (for the composer padding fix) ────────
  useEffect(() => {
    const showEvt = Platform.OS === "android" ? "keyboardDidShow" : "keyboardWillShow";
    const hideEvt = Platform.OS === "android" ? "keyboardDidHide" : "keyboardWillHide";
    const showSub = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  // ── Load session then start/find the support conversation ───────────────
  useEffect(() => {
    (async () => {
      setCheckingSession(true);
      try {
        const stored = await AsyncStorage.getItem(SESSION_KEY);
        console.log("[SupportChat] stored session:", stored ? "found" : "NOT FOUND");

        if (!stored) {
          console.warn("[SupportChat] No session — redirecting to dashboard");
          router.replace(DASHBOARD_ROUTE);
          return;
        }

        const parsed = JSON.parse(stored);
        const token = parsed?.token;
        console.log("[SupportChat] token:", token ? token.substring(0, 20) + "..." : "MISSING");

        if (!token) {
          console.warn("[SupportChat] Token missing in session object");
          router.replace(DASHBOARD_ROUTE);
          return;
        }

        setSessionToken(token);

        const res = await fetch(`${API}/customer-care/guest-start`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        });

        console.log("[SupportChat] guest-start status:", res.status);

        if (res.status === 401) {
          console.warn("[SupportChat] Token expired — clearing session");
          await AsyncStorage.removeItem(SESSION_KEY);
          router.replace(DASHBOARD_ROUTE);
          return;
        }

        const data = await res.json();
        console.log("[SupportChat] guest-start response:", JSON.stringify(data));

        if (data.success && data.conversation?.id) {
          setConversationId(data.conversation.id);
        } else {
          setStartError(true);
          setStartErrorMsg(data.message || "Could not start support chat.");
          setLoadingMessages(false);
        }
      } catch (e) {
        console.error("[SupportChat] start error:", e);
        setStartError(true);
        setStartErrorMsg("Network error. Please check your connection.");
        setLoadingMessages(false);
      }
      setCheckingSession(false);
    })();
  }, []);

  // ── Fetch messages ──────────────────────────────────────────────────────
  const fetchMessages = useCallback(async (silent = false) => {
    if (!conversationId || !sessionToken) return;
    try {
      const res = await fetch(
        `${API}/customer-care/guest-messages/${conversationId}`,
        { headers: { Authorization: `Bearer ${sessionToken}` } }
      );
      const data = await res.json();
      if (data.success) {
        setMessages(data.messages || []);
      }
    } catch (e) {
      console.warn("[SupportChat] fetchMessages error:", e);
    }
    if (!silent) setLoadingMessages(false);
  }, [conversationId, sessionToken]);

  useEffect(() => {
    if (!conversationId) return;
    fetchMessages();
    const interval = setInterval(() => fetchMessages(true), 4000);
    return () => clearInterval(interval);
  }, [conversationId, fetchMessages]);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 60);
    }
  }, [messages.length]);

  // ── Send text message ───────────────────────────────────────────────────
  const send = async () => {
    const text = input.trim();
    if (!text || !conversationId || !sessionToken || sendState === "sending") return;

    // Optimistic: show immediately
    const optimisticMsg: SupportMessage = {
      public_id: `optimistic_${Date.now()}`,
      sender_type: "guest",
      message_body: text,
      created_at: new Date().toISOString(),
      message_type: "text",
    };
    setMessages(prev => [...prev, optimisticMsg]);
    setInput("");
    setSendState("sending");

    try {
      const res = await fetch(`${API}/customer-care/guest-send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ conversation_id: conversationId, message: text }),
      });

      console.log("[SupportChat] send status:", res.status);
      const data = await res.json();
      console.log("[SupportChat] send response:", JSON.stringify(data));

      if (data.success) {
        setSendState("idle");
        fetchMessages(true); // refresh to get server-confirmed message
      } else {
        setSendState("failed");
        // Remove optimistic message on failure
        setMessages(prev => prev.filter(m => m.public_id !== optimisticMsg.public_id));
        setInput(text); // restore input so user can retry
        Alert.alert("Send Failed", data.message || "Could not send message. Please try again.");
      }
    } catch (e) {
      console.error("[SupportChat] send error:", e);
      setSendState("failed");
      setMessages(prev => prev.filter(m => m.public_id !== optimisticMsg.public_id));
      setInput(text);
      Alert.alert("Send Failed", "Network error. Please check your connection and try again.");
    }

    if (sendState === "failed") setSendState("idle");
  };

  // ── Voice recording ─────────────────────────────────────────────────────
  const startRecording = async () => {
    try {
      const status = await AudioModule.requestRecordingPermissionsAsync();
      if (!status.granted) {
        Alert.alert(
          "Microphone Permission Required",
          "Please allow microphone access in your device settings to send voice messages."
        );
        return;
      }

      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      recordStartRef.current = Date.now();
      setIsRecording(true);
      startPulse();
    } catch (e) {
      console.error("[SupportChat] startRecording error:", e);
      Alert.alert("Recording Error", "Could not start recording. Please try again.");
    }
  };

  const stopRecordingAndSend = async () => {
    if (!isRecording) return;
    setIsRecording(false);
    stopPulse();

    const heldMs = Date.now() - recordStartRef.current;
    try { await audioRecorder.stop(); } catch {}

    if (heldMs < 800) return; // treat as an accidental tap

    setIsUploadingVoice(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 300));
      const uri = audioRecorder.uri;

      if (!uri) {
        Alert.alert("Recording Error", "Could not save recording. Please try again.");
        setIsUploadingVoice(false);
        return;
      }

      // Upload voice note
      const formData = new FormData();
      formData.append("conversation_id", String(conversationId));
      formData.append("voice", {
        uri,
        type: "audio/m4a",
        name: `voice_${Date.now()}.m4a`,
      } as any);

      const res = await fetch(`${API}/customer-care/guest-send-voice`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionToken}` },
        body: formData,
      });

      const data = await res.json();
      console.log("[SupportChat] voice send response:", JSON.stringify(data));

      if (data.success) {
        fetchMessages(true);
      } else {
        Alert.alert("Upload Failed", data.message || "Could not send voice message. Please try again.");
      }
    } catch (e) {
      console.error("[SupportChat] stopRecording error:", e);
      Alert.alert("Upload Failed", "Network error sending voice message. Please try again.");
    }

    setIsUploadingVoice(false);
  };

  const cancelRecording = async () => {
    if (!isRecording) return;
    setIsRecording(false);
    stopPulse();
    try { await audioRecorder.stop(); } catch {}
  };

  // ── Render message ──────────────────────────────────────────────────────
  const renderMessage = ({ item }: { item: SupportMessage }) => {
    const isMe = item.sender_type === "guest";
    const isVoice = item.message_type === "voice" || item.message_type === "audio";
    const isOptimistic = item.public_id?.startsWith("optimistic_");

    return (
      <View style={[st.bubbleRow, isMe && st.bubbleRowMe]}>
        <View style={[st.bubble, isMe ? st.bubbleMe : st.bubbleThem]}>
          {isVoice ? (
            <View style={st.voiceBubble}>
              <Ionicons name="mic" size={15} color={isMe ? "#fff" : "#f97316"} />
              <Text style={[st.bubbleTxt, isMe && st.bubbleTxtMe]}> Voice message</Text>
            </View>
          ) : (
            <Text style={[st.bubbleTxt, isMe && st.bubbleTxtMe]}>{item.message_body}</Text>
          )}
          {isOptimistic && (
            <Text style={st.sendingLabel}>Sending...</Text>
          )}
        </View>
      </View>
    );
  };

  const hasText = input.trim().length > 0;
  const isBusy = sendState === "sending" || isUploadingVoice;

  // ── Render ──────────────────────────────────────────────────────────────
  return (
    <View style={st.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />

      {/* Header */}
      <View style={[st.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={goBack}
          style={st.headerBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={st.headerCenter}>
          <View style={st.headerIcon}>
            <Ionicons name="headset" size={16} color="#f97316" />
          </View>
          <View>
            <Text style={st.headerTitle}>Zuno Support</Text>
            <Text style={st.headerSub}>A real team member will respond</Text>
          </View>
        </View>
        <View style={{ width: 34 }} />
      </View>

      {/* Body */}
      {checkingSession || (loadingMessages && !startError) ? (
        <View style={st.center}>
          <ActivityIndicator color="#f97316" size="large" />
          <Text style={st.loadingTxt}>Connecting to support...</Text>
        </View>
      ) : startError ? (
        <View style={st.center}>
          <Ionicons name="alert-circle-outline" size={36} color="#ef4444" />
          <Text style={st.errorTxt}>Couldn't start a support chat.</Text>
          <Text style={st.errorSub}>{startErrorMsg || "Please try again in a moment."}</Text>
          <TouchableOpacity
            style={st.retryBtn}
            onPress={() => {
              setStartError(false);
              setLoadingMessages(true);
              setCheckingSession(true);
            }}
          >
            <Text style={st.retryBtnTxt}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          {/* Intro banner */}
          <View style={st.introBanner}>
            <Ionicons name="shield-checkmark" size={13} color="#f97316" />
            <Text style={st.introTxt}>
              You're connected. Tell us what you need help with — a real Zuno team member will respond.
            </Text>
          </View>

          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(m, i) => m.public_id || String(i)}
            renderItem={renderMessage}
            contentContainerStyle={{ padding: 14, paddingBottom: 20 }}
            ListEmptyComponent={
              <Text style={st.emptyTxt}>
                No messages yet. Type below to start the conversation.
              </Text>
            }
          />

          {/* Recording indicator */}
          {isRecording && (
            <View style={st.recordingBar}>
              <Animated.View style={[st.recordingDot, { transform: [{ scale: pulseAnim }] }]} />
              <Text style={st.recordingTxt}>Recording... tap ✕ to cancel or ✓ to send</Text>
              <TouchableOpacity onPress={cancelRecording} style={st.recordingCancel}>
                <Ionicons name="close-circle" size={26} color="#ef4444" />
              </TouchableOpacity>
              <TouchableOpacity onPress={stopRecordingAndSend} style={st.recordingSend}>
                <Ionicons name="checkmark-circle" size={26} color="#22c55e" />
              </TouchableOpacity>
            </View>
          )}

          {/* Composer */}
          <View style={[st.composerWrap, { paddingBottom: keyboardVisible ? 12 : Math.max(insets.bottom, 12) }]}>
            <View style={st.composerPill}>
              <TextInput
                style={st.input}
                placeholder="Type a message..."
                placeholderTextColor="#666"
                value={input}
                onChangeText={setInput}
                onSubmitEditing={send}
                returnKeyType="send"
                multiline
                maxLength={800}
                editable={!isBusy && !isRecording}
              />

              {/* Mic button — always visible when no text */}
              {!hasText && !isRecording && (
                <TouchableOpacity
                  style={[st.micBtn, isUploadingVoice && st.micBtnDim]}
                  onPress={startRecording}
                  disabled={isBusy}
                  activeOpacity={0.8}
                >
                  {isUploadingVoice ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Ionicons name="mic" size={18} color="#fff" />
                  )}
                </TouchableOpacity>
              )}

              {/* Send button — visible when there's text */}
              {hasText && (
                <TouchableOpacity
                  style={[st.sendBtn, (isBusy) && st.sendBtnDim]}
                  onPress={send}
                  disabled={isBusy}
                  activeOpacity={0.8}
                >
                  {sendState === "sending" ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Ionicons name="send" size={18} color="#fff" />
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0a0a0a" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#1c1c1c",
    backgroundColor: "#0a0a0a",
  },
  headerBtn: {
    width: 34, height: 34, borderRadius: 17,
    alignItems: "center", justifyContent: "center",
    backgroundColor: "#141414",
  },
  headerCenter: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerIcon: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: "rgba(249,115,22,0.14)",
    alignItems: "center", justifyContent: "center",
  },
  headerTitle: { color: "#fff", fontSize: 15.5, fontWeight: "800" },
  headerSub: { color: "#7a7a7a", fontSize: 11.5, marginTop: 1 },

  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 30, gap: 8 },
  loadingTxt: { color: "#666", fontSize: 13, marginTop: 8 },
  errorTxt: { color: "#fff", fontSize: 14.5, fontWeight: "700", marginTop: 6, textAlign: "center" },
  errorSub: { color: "#888", fontSize: 12.5, textAlign: "center" },
  retryBtn: {
    marginTop: 12, backgroundColor: "#f97316", borderRadius: 12,
    paddingHorizontal: 24, paddingVertical: 12,
  },
  retryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 14 },

  introBanner: {
    flexDirection: "row", alignItems: "flex-start", gap: 8,
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: "#1c1c1c",
  },
  introTxt: { color: "#888", fontSize: 12.5, flex: 1, lineHeight: 18 },

  emptyTxt: {
    color: "#555", fontSize: 13, textAlign: "center",
    marginTop: 40, paddingHorizontal: 20, lineHeight: 20,
  },

  bubbleRow: { flexDirection: "row", marginBottom: 10 },
  bubbleRowMe: { justifyContent: "flex-end" },
  bubble: { maxWidth: "80%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMe: { backgroundColor: "#f97316", borderBottomRightRadius: 4 },
  bubbleThem: {
    backgroundColor: "#161616", borderWidth: 1,
    borderColor: "#232323", borderBottomLeftRadius: 4,
  },
  bubbleTxt: { color: "#e8e8e8", fontSize: 14.5, lineHeight: 21 },
  bubbleTxtMe: { color: "#fff" },
  voiceBubble: { flexDirection: "row", alignItems: "center" },
  sendingLabel: { color: "rgba(255,255,255,0.5)", fontSize: 10, marginTop: 3 },

  recordingBar: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#1a0a0a", borderTopWidth: 1, borderTopColor: "#2a1a1a",
    paddingHorizontal: 16, paddingVertical: 12, gap: 10,
  },
  recordingDot: {
    width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444",
  },
  recordingTxt: { color: "#ef4444", fontSize: 12.5, flex: 1, fontWeight: "600" },
  recordingCancel: { padding: 4 },
  recordingSend: { padding: 4 },

  composerWrap: {
    paddingHorizontal: 12, paddingTop: 10,
    borderTopWidth: 1, borderTopColor: "#1c1c1c",
    backgroundColor: "#0a0a0a",
  },
  composerPill: {
    flexDirection: "row", alignItems: "flex-end",
    backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424",
    borderRadius: 24, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, gap: 8,
  },
  input: { flex: 1, color: "#fff", fontSize: 14.5, maxHeight: 110, paddingVertical: 8 },
  sendBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: "#f97316", alignItems: "center", justifyContent: "center",
  },
  sendBtnDim: { backgroundColor: "#3a2a1a" },
  micBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: "#2a2a2a", alignItems: "center", justifyContent: "center",
  },
  micBtnDim: { backgroundColor: "#1a1a1a" },
});