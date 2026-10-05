import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AudioModule,
  RecordingPresets,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { socketService } from "../services/socketService";
import { NOTIFY_SOUND_URI } from "./notifySound";
const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng"; // media files are served from static root, not /api
const SESSION_KEY = "zuno_guest_session";
const CHAT_BG_STORAGE_KEY = "zuno_guest_chat_bg_theme";

function mediaFullUrl(path?: string | null) {
  if (!path) return "";
  if (path.startsWith("http") || path.startsWith("file://")) return path;
  return ORIGIN + path;
}

// ─── Chat background themes ────────────────────────────────────────────────
const CHAT_BG_THEMES: { key: string; label: string; swatch: string; sheetBg: string; bubbleThemBg: string; textColor: string; mutedText: string; light: boolean }[] = [
  { key: "midnight", label: "Midnight (default)", swatch: "#111111", sheetBg: "#111111", bubbleThemBg: "#1e1e1e", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "charcoal",  label: "Charcoal",           swatch: "#1c1c1e", sheetBg: "#1c1c1e", bubbleThemBg: "#2a2a2c", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "navy",      label: "Navy",               swatch: "#0d1b2a", sheetBg: "#0d1b2a", bubbleThemBg: "#1b2c40", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "slate",     label: "Slate",              swatch: "#1f2937", sheetBg: "#1f2937", bubbleThemBg: "#374151", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "forest",    label: "Forest",             swatch: "#0d1f14", sheetBg: "#0d1f14", bubbleThemBg: "#193225", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "plum",      label: "Plum",               swatch: "#1a0e1f", sheetBg: "#1a0e1f", bubbleThemBg: "#2c1a33", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "warmgrey",  label: "Warm Grey",          swatch: "#1f1c1a", sheetBg: "#1f1c1a", bubbleThemBg: "#2e2a26", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "white",     label: "White",              swatch: "#ffffff", sheetBg: "#ffffff", bubbleThemBg: "#f0f0f0", textColor: "#111827", mutedText: "#6b7280", light: true },
];

// ─── Emoji picker data (no external package — plain unicode grid) ─────────
const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  { label: "Smileys", emojis: ["😀","😁","😂","🤣","😊","😇","🙂","🙃","😉","😍","🥰","😘","😋","😜","🤪","🤑","🤗","🤔","😐","😏","🙄","😬","😌","😴","🥵","🥶","😵","🤯","🥳","😎","🤓"] },
  { label: "Gestures", emojis: ["👍","👎","👌","✌️","🤞","🤟","🤙","👈","👉","👆","👇","☝️","👋","🙌","👏","🙏","✊","👊"] },
  { label: "Hearts",   emojis: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","💔","❣️","💕","💞","💓","💗","💖","💘"] },
  { label: "Objects",  emojis: ["🔥","✨","🎉","🎊","💯","✅","❌","⭐","🌟","💡","📌","📍","🔧","🔨","⚡","☀️","🌧️","🏠","🚗","⏰"] },
];

