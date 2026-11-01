// screens/MessagesScreen.tsx
//
// ═══════════════════════════════════════════════════════════════════════════
// This mirrors screens/GuestMessagesScreen.tsx exactly — same fix, same
// shared components, applied to ChatDetailModal instead of ConversationDetail.
// Everything outside ChatDetailModal (ChatNavDrawer, ConversationRow, the
// MessagesScreen list/filters/search) is untouched from your pasted version.
//
// What changed inside ChatDetailModal and why (identical reasoning to the
// guest screen):
//   - Every send (text/image/video/voice/file) gets a client_id and is
//     inserted into state before any network call.
//   - The poll and socket handler MERGE using services/chat/messageReconciler
//     instead of replacing the array — a message still uploading/sending
//     is never wiped by a poll or socket event arriving mid-upload.
//   - Uploads report real progress and never delete the message on failure —
//     they flip to "failed" with an inline Retry chip instead.
//   - Bubble rendering now uses the shared components/chat/MessageBubble.tsx,
//     the exact same component the guest screen uses.
//   - Removed the debug console.log lines (🚨🚨🚨 / 🔁 POLL) that were left
//     in from the earlier debugging session — the bug they were tracking is
//     fixed, so they're just console noise now (spec item 30).
//   - Removed the `sending` boolean that disabled the whole send/mic button
//     while a previous message was still in flight.
//
// NEW IN THIS VERSION — scroll-to-bottom parity with GuestMessagesScreen.tsx:
//   - Added isNearBottomRef + handleListScroll (previously this screen had
//     no scroll-position tracking at all — only a one-time scroll on first
//     render via isFirstRenderRef).
//   - Added a floating "scroll to bottom" chevron button, shown whenever the
//     artisan has scrolled up away from the latest message. Tapping it jumps
//     straight to the bottom, same as WhatsApp's down-arrow button.
//   - sendTextMessage and uploadMedia now force isNearBottomRef.current =
//     true before appending the optimistic message, and the scroll effect
//     now re-runs on every messages.length change (not just on first
//     render) — so sending a message always jumps you to the bottom, even
//     if you'd scrolled up to read older messages first, exactly like
//     WhatsApp does.
// ═══════════════════════════════════════════════════════════════════════════

import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AudioModule,
  RecordingPresets,
  useAudioRecorder,
  useAudioRecorderState
} from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Dimensions,
  Easing,
  FlatList,
  Image,
  Keyboard,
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
  View
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { JobCancelModal } from "../components/chat/JobCancelModal";
import { VideoPlayerModal } from "../components/chat/VideoPlayerModal";
import RatingPopup from "../components/RatingPopup";
import { useAuth } from "../services/context";
import { socketService } from "../services/socketService";
import { useRatingPrompt } from "../services/useRatingPrompt";

import { MessageBubble } from "../components/chat/MessageBubble";
import { VoiceRecordingBar } from "../components/chat/VoiceRecordingBar";
import { fmtListTime } from "../services/chat/format";
import { genClientId } from "../services/chat/idGenerator";
import { mediaFullUrl } from "../services/chat/mediaFullUrl";
import {
  markFailed,
  markRetrying,
  mergeServerMessages,
  reconcileWithServerResponse,
  shouldSkipUpdate,
  updateProgress,
  upsertIncomingMessage,
} from "../services/chat/messageReconciler";
import type { ChatMessage, UploadableKind } from "../services/chat/types";
import { uploadMediaFile } from "../services/chat/uploadQueue";

const API = "https://zuno.ng/api";
const { width: SCREEN_WIDTH } = Dimensions.get("window");
const DRAWER_WIDTH = Math.round(SCREEN_WIDTH * 0.8);
const CHAT_BG_STORAGE_KEY = "zuno_chat_bg_theme";

const CHAT_BG_THEMES: { key: string; label: string; swatch: string; sheetBg: string; bubbleThemBg: string; textColor: string; mutedText: string; light: boolean }[] = [
  { key: "midnight", label: "Midnight (default)", swatch: "#000000", sheetBg: "#000000", bubbleThemBg: "#1a1a1a", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "charcoal",  label: "Charcoal",           swatch: "#1c1c1e", sheetBg: "#1c1c1e", bubbleThemBg: "#2a2a2c", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "navy",      label: "Navy",               swatch: "#0d1b2a", sheetBg: "#0d1b2a", bubbleThemBg: "#1b2c40", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "slate",     label: "Slate",              swatch: "#1f2937", sheetBg: "#1f2937", bubbleThemBg: "#374151", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "forest",    label: "Forest",             swatch: "#0d1f14", sheetBg: "#0d1f14", bubbleThemBg: "#193225", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "plum",      label: "Plum",               swatch: "#1a0e1f", sheetBg: "#1a0e1f", bubbleThemBg: "#2c1a33", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "warmgrey",  label: "Warm Grey",          swatch: "#1f1c1a", sheetBg: "#1f1c1a", bubbleThemBg: "#2e2a26", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "white",     label: "White",              swatch: "#ffffff", sheetBg: "#ffffff", bubbleThemBg: "#f0f0f0", textColor: "#111827", mutedText: "#6b7280", light: true },
];

const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  { label: "Smileys", emojis: ["😀","😁","😂","🤣","😊","😇","🙂","🙃","😉","😍","🥰","😘","😋","😜","🤪","🤑","🤗","🤔","😐","😏","🙄","😬","😌","😴","🥵","🥶","😵","🤯","🥳","😎","🤓"] },
  { label: "Gestures", emojis: ["👍","👎","👌","✌️","🤞","🤟","🤙","👈","👉","👆","👇","☝️","👋","🙌","👏","🙏","✊","👊"] },
  { label: "Hearts",   emojis: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","💔","❣️","💕","💞","💓","💗","💖","💘"] },
  { label: "Objects",  emojis: ["🔥","✨","🎉","🎊","💯","✅","❌","⭐","🌟","💡","📌","📍","🔧","🔨","⚡","☀️","🌧️","🏠","🚗","⏰"] },
];

