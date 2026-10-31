// app/support-chat.tsx
//
// Customer / guest Help chat. Everything that worked before is unchanged:
// send, voice notes, polling, keyboard fix, optimistic messages, back arrow,
// delete own message, clear chat.
//
// NEW in this version:
// PHOTOS, VIDEOS AND VOICE NOTES: send evidence to support with the paperclip
// (gallery or camera) or the mic. Support replies with photos / voice show in the chat.
//
// LIVE STATUS: under "Zuno Support" it shows a green "Online" when support has
// this chat open, and "typing..." while support is typing. The customer's own
// online / typing status is sent to the server so the admin sees it too.
//
// Backend endpoints used:
//   POST   /api/customer-care/guest-start
//   GET    /api/customer-care/guest-chat/:id
//   POST   /api/customer-care/guest-send
//   POST   /api/customer-care/guest-send-voice
//   DELETE /api/customer-care/guest-message/:public_id
//   POST   /api/customer-care/guest-clear
//   POST   /api/customer-care/guest-presence        (NEW)

import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AudioModule, RecordingPresets, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder } from "expo-audio";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Image,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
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
const ORIGIN = "https://zuno.ng";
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

function fmtSecs(n: number) {
  const s2 = Math.max(0, Math.floor(n));
  return Math.floor(s2 / 60) + ":" + String(s2 % 60).padStart(2, "0");
}

