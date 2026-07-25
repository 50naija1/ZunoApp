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
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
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
import { useAuth } from "../services/context";
import { socketService } from "../services/socketService";

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng"; // media files are served from static root, not /api
const { width: SCREEN_WIDTH } = Dimensions.get("window");
const DRAWER_WIDTH = Math.round(SCREEN_WIDTH * 0.8); // 75–85% of screen width
const CHAT_BG_STORAGE_KEY = "zuno_chat_bg_theme";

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

// ─── Types ──────────────────────────────────────────────────────────────────
type Conversation = {
  id: number | string;
  room: string;
  public_id: string;
  customer_name: string;
  customer_photo?: string | null;
  job_category?: string;
  job_location?: string;
  last_message?: string;
  last_message_time?: string;
  unread_count?: number;
  status?: "active" | "completed";
  online?: boolean;
};

type FilterKey = "all" | "active" | "unread" | "completed";

// ─── Time formatting ──────────────────────────────────────────────────────────
function fmtListTime(dateStr?: string) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    return `${hours}:${minutes < 10 ? "0" : ""}${minutes} ${ampm}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-NG", { day: "2-digit", month: "short" });
}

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

// ─── Simple in-chat modal (single conversation) ────────────────────────────────
function ChatDetailModal({ visible, onClose, room, publicId, artisanToken, senderId, senderName, otherName, otherPhoto, onOpened }: {
  visible: boolean; onClose: () => void; room: string; publicId: string; artisanToken: string; senderId: number; senderName: string; otherName: string; otherPhoto?: string | null;
  onOpened?: (room: string) => void;
}) {
  const insetsCd = useSafeAreaInsets();
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [emojiTab, setEmojiTab] = useState(0);
  const [bgTheme, setBgTheme] = useState(CHAT_BG_THEMES[0]);
  const [loadError, setLoadError] = useState(false);
  const [actionMsg, setActionMsg] = useState<any>(null);
  const [replyTo, setReplyTo] = useState<any>(null);
  const [viewImage, setViewImage] = useState<string | null>(null);
  const listRef = useRef<FlatList>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasVisibleRef = useRef(false);

  const hasValidId = !!publicId && publicId !== "undefined";
  const isLight = !!bgTheme.light;
  const hasText = !!input.trim();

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
    if (!visible || !room) return;
    if (!hasValidId) { setLoadError(true); return; }
    setLoadError(false);

    fetch(`${API}/artisan/conversations/${publicId}`, {
      headers: { Authorization: `Bearer ${artisanToken}` },
    })
      .then(r => r.json())
      .then(d => { if (d.success) setMessages(d.messages || []); else setLoadError(true); })
      .catch(() => setLoadError(true));

    socketService.joinChatRoom(room);
    const unsub = socketService.onChatMessage((msg: any) => {
      if (msg.conversation_public_id === publicId) setMessages(prev => [...prev, msg]);
    });

    let unsubTyping: (() => void) | undefined;
    const svc: any = socketService;
    if (typeof svc.onTyping === "function") {
      unsubTyping = svc.onTyping((data: any) => {
        if (data?.room === room && data?.sender_type !== "artisan") {
          setOtherTyping(!!data.typing);
        }
      });
    }

    return () => {
      unsub?.();
      unsubTyping?.();
    };
  }, [visible, room, hasValidId]);

  useEffect(() => {
    if (visible && !wasVisibleRef.current && room && hasValidId) {
      wasVisibleRef.current = true;
      onOpened?.(room);
      fetch(`${API}/artisan/conversations/${publicId}/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
      }).catch(() => {});
    }
    if (!visible) wasVisibleRef.current = false;
  }, [visible, room, hasValidId]);

  // ── Poll for new messages every few seconds while the chat is open ───────
  // Only calls setMessages when something actually changed — avoids
  // re-rendering the whole list every 4s while the user might be mid-type.
  useEffect(() => {
    if (!visible || !room || !hasValidId) return;
    const interval = setInterval(() => {
      fetch(`${API}/artisan/conversations/${publicId}`, {
        headers: { Authorization: `Bearer ${artisanToken}` },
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
  }, [visible, room, publicId, artisanToken, hasValidId]);

  useEffect(() => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
  }, [messages.length]);

  const notifyTyping = (isTyping: boolean) => {
    const svc: any = socketService;
    if (typeof svc.emitTyping === "function") {
      svc.emitTyping(room, isTyping);
    }
  };

  const handleInputChange = (text: string) => {
    setInput(text);
    notifyTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => notifyTyping(false), 2000);
  };

  const send = async () => {
    if (!input.trim() || sending || !hasValidId) return;
    setSending(true);
    const typed = input.trim();
    const text = replyTo
      ? `↩️ ${(replyTo.message_body || "").slice(0, 80)}\n${typed}`
      : typed;
    setInput("");
    setReplyTo(null);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    notifyTyping(false);
    setMessages(prev => [...prev, {
      public_id: `temp_${Date.now()}`,
      sender_type: "artisan",
      message_type: "text",
      message_body: text,
      created_at: new Date().toISOString(),
    }]);
    try {
      await fetch(`${API}/artisan/conversations/${publicId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ message: text }),
      });
    } catch {}
    setSending(false);
  };

  // ── Media upload (image / voice / file) — shared by all three pickers ────
  const uploadMedia = async (localUri: string, mimeType: string, fileName: string, kind: "image" | "voice" | "file", durationSecs?: number) => {
    if (!hasValidId) return;
    const tempId = `temp_${Date.now()}`;
    const fallback = kind === "image" ? "📷 Photo" : kind === "voice" ? "🎤 Voice message" : `📎 ${fileName}`;
    setMessages(prev => [...prev, {
      public_id: tempId,
      sender_type: "artisan",
      message_type: kind,
      message_body: fallback,
      media_url: localUri,
      media_mime: mimeType,
      media_duration_secs: durationSecs || null,
      media_filename: fileName,
      created_at: new Date().toISOString(),
    }]);
    try {
      const formData = new FormData();
      formData.append("media", { uri: localUri, name: fileName, type: mimeType || "application/octet-stream" } as any);
      if (durationSecs) formData.append("duration_secs", String(Math.round(durationSecs)));
      const res = await fetch(`${API}/artisan/conversations/${publicId}/messages/media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${artisanToken}` },
        body: formData as any,
      });
      const data = await res.json();
      if (data.success) {
        setMessages(prev => prev.map(m => m.public_id === tempId ? data.message : m));
      } else {
        setMessages(prev => prev.filter(m => m.public_id !== tempId));
        Alert.alert("Upload failed", data.message || "Could not send this file.");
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
    const uri = audioRecorder.uri;
    if (heldMs < 800 || !uri) return;
    uploadMedia(uri, "audio/m4a", `voice_${Date.now()}.m4a`, "voice", Math.round(heldMs / 1000));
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
    if (!hasValidId || !messagePublicId || messagePublicId.startsWith("temp_")) return;
    Alert.alert("Delete message?", "This message will be removed for both of you.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setMessages(prev => prev.filter(m => m.public_id !== messagePublicId));
          fetch(`${API}/artisan/conversations/${publicId}/messages/${messagePublicId}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${artisanToken}` },
          }).catch(() => {});
        },
      },
    ]);
  };

  const clearChat = () => {
    setShowMoreMenu(false);
    if (!hasValidId) return;
    Alert.alert("Clear chat?", "All messages in this conversation will be deleted for both of you. This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: () => {
          setMessages([]);
          fetch(`${API}/artisan/conversations/${publicId}/messages`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${artisanToken}` },
          }).catch(() => {});
        },
      },
    ]);
  };

  const blockContact = () => {
    setShowMoreMenu(false);
    if (!hasValidId) return;
    Alert.alert(
      "Block this contact?",
      `You and ${otherName || "this contact"} will no longer be able to send each other messages in this conversation.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block",
          style: "destructive",
          onPress: async () => {
            try {
              await fetch(`${API}/artisan/conversations/${publicId}/block`, {
                method: "POST",
                headers: { Authorization: `Bearer ${artisanToken}` },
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

  const renderMessage = ({ item: m, index: i }: { item: any; index: number }) => {
    const isMe = m.sender_type === "artisan";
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
            {otherPhoto
              ? <Image source={{ uri: otherPhoto }} style={cd.headerAvatar} />
              : <View style={cd.headerAvatarFallback}><Text style={cd.headerAvatarInitial}>{otherName?.[0] || "?"}</Text></View>
            }
            <View>
              <Text style={[cd.headerTitle, isLight && cd.headerTitleLight]}>{otherName}</Text>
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

        {!hasValidId || loadError ? (
          <View style={cd.errorBox}>
            <Ionicons name="alert-circle-outline" size={40} color="#ef4444" />
            <Text style={[cd.errorTitle, isLight && cd.errorTitleLight]}>Couldn't load this conversation</Text>
            <Text style={[cd.errorSub, isLight && cd.errorSubLight]}>
              This chat is missing an ID from the server, so messages can't be loaded right now. Try closing and reopening it, or contact support if this keeps happening.
            </Text>
          </View>
        ) : (
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            keyboardVerticalOffset={Platform.OS === "ios" ? insetsCd.top + 56 : 0}
          >
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(m, i) => m.public_id ?? String(i)}
              renderItem={renderMessage}
              style={cd.messagesArea}
              contentContainerStyle={{ padding: 14 }}
              onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={[cd.emptyTxt, isLight && cd.emptyTxtLight]}>No messages yet. Say hello 👋</Text>}
              ListFooterComponent={otherTyping ? (
                <View style={cd.bubbleRow}>
                  <View style={[cd.bubble, cd.bubbleThem, { backgroundColor: bgTheme.bubbleThemBg }]}>
                    <Text style={[cd.bubbleTxt, { color: bgTheme.textColor }]}>•••</Text>
                  </View>
                </View>
              ) : null}
              removeClippedSubviews={Platform.OS === "android"}
              initialNumToRender={20}
              maxToRenderPerBatch={20}
              windowSize={10}
            />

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
                  onChangeText={handleInputChange}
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
        )}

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

// ─── Left-side chat navigation drawer (Facebook-style smooth slide) ───────────
function ChatNavDrawer({ visible, onClose, activeFilter, onSelectFilter, counts, onPremium }: {
  visible: boolean;
  onClose: () => void;
  activeFilter: FilterKey;
  onSelectFilter: (f: FilterKey) => void;
  counts: Record<FilterKey, number>;
  onPremium: () => void;
}) {
  const translateX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;

  const open = () => {
    Animated.parallel([
      Animated.timing(translateX, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(overlayOpacity, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  };

  const close = (cb?: () => void) => {
    Animated.parallel([
      Animated.timing(translateX, { toValue: -DRAWER_WIDTH, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(overlayOpacity, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start(() => cb?.());
  };

  useEffect(() => {
    if (visible) open();
    else { translateX.setValue(-DRAWER_WIDTH); overlayOpacity.setValue(0); }
  }, [visible]);

  const closeAnimated = () => close(onClose);

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 8 && gesture.dx < 0,
      onPanResponderMove: (_, gesture) => {
        if (gesture.dx < 0) translateX.setValue(gesture.dx);
      },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx < -DRAWER_WIDTH * 0.3 || gesture.vx < -0.5) {
          closeAnimated();
        } else {
          Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 8, tension: 65 }).start();
        }
      },
    })
  ).current;

  const items: { key: FilterKey; icon: string; label: string; color: string }[] = [
    { key: "all",       icon: "💬", label: "All Messages",          color: "#f97316" },
    { key: "active",    icon: "🟢", label: "Active Job Chats",      color: "#22c55e" },
    { key: "unread",    icon: "🔴", label: "Unread Messages",       color: "#ef4444" },
    { key: "completed", icon: "📁", label: "Completed Conversations", color: "#888" },
  ];

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={closeAnimated}>
      <View style={StyleSheet.absoluteFill}>
        <TouchableOpacity activeOpacity={1} style={StyleSheet.absoluteFill} onPress={closeAnimated}>
          <Animated.View style={[nd.overlay, { opacity: overlayOpacity }]} />
        </TouchableOpacity>

        <Animated.View style={[nd.drawer, { transform: [{ translateX }] }]} {...panResponder.panHandlers}>
          <View style={nd.header}>
            <Text style={nd.title}>Messages</Text>
            <TouchableOpacity onPress={closeAnimated} style={nd.closeBtn}>
              <Ionicons name="close" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          {items.map(item => {
            const active = activeFilter === item.key;
            return (
              <TouchableOpacity
                key={item.key}
                style={[nd.item, active && nd.itemActive]}
                activeOpacity={0.75}
                onPress={() => { onSelectFilter(item.key); closeAnimated(); }}
              >
                <Text style={nd.itemIcon}>{item.icon}</Text>
                <Text style={[nd.itemLabel, active && nd.itemLabelActive]}>{item.label}</Text>
                <Text style={[nd.itemCount, active && nd.itemCountActive]}>{counts[item.key] ?? 0}</Text>
              </TouchableOpacity>
            );
          })}

          <View style={nd.divider} />
          <Text style={nd.sectionLabel}>CHAT FILTERS</Text>
          {items.map(item => {
            const active = activeFilter === item.key;
            return (
              <TouchableOpacity
                key={`f_${item.key}`}
                style={nd.filterRow}
                activeOpacity={0.75}
                onPress={() => { onSelectFilter(item.key); closeAnimated(); }}
              >
                <Text style={[nd.filterLabel, active && { color: "#f97316", fontWeight: "800" }]}>
                  {item.key === "all" ? "All" : item.key === "active" ? "Active Jobs" : item.key === "unread" ? "Unread" : "Completed"}
                </Text>
                <View style={[nd.radio, active && nd.radioActive]}>
                  {active && <View style={nd.radioDot} />}
                </View>
              </TouchableOpacity>
            );
          })}

          <View style={{ flex: 1 }} />
          <TouchableOpacity style={nd.premiumCard} activeOpacity={0.85} onPress={onPremium}>
            <View style={nd.premiumIcon}><Ionicons name="diamond" size={18} color="#f97316" /></View>
            <View style={{ flex: 1 }}>
              <Text style={nd.premiumTitle}>Go Premium</Text>
              <Text style={nd.premiumSub}>Unlock more features and get more jobs</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color="#4B5563" />
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Conversation row ───────────────────────────────────────────────────────
function ConversationRow({ item, onPress }: { item: Conversation; onPress: () => void }) {
  const photoUri = item.customer_photo || null;
  return (
    <TouchableOpacity style={cl.row} activeOpacity={0.7} onPress={onPress}>
      <View style={cl.avatarWrap}>
        {photoUri
          ? <Image source={{ uri: photoUri }} style={cl.avatar} />
          : <View style={[cl.avatar, cl.avatarFallback]}><Text style={cl.avatarInitial}>{(item.customer_name || "?")[0]}</Text></View>
        }
        {item.online && <View style={cl.onlineDot} />}
      </View>
      <View style={{ flex: 1 }}>
        <View style={cl.rowTop}>
          <Text style={cl.name} numberOfLines={1}>{item.customer_name}</Text>
          <Text style={cl.time}>{fmtListTime(item.last_message_time)}</Text>
        </View>
        <Text style={cl.jobLine} numberOfLines={1}>
          🔧 {item.job_category || "Job"} • {item.job_location || "Lagos"}
        </Text>
        <View style={cl.rowBottom}>
          <Text style={cl.preview} numberOfLines={1}>{item.last_message || "No messages yet"}</Text>
          {!!item.unread_count && item.unread_count > 0 && (
            <View style={cl.unreadBadge}>
              <Text style={cl.unreadBadgeTxt}>{item.unread_count > 99 ? "99+" : item.unread_count}</Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

// ─── Main Messages Screen (rendered as a full-screen Modal, NOT a route) ──────
interface MessagesScreenProps {
  visible: boolean;
  onClose: () => void;
  injectedConversation?: Conversation | null;
  autoOpenRoom?: string | null;
}

export default function MessagesScreen({ visible, onClose, injectedConversation, autoOpenRoom }: MessagesScreenProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { artisanData, artisanToken } = useAuth();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading,       setLoading]       = useState(true);
  const [refreshing,    setRefreshing]    = useState(false);
  const [search,        setSearch]        = useState("");
  const [filter,        setFilter]        = useState<FilterKey>("all");
  const [showDrawer,    setShowDrawer]    = useState(false);
  const [activeChat,    setActiveChat]    = useState<Conversation | null>(null);
  const [lastSynced,    setLastSynced]    = useState<Date | null>(null);
  const [, forceTick]                     = useState(0);

  const fetchConversations = async () => {
    try {
      const res = await fetch(`${API}/artisan/conversations`, {
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.conversations)) {
        const missingIds = data.conversations.filter((c: any) => !c.public_id);
        if (missingIds.length > 0) {
          console.warn(
            `[MessagesScreen] ${missingIds.length} conversation(s) from /api/artisan/conversations are missing public_id — these rows are hidden until the backend includes it.`,
            missingIds
          );
        }
        setConversations(data.conversations.filter((c: any) => !!c.public_id));
      }
      setLastSynced(new Date());
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    if (!visible) return;
    const t = setInterval(() => forceTick(n => n + 1), 30000);
    return () => clearInterval(t);
  }, [visible]);

  const markRoomRead = (room: string) => {
    setConversations(prev => prev.map(c => c.room === room ? { ...c, unread_count: 0 } : c));
  };

  const fmtLastSynced = () => {
    if (!lastSynced) return "";
    const secs = Math.max(0, Math.floor((Date.now() - lastSynced.getTime()) / 1000));
    if (secs < 10) return "Synced just now";
    if (secs < 60) return `Synced ${secs}s ago`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `Synced ${mins}m ago`;
    return `Synced ${Math.floor(mins / 60)}h ago`;
  };

  useEffect(() => {
    if (visible) fetchConversations();
  }, [visible]);

  useEffect(() => {
    if (!injectedConversation) return;
    if (!injectedConversation.public_id) {
      console.warn("[MessagesScreen] injectedConversation is missing public_id — skipping merge to avoid a broken chat row.", injectedConversation);
      return;
    }
    setConversations(prev => {
      const exists = prev.some(c => c.room === injectedConversation.room);
      if (exists) {
        return prev.map(c => c.room === injectedConversation.room ? { ...c, ...injectedConversation } : c);
      }
      return [injectedConversation, ...prev];
    });
  }, [injectedConversation]);

  useEffect(() => {
    if (!visible || !autoOpenRoom) return;
    const found = conversations.find(c => c.room === autoOpenRoom) || injectedConversation || null;
    if (found && found.public_id) setActiveChat(found);
  }, [visible, autoOpenRoom]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchConversations();
    setRefreshing(false);
  };

  const counts: Record<FilterKey, number> = {
    all: conversations.length,
    active: conversations.filter(c => c.status === "active").length,
    unread: conversations.filter(c => (c.unread_count || 0) > 0).length,
    completed: conversations.filter(c => c.status === "completed").length,
  };

  const filtered = conversations
    .filter(c => {
      if (filter === "active")    return c.status === "active";
      if (filter === "unread")    return (c.unread_count || 0) > 0;
      if (filter === "completed") return c.status === "completed";
      return true;
    })
    .filter(c => {
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        c.customer_name?.toLowerCase().includes(q) ||
        c.job_category?.toLowerCase().includes(q) ||
        c.job_location?.toLowerCase().includes(q)
      );
    });

  const FILTER_TABS: { key: FilterKey; label: string }[] = [
    { key: "all",       label: "All" },
    { key: "active",    label: "Active Jobs" },
    { key: "unread",    label: "Unread" },
    { key: "completed", label: "Completed" },
  ];

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={ms.root}>
        <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />

        <ChatNavDrawer
          visible={showDrawer}
          onClose={() => setShowDrawer(false)}
          activeFilter={filter}
          onSelectFilter={setFilter}
          counts={counts}
          onPremium={() => { setShowDrawer(false); onClose(); router.push("/plans"); }}
        />

        {activeChat && (
          <ChatDetailModal
            visible={!!activeChat}
            onClose={() => setActiveChat(null)}
            room={activeChat.room}
            publicId={activeChat.public_id}
            artisanToken={artisanToken || ""}
            senderId={artisanData?.id || 0}
            senderName={artisanData?.full_name || "Artisan"}
            otherName={activeChat.customer_name}
            otherPhoto={activeChat.customer_photo}
            onOpened={markRoomRead}
          />
        )}

        <View style={[ms.header, { paddingTop: insets.top + 10 }]}>
          <TouchableOpacity style={ms.iconBtn} onPress={() => setShowDrawer(true)} activeOpacity={0.8}>
            <Ionicons name="menu" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={ms.headerTitle}>Messages</Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <TouchableOpacity style={ms.iconBtn} activeOpacity={0.8}>
              <Ionicons name="search" size={20} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity style={ms.iconBtn} onPress={onClose} activeOpacity={0.8}>
              <Ionicons name="close" size={22} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={ms.searchBar}>
          <Ionicons name="search" size={16} color="#666" />
          <TextInput
            style={ms.searchInput}
            placeholder="Search customers or jobs..."
            placeholderTextColor="#666"
            value={search}
            onChangeText={setSearch}
          />
        </View>
        {!!lastSynced && <Text style={ms.syncedTxt}>{fmtLastSynced()}</Text>}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={ms.tabsRow} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
          {FILTER_TABS.map(tab => {
            const active = filter === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[ms.tab, active && ms.tabActive]}
                onPress={() => setFilter(tab.key)}
                activeOpacity={0.8}
              >
                <Text style={[ms.tabTxt, active && ms.tabTxtActive]}>{tab.label}</Text>
                {counts[tab.key] > 0 && tab.key !== "all" && (
                  <View style={[ms.tabBadge, active && ms.tabBadgeActive]}>
                    <Text style={ms.tabBadgeTxt}>{counts[tab.key]}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <ScrollView
          style={{ flex: 1, marginTop: 8 }}
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#f97316" />}
        >
          {loading ? (
            <View style={ms.emptyBox}>
              <Text style={ms.emptyTxt}>Loading conversations…</Text>
            </View>
          ) : filtered.length === 0 ? (
            <View style={ms.emptyBox}>
              <Text style={ms.emptyEmoji}>💬</Text>
              <Text style={ms.emptyTxt}>
                {search.trim() ? "No conversations match your search." : "No conversations yet."}
              </Text>
            </View>
          ) : (
            filtered.map(item => (
              <ConversationRow key={item.id} item={item} onPress={() => setActiveChat(item)} />
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────────────
const ms = StyleSheet.create({
  root:           { flex: 1, backgroundColor: "#0a0a0a" },
  header:         { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  iconBtn:        { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  headerTitle:    { color: "#fff", fontSize: 20, fontWeight: "800" },
  searchBar:      { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#161616", borderRadius: 12, marginHorizontal: 16, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: "#222" },
  searchInput:    { flex: 1, color: "#fff", fontSize: 14 },
  syncedTxt:      { color: "#444", fontSize: 11, marginHorizontal: 16, marginTop: 6 },
  tabsRow:        { marginTop: 14, flexGrow: 0 },
  tab:            { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#161616", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: "#222" },
  tabActive:      { backgroundColor: "#f97316", borderColor: "#f97316" },
  tabTxt:         { color: "#888", fontSize: 13, fontWeight: "700" },
  tabTxtActive:   { color: "#fff" },
  tabBadge:       { backgroundColor: "#ef4444", borderRadius: 10, minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  tabBadgeActive: { backgroundColor: "rgba(255,255,255,0.3)" },
  tabBadgeTxt:    { color: "#fff", fontSize: 10, fontWeight: "800" },
  emptyBox:       { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 8 },
  emptyEmoji:     { fontSize: 36 },
  emptyTxt:       { color: "#666", fontSize: 13 },
});

const cl = StyleSheet.create({
  row:            { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#161616" },
  avatarWrap:     { position: "relative" },
  avatar:         { width: 50, height: 50, borderRadius: 25 },
  avatarFallback: { backgroundColor: "#222", alignItems: "center", justifyContent: "center" },
  avatarInitial:  { color: "#fff", fontWeight: "800", fontSize: 18 },
  onlineDot:      { position: "absolute", bottom: 0, right: 0, width: 13, height: 13, borderRadius: 7, backgroundColor: "#22c55e", borderWidth: 2, borderColor: "#0a0a0a" },
  rowTop:         { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  name:           { color: "#fff", fontWeight: "800", fontSize: 15, flex: 1, marginRight: 8 },
  time:           { color: "#555", fontSize: 12 },
  jobLine:        { color: "#f97316", fontSize: 12, marginTop: 2 },
  rowBottom:      { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  preview:        { color: "#888", fontSize: 13, flex: 1, marginRight: 8 },
  unreadBadge:    { backgroundColor: "#ef4444", borderRadius: 10, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  unreadBadgeTxt: { color: "#fff", fontSize: 11, fontWeight: "800" },
});

const nd = StyleSheet.create({
  overlay:        { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  drawer:         { position: "absolute", left: 0, top: 0, bottom: 0, width: DRAWER_WIDTH, backgroundColor: "#0F1117", paddingTop: 56, paddingHorizontal: 18, borderTopRightRadius: 20, borderBottomRightRadius: 20, shadowColor: "#000", shadowOffset: { width: 4, height: 0 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 16 },
  header:         { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 18 },
  title:          { color: "#fff", fontSize: 20, fontWeight: "800" },
  closeBtn:       { width: 32, height: 32, borderRadius: 8, backgroundColor: "#1C1F29", alignItems: "center", justifyContent: "center" },
  item:           { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 10, borderRadius: 12, marginBottom: 2 },
  itemActive:     { backgroundColor: "rgba(249,115,22,0.14)", borderWidth: 1, borderColor: "rgba(249,115,22,0.4)" },
  itemIcon:       { fontSize: 16 },
  itemLabel:      { flex: 1, color: "#E5E7EB", fontSize: 15, fontWeight: "600" },
  itemLabelActive:{ color: "#f97316" },
  itemCount:      { color: "#666", fontSize: 13, fontWeight: "700" },
  itemCountActive:{ color: "#f97316" },
  divider:        { height: 1, backgroundColor: "rgba(255,255,255,0.08)", marginVertical: 16 },
  sectionLabel:   { color: "#555", fontSize: 11, fontWeight: "800", letterSpacing: 1, marginBottom: 10 },
  filterRow:      { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 11 },
  filterLabel:    { color: "#ccc", fontSize: 14 },
  radio:          { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: "#333", alignItems: "center", justifyContent: "center" },
  radioActive:    { borderColor: "#f97316", backgroundColor: "#f97316" },
  radioDot:       { width: 8, height: 8, borderRadius: 4, backgroundColor: "#fff" },
  premiumCard:    { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#161114", borderRadius: 14, padding: 14, marginBottom: 24, borderWidth: 1, borderColor: "rgba(249,115,22,0.3)" },
  premiumIcon:    { width: 34, height: 34, borderRadius: 10, backgroundColor: "rgba(249,115,22,0.12)", alignItems: "center", justifyContent: "center" },
  premiumTitle:   { color: "#fff", fontWeight: "800", fontSize: 14 },
  premiumSub:     { color: "#666", fontSize: 12, marginTop: 1 },
});

const cd = StyleSheet.create({
  sheet:        { flex: 1 },
  header:       { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: "#222" },
  headerLight:  { borderBottomColor: "#e5e7eb" },
  headerLeft:   { flexDirection: "row", alignItems: "center", gap: 10 },
  headerAvatar: { width: 34, height: 34, borderRadius: 17 },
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
  errorBox:     { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 10 },
  errorTitle:   { color: "#fff", fontSize: 16, fontWeight: "800", marginTop: 4 },
  errorTitleLight: { color: "#111827" },
  errorSub:     { color: "#888", fontSize: 13, textAlign: "center", lineHeight: 20 },
  errorSubLight: { color: "#6b7280" },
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