type Conversation = {
  id: number | string;
  room: string;
  job_id: number | string;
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

// ─── Simple in-chat modal (single conversation) ────────────────────────────
export function ChatDetailModal({ onClose, room, jobId, publicId, artisanToken, senderId, senderName, otherName, otherPhoto, onOpened }: {
  onClose: () => void; room: string; jobId: number | string; publicId: string; artisanToken: string; senderId: number; senderName: string; otherName: string; otherPhoto?: string | null;
  onOpened?: (room: string) => void;
}) {
  const insetsCd = useSafeAreaInsets();
  const [messages,        setMessages]        = useState<ChatMessage[]>([]);
  const [input,           setInput]           = useState("");
  const [otherTyping,     setOtherTyping]     = useState(false);
  const [showBgPicker,    setShowBgPicker]    = useState(false);
  const [showMoreMenu,    setShowMoreMenu]    = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu,  setShowAttachMenu]  = useState(false);
  const [emojiTab,        setEmojiTab]        = useState(0);
  const [bgTheme,         setBgTheme]         = useState(CHAT_BG_THEMES[0]);
  const [loadError,       setLoadError]       = useState(false);
  const [actionMsg,       setActionMsg]       = useState<ChatMessage | null>(null);
  const [replyTo,         setReplyTo]         = useState<ChatMessage | null>(null);
  const [viewImage,       setViewImage]       = useState<string | null>(null);
    const [viewVideo,       setViewVideo]       = useState<string | null>(null);
  const listRef = useRef<FlatList>(null);
   const router = useRouter();
 const [chatLocked, setChatLocked] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [blockedBy, setBlockedBy] = useState<string | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);
  const applyConvInfo = (c: any) => {
    if (!c) return;
    setIsBlocked(c.status === "blocked");
    setBlockedBy(c.blocked_by || null);
  };
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Job control (chat-request jobs only) ──
  const [jobInfo, setJobInfo] = useState<{ job_id: number; status: string; reasons: string[] } | null>(null);
  const [showCancelJob, setShowCancelJob] = useState(false);
  const [jobBusy, setJobBusy] = useState(false);
  const rating = useRatingPrompt("artisan", artisanToken);

  const refreshJob = () => {
    if (!publicId) return;
    fetch(`${API}/chat-requests/active/job?conversation=${publicId}`, { headers: { Authorization: `Bearer ${artisanToken}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setJobInfo(d.job || null); })
      .catch(() => {});
  };
  useEffect(() => {
    if (!publicId) return;
    refreshJob();
    const iv = setInterval(refreshJob, 5000);
    return () => clearInterval(iv);
  }, [publicId]);

  const confirmCompleteJob = () => {
    if (!jobInfo || jobBusy) return;
    Alert.alert("Have you completed this job?", "This will tell the customer and ask both of you to rate each other.", [
      { text: "Go Back", style: "cancel" },
      {
        text: "Confirm Completion",
        onPress: async () => {
          setJobBusy(true);
          try {
            const res = await fetch(`${API}/chat-requests/job/${jobInfo.job_id}/complete`, { method: "POST", headers: { Authorization: `Bearer ${artisanToken}` } });
            const data = await res.json().catch(() => ({} as any));
              if (res.ok && data.success) {
              setJobInfo({ ...jobInfo, status: "completed" });
              if (data.rating_request) rating.openFromCompletion(data.rating_request);
              rating.check();
            }
            else Alert.alert("Could not complete", data.message || "Please try again.");
          } catch { Alert.alert("Network error", "Check your connection and try again."); }
          setJobBusy(false);
          refreshJob();
        },
      },
    ]);
  };

  const cancelJob = async (reason: string, note: string) => {
    if (!jobInfo || jobBusy) return;
    setJobBusy(true);
    try {
      const res = await fetch(`${API}/chat-requests/job/${jobInfo.job_id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ reason, note }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (res.ok && data.success) { setShowCancelJob(false); setJobInfo({ ...jobInfo, status: "cancelled" }); }
      else Alert.alert("Could not cancel", data.message || "Please try again.");
    } catch { Alert.alert("Network error", "Check your connection and try again."); }
    setJobBusy(false);
    refreshJob();
  };

  const hasValidId = !!publicId && publicId !== "undefined";
  const isLight = !!bgTheme.light;
  const hasText = !!input.trim();

  // Scroll-position tracking (mirrors GuestMessagesScreen.tsx) — lets us
  // show a floating "scroll to bottom" button and know when it's safe to
  // auto-scroll on a new message vs. leave the artisan where they are.
  const isNearBottomRef = useRef(true);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const handleListScroll = (e: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distanceFromBottom = contentSize.height - contentOffset.y - layoutMeasurement.height;
    const nearBottom = distanceFromBottom < 100;
    isNearBottomRef.current = nearBottom;
    setShowScrollBtn(!nearBottom);
  };
  const scrollToBottom = () => {
    isNearBottomRef.current = true;
    setShowScrollBtn(false);
    listRef.current?.scrollToEnd({ animated: true });
  };

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  useAudioRecorderState(audioRecorder);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSecs,  setRecordSecs]  = useState(0);
const recordStartRef = useRef(0);
const [keyboardVisible, setKeyboardVisible] = useState(false);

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

  // Tracks whether the system keyboard is up, so the composer can drop
  // its extra nav-bar bottom padding while the keyboard is already
  // occupying that space — this is what closes the gap seen vs WhatsApp.
  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  // ── Initial load + Socket.IO — merge, never replace ─────────────────────
  useEffect(() => {
    if (!room) return;
    if (!hasValidId) { setLoadError(true); return; }
    setLoadError(false);

    fetch(`${API}/artisan/conversations/${publicId}`, { headers: { Authorization: `Bearer ${artisanToken}` } })
      .then(r => r.json())
   .then(d => { if (d.success) { setMessages(d.messages || []); setChatLocked(!!d.chat_locked); applyConvInfo(d.conversation); } else setLoadError(true); })
     .catch(() => setLoadError(true));

    socketService.joinChatRoom(room);
    (socketService as any).joinJobRoom?.(jobId);

    const unsub = socketService.onChatMessage((msg: any) => {
      if (msg.conversation_public_id === publicId) {
        setMessages(prev => upsertIncomingMessage(prev, msg));
      }
    });
    const unsubTyping = socketService.onTyping((data: any) => {
      if (String(data?.job_id) === String(jobId) && data?.sender_type !== "artisan") {
        setOtherTyping(!!data.typing);
      }
    });

    return () => { unsub?.(); unsubTyping?.(); };
  }, [room, hasValidId]);

  // Runs once when the screen mounts with a valid conversation — marks it
  // read and notifies the parent.
  useEffect(() => {
    if (!room || !hasValidId) return;
    onOpened?.(room);
    fetch(`${API}/artisan/conversations/${publicId}/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
    }).catch(() => {});
  }, [room, hasValidId]);

  // ── Poll — merge, never replace ─────────────────────────────────────────
  useEffect(() => {
    if (!room || !hasValidId) return;
    const interval = setInterval(() => {
      fetch(`${API}/artisan/conversations/${publicId}`, { headers: { Authorization: `Bearer ${artisanToken}` } })
        .then(r => r.json())
        .then(d => {
        if (!d.success) return;
          applyConvInfo(d.conversation);
          setChatLocked(!!d.chat_locked);
          setMessages(prev => {
            const merged = mergeServerMessages(prev, d.messages || []);
            return shouldSkipUpdate(prev, merged) ? prev : merged;
          });
        })
        .catch(() => {});
    }, 4000);
    return () => clearInterval(interval);
  }, [room, publicId, artisanToken, hasValidId]);

  // Auto-scroll to the newest message whenever the list grows AND the
  // artisan is at (or near) the bottom already — this covers: initial
  // load, every message the artisan sends (send functions force
  // isNearBottomRef to true before appending), and incoming messages
  // while already at the bottom. If the artisan has scrolled up to read
  // older messages, this does nothing, and the floating "scroll to
  // bottom" button takes over instead — same behavior as WhatsApp and
  // as GuestMessagesScreen.tsx.
  useEffect(() => {
    if (messages.length > 0 && isNearBottomRef.current) {
      setShowScrollBtn(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    }
  }, [messages.length]);

  const notifyTyping = (isTyping: boolean) => socketService.emitTyping(jobId, isTyping, "artisan");
  const handleInputChange = (text: string) => {
    setInput(text);
    notifyTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => notifyTyping(false), 2000);
  };

  // ── Text send — optimistic AND reconciled/failable ──────────────────────
  const sendTextMessage = useCallback(async (text: string, existingClientId?: string) => {
    if (!hasValidId || !text.trim()) return;
    const clientId = existingClientId || genClientId();

    if (existingClientId) {
      setMessages(prev => markRetrying(prev, clientId, "sending"));
    } else {
      isNearBottomRef.current = true;
      setMessages(prev => [...prev, {
        public_id: clientId,
        client_id: clientId,
        sender_type: "artisan",
        message_type: "text",
        message_body: text,
        created_at: new Date().toISOString(),
        upload_status: "sending",
        retry_text: text,
      }]);
    }

    try {
      const res = await fetch(`${API}/artisan/conversations/${publicId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ message: text }),
      });
          const data = await res.json().catch(() => ({} as any));
      console.log("[send artisan]", res.status, publicId, JSON.stringify(data));
      if (res.ok && data.success && data.message) {
        setMessages(prev => reconcileWithServerResponse(prev, clientId, data.message));
      } else {
        setMessages(prev => markFailed(prev, clientId, data.message || "Could not send message"));
      }
      if (data.code === "CHAT_LOCKED") setChatLocked(true);
    } catch (err: any) {
      setMessages(prev => markFailed(prev, clientId, err?.message || "Network error"));
    }
  }, [hasValidId, publicId, artisanToken]);

  const send = () => {
    if (!input.trim() || !hasValidId) return;
    const typed = input.trim();
    const text = replyTo ? `↩️ ${(replyTo.message_body || "").slice(0, 80)}\n${typed}` : typed;
    setInput("");
    setReplyTo(null);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    notifyTyping(false);
    sendTextMessage(text);
  };

  // ── Media upload — optimistic, real progress, never deletes on failure ──
  const uploadMedia = useCallback(async (
    localUri: string,
    mimeType: string,
    fileName: string,
    kind: UploadableKind,
    durationSecs?: number,
    existingClientId?: string
  ) => {
    if (!hasValidId) return;
    const clientId = existingClientId || genClientId();
    const fallback = kind === "image" ? "📷 Photo" : kind === "video" ? "🎥 Video" : kind === "voice" ? "🎤 Voice message" : `📎 ${fileName}`;

    if (existingClientId) {
      setMessages(prev => markRetrying(prev, clientId, "uploading"));
    } else {
      isNearBottomRef.current = true;
      setMessages(prev => [...prev, {
        public_id: clientId,
        client_id: clientId,
        sender_type: "artisan",
        message_type: kind,
        message_body: fallback,
        media_url: localUri,
        local_uri: localUri,
        media_mime: mimeType,
        media_duration_secs: durationSecs || null,
        media_filename: fileName,
        created_at: new Date().toISOString(),
        upload_status: "uploading",
        upload_progress: 0,
        retry_kind: kind,
        retry_mime: mimeType,
        retry_filename: fileName,
        retry_duration_secs: durationSecs,
      }]);
    }

    const result = await uploadMediaFile({
      url: `${API}/artisan/conversations/${publicId}/messages/media`,
      token: artisanToken,
      localUri,
      mimeType,
      fileName,
      durationSecs,
      onProgress: pct => setMessages(prev => updateProgress(prev, clientId, pct)),
    });

    if (result.success && result.data?.message) {
      setMessages(prev => reconcileWithServerResponse(prev, clientId, result.data.message));
    } else {
      console.error("[uploadMedia] failed:", result.error, result.status);
      setMessages(prev => markFailed(prev, clientId, result.error || `Upload failed (status ${result.status})`));
    }
  }, [hasValidId, publicId, artisanToken]);

  const retryMessage = useCallback((m: ChatMessage) => {
    const clientId = m.client_id || m.public_id;
    if (m.message_type === "text") {
      sendTextMessage(m.retry_text || m.message_body, clientId);
    } else if (m.local_uri && m.retry_kind) {
      uploadMedia(m.local_uri, m.retry_mime || "application/octet-stream", m.retry_filename || "file", m.retry_kind, m.retry_duration_secs, clientId);
    }
  }, [sendTextMessage, uploadMedia]);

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

  const pickVideo = async () => {
    setShowAttachMenu(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert("Permission needed", "Please allow photo library access in your device settings."); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], quality: 0.7 });
    if (!result.canceled && result.assets?.[0]) {
      const a = result.assets[0];
      uploadMedia(a.uri, a.mimeType || "video/mp4", a.fileName || `video_${Date.now()}.mp4`, "video");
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
    if (heldMs < 800) return;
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

  const startReply = (m: ChatMessage) => { setActionMsg(null); setReplyTo(m); };
  const copyMessage = async (m: ChatMessage) => { setActionMsg(null); await Clipboard.setStringAsync(m.message_body || ""); };
  const confirmDeleteFromMenu = (m: ChatMessage) => { setActionMsg(null); deleteMessage(m.public_id); };

  const deleteMessage = (messagePublicId: string) => {
    if (!hasValidId || !messagePublicId || messagePublicId.startsWith("temp_")) return;
    Alert.alert("Delete message?", "This message will be removed for both of you.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: () => {
          setMessages(prev => prev.filter(m => m.public_id !== messagePublicId));
          fetch(`${API}/artisan/conversations/${publicId}/messages/${messagePublicId}`, {
            method: "DELETE", headers: { Authorization: `Bearer ${artisanToken}` },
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
        text: "Clear", style: "destructive",
        onPress: () => {
          setMessages([]);
          fetch(`${API}/artisan/conversations/${publicId}/messages`, {
            method: "DELETE", headers: { Authorization: `Bearer ${artisanToken}` },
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
          text: "Block", style: "destructive",
          onPress: async () => {
            try {
              await fetch(`${API}/artisan/conversations/${publicId}/block`, {
                method: "POST", headers: { Authorization: `Bearer ${artisanToken}` },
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

  const doBlock = () => {
    setShowMoreMenu(false);
    if (!hasValidId || blockBusy) return;
    Alert.alert(
      "Block this customer?",
      `You and ${otherName || "this customer"} will not be able to send messages in this chat. You can unblock anytime.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block", style: "destructive",
          onPress: async () => {
            setBlockBusy(true);
            try {
              const res = await fetch(`${API}/artisan/conversations/${publicId}/block`, {
                method: "POST", headers: { Authorization: `Bearer ${artisanToken}` },
              });
              const data = await res.json().catch(() => ({} as any));
              if (res.ok && data.success) { setIsBlocked(true); setBlockedBy("artisan"); }
              else Alert.alert("Could not block", data.message || "Please try again.");
            } catch {
              Alert.alert("Network error", "Check your connection and try again.");
            }
            setBlockBusy(false);
          },
        },
      ]
    );
  };

  const doUnblock = () => {
    setShowMoreMenu(false);
    if (!hasValidId || blockBusy) return;
    Alert.alert(
      "Unblock this customer?",
      "You will be able to send and receive messages again.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Unblock",
          onPress: async () => {
            setBlockBusy(true);
            try {
              const res = await fetch(`${API}/artisan/conversations/${publicId}/unblock`, {
                method: "POST", headers: { Authorization: `Bearer ${artisanToken}` },
              });
              const data = await res.json().catch(() => ({} as any));
              if (res.ok && data.success) { setIsBlocked(false); setBlockedBy(null); }
              else Alert.alert("Could not unblock", data.message || "Please try again.");
            } catch {
              Alert.alert("Network error", "Check your connection and try again.");
            }
            setBlockBusy(false);
          },
        },
      ]
    );
  };

  const renderMessage = ({ item: m, index: i }: { item: ChatMessage; index: number }) => (
    <MessageBubble
      message={m}
      previousMessage={messages[i - 1]}
      isMe={m.sender_type === "artisan"}
      isLight={isLight}
      bubbleThemBg={bgTheme.bubbleThemBg}
      textColor={bgTheme.textColor}
      mutedText={bgTheme.mutedText}
      styles={cd}
      onLongPress={setActionMsg}
      onOpenImage={setViewImage}
      onOpenVideo={setViewVideo}
      onOpenFile={(url) => { if (url) Linking.openURL(url).catch(err => console.error("[openFile]", err)); }}
      onRetry={retryMessage}
    />
  );

  return (
    <View style={[cd.sheet, { backgroundColor: bgTheme.sheetBg, flex: 1 }]}>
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
        <TouchableOpacity style={cd.moreMenuItem} onPress={isBlocked ? (blockedBy === "artisan" ? doUnblock : () => { setShowMoreMenu(false); Alert.alert("Chat blocked", blockedBy === "admin" ? "This chat was restricted by Zuno Support." : "This chat is blocked. You cannot send messages in it."); }) : doBlock}>
         <Ionicons name={isBlocked ? "shield-checkmark-outline" : "ban-outline"} size={17} color={isBlocked ? "#22c55e" : "#ef4444"} />
         <Text style={[cd.moreMenuItemDangerTxt, isBlocked && { color: "#22c55e" }]}>{isBlocked ? "Unblock Customer" : "Block Customer"}</Text>
          </TouchableOpacity>
        </View>
      )}

      {showBgPicker && (
        <View style={[cd.bgPickerRow, isLight && cd.bgPickerRowLight]}>
          {CHAT_BG_THEMES.map(theme => (
            <TouchableOpacity
              key={theme.key}
              onPress={() => selectBgTheme(theme)}
              style={[cd.bgSwatch, { backgroundColor: theme.swatch }, theme.light && cd.bgSwatchBorder, bgTheme.key === theme.key && cd.bgSwatchActive]}
            >
              {bgTheme.key === theme.key && <Ionicons name="checkmark" size={16} color={theme.light ? "#111827" : "#fff"} />}
            </TouchableOpacity>
          ))}
        </View>
      )}

      {chatLocked ? (
        <View style={cd.errorBox}>
          <Ionicons name="lock-closed" size={44} color="#f97316" />
          <Text style={[cd.errorTitle, isLight && cd.errorTitleLight]}>Subscribe to read this message</Text>
          <Text style={[cd.errorSub, isLight && cd.errorSubLight]}>
            {otherName || "A customer"} sent you a message about a job. Free (Basic) accounts can't read or reply to customer chats. Upgrade to a paid plan to unlock this chat.
          </Text>
          <TouchableOpacity style={cd.lockBtn} onPress={() => { onClose(); router.push("/plans"); }} activeOpacity={0.85}>
            <Text style={cd.lockBtnTxt}>Subscribe Now</Text>
          </TouchableOpacity>
        </View>
      ) : !hasValidId || loadError ? (
        <View style={cd.errorBox}>
          <Ionicons name="alert-circle-outline" size={40} color="#ef4444" />
          <Text style={[cd.errorTitle, isLight && cd.errorTitleLight]}>Couldn't load this conversation</Text>
          <Text style={[cd.errorSub, isLight && cd.errorSubLight]}>
            This chat is missing an ID from the server, so messages can't be loaded right now. Try closing and reopening it, or contact support if this keeps happening.
          </Text>
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(m, i) => m.client_id || m.public_id || String(i)}
            renderItem={renderMessage}
            style={cd.messagesArea}
            contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8 }}
            onScroll={handleListScroll}
            scrollEventThrottle={16}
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

          {showScrollBtn && !isRecording && (
            <TouchableOpacity
              style={[
                cd.scrollToBottomBtn,
                isLight && cd.scrollToBottomBtnLight,
                { bottom: (keyboardVisible ? 12 : Math.max(insetsCd.bottom, 12)) + 72 },
              ]}
              onPress={scrollToBottom}
              activeOpacity={0.85}
            >
              <Ionicons name="chevron-down" size={22} color={isLight ? "#111827" : "#fff"} />
            </TouchableOpacity>
          )}

            <RatingPopup
            visible={!!rating.current}
            item={rating.current}
            raterRole="artisan"
            submitting={rating.submitting}
            success={rating.success}
            error={rating.error}
            onClose={rating.dismiss}
            onSubmit={rating.submit}
          />

             {false && jobInfo && (
            <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: isLight ? "#e5e7eb" : "#222", backgroundColor: isLight ? "#f9fafb" : "#0f0f0f" }}>
              <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 11, fontWeight: "800", letterSpacing: 1, marginBottom: 6 }}>JOB CONTROL</Text>
              {(jobInfo.status === "assigned" || jobInfo.status === "in_progress") ? (
                <>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 14, fontWeight: "800" }}>Mark Job as Completed</Text>
                      <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 12, marginTop: 1 }}>Turn on when the service has been completed.</Text>
                    </View>
                    <TouchableOpacity onPress={confirmCompleteJob} disabled={jobBusy} activeOpacity={0.8}
                      style={{ width: 50, height: 28, borderRadius: 14, backgroundColor: "#3a3a3a", justifyContent: "center", paddingHorizontal: 3, opacity: jobBusy ? 0.6 : 1 }}>
                      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: "#fff" }} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => setShowCancelJob(true)} disabled={jobBusy} activeOpacity={0.8}
                    style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "rgba(239,68,68,0.08)", borderWidth: 1, borderColor: "rgba(239,68,68,0.25)" }}>
                    <Ionicons name="close-circle-outline" size={18} color="#ef4444" />
                    <Text style={{ color: "#ef4444", fontWeight: "700", fontSize: 13 }}>Cancel Job</Text>
                  </TouchableOpacity>
                </>
              ) : jobInfo.status === "completed" ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ width: 50, height: 28, borderRadius: 14, backgroundColor: "#22c55e", justifyContent: "center", alignItems: "flex-end", paddingHorizontal: 3 }}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: "#fff" }} />
                  </View>
                  <Text style={{ color: "#22c55e", fontWeight: "800", fontSize: 13 }}>Job completed</Text>
                </View>
              ) : (
                <Text style={{ color: "#ef4444", fontWeight: "800", fontSize: 13 }}>This job was cancelled</Text>
              )}
            </View>
          )}
          {showCancelJob && jobInfo && (
            <JobCancelModal reasons={jobInfo.reasons || []} busy={jobBusy} onClose={() => setShowCancelJob(false)} onConfirm={cancelJob} />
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
              <TouchableOpacity style={cd.attachMenuItem} onPress={pickVideo}>
                <View style={[cd.attachMenuIcon, { backgroundColor: "#ec4899" }]}><Ionicons name="videocam" size={18} color="#fff" /></View>
                <Text style={[cd.attachMenuTxt, isLight && cd.attachMenuTxtLight]}>Video</Text>
              </TouchableOpacity>
              <TouchableOpacity style={cd.attachMenuItem} onPress={pickDocument}>
                <View style={[cd.attachMenuIcon, { backgroundColor: "#3b82f6" }]}><Ionicons name="document" size={18} color="#fff" /></View>
                <Text style={[cd.attachMenuTxt, isLight && cd.attachMenuTxtLight]}>Document</Text>
              </TouchableOpacity>
            </View>
          )}

            {isBlocked ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: (keyboardVisible ? 12 : Math.max(insetsCd.bottom, 12)) + 4, borderTopWidth: 1, borderTopColor: isLight ? "#e5e7eb" : "#222", alignItems: "center", gap: 10 }}>
            <Ionicons name="lock-closed" size={22} color="#f59e0b" />
            <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 15, fontWeight: "800" }}>
              {blockedBy === "admin" ? "Chat restricted" : blockedBy === "artisan" ? "You have blocked this customer" : "This chat is blocked"}
            </Text>
            <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 13, textAlign: "center", lineHeight: 19 }}>
              {blockedBy === "admin"
                ? "This conversation was restricted by Zuno Support. You cannot send messages right now."
                : blockedBy === "artisan"
                  ? "You cannot send or receive messages in this conversation while the block is active."
                  : "You cannot send messages in this conversation."}
            </Text>
            {blockedBy === "artisan" && (
              <TouchableOpacity onPress={doUnblock} activeOpacity={0.85} style={{ backgroundColor: "#f97316", borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28, marginTop: 4 }}>
                <Text style={{ color: "#fff", fontWeight: "800", fontSize: 14 }}>Unblock customer</Text>
              </TouchableOpacity>
            )}
          </View>
           ) : jobInfo?.status === "cancelled" ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: (keyboardVisible ? 12 : Math.max(insetsCd.bottom, 12)) + 4, borderTopWidth: 1, borderTopColor: isLight ? "#e5e7eb" : "#222", alignItems: "center", gap: 6 }}>
            <Ionicons name="lock-closed" size={20} color="#ef4444" />
            <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 14, fontWeight: "800" }}>Chat closed</Text>
            <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 12.5, textAlign: "center", lineHeight: 18 }}>This job was cancelled, so messages are turned off. Your chat history is kept.</Text>
          </View>
        ) : isRecording ? (
          <VoiceRecordingBar
            seconds={recordSecs}
            onCancel={cancelRecording}
            onSend={stopAndSendRecording}
            isLight={isLight}
            bottomPadding={keyboardVisible ? 12 : Math.max(insetsCd.bottom, 12)}
          />
        ) : (
        <View style={[cd.inputRow, isLight && cd.inputRowLight, { paddingBottom: keyboardVisible ? 12 : Math.max(insetsCd.bottom, 12) }]}>
            <View style={[cd.inputBox, isLight && cd.inputBoxLight]}>
                         <TextInput
              style={[cd.inputBoxText, isLight && cd.inputBoxTextLight]}
              placeholder="Type a message..."
              placeholderTextColor={isLight ? "#9ca3af" : "#666"}
              value={input}
              onChangeText={handleInputChange}
              onFocus={() => { setShowEmojiPicker(false); setShowAttachMenu(false); }}
              multiline
            />
            <View style={cd.inputBoxIconsRow}>
              <TouchableOpacity
                onPress={() => {
                  if (showEmojiPicker) {
                    setShowEmojiPicker(false);
                  } else {
                    Keyboard.dismiss();
                    setShowAttachMenu(false);
                    setShowEmojiPicker(true);
                  }
                }}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="happy-outline" size={22} color={showEmojiPicker ? "#f97316" : isLight ? "#6b7280" : "#9ca3af"} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  if (showAttachMenu) {
                    setShowAttachMenu(false);
                  } else {
                    Keyboard.dismiss();
                    setShowEmojiPicker(false);
                    setShowAttachMenu(true);
                  }
                }}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="attach" size={22} color={showAttachMenu ? "#f97316" : isLight ? "#6b7280" : "#9ca3af"} />
              </TouchableOpacity>
              </View>
            </View>
            {/* No `disabled` here on purpose — composer stays fully usable
                while a previous message is still sending/uploading. */}
                     <TouchableOpacity style={cd.sendBtn} onPress={hasText ? send : startRecording}>
            <Ionicons name={hasText ? "send" : "mic"} size={18} color="#fff" />
          </TouchableOpacity>
        </View>
        )}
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

      {viewVideo && (
        <VideoPlayerModal url={viewVideo} onClose={() => setViewVideo(null)} />
      )}
    </View>
  );
}

// ─── Left-side chat navigation drawer (unchanged) ──────────────────────────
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
      onPanResponderMove: (_, gesture) => { if (gesture.dx < 0) translateX.setValue(gesture.dx); },
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx < -DRAWER_WIDTH * 0.3 || gesture.vx < -0.5) closeAnimated();
        else Animated.spring(translateX, { toValue: 0, useNativeDriver: true, friction: 8, tension: 65 }).start();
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
              <TouchableOpacity key={item.key} style={[nd.item, active && nd.itemActive]} activeOpacity={0.75} onPress={() => { onSelectFilter(item.key); closeAnimated(); }}>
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
              <TouchableOpacity key={`f_${item.key}`} style={nd.filterRow} activeOpacity={0.75} onPress={() => { onSelectFilter(item.key); closeAnimated(); }}>
                <Text style={[nd.filterLabel, active && { color: "#f97316", fontWeight: "800" }]}>
                  {item.key === "all" ? "All" : item.key === "active" ? "Active Jobs" : item.key === "unread" ? "Unread" : "Completed"}
                </Text>
                <View style={[nd.radio, active && nd.radioActive]}>{active && <View style={nd.radioDot} />}</View>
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

// ─── Conversation row (unchanged) ─────────────────────────────────────────
function ConversationRow({ item, onPress, onLongPress }: { item: Conversation; onPress: () => void; onLongPress: () => void }) {
  const photoUri = mediaFullUrl(item.customer_photo);
  return (
    <TouchableOpacity style={cl.row} activeOpacity={0.7} onPress={onPress} onLongPress={onLongPress}>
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
        {!item.public_id && (
          <View style={cl.syncIssueRow}>
            <Ionicons name="warning-outline" size={12} color="#f59e0b" />
            <Text style={cl.syncIssueTxt}>  Sync issue — tap to retry</Text>
          </View>
        )}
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

// ─── Main Messages Screen (unchanged) ──────────────────────────────────────
interface MessagesScreenProps {
  injectedConversation?: Conversation | null;
  autoOpenRoom?: string | null;
  hideClose?: boolean;
}

export default function MessagesScreen({ injectedConversation, autoOpenRoom, hideClose }: MessagesScreenProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { artisanData, artisanToken } = useAuth();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading,       setLoading]       = useState(true);
  const [refreshing,    setRefreshing]    = useState(false);
  const [search,        setSearch]        = useState("");
  const [filter,        setFilter]        = useState<FilterKey>("all");
  const [showDrawer,    setShowDrawer]    = useState(false);
  const [lastSynced,    setLastSynced]    = useState<Date | null>(null);
  const [, forceTick] = useState(0);
  const [actionConv, setActionConv] = useState<Conversation | null>(null);

  const fetchConversations = async () => {
    try {
      const res = await fetch(`${API}/artisan/conversations`, { headers: { Authorization: `Bearer ${artisanToken}` } });
      const data = await res.json();
      if (data.success && Array.isArray(data.conversations)) {
        const missingIds = data.conversations.filter((c: any) => !c.public_id);
        if (missingIds.length > 0) {
          console.warn(`[MessagesScreen] ${missingIds.length} conversation(s) missing public_id — showing with sync-issue indicator.`, missingIds);
        }
        setConversations(data.conversations);
      }
      setLastSynced(new Date());
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    const t = setInterval(() => forceTick(n => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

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

  useEffect(() => { fetchConversations(); }, []);

  useEffect(() => {
    if (!injectedConversation) return;
    if (!injectedConversation.public_id) {
      console.warn("[MessagesScreen] injectedConversation missing public_id — skipping merge.", injectedConversation);
      return;
    }
    setConversations(prev => {
      const exists = prev.some(c => c.room === injectedConversation.room);
      if (exists) return prev.map(c => c.room === injectedConversation.room ? { ...c, ...injectedConversation } : c);
      return [injectedConversation, ...prev];
    });
  }, [injectedConversation]);

  useEffect(() => {
    if (!autoOpenRoom) return;
    const found = conversations.find(c => c.room === autoOpenRoom) || injectedConversation || null;
    if (found && found.public_id) {
      router.push({
        pathname: "/chat/[room]",
        params: { room: found.public_id, socketRoom: found.room || "", publicId: found.public_id, customerName: found.customer_name, customerPhoto: found.customer_photo || "" },
      });
    }
  }, [autoOpenRoom]);

  const onRefresh = async () => { setRefreshing(true); await fetchConversations(); setRefreshing(false); };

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
      return c.customer_name?.toLowerCase().includes(q) || c.job_category?.toLowerCase().includes(q) || c.job_location?.toLowerCase().includes(q);
    });

  const FILTER_TABS: { key: FilterKey; label: string }[] = [
    { key: "all", label: "All" }, { key: "active", label: "Active Jobs" }, { key: "unread", label: "Unread" }, { key: "completed", label: "Completed" },
  ];

  const content = (
    <View style={ms.root}>
      <ChatNavDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} activeFilter={filter} onSelectFilter={setFilter} counts={counts} onPremium={() => { setShowDrawer(false); router.push("/plans"); }} />

      <View style={[ms.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity style={ms.iconBtn} onPress={() => setShowDrawer(true)} activeOpacity={0.8}>
          <Ionicons name="menu" size={22} color="#fff" />
        </TouchableOpacity>
        <Text style={ms.headerTitle}>Messages</Text>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <TouchableOpacity style={ms.iconBtn} activeOpacity={0.8}><Ionicons name="search" size={20} color="#fff" /></TouchableOpacity>
          {!hideClose && (
            <TouchableOpacity style={ms.iconBtn} onPress={() => router.back()} activeOpacity={0.8}><Ionicons name="close" size={22} color="#fff" /></TouchableOpacity>
          )}
        </View>
      </View>

      <View style={ms.searchBar}>
        <Ionicons name="search" size={16} color="#666" />
        <TextInput style={ms.searchInput} placeholder="Search customers or jobs..." placeholderTextColor="#666" value={search} onChangeText={setSearch} />
      </View>
      {!!lastSynced && <Text style={ms.syncedTxt}>{fmtLastSynced()}</Text>}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={ms.tabsRow} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
        {FILTER_TABS.map(tab => {
          const active = filter === tab.key;
          return (
            <TouchableOpacity key={tab.key} style={[ms.tab, active && ms.tabActive]} onPress={() => setFilter(tab.key)} activeOpacity={0.8}>
              <Text style={[ms.tabTxt, active && ms.tabTxtActive]}>{tab.label}</Text>
              {counts[tab.key] > 0 && tab.key !== "all" && (
                <View style={[ms.tabBadge, active && ms.tabBadgeActive]}><Text style={ms.tabBadgeTxt}>{counts[tab.key]}</Text></View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView style={{ flex: 1, marginTop: 8 }} contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#f97316" />}>
        {loading ? (
          <View style={ms.emptyBox}><Text style={ms.emptyTxt}>Loading conversations…</Text></View>
        ) : filtered.length === 0 ? (
          <View style={ms.emptyBox}>
            <Text style={ms.emptyEmoji}>💬</Text>
            <Text style={ms.emptyTxt}>{search.trim() ? "No conversations match your search." : "No conversations yet."}</Text>
          </View>
        ) : (
          filtered.map(item => (
            <ConversationRow
              key={item.id}
              item={item}
              onPress={() => router.push({
                pathname: "/chat/[room]",
                params: { room: item.public_id, socketRoom: item.room || "", publicId: item.public_id, customerName: item.customer_name, customerPhoto: item.customer_photo || "" },
              })}
              onLongPress={() => setActionConv(item)}
            />
          ))
        )}
      </ScrollView>
    </View>
  );

    const deleteConversation = (conv: Conversation, scope: "me" | "everyone") => {
    setActionConv(null);
    Alert.alert(
      scope === "everyone" ? "Delete for everyone?" : "Delete for me?",
      scope === "everyone"
        ? `This deletes the chat with ${conv.customer_name} for both of you.`
        : `This removes the chat from your list. ${conv.customer_name} will still have it.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: async () => {
          setConversations(prev => prev.filter(c => c.id !== conv.id));
          try {
            const res = await fetch(`${API}/artisan/conversations/${conv.public_id}?scope=${scope}`, {
              method: "DELETE", headers: { Authorization: `Bearer ${artisanToken}` },
            });
            if (!res.ok) throw new Error("fail");
          } catch {
            Alert.alert("Could not delete", "Check your connection and try again.");
            fetchConversations();
          }
        }},
      ]
    );
  };

  const convActionModal = actionConv ? (
    <Modal visible transparent animationType="fade" onRequestClose={() => setActionConv(null)}>
      <TouchableOpacity style={ca.overlay} activeOpacity={1} onPress={() => setActionConv(null)}>
        <View style={ca.sheet}>
          <View style={ca.nameRow}>
            <View style={ca.avatar}><Text style={ca.avatarTxt}>{actionConv.customer_name?.[0] || "?"}</Text></View>
            <View>
              <Text style={ca.name}>{actionConv.customer_name}</Text>
              <Text style={ca.job}>{actionConv.job_category || "Job"}</Text>
            </View>
          </View>
          <View style={ca.divider} />
          <TouchableOpacity style={ca.item} onPress={() => {
            setActionConv(null);
            router.push({ pathname: "/chat/[room]", params: { room: actionConv.public_id, socketRoom: actionConv.room || "", publicId: actionConv.public_id, customerName: actionConv.customer_name, customerPhoto: actionConv.customer_photo || "" } });
          }}>
            <Ionicons name="chatbubble-outline" size={20} color="#fff" />
            <Text style={ca.itemTxt}>Open Chat</Text>
          </TouchableOpacity>
          <TouchableOpacity style={ca.item} onPress={() => { setActionConv(null); markRoomRead(actionConv.room); }}>
            <Ionicons name="checkmark-done-outline" size={20} color="#22c55e" />
            <Text style={[ca.itemTxt, { color: "#22c55e" }]}>Mark as Read</Text>
          </TouchableOpacity>
                   <TouchableOpacity style={ca.item} onPress={() => deleteConversation(actionConv, "me")}>
            <Ionicons name="trash-outline" size={20} color="#ef4444" />
            <Text style={[ca.itemTxt, { color: "#ef4444" }]}>Delete for me</Text>
          </TouchableOpacity>
          <TouchableOpacity style={ca.item} onPress={() => deleteConversation(actionConv, "everyone")}>
            <Ionicons name="trash-bin-outline" size={20} color="#ef4444" />
            <Text style={[ca.itemTxt, { color: "#ef4444" }]}>Delete for everyone</Text>
          </TouchableOpacity>
          <TouchableOpacity style={ca.item} onPress={() => setActionConv(null)}>
            <Ionicons name="close-outline" size={20} color="#888" />
            <Text style={[ca.itemTxt, { color: "#888" }]}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  ) : null;

  return <>{content}{convActionModal}</>;
}

// ─── Styles (unchanged) ─────────────────────────────────────────────────────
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

const ca = StyleSheet.create({
  overlay:   { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet:     { backgroundColor: "#1a1a1a", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, borderWidth: 1, borderColor: "#2a2a2a" },
  nameRow:   { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  avatar:    { width: 44, height: 44, borderRadius: 22, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  avatarTxt: { color: "#fff", fontWeight: "800", fontSize: 18 },
  name:      { color: "#fff", fontWeight: "800", fontSize: 16 },
  job:       { color: "#f97316", fontSize: 12, marginTop: 2 },
  divider:   { height: 1, backgroundColor: "#2a2a2a", marginBottom: 8 },
  item:      { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#222" },
  itemTxt:   { color: "#fff", fontSize: 15, fontWeight: "600" },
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
  syncIssueRow:   { flexDirection: "row", alignItems: "center", marginTop: 2 },
  syncIssueTxt:   { color: "#f59e0b", fontSize: 11, fontWeight: "700" },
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
  dateSeparatorRow: { alignItems: "center", marginVertical: 8 },
  dateSeparatorTxt: { color: "#9ca3af", fontSize: 12, fontWeight: "700", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10, overflow: "hidden" },
  dateSeparatorTxtLight: { color: "#6b7280", backgroundColor: "rgba(0,0,0,0.05)" },
  errorBox:     { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 10 },
  errorTitle:   { color: "#fff", fontSize: 16, fontWeight: "800", marginTop: 4 },
  errorTitleLight: { color: "#111827" },
  errorSub:     { color: "#888", fontSize: 13, textAlign: "center", lineHeight: 20 },
  errorSubLight: { color: "#6b7280" },
  lockBtn:      { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 14, paddingHorizontal: 36, marginTop: 14 },
  lockBtnTxt:   { color: "#fff", fontWeight: "900", fontSize: 15 },
  bubbleRow:    { flexDirection: "row", marginBottom: 6 },
  bubbleRowMe:  { justifyContent: "flex-end" },
  bubble:       { maxWidth: "80%", borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
bubbleMe:     { backgroundColor: "#22c55e", borderBottomRightRadius: 4 },
  bubbleThem:   { backgroundColor: "#1e1e1e", borderBottomLeftRadius: 4 },
  bubbleImageWrap: { padding: 6 },
  bubbleImage:  { width: 210, height: 210, borderRadius: 12 },
  mediaRelative: { position: "relative" },
  mediaRelativeInline: { position: "relative" },
  bubbleTxt:    { color: "#fff", fontSize: 16, lineHeight: 22, fontWeight: "500" },
  bubbleMetaRow:{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 2, paddingHorizontal: 2, gap: 2 },
  bubbleTime:   { color: "#ffffff", fontSize: 10, fontWeight: "600" },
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
inputRow:      { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 10, gap: 8, borderTopWidth: 1, borderTopColor: "#222" },
  inputRowLight: { borderTopColor: "#e5e7eb" },
inputBox:        { flex: 1, backgroundColor: "#1a1a1a", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 0, minHeight: 48, maxHeight: 140, flexDirection: "row", alignItems: "center", gap: 10 },
  inputBoxLight:   { backgroundColor: "#f3f4f6" },
inputBoxText:      { color: "#fff", fontSize: 16, lineHeight: 21, maxHeight: 90, paddingVertical: 8, flex: 1 },
  inputBoxTextLight: { color: "#111827" },
 inputBoxIconsRow: { flexDirection: "row", gap: 14, alignItems: "center" },
  sendBtn:      { width: 46, height: 46, borderRadius: 23, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  sendBtnRecording: { backgroundColor: "#ef4444" },
  scrollToBottomBtn:      { position: "absolute", right: 16, width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(30,30,30,0.9)", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.12)", elevation: 6, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 6, zIndex: 15 },
  scrollToBottomBtnLight: { backgroundColor: "rgba(255,255,255,0.95)", borderColor: "#e5e7eb" },
  imageViewerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" },
  imageViewerImg:     { width: "92%", height: "70%" },
  imageViewerClose:   { position: "absolute", top: 50, right: 20, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
});