function fmtMsgTime(dateStr?: string) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  let hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${hours}:${minutes < 10 ? "0" : ""}${minutes} ${ampm}`;
}

// Groups consecutive messages by calendar day so a "Today" / "Yesterday" /
// date pill can be shown between groups, like WhatsApp.
function fmtDateSeparator(dateStr?: string) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-NG", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtVoiceDuration(secs?: number | null) {
  const s = Math.max(0, Math.round(secs || 0));
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

// ─── Avatar with automatic fallback ────────────────────────────────────────
function AvatarCircle({ uri, label, size, wrapStyle, fallbackStyle, initialStyle }: {
  uri?: string | null; label?: string; size: number;
  wrapStyle?: any; fallbackStyle?: any; initialStyle?: any;
}) {
  const [failed, setFailed] = useState(false);
  const showPhoto = !!uri && !failed;
  return (
    <View style={wrapStyle}>
      {showPhoto ? (
        <Image
          source={{ uri: uri! }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={[{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" }, fallbackStyle]}>
          <Text style={initialStyle}>{(label || "?")[0]?.toUpperCase()}</Text>
        </View>
      )}
    </View>
  );
}

// ─── Voice message player (one instance per voice bubble) ─────────────────
function VoiceMessagePlayer({ uri, durationSecs, isMe, mutedTextColor }: {
  uri: string; durationSecs?: number | null; isMe: boolean; mutedTextColor: string;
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

// ─── Conversation Detail ────────────────────────────────────────────────────
// Exported so other screens (e.g. post.tsx's Job Live "Chat with Artisan"
// button) can mount this exact, full-featured chat UI directly instead of
// duplicating a simpler one.
export function ConversationDetail({ visible, onClose, conversation, sessionToken }: {
  visible: boolean; onClose: () => void; conversation: any; sessionToken: string;
}) {
  const insetsCd = useSafeAreaInsets();
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [emojiTab, setEmojiTab] = useState(0);
  const [bgTheme, setBgTheme] = useState(CHAT_BG_THEMES[0]);
  const [actionMsg, setActionMsg] = useState<any>(null);
  const [replyTo, setReplyTo] = useState<any>(null);
  const [viewImage, setViewImage] = useState<string | null>(null);
  const [otherTyping, setOtherTyping] = useState(false);
  const listRef = useRef<FlatList>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLight = !!bgTheme.light;
  const hasText = !!input.trim();

  // Tracks whether the user is scrolled near the bottom of the chat. Only
  // auto-scroll when true — otherwise someone scrolled up to reread/copy an
  // older message gets yanked back down every time a poll or image-load
  // changes the list's content size.
  const isNearBottomRef = useRef(true);
  const handleListScroll = (e: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distanceFromBottom = contentSize.height - contentOffset.y - layoutMeasurement.height;
    isNearBottomRef.current = distanceFromBottom < 100;
  };

  // ── Voice recording (press-and-hold mic) ─────────────────────────────────
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const recordStartRef = useRef(0);

  useEffect(() => {
    let iv: ReturnType<typeof setInterval> | undefined;
    if (isRecording) {
      setRecordSecs(0);
      iv = setInterval(() => setRecordSecs(s => s + 1), 1000);
    }
    return () => { if (iv) clearInterval(iv); };
  }, [isRecording]);

  // Load the saved background theme once on mount
  useEffect(() => {
    AsyncStorage.getItem(CHAT_BG_STORAGE_KEY).then(saved => {
      if (saved) {
        const found = CHAT_BG_THEMES.find(t => t.key === saved);
        if (found) setBgTheme(found);
      }
    }).catch(() => {});
  }, []);

  const selectBgTheme = (theme: typeof CHAT_BG_THEMES[number]) => {
    setBgTheme(theme);
    AsyncStorage.setItem(CHAT_BG_STORAGE_KEY, theme.key).catch(() => {});
    setShowBgPicker(false);
  };

 useEffect(() => {
    if (!visible || !conversation) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`${API}/guest/conversations/${conversation.public_id}`, {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        const data = await res.json();
        if (!cancelled && data.success) setMessages(data.messages || []);
        fetch(`${API}/guest/conversations/${conversation.public_id}/read`, {
          method: "POST",
          headers: { Authorization: `Bearer ${sessionToken}` },
        }).catch(() => {});
      } catch {}
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [visible, conversation]);

  useEffect(() => {
    if (!visible || !conversation?.job_id) return;
    (socketService as any).joinJobRoom?.(conversation.job_id);
    // Join the same chat room the artisan side listens on, so replies push
    // here live instead of only showing up on the next 4s poll. Guarded —
    // if the backend hasn't included `room` on this conversation payload
    // yet, this simply no-ops and the existing polling still covers us,
    // so nothing breaks either way.
    if (conversation?.room) {
      socketService.joinChatRoom(conversation.room);
    }
    const unsubMsg = socketService.onChatMessage((msg: any) => {
      if (msg.conversation_public_id !== conversation.public_id) return;
      if (msg.sender_type === "guest") return; // skip echo of our own optimistic message
      setMessages(prev => {
        if (prev.some(m => m.public_id === msg.public_id)) return prev;
        return [...prev, msg];
      });
    });
    const unsubTyping = socketService.onTyping((data: any) => {
      if (String(data?.job_id) === String(conversation.job_id) && data?.sender_type !== "guest") {
        setOtherTyping(!!data.typing);
      }
    });
    return () => { unsubMsg?.(); unsubTyping?.(); };
  }, [visible, conversation?.job_id]);

  // ── Poll for new messages every few seconds while the chat is open ───────
  // Only calls setMessages when something actually changed (length or last
  // message id differs) — avoids re-rendering the whole list every 4s while
  // the user might be mid-type, which was slowing keyboard response.
  useEffect(() => {
    if (!visible || !conversation) return;
    const interval = setInterval(() => {
      fetch(`${API}/guest/conversations/${conversation.public_id}`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      })
        .then(r => r.json())
        .then(d => {
          if (!d.success) return;
          const next = d.messages || [];
          setMessages(prev => {
            const prevLast = prev[prev.length - 1];
            const nextLast = next[next.length - 1];
            if (prev.length === next.length && prevLast?.public_id === nextLast?.public_id && prevLast?.is_read === nextLast?.is_read) {
              return prev;
            }
            return next;
          });
        })
        .catch(() => {});
    }, 4000);
    return () => clearInterval(interval);
  }, [visible, conversation, sessionToken]);

  // Auto-scroll only when the user is already near the bottom (or this is
  // the first load) — never yanks them down while they're reading history.
  useEffect(() => {
    if (!loading && isNearBottomRef.current) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [messages.length, loading]);

 const notifyTyping = (isTyping: boolean) => {
    if (!conversation?.job_id) return;
    socketService.emitTyping(conversation.job_id, isTyping, "guest");
  };

  const handleInputChange = (text: string) => {
    setInput(text);
    notifyTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => notifyTyping(false), 2000);
  };

  const send = async () => {
    if (!input.trim() || sending || !conversation) return;
    setSending(true);
    const typed = input.trim();
    const text = replyTo
      ? `↩️ ${(replyTo.message_body || "").slice(0, 80)}\n${typed}`
      : typed;
    setInput("");
    setReplyTo(null);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    notifyTyping(false);
    isNearBottomRef.current = true;
    setMessages(prev => [...prev, {
      public_id: `temp_${Date.now()}`,
      sender_type: "guest",
      message_type: "text",
      message_body: text,
      created_at: new Date().toISOString(),
    }]);
    try {
      await fetch(`${API}/guest/conversations/${conversation.public_id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ message: text }),
      });
    } catch {}
    setSending(false);
  };

  // ── Media upload (image / voice / file) — shared by all three pickers ────
 const uploadMedia = async (localUri: string, mimeType: string, fileName: string, kind: "image" | "voice" | "file", durationSecs?: number) => {
    if (!conversation) return;
    const tempId = `temp_${Date.now()}`;
    const fallback = kind === "image" ? "📷 Photo" : kind === "voice" ? "🎤 Voice message" : `📎 ${fileName}`;
    isNearBottomRef.current = true;
    setMessages(prev => [...prev, {
      public_id: tempId,
      sender_type: "guest",
      message_type: kind,
      message_body: fallback,
      media_url: localUri,
      media_mime: mimeType,
      media_duration_secs: durationSecs || null,
      media_filename: fileName,
      created_at: new Date().toISOString(),
    }]);
    try {
      // expo-file-system's uploadAsync does a native multipart upload — this
      // avoids the JS fetch()+FormData bridge, which throws "Unsupported
      // FormDataPart implementation" under React Native's New Architecture.
      const params: Record<string, string> = {};
      if (durationSecs) params.duration_secs = String(Math.round(durationSecs));
      const uploadRes = await FileSystem.uploadAsync(
        `${API}/guest/conversations/${conversation.public_id}/messages/media`,
        localUri,
        {
          httpMethod: "POST",
          uploadType: 1,
          fieldName: "media",
          mimeType: mimeType || "application/octet-stream",
          parameters: params,
          headers: { Authorization: `Bearer ${sessionToken}` },
        }
      );
      let data: any = {};
      try { data = JSON.parse(uploadRes.body); } catch {}
      if (uploadRes.status >= 200 && uploadRes.status < 300 && data.success) {
        setMessages(prev => prev.map(m => m.public_id === tempId ? data.message : m));
      } else {
        setMessages(prev => prev.filter(m => m.public_id !== tempId));
        Alert.alert("Upload failed", data.message || `Server returned status ${uploadRes.status}.`);
      }
    } catch (err: any) {
      console.error("[uploadMedia] real error:", err);
      setMessages(prev => prev.filter(m => m.public_id !== tempId));
      Alert.alert("Upload failed", err?.message ? String(err.message) : "Unknown error — see console.");
    }
  };

 const pickImage = async () => {
    setShowAttachMenu(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert("Permission needed", "Please allow photo library access in your device settings."); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (!result.canceled && result.assets?.[0]) {
      const a = result.assets[0];
      uploadMedia(a.uri, a.mimeType || "image/jpeg", a.fileName || `photo_${Date.now()}.jpg`, "image");
    }
  };

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) { Alert.alert("Permission needed", "Please allow camera access in your device settings."); return; }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!result.canceled && result.assets?.[0]) {
      const a = result.assets[0];
      uploadMedia(a.uri, a.mimeType || "image/jpeg", a.fileName || `photo_${Date.now()}.jpg`, "image");
    }
  };

  const pickDocument = async () => {
    setShowAttachMenu(false);
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (result.canceled) return;
    const a = result.assets?.[0];
    if (a) uploadMedia(a.uri, a.mimeType || "application/octet-stream", a.name || `file_${Date.now()}`, "file");
  };

  // ── Voice recording handlers (press-and-hold mic button) ─────────────────
  const startRecording = async () => {
    try {
      const status = await AudioModule.requestRecordingPermissionsAsync();
      if (!status.granted) { Alert.alert("Permission needed", "Please allow microphone access in your device settings."); return; }
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      recordStartRef.current = Date.now();
      setIsRecording(true);
    } catch {
      Alert.alert("Could not start recording", "Please try again.");
    }
  };

  const stopAndSendRecording = async () => {
    if (!isRecording) return;
    setIsRecording(false);
    const heldMs = Date.now() - recordStartRef.current;
    try { await audioRecorder.stop(); } catch {}
    if (heldMs < 800) return; // too short — accidental tap
    // Wait for recorder to flush the file to disk
    await new Promise(resolve => setTimeout(resolve, 300));
    const uri = audioRecorder.uri;
    if (!uri) { Alert.alert("Recording failed", "Could not save voice message. Please try again."); return; }
    uploadMedia(uri, "audio/mp4", `voice_${Date.now()}.m4a`, "voice", Math.round(heldMs / 1000));
  };

  const cancelRecording = async () => {
    if (!isRecording) return;
    setIsRecording(false);
    try { await audioRecorder.stop(); } catch {}
  };

  // ── Message actions: reply, copy, delete ─────────────────────────────────
  const startReply = (m: any) => { setActionMsg(null); setReplyTo(m); };
  const copyMessage = async (m: any) => {
    setActionMsg(null);
    await Clipboard.setStringAsync(m.message_body || "");
  };
  const confirmDeleteFromMenu = (m: any) => {
    setActionMsg(null);
    deleteMessage(m.public_id);
  };

  const deleteMessage = (messagePublicId: string) => {
    if (!conversation || !messagePublicId || messagePublicId.startsWith("temp_")) return;
    Alert.alert("Delete message?", "This message will be removed for both of you.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setMessages(prev => prev.filter(m => m.public_id !== messagePublicId));
          fetch(`${API}/guest/conversations/${conversation.public_id}/messages/${messagePublicId}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${sessionToken}` },
          }).catch(() => {});
        },
      },
    ]);
  };

  const clearChat = () => {
    setShowMoreMenu(false);
    if (!conversation) return;
    Alert.alert("Clear chat?", "All messages in this conversation will be deleted for both of you. This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: () => {
          setMessages([]);
          fetch(`${API}/guest/conversations/${conversation.public_id}/messages`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${sessionToken}` },
          }).catch(() => {});
        },
      },
    ]);
  };

  const blockContact = () => {
    setShowMoreMenu(false);
    if (!conversation) return;
    Alert.alert(
      "Block this contact?",
      `You and ${conversation.artisan_name || "this contact"} will no longer be able to send each other messages in this conversation.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block",
          style: "destructive",
          onPress: async () => {
            try {
              await fetch(`${API}/guest/conversations/${conversation.public_id}/block`, {
                method: "POST",
                headers: { Authorization: `Bearer ${sessionToken}` },
              });
              Alert.alert("Blocked", "This contact has been blocked.");
              onClose();
            } catch {
              Alert.alert("Error", "Could not block this contact. Please try again.");
            }
          },
        },
      ]
    );
  };

  if (!conversation) return null;

  // ── Render one row: optional date separator + the bubble itself ─────────
  const renderMessage = ({ item: m, index: i }: { item: any; index: number }) => {
    const isMe = m.sender_type === "guest";
    const isPending = typeof m.public_id === "string" && m.public_id.startsWith("temp_");
    const dateKey = m.created_at ? new Date(m.created_at).toDateString() : "";
    const prevDateKey = i > 0 && messages[i - 1]?.created_at ? new Date(messages[i - 1].created_at).toDateString() : "";
    const showSeparator = !!dateKey && dateKey !== prevDateKey;

    return (
      <Fragment>
        {showSeparator && (
          <View style={cd.dateSeparatorRow}>
            <Text style={[cd.dateSeparatorTxt, isLight && cd.dateSeparatorTxtLight]}>{fmtDateSeparator(m.created_at)}</Text>
          </View>
        )}
        <TouchableOpacity
          activeOpacity={0.8}
          onLongPress={() => setActionMsg(m)}
          style={[cd.bubbleRow, isMe && cd.bubbleRowMe]}
        >
          <View style={[cd.bubble, isMe ? cd.bubbleMe : [cd.bubbleThem, { backgroundColor: bgTheme.bubbleThemBg }], m.message_type === "image" && cd.bubbleImageWrap]}>
            {m.message_type === "image" ? (
              <TouchableOpacity onPress={() => setViewImage(mediaFullUrl(m.media_url))}>
                <Image source={{ uri: mediaFullUrl(m.media_url) }} style={cd.bubbleImage} resizeMode="cover" />
              </TouchableOpacity>
            ) : m.message_type === "voice" ? (
              <VoiceMessagePlayer
                uri={mediaFullUrl(m.media_url)}
                durationSecs={m.media_duration_secs}
                isMe={isMe}
                mutedTextColor={bgTheme.mutedText}
              />
            ) : m.message_type === "file" ? (
              <TouchableOpacity style={cd.fileChip} onPress={() => Linking.openURL(mediaFullUrl(m.media_url)).catch(() => {})}>
                <Ionicons name="document-text-outline" size={22} color={isMe ? "#fff" : bgTheme.textColor} />
                <Text style={[cd.fileChipTxt, !isMe && { color: bgTheme.textColor }]} numberOfLines={1}>{m.media_filename || "File"}</Text>
              </TouchableOpacity>
            ) : (
              <Text style={[cd.bubbleTxt, !isMe && { color: bgTheme.textColor }]}>{m.message_body}</Text>
            )}
            <View style={cd.bubbleMetaRow}>
              <Text style={[cd.bubbleTime, !isMe && { color: bgTheme.mutedText }]}>{fmtMsgTime(m.created_at)}</Text>
              {isMe && (
                <Ionicons
                  name={isPending ? "time-outline" : m.is_read ? "checkmark-done" : "checkmark"}
                  size={14}
                  color={isPending ? "rgba(255,255,255,0.75)" : m.is_read ? "#38bdf8" : "rgba(255,255,255,0.8)"}
                  style={{ marginLeft: 4 }}
                />
              )}
            </View>
          </View>
        </TouchableOpacity>
      </Fragment>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={[cd.sheet, { backgroundColor: bgTheme.sheetBg }]}>
        <StatusBar barStyle={isLight ? "dark-content" : "light-content"} />
        <View style={[cd.header, { paddingTop: insetsCd.top + 12 }, isLight && cd.headerLight]}>
          <View style={cd.headerLeft}>
           <AvatarCircle
  uri={mediaFullUrl(conversation.profile_photo)}
label={conversation.artisan_name}
              size={34}
              fallbackStyle={cd.headerAvatarFallback}
              initialStyle={cd.headerAvatarInitial}
            />
           <View>
              <Text style={[cd.headerTitle, isLight && cd.headerTitleLight]}>{conversation.artisan_name}</Text>
              {otherTyping && <Text style={cd.typingTxt}>typing…</Text>}
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TouchableOpacity onPress={() => setShowBgPicker(v => !v)} style={[cd.iconBtn, isLight && cd.iconBtnLight]}>
              <Ionicons name="color-palette-outline" size={19} color={isLight ? "#374151" : "#ccc"} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowMoreMenu(v => !v)} style={[cd.iconBtn, isLight && cd.iconBtnLight]}>
              <Ionicons name="ellipsis-vertical" size={19} color={isLight ? "#374151" : "#ccc"} />
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} style={[cd.closeBtn, isLight && cd.closeBtnLight]}>
              <Ionicons name="close" size={24} color={isLight ? "#111827" : "#fff"} />
            </TouchableOpacity>
          </View>
        </View>

        {showMoreMenu && (
          <View style={[cd.moreMenu, { top: insetsCd.top + 58 }, isLight && cd.moreMenuLight]}>
            <TouchableOpacity style={cd.moreMenuItem} onPress={clearChat}>
              <Ionicons name="trash-outline" size={17} color="#ef4444" />
              <Text style={cd.moreMenuItemDangerTxt}>Clear Chat</Text>
            </TouchableOpacity>
            <TouchableOpacity style={cd.moreMenuItem} onPress={blockContact}>
              <Ionicons name="ban-outline" size={17} color="#ef4444" />
              <Text style={cd.moreMenuItemDangerTxt}>Block Contact</Text>
            </TouchableOpacity>
          </View>
        )}

        {showBgPicker && (
          <View style={[cd.bgPickerRow, isLight && cd.bgPickerRowLight]}>
            {CHAT_BG_THEMES.map(theme => (
              <TouchableOpacity
                key={theme.key}
                onPress={() => selectBgTheme(theme)}
                style={[
                  cd.bgSwatch,
                  { backgroundColor: theme.swatch },
                  theme.light && cd.bgSwatchBorder,
                  bgTheme.key === theme.key && cd.bgSwatchActive,
                ]}
              >
                {bgTheme.key === theme.key && (
                  <Ionicons name="checkmark" size={16} color={theme.light ? "#111827" : "#fff"} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        )}

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? insetsCd.top + 56 : 0}
        >
          {loading ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="#f97316" />
            </View>
          ) : (
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(m, i) => m.public_id ?? String(i)}
              renderItem={renderMessage}
              style={cd.messagesArea}
              contentContainerStyle={{ padding: 14 }}
              onScroll={handleListScroll}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={[cd.emptyTxt, isLight && cd.emptyTxtLight]}>No messages yet. Say hello 👋</Text>}
              removeClippedSubviews={Platform.OS === "android"}
              initialNumToRender={20}
              maxToRenderPerBatch={20}
              windowSize={10}
            />
          )}

          {replyTo && (
            <View style={[cd.replyBanner, isLight && cd.replyBannerLight]}>
              <View style={{ flex: 1 }}>
                <Text style={[cd.replyBannerLabel, isLight && cd.replyBannerLabelLight]}>Replying to</Text>
                <Text style={[cd.replyBannerTxt, isLight && cd.replyBannerTxtLight]} numberOfLines={1}>{replyTo.message_body}</Text>
              </View>
              <TouchableOpacity onPress={() => setReplyTo(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close" size={18} color={isLight ? "#374151" : "#ccc"} />
              </TouchableOpacity>
            </View>
          )}

          {isRecording && (
            <View style={cd.recordingBanner}>
              <View style={cd.recordingDot} />
              <Text style={cd.recordingTxt}>Recording  {fmtVoiceDuration(recordSecs)}</Text>
              <TouchableOpacity onPress={cancelRecording}><Text style={cd.recordingCancelTxt}>Cancel</Text></TouchableOpacity>
            </View>
          )}

          {showEmojiPicker && (
            <View style={[cd.emojiPanel, isLight && cd.emojiPanelLight]}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={cd.emojiTabsRow}>
                {EMOJI_GROUPS.map((g, idx) => (
                  <TouchableOpacity key={g.label} onPress={() => setEmojiTab(idx)} style={[cd.emojiTabBtn, emojiTab === idx && cd.emojiTabBtnActive]}>
                    <Text style={[cd.emojiTabTxt, isLight && cd.emojiTabTxtLight]}>{g.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <ScrollView contentContainerStyle={cd.emojiGrid}>
                {EMOJI_GROUPS[emojiTab].emojis.map((e, idx) => (
                  <TouchableOpacity key={idx} onPress={() => setInput(prev => prev + e)} style={cd.emojiCell}>
                    <Text style={cd.emojiChar}>{e}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {showAttachMenu && (
            <View style={[cd.attachMenu, isLight && cd.attachMenuLight]}>
              <TouchableOpacity style={cd.attachMenuItem} onPress={pickImage}>
                <View style={[cd.attachMenuIcon, { backgroundColor: "#8b5cf6" }]}><Ionicons name="image" size={18} color="#fff" /></View>
                <Text style={[cd.attachMenuTxt, isLight && cd.attachMenuTxtLight]}>Photo</Text>
              </TouchableOpacity>
              <TouchableOpacity style={cd.attachMenuItem} onPress={pickDocument}>
                <View style={[cd.attachMenuIcon, { backgroundColor: "#3b82f6" }]}><Ionicons name="document" size={18} color="#fff" /></View>
                <Text style={[cd.attachMenuTxt, isLight && cd.attachMenuTxtLight]}>Document</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={[cd.inputRow, isLight && cd.inputRowLight, { paddingBottom: Math.max(insetsCd.bottom, 12) }]}>
            <View style={[cd.inputBox, isLight && cd.inputBoxLight]}>
              <TextInput
                style={[cd.inputBoxText, isLight && cd.inputBoxTextLight]}
                placeholder="Type a message..."
                placeholderTextColor={isLight ? "#9ca3af" : "#666"}
                value={input}
                onChangeText={setInput}
                multiline
              />
              <View style={cd.inputBoxIconsRow}>
                <TouchableOpacity onPress={() => { setShowEmojiPicker(v => !v); setShowAttachMenu(false); }} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                  <Ionicons name="happy-outline" size={22} color={showEmojiPicker ? "#f97316" : isLight ? "#6b7280" : "#9ca3af"} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setShowAttachMenu(v => !v); setShowEmojiPicker(false); }} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                  <Ionicons name="attach" size={22} color={showAttachMenu ? "#f97316" : isLight ? "#6b7280" : "#9ca3af"} />
                </TouchableOpacity>
                <TouchableOpacity onPress={takePhoto} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                  <Ionicons name="camera-outline" size={22} color={isLight ? "#6b7280" : "#9ca3af"} />
                </TouchableOpacity>
              </View>
            </View>
            <TouchableOpacity
              style={[cd.sendBtn, isRecording && cd.sendBtnRecording]}
              onPress={hasText ? send : undefined}
              onPressIn={!hasText ? startRecording : undefined}
              onPressOut={!hasText ? stopAndSendRecording : undefined}
              disabled={sending}
            >
              <Ionicons name={hasText ? "send" : "mic"} size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>

        {actionMsg && (
          <Modal visible transparent animationType="fade" onRequestClose={() => setActionMsg(null)}>
            <TouchableOpacity style={cd.actionOverlay} activeOpacity={1} onPress={() => setActionMsg(null)}>
              <View style={[cd.actionMenu, isLight && cd.actionMenuLight]}>
                <TouchableOpacity style={cd.actionMenuItem} onPress={() => startReply(actionMsg)}>
                  <Ionicons name="arrow-undo-outline" size={18} color={isLight ? "#111827" : "#fff"} />
                  <Text style={[cd.actionMenuTxt, isLight && cd.actionMenuTxtLight]}>Reply</Text>
                </TouchableOpacity>
                <TouchableOpacity style={cd.actionMenuItem} onPress={() => copyMessage(actionMsg)}>
                  <Ionicons name="copy-outline" size={18} color={isLight ? "#111827" : "#fff"} />
                  <Text style={[cd.actionMenuTxt, isLight && cd.actionMenuTxtLight]}>Copy</Text>
                </TouchableOpacity>
                <TouchableOpacity style={cd.actionMenuItem} onPress={() => confirmDeleteFromMenu(actionMsg)}>
                  <Ionicons name="trash-outline" size={18} color="#ef4444" />
                  <Text style={[cd.actionMenuTxt, { color: "#ef4444" }]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </Modal>
        )}

        {viewImage && (
          <Modal visible transparent animationType="fade" onRequestClose={() => setViewImage(null)}>
            <TouchableOpacity style={cd.imageViewerOverlay} activeOpacity={1} onPress={() => setViewImage(null)}>
              <Image source={{ uri: viewImage }} style={cd.imageViewerImg} resizeMode="contain" />
              <TouchableOpacity style={cd.imageViewerClose} onPress={() => setViewImage(null)}>
                <Ionicons name="close" size={26} color="#fff" />
              </TouchableOpacity>
            </TouchableOpacity>
          </Modal>
        )}
      </View>
    </Modal>
  );
}

// ─── Main Screen ─────────────────────────────────────────────────────────────
interface GuestMessagesScreenProps { visible: boolean; onClose: () => void; }

export default function GuestMessagesScreen({ visible, onClose }: GuestMessagesScreenProps) {
  const insets = useSafeAreaInsets();

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [phone, setPhone] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");

  const [conversations, setConversations] = useState<any[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeConv, setActiveConv] = useState<any | null>(null);
  

  const [notifySoundPath, setNotifySoundPath] = useState<string | null>(null);

  useEffect(() => {
    const base64Data = NOTIFY_SOUND_URI.split(",")[1];
    const fileUri = FileSystem.cacheDirectory + "notify_sound.wav";
    FileSystem.writeAsStringAsync(fileUri, base64Data, {
      encoding: FileSystem.EncodingType.Base64,
    })
      .then(() => setNotifySoundPath(fileUri))
      .catch(() => setNotifySoundPath(null));
  }, []);

  const notifyPlayer = useAudioPlayer(notifySoundPath);
  const [incomingBanner, setIncomingBanner] = useState<{ name: string; text: string; conv: any } | null>(null);
  const bannerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showIncomingBanner = (name: string, text: string, conv: any) => {
    setIncomingBanner({ name, text, conv });
    if (bannerTimeoutRef.current) clearTimeout(bannerTimeoutRef.current);
    bannerTimeoutRef.current = setTimeout(() => setIncomingBanner(null), 3000);
  };

  const playIncomingPeep = () => {
    if (!notifySoundPath) return;
    try {
      notifyPlayer.seekTo(0);
      notifyPlayer.play();
    } catch {}
  };

  useEffect(() => {
    if (!visible) return;
    (async () => {
      setCheckingSession(true);
      try {
        const stored = await AsyncStorage.getItem(SESSION_KEY);
        if (stored) {
          const { token } = JSON.parse(stored);
          const res = await fetch(`${API}/guest/session`, { headers: { Authorization: `Bearer ${token}` } });
          const data = await res.json();
          if (data.authenticated) {
            setSessionToken(token);
            fetchConversations(token);
          } else {
            await AsyncStorage.removeItem(SESSION_KEY);
          }
        }
      } catch {}
      setCheckingSession(false);
    })();
  }, [visible]);

  const fetchConversations = async (token: string) => {
    setLoadingConvs(true);
    try {
      const res = await fetch(`${API}/guest/conversations`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) setConversations(data.conversations || []);
    } catch {}
    setLoadingConvs(false);
  };

useEffect(() => {
    if (!visible || !sessionToken) return;
    conversations.forEach(c => { if (c.room) socketService.joinChatRoom(c.room); });
  }, [visible, sessionToken, conversations.length]);

  useEffect(() => {
    if (!visible || !sessionToken) return;

    const unsubMsg = socketService.onChatMessage((msg: any) => {
      if (msg.sender_type === "guest") return;
      const isCurrentlyOpen = activeConv?.public_id === msg.conversation_public_id;

      setConversations(prev => {
        let matched: any = null;
        let next = prev.map(c => {
          if (c.public_id !== msg.conversation_public_id) return c;
          matched = c;
          return {
            ...c,
            last_message: msg.message_body || (c as any).last_message,
            last_message_time: msg.created_at || new Date().toISOString(),
            guest_unread_count: isCurrentlyOpen ? 0 : ((c as any).guest_unread_count || 0) + 1,
          };
        });

        if (!matched) {
          fetchConversations(sessionToken);
          return prev;
        }

        const idx = next.findIndex(c => c.public_id === msg.conversation_public_id);
        if (idx > 0) {
          const [moved] = next.splice(idx, 1);
          next.unshift(moved);
        }

       if (!isCurrentlyOpen) {
          playIncomingPeep();
          showIncomingBanner(matched.artisan_name, msg.message_body || "📎 Attachment", { ...matched });
        }
        return next;
      });
    });

    return () => unsubMsg?.();
  }, [visible, sessionToken, activeConv]);

  const onRefresh = async () => {
    if (!sessionToken) return;
    setRefreshing(true);
    await fetchConversations(sessionToken);
    setRefreshing(false);
  };

  const verifyPhone = async () => {
    if (!phone.trim()) { setError("Please enter your phone number."); return; }
    setVerifying(true);
    setError("");
    try {
      const res = await fetch(`${API}/guest/access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ token: data.session_token, expires_at: data.expires_at }));
        setSessionToken(data.session_token);
        fetchConversations(data.session_token);
      } else {
        setError(data.message || "Phone number not found. Please enter the phone number used when posting your job.");
      }
    } catch {
      setError("Could not connect. Please check your internet and try again.");
    }
    setVerifying(false);
  };

  const logout = async () => {
    await AsyncStorage.removeItem(SESSION_KEY);
    setSessionToken(null);
    setConversations([]);
    setPhone("");
  };

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={ms.root}>
        <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />

        {activeConv && sessionToken && (
          <ConversationDetail
            visible={!!activeConv}
            onClose={() => setActiveConv(null)}
            conversation={activeConv}
            sessionToken={sessionToken}
          />
        )}

        <View style={[ms.header, { paddingTop: insets.top + 10 }]}>
          <Text style={ms.headerTitle}>Messages</Text>
          <TouchableOpacity style={ms.closeIconBtn} onPress={onClose} activeOpacity={0.8}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
        </View>

        {incomingBanner && (
          <TouchableOpacity
            style={ms.incomingBanner}
            activeOpacity={0.85}
            onPress={() => { setActiveConv(incomingBanner.conv); setIncomingBanner(null); }}
          >
            <Ionicons name="chatbubble-ellipses" size={16} color="#fff" />
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={ms.incomingBannerName}>{incomingBanner.name}</Text>
              <Text style={ms.incomingBannerTxt} numberOfLines={1}>{incomingBanner.text}</Text>
            </View>
          </TouchableOpacity>
        )}

        {checkingSession ? (
          <View style={ms.center}>
            <ActivityIndicator color="#f97316" size="large" />
          </View>
        ) : !sessionToken ? (
          <View style={ms.accessBox}>
            <View style={ms.accessIconRing}>
              <Ionicons name="lock-closed" size={28} color="#f97316" />
            </View>
            <Text style={ms.accessTitle}>Access My Jobs</Text>
            <Text style={ms.accessSub}>Enter the phone number you used when posting your job request.</Text>
            <TextInput
              style={ms.phoneInput}
              placeholder="e.g. 08012345678"
              placeholderTextColor="#aaaaaa"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={v => { setPhone(v); setError(""); }}
            />
            {!!error && <Text style={ms.errorTxt}>{error}</Text>}
            <TouchableOpacity style={ms.verifyBtn} onPress={verifyPhone} disabled={verifying} activeOpacity={0.85}>
              {verifying ? <ActivityIndicator color="#fff" /> : <Text style={ms.verifyBtnTxt}>View My Jobs</Text>}
            </TouchableOpacity>
            <View style={ms.privacyRow}>
              <Ionicons name="shield-checkmark-outline" size={14} color="#555" />
              <Text style={ms.privacyTxt}>  Your information is private and secure with Zuno.</Text>
            </View>
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 40 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#f97316" />}
          >
            {loadingConvs ? (
              <View style={ms.center}><ActivityIndicator color="#f97316" /></View>
            ) : conversations.length === 0 ? (
              <View style={ms.emptyBox}>
                <Text style={ms.emptyEmoji}>💬</Text>
                <Text style={ms.emptyTxt}>No conversations yet.</Text>
              </View>
            ) : (
              conversations.map((c: any) => (
                <TouchableOpacity key={c.public_id} style={cl.row} activeOpacity={0.7} onPress={() => setActiveConv(c)}>
                  <AvatarCircle
                    uri={c.profile_photo}
                    label={c.artisan_name}
                    size={50}
                    wrapStyle={cl.avatarWrap}
                    fallbackStyle={cl.avatarFallback}
                    initialStyle={cl.avatarInitial}
                  />
                  <View style={{ flex: 1 }}>
                    <View style={cl.rowTop}>
                      <Text style={cl.name} numberOfLines={1}>{c.artisan_name}</Text>
                      {!!c.guest_unread_count && c.guest_unread_count > 0 && (
                        <View style={cl.unreadBadge}><Text style={cl.unreadBadgeTxt}>{c.guest_unread_count}</Text></View>
                      )}
                    </View>
                    <Text style={cl.jobLine} numberOfLines={1}>🔧 {c.category || "Job"} • {c.location || "Lagos"}</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
            <TouchableOpacity style={ms.logoutBtn} onPress={logout}>
              <Text style={ms.logoutTxt}>Use a different phone number</Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const ms = StyleSheet.create({
  root:          { flex: 1, backgroundColor: "#0a0a0a" },
  header:        { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  headerTitle:   { color: "#fff", fontSize: 20, fontWeight: "800" },
  closeIconBtn:  { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  center:        { flex: 1, alignItems: "center", justifyContent: "center" },
  accessBox:     { flex: 1, alignItems: "center", paddingHorizontal: 32, paddingTop: 40 },
  accessIconRing:{ width: 64, height: 64, borderRadius: 32, backgroundColor: "rgba(249,115,22,0.1)", borderWidth: 2, borderColor: "rgba(249,115,22,0.3)", alignItems: "center", justifyContent: "center", marginBottom: 20 },
  accessTitle:   { color: "#fff", fontSize: 20, fontWeight: "900", marginBottom: 8 },
  accessSub:     { color: "#888", fontSize: 14, textAlign: "center", lineHeight: 20, marginBottom: 24 },
  phoneInput:    { width: "100%", backgroundColor: "#161616", borderRadius: 12, padding: 15, color: "#ffffff", fontSize: 16, fontWeight: "700", borderWidth: 1, borderColor: "#3a3a3a", marginBottom: 12 },
  errorTxt:      { color: "#ef4444", fontSize: 13, textAlign: "center", marginBottom: 12 },
  verifyBtn:     { width: "100%", backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 16 },
  verifyBtnTxt:  { color: "#fff", fontWeight: "900", fontSize: 16 },
  privacyRow:    { flexDirection: "row", alignItems: "center" },
  privacyTxt:    { color: "#555", fontSize: 12 },
  emptyBox:      { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 8 },
  emptyEmoji:    { fontSize: 36 },
  emptyTxt:      { color: "#666", fontSize: 13 },
  logoutBtn:     { alignItems: "center", paddingVertical: 20 },
  logoutTxt:     { color: "#ffffff", fontSize: 15, fontWeight: "800" },
  incomingBanner:     { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginBottom: 10, backgroundColor: "#f97316", borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
incomingBannerName: { color: "#fff", fontWeight: "800", fontSize: 13 },
incomingBannerTxt:  { color: "rgba(255,255,255,0.9)", fontSize: 12, marginTop: 1 },
});

const cl = StyleSheet.create({
  row:            { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#161616" },
  avatarWrap:     { position: "relative" },
  avatar:         { width: 50, height: 50, borderRadius: 25 },
  avatarFallback: { backgroundColor: "#222", alignItems: "center", justifyContent: "center" },
  avatarInitial:  { color: "#fff", fontWeight: "800", fontSize: 18 },
  rowTop:         { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  name:           { color: "#fff", fontWeight: "800", fontSize: 15, flex: 1, marginRight: 8 },
  jobLine:        { color: "#f97316", fontSize: 12, marginTop: 2 },
  unreadBadge:    { backgroundColor: "#ef4444", borderRadius: 10, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  unreadBadgeTxt: { color: "#fff", fontSize: 11, fontWeight: "800" },
});

const cd = StyleSheet.create({
  sheet:        { flex: 1 },
  header:       { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: "#222" },
  headerLight:  { borderBottomColor: "#e5e7eb" },
  headerLeft:   { flexDirection: "row", alignItems: "center", gap: 10 },
  headerAvatarFallback: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#333", alignItems: "center", justifyContent: "center" },
  headerAvatarInitial:  { color: "#fff", fontWeight: "800", fontSize: 14 },
  headerTitle:      { color: "#fff", fontSize: 17, fontWeight: "900" },
 headerTitleLight: { color: "#111827" },
  typingTxt:    { color: "#22c55e", fontSize: 11, fontWeight: "600", marginTop: 1 },
  iconBtn:      { width: 38, height: 38, borderRadius: 19, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center" },
  iconBtnLight: { backgroundColor: "#f3f4f6" },
  closeBtn:      { width: 40, height: 40, borderRadius: 20, backgroundColor: "#2a2a2a", borderWidth: 1.5, borderColor: "#4b5563", alignItems: "center", justifyContent: "center" },
  closeBtnLight: { backgroundColor: "#f3f4f6", borderColor: "#d1d5db" },
  moreMenu:      { position: "absolute", right: 18, backgroundColor: "#1e1e1e", borderRadius: 12, paddingVertical: 6, borderWidth: 1, borderColor: "#333", zIndex: 20, elevation: 8, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 8 },
  moreMenuLight: { backgroundColor: "#ffffff", borderColor: "#e5e7eb" },
  moreMenuItem:  { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  moreMenuItemDangerTxt: { color: "#ef4444", fontSize: 14, fontWeight: "700" },
  bgPickerRow:  { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#222" },
  bgPickerRowLight: { borderBottomColor: "#e5e7eb" },
  bgSwatch:     { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.15)" },
  bgSwatchBorder: { borderColor: "#d1d5db" },
  bgSwatchActive: { borderWidth: 2.5, borderColor: "#f97316" },
  messagesArea: { flex: 1 },
  emptyTxt:     { color: "#555", fontSize: 14, textAlign: "center", marginTop: 40 },
  emptyTxtLight: { color: "#9ca3af" },
  dateSeparatorRow: { alignItems: "center", marginVertical: 12 },
  dateSeparatorTxt: { color: "#9ca3af", fontSize: 12, fontWeight: "700", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10, overflow: "hidden" },
  dateSeparatorTxtLight: { color: "#6b7280", backgroundColor: "rgba(0,0,0,0.05)" },
  bubbleRow:    { flexDirection: "row", marginBottom: 12 },
  bubbleRowMe:  { justifyContent: "flex-end" },
  bubble:       { maxWidth: "80%", borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12 },
  bubbleMe:     { backgroundColor: "#f97316", borderBottomRightRadius: 4 },
  bubbleThem:   { backgroundColor: "#1e1e1e", borderBottomLeftRadius: 4 },
  bubbleImageWrap: { padding: 6 },
  bubbleImage:  { width: 210, height: 210, borderRadius: 12 },
  bubbleTxt:    { color: "#fff", fontSize: 16, lineHeight: 22, fontWeight: "500" },
  bubbleMetaRow:{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 5, paddingHorizontal: 4 },
  bubbleTime:   { color: "#ffffff", fontSize: 11, fontWeight: "700" },
  fileChip:     { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 160, maxWidth: 220 },
  fileChipTxt:  { color: "#fff", fontSize: 14, fontWeight: "600", flex: 1 },
  replyBanner:      { flexDirection: "row", alignItems: "center", backgroundColor: "#1e1e1e", paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#222", gap: 10 },
  replyBannerLight: { backgroundColor: "#f3f4f6", borderTopColor: "#e5e7eb" },
  replyBannerLabel:      { color: "#f97316", fontSize: 11, fontWeight: "800" },
  replyBannerLabelLight: { color: "#ea6c0a" },
  replyBannerTxt:        { color: "#ccc", fontSize: 13, marginTop: 1 },
  replyBannerTxtLight:   { color: "#374151" },
  recordingBanner: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#1e1e1e", paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#222" },
  recordingDot:    { width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444" },
  recordingTxt:    { flex: 1, color: "#fff", fontSize: 13, fontWeight: "700" },
  recordingCancelTxt: { color: "#f97316", fontSize: 13, fontWeight: "800" },
  emojiPanel:      { height: 260, borderTopWidth: 1, borderTopColor: "#222", backgroundColor: "#111111" },
  emojiPanelLight: { backgroundColor: "#ffffff", borderTopColor: "#e5e7eb" },
  emojiTabsRow:    { flexGrow: 0, paddingHorizontal: 10, paddingTop: 10 },
  emojiTabBtn:     { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, marginRight: 6, backgroundColor: "#1e1e1e" },
  emojiTabBtnActive: { backgroundColor: "#f97316" },
  emojiTabTxt:     { color: "#ccc", fontSize: 12, fontWeight: "700" },
  emojiTabTxtLight:{ color: "#374151" },
  emojiGrid:       { flexDirection: "row", flexWrap: "wrap", padding: 10 },
  emojiCell:       { width: "12.5%", alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  emojiChar:       { fontSize: 26 },
  attachMenu:      { flexDirection: "row", gap: 20, paddingHorizontal: 18, paddingVertical: 16, borderTopWidth: 1, borderTopColor: "#222", backgroundColor: "#111111" },
  attachMenuLight: { backgroundColor: "#ffffff", borderTopColor: "#e5e7eb" },
  attachMenuItem:  { alignItems: "center", gap: 6 },
  attachMenuIcon:  { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  attachMenuTxt:   { color: "#ccc", fontSize: 12, fontWeight: "700" },
  attachMenuTxtLight: { color: "#374151" },
  actionOverlay:     { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  actionMenu:        { backgroundColor: "#1e1e1e", borderRadius: 14, paddingVertical: 8, width: 220, borderWidth: 1, borderColor: "#333" },
  actionMenuLight:   { backgroundColor: "#ffffff", borderColor: "#e5e7eb" },
  actionMenuItem:    { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 13 },
  actionMenuTxt:      { color: "#fff", fontSize: 14, fontWeight: "700" },
  actionMenuTxtLight: { color: "#111827" },
  inputRow:      { flexDirection: "row", alignItems: "flex-end", paddingHorizontal: 12, paddingTop: 10, gap: 8, borderTopWidth: 1, borderTopColor: "#222" },
  inputRowLight: { borderTopColor: "#e5e7eb" },
  inputBox:        { flex: 1, backgroundColor: "#1a1a1a", borderRadius: 24, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, minHeight: 48, maxHeight: 140, justifyContent: "space-between" },
  inputBoxLight:   { backgroundColor: "#f3f4f6" },
  inputBoxText:      { color: "#fff", fontSize: 16, lineHeight: 21, maxHeight: 90, paddingVertical: 0 },
  inputBoxTextLight: { color: "#111827" },
  inputBoxIconsRow: { flexDirection: "row", gap: 20, marginTop: 8 },
  sendBtn:      { width: 46, height: 46, borderRadius: 23, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  sendBtnRecording: { backgroundColor: "#ef4444" },
  imageViewerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" },
  imageViewerImg:     { width: "92%", height: "70%" },
  imageViewerClose:   { position: "absolute", top: 50, right: 20, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
});