// Voice note player inside a bubble (play / pause + progress)
function VoiceBubble({ url, isMe, body }: { url: string; isMe: boolean; body: string }) {
  const player = useAudioPlayer({ uri: url });
  const status = useAudioPlayerStatus(player);
  const total = status.duration || 0;
  const cur = status.currentTime || 0;
  const fromBody = (body.match(/\((\d+:\d{2})\)/) || [])[1];

  useEffect(() => {
    if (status.didJustFinish) player.seekTo(0);
  }, [status.didJustFinish]);

  const toggle = () => {
    if (status.playing) player.pause();
    else player.play();
  };

  const pct = total > 0 ? Math.min(1, cur / total) : 0;
  const label = status.playing || cur > 0
    ? fmtSecs(cur)
    : total > 0 ? fmtSecs(total) : fromBody || "Voice";

  return (
    <View style={st.vRow}>
      <TouchableOpacity
        onPress={toggle}
        activeOpacity={0.8}
        style={[st.vPlay, isMe && { backgroundColor: "rgba(255,255,255,0.25)" }]}
      >
        <Ionicons name={status.playing ? "pause" : "play"} size={18} color="#fff" />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <View style={[st.vTrack, isMe && { backgroundColor: "rgba(255,255,255,0.3)" }]}>
          <View style={[st.vFill, { width: `${pct * 100}%` as any }, isMe && { backgroundColor: "#fff" }]} />
        </View>
        <Text style={[st.vTime, isMe && { color: "rgba(255,255,255,0.8)" }]}>{label}</Text>
      </View>
    </View>
  );
}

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

  // Photos / videos
  const [attachOpen, setAttachOpen] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [recSecs, setRecSecs] = useState(0);

  // ── Live status of Zuno Support ────────────────────────────────────────
  const [adminPresence, setAdminPresence] = useState<"typing" | "online" | null>(null);
  const typedAt = useRef(0);
  const lastPing = useRef(0);
  const inputTextRef = useRef("");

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

  // Back arrow: always the dashboard, never the welcome page.
  const goBack = useCallback(() => {
    router.replace(DASHBOARD_ROUTE as any);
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
          router.replace(DASHBOARD_ROUTE as any);
          return;
        }

        const parsed = JSON.parse(stored);
        const token = parsed?.token;
        console.log("[SupportChat] token:", token ? token.substring(0, 20) + "..." : "MISSING");

        if (!token) {
          console.warn("[SupportChat] Token missing in session object");
          router.replace(DASHBOARD_ROUTE as any);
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
          router.replace(DASHBOARD_ROUTE as any);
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
       `${API}/customer-care/guest-chat/${conversationId}`,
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

  // ── Live status: tell the server we are here, read whether support is ───
  useEffect(() => { inputTextRef.current = input; }, [input]);

  const pingPresence = useCallback(async () => {
    if (!conversationId || !sessionToken) return;
    lastPing.current = Date.now();
    const typing = Date.now() - typedAt.current < 4000 && inputTextRef.current.trim().length > 0;
    try {
      const res = await fetch(`${API}/customer-care/guest-presence`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ conversation_id: conversationId, typing }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setAdminPresence(data.typing ? "typing" : data.online ? "online" : null);
      }
    } catch {}
  }, [conversationId, sessionToken]);

  // Runs only while this screen is the one on display.
  useFocusEffect(
    useCallback(() => {
      if (!conversationId || !sessionToken) return;
      pingPresence();
      const iv = setInterval(pingPresence, 2500);
      return () => {
        clearInterval(iv);
        setAdminPresence(null);
      };
    }, [conversationId, sessionToken, pingPresence])
  );

  // ── Delete one of my own messages ───────────────────────────────────────
  const deleteMessage = (item: SupportMessage) => {
    if (item.sender_type !== "guest" || item.public_id.startsWith("optimistic_")) return;
    Alert.alert("Delete message?", "This message will be removed from your chat.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await fetch(
              `${API}/customer-care/guest-message/${item.public_id}?conversation_id=${conversationId}`,
              { method: "DELETE", headers: { Authorization: `Bearer ${sessionToken}` } }
            );
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.success) {
              setMessages(prev => prev.filter(m => m.public_id !== item.public_id));
            } else {
              Alert.alert("Could not delete", data.message || "Please try again.");
            }
          } catch {
            Alert.alert("Could not delete", "Check your connection and try again.");
          }
        },
      },
    ]);
  };

  // ── Clear the whole chat (from my view) ─────────────────────────────────
  const clearChat = () => {
    if (messages.length === 0) return;
    Alert.alert(
      "Clear chat?",
      "This clears the chat from your phone. Zuno support may keep a record of your enquiry.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await fetch(`${API}/customer-care/guest-clear`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${sessionToken}`,
                },
                body: JSON.stringify({ conversation_id: conversationId }),
              });
              const data = await res.json().catch(() => ({}));
              if (res.ok && data.success) setMessages([]);
              else Alert.alert("Could not clear chat", data.message || "Please try again.");
            } catch {
              Alert.alert("Could not clear chat", "Check your connection and try again.");
            }
          },
        },
      ]
    );
  };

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

  // ── Photos and videos ───────────────────────────────────────────────────
  const uploadMedia = async (file: { uri: string; type: string; name: string }) => {
    if (!conversationId || !sessionToken) return;
    setUploadingMedia(true);
    try {
      const fd = new FormData();
      fd.append("conversation_id", String(conversationId));
      fd.append("media", file as any);
      const res = await fetch(`${API}/customer-care/guest-send-media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionToken}` },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.message) setMessages(prev => [...prev, data.message]);
        fetchMessages(true);
      } else {
        Alert.alert("Not sent", data.message || `Error ${res.status}. Photos and videos must be under 20 MB.`);
      }
    } catch {
      Alert.alert("Not sent", "Network error. Check your connection and try again.");
    }
    setUploadingMedia(false);
  };

  const pickMedia = async (camera: boolean) => {
    setAttachOpen(false);
    await new Promise(r => setTimeout(r, 250));
    try {
      const perm = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Permission needed", camera ? "Allow camera access in your phone settings." : "Allow photo access in your phone settings.");
        return;
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images", "videos"], quality: 0.8, videoMaxDuration: 120 };
      const result = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled || !result.assets || !result.assets.length) return;
      const a = result.assets[0];
      const isVideo = a.type === "video";
      const mime = a.mimeType || (isVideo ? "video/mp4" : "image/jpeg");
      const ext = (mime.split("/")[1] || (isVideo ? "mp4" : "jpg")).replace("quicktime", "mov");
      await uploadMedia({ uri: a.uri, type: mime, name: a.fileName || `${isVideo ? "video" : "photo"}_${Date.now()}.${ext}` });
    } catch {
      Alert.alert("Could not open", "Please try again.");
    }
  };

  // ── Voice recording ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!isRecording) return;
    const iv = setInterval(() => setRecSecs(Math.floor((Date.now() - recordStartRef.current) / 1000)), 500);
    return () => clearInterval(iv);
  }, [isRecording]);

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
      setRecSecs(0);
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
      formData.append("duration_secs", String(Math.round(heldMs / 1000)));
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
    const mType = item.message_type || "text";
    const mUrl = item.media_url ? ORIGIN + item.media_url : "";

    return (
      <View style={[st.bubbleRow, isMe && st.bubbleRowMe]}>
        <TouchableOpacity
          activeOpacity={0.85}
          delayLongPress={350}
          onPress={() => {
            if (mType === "image" && mUrl) setViewerUrl(mUrl);
            else if (mType === "video" && mUrl) Linking.openURL(mUrl).catch(() => {});
          }}
          onLongPress={() => isMe && !isOptimistic && deleteMessage(item)}
          style={[st.bubble, isMe ? st.bubbleMe : st.bubbleThem]}
        >
          {isVoice && mUrl ? (
            <VoiceBubble url={mUrl} isMe={isMe} body={item.message_body || ""} />
          ) : mType === "image" && mUrl ? (
            <Image source={{ uri: mUrl }} style={st.photo} resizeMode="cover" />
          ) : mType === "video" && mUrl ? (
            <View style={st.videoCard}>
              <View style={[st.vPlay, isMe && { backgroundColor: "rgba(255,255,255,0.25)" }]}>
                <Ionicons name="play" size={18} color="#fff" />
              </View>
              <View>
                <Text style={[st.bubbleTxt, isMe && st.bubbleTxtMe, { fontWeight: "700" }]}>Video</Text>
                <Text style={[st.vTime, isMe && { color: "rgba(255,255,255,0.8)" }]}>Tap to play</Text>
              </View>
            </View>
          ) : isVoice ? (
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
        </TouchableOpacity>
      </View>
    );
  };

  const hasText = input.trim().length > 0;
  const isBusy = sendState === "sending" || isUploadingVoice || uploadingMedia;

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
            {adminPresence ? (
              <View style={st.liveRow}>
                <View style={st.liveDot} />
                <Text style={st.liveTxt}>{adminPresence === "typing" ? "typing..." : "Online"}</Text>
              </View>
            ) : (
              <Text style={st.headerSub}>A real team member will respond</Text>
            )}
          </View>
        </View>
        <TouchableOpacity
          onPress={clearChat}
          style={st.headerBtn}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityLabel="Clear chat"
        >
          <Ionicons name="trash-outline" size={19} color="#fff" />
        </TouchableOpacity>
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
              <Text style={st.recordingTxt}>Recording {fmtSecs(recSecs)}  ·  ✕ cancel  ✓ send</Text>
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
              <TouchableOpacity
                style={st.attachBtn}
                onPress={() => setAttachOpen(true)}
                disabled={isBusy || isRecording}
                activeOpacity={0.7}
              >
                {uploadingMedia ? (
                  <ActivityIndicator size="small" color="#f97316" />
                ) : (
                  <Ionicons name="attach" size={24} color={isBusy || isRecording ? "#555" : "#a8a5a0"} />
                )}
              </TouchableOpacity>
              <TextInput
                style={st.input}
                placeholder="Type a message..."
                placeholderTextColor="#666"
                value={input}
                onChangeText={(v) => {
                  setInput(v);
                  inputTextRef.current = v;
                  typedAt.current = Date.now();
                  if (Date.now() - lastPing.current > 1500) pingPresence();
                }}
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

      {/* Attach: photo / video */}
      <Modal visible={attachOpen} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setAttachOpen(false)}>
        <Pressable style={st.backdrop} onPress={() => setAttachOpen(false)} />
        <View style={[st.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 6 }]}>
          <View style={st.sheetHandle} />
          <Text style={st.sheetTitle}>Send a photo or video</Text>
          <Text style={st.sheetSub}>Show support what happened. Photos and videos help us judge fairly.</Text>
          <TouchableOpacity style={st.sheetRow} activeOpacity={0.6} onPress={() => pickMedia(false)}>
            <Ionicons name="images-outline" size={22} color="#f2f2f2" />
            <Text style={st.sheetRowTxt}>Photo or video from gallery</Text>
          </TouchableOpacity>
          <TouchableOpacity style={st.sheetRow} activeOpacity={0.6} onPress={() => pickMedia(true)}>
            <Ionicons name="camera-outline" size={22} color="#f2f2f2" />
            <Text style={st.sheetRowTxt}>Take a photo or video</Text>
          </TouchableOpacity>
          <TouchableOpacity style={st.sheetRow} activeOpacity={0.6} onPress={() => setAttachOpen(false)}>
            <Ionicons name="close-outline" size={22} color="#9a9a9a" />
            <Text style={[st.sheetRowTxt, { color: "#9a9a9a" }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </Modal>

      {/* Full-screen photo viewer */}
      <Modal visible={!!viewerUrl} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setViewerUrl(null)}>
        <View style={st.viewer}>
          {viewerUrl ? <Image source={{ uri: viewerUrl }} style={st.viewerImg} resizeMode="contain" /> : null}
          <TouchableOpacity
            style={[st.viewerClose, { top: insets.top + 12 }]}
            onPress={() => setViewerUrl(null)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
        </View>
      </Modal>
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
  liveRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 1 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#22c55e" },
  liveTxt: { color: "#22c55e", fontSize: 11.5, fontWeight: "700" },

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

  // photos, videos, voice player
  photo: { width: 220, height: 180, borderRadius: 12 },
  videoCard: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 150 },
  vRow: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 200 },
  vPlay: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  vTrack: { height: 4, borderRadius: 2, backgroundColor: "#333", overflow: "hidden" },
  vFill: { height: 4, borderRadius: 2, backgroundColor: "#f97316" },
  vTime: { color: "#8f8c86", fontSize: 11, marginTop: 4 },
  attachBtn: { width: 36, height: 40, alignItems: "center", justifyContent: "center", marginLeft: -8 },

  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.7)" },
  sheet: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    backgroundColor: "#141414", borderTopLeftRadius: 24, borderTopRightRadius: 24,
    borderWidth: 1, borderColor: "#242424", paddingHorizontal: 18, paddingTop: 10,
  },
  sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "#3a3a3c", marginBottom: 12 },
  sheetTitle: { color: "#fff", fontSize: 17, fontWeight: "800" },
  sheetSub: { color: "#8f8c86", fontSize: 12.5, lineHeight: 18, marginTop: 4, marginBottom: 8 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 16, height: 52 },
  sheetRowTxt: { color: "#f2f2f2", fontSize: 15.5 },

  viewer: { flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  viewerImg: { width: "100%", height: "100%" },
  viewerClose: {
    position: "absolute", right: 16, width: 40, height: 40, borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center",
  },
});