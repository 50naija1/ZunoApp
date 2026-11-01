// screens/GuestMessagesScreen.tsx
//
// ═══════════════════════════════════════════════════════════════════════════
// This is your latest version (phone-gate removed, real router.push
// navigation to /chat/(room) instead of local activeConv state) with the
// optimistic-messaging fix applied ONLY inside ConversationDetail — nothing
// in GuestMessagesScreen's list/navigation/banner logic was touched.
//
// What changed inside ConversationDetail and why:
//   - Every send (text/image/video/voice/file) now gets a client_id and is
//     inserted into state before any network call (services/chat/idGenerator).
//   - The poll and socket handler MERGE using services/chat/messageReconciler
//     instead of replacing the array, so a message still uploading/sending
//     is never wiped by a poll or socket event arriving mid-upload.
//   - Uploads report real progress and never delete the message on failure —
//     they flip to a "failed" state with an inline Retry chip instead
//     (services/chat/uploadQueue.ts).
//   - The bubble rendering itself moved into components/chat/MessageBubble.tsx
//     so the exact same logic is shared with the artisan screen.
//   - Removed the `sending` boolean that disabled the whole send/mic button
//     while a previous message was still in flight — multiple messages can
//     now be sent/uploaded at once, same as WhatsApp.
//
// NEW: pushToChat is now exported (so Ask Zuno's Smart Match / Find an
// Artisan flows can open a chat the same way this screen does, instead of
// duplicating this navigation logic) and fixed for direct (job_id=NULL)
// conversations — it previously always built the room name from job_id,
// which silently became an empty string for direct chats, breaking
// real-time delivery. Room naming now matches routes/guest.js exactly:
// job-based chats use 'job_'+job_id, direct chats use 'conv_'+public_id.
// ═══════════════════════════════════════════════════════════════════════════

import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AudioModule,
  RecordingPresets,
  useAudioPlayer,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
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
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { JobCancelModal } from "../components/chat/JobCancelModal";
import { VideoPlayerModal } from "../components/chat/VideoPlayerModal";
import { VoiceRecordingBar } from "../components/chat/VoiceRecordingBar";
import { setupGuestPushNotifications } from "../services/notificationService";
import { socketService } from "../services/socketService";
import { NOTIFY_SOUND_URI } from "./notifySound";

import { AvatarCircle } from "../components/chat/AvatarCircle";
import { MessageBubble } from "../components/chat/MessageBubble";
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
const SESSION_KEY = "zuno_guest_session";
const CHAT_BG_STORAGE_KEY = "zuno_guest_chat_bg_theme";
const DASHBOARD_ROUTE = "/dashboard";

const CHAT_BG_THEMES: {
  key: string; label: string; swatch: string; sheetBg: string;
  bubbleThemBg: string; textColor: string; mutedText: string; light: boolean;
}[] = [
  { key: "midnight", label: "Midnight (default)", swatch: "#000000", sheetBg: "#000000", bubbleThemBg: "#1a1a1a", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "charcoal", label: "Charcoal",           swatch: "#1c1c1e", sheetBg: "#1c1c1e", bubbleThemBg: "#2a2a2c", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "navy",     label: "Navy",               swatch: "#0d1b2a", sheetBg: "#0d1b2a", bubbleThemBg: "#1b2c40", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "slate",    label: "Slate",              swatch: "#1f2937", sheetBg: "#1f2937", bubbleThemBg: "#374151", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "forest",   label: "Forest",             swatch: "#0d1f14", sheetBg: "#0d1f14", bubbleThemBg: "#193225", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "plum",     label: "Plum",               swatch: "#1a0e1f", sheetBg: "#1a0e1f", bubbleThemBg: "#2c1a33", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "warmgrey", label: "Warm Grey",          swatch: "#1f1c1a", sheetBg: "#1f1c1a", bubbleThemBg: "#2e2a26", textColor: "#ffffff", mutedText: "#9ca3af", light: false },
  { key: "white",    label: "White",              swatch: "#ffffff", sheetBg: "#ffffff", bubbleThemBg: "#f0f0f0", textColor: "#111827", mutedText: "#6b7280", light: true },
];

const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  { label: "Smileys",  emojis: ["😀","😁","😂","🤣","😊","😇","🙂","🙃","😉","😍","🥰","😘","😋","😜","🤪","🤑","🤗","🤔","😐","😏","🙄","😬","😌","😴","🥵","🥶","😵","🤯","🥳","😎","🤓"] },
  { label: "Gestures", emojis: ["👍","👎","👌","✌️","🤞","🤟","🤙","👈","👉","👆","👇","☝️","👋","🙌","👏","🙏","✊","👊"] },
  { label: "Hearts",   emojis: ["❤️","🧡","💛","💚","💙","💜","🖤","🤍","💔","❣️","💕","💞","💓","💗","💖","💘"] },
  { label: "Objects",  emojis: ["🔥","✨","🎉","🎊","💯","✅","❌","⭐","🌟","💡","📌","📍","🔧","🔨","⚡","☀️","🌧️","🏠","🚗","⏰"] },
];

// ─── ConversationDetail — exported so app/chat/(room) can use it ──────────
export function ConversationDetail({ onClose, conversation, sessionToken }: {
  onClose: () => void; conversation: any; sessionToken: string;
}) {
  const insetsCd = useSafeAreaInsets();
  const [messages,        setMessages]        = useState<ChatMessage[]>([]);
  const [input,           setInput]           = useState("");
  const [loading,         setLoading]         = useState(true);
  const [showBgPicker,    setShowBgPicker]    = useState(false);
  const [showMoreMenu,    setShowMoreMenu]    = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu,  setShowAttachMenu]  = useState(false);
  const [emojiTab,        setEmojiTab]        = useState(0);
  const [bgTheme,         setBgTheme]         = useState(CHAT_BG_THEMES[0]);
  const [actionMsg,       setActionMsg]       = useState<ChatMessage | null>(null);
  const [replyTo,         setReplyTo]         = useState<ChatMessage | null>(null);
   const [viewImage,       setViewImage]       = useState<string | null>(null);
  const [viewVideo,       setViewVideo]       = useState<string | null>(null);
  const [otherTyping,     setOtherTyping]     = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [isBlocked,       setIsBlocked]       = useState(false);
  const [blockedBy,       setBlockedBy]       = useState<string | null>(null);
  const [artisanOnline,   setArtisanOnline]   = useState<boolean | null>(null);
  const [isSaved,         setIsSaved]         = useState(false);
  const [artisanId,       setArtisanId]       = useState<number | null>(null);
  const [blockBusy,       setBlockBusy]       = useState(false);
  const [showProfile,   setShowProfile]     = useState(false);
  const [showReport,      setShowReport]      = useState(false);
  const [profileData,     setProfileData]     = useState<any>(null);

  const applyConvInfo = (c: any) => {
    if (!c) return;
    setIsBlocked(c.status === "blocked");
    setBlockedBy(c.blocked_by || null);
    setArtisanOnline(c.artisan_online === undefined || c.artisan_online === null ? null : !!c.artisan_online);
    setIsSaved(!!c.is_saved);
    if (c.artisan_id) setArtisanId(c.artisan_id);
  };
  const listRef          = useRef<FlatList>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Job control (chat-request jobs only) ──
  const [jobInfo, setJobInfo] = useState<{ job_id: number; status: string; reasons: string[] } | null>(null);
  const [showCancelJob, setShowCancelJob] = useState(false);
  const [jobBusy, setJobBusy] = useState(false);

  const refreshJob = () => {
    if (!conversation?.public_id) return;
    fetch(`${API}/chat-requests/active/job?conversation=${conversation.public_id}`, { headers: { Authorization: `Bearer ${sessionToken}` } })
      .then(r => r.json())
      .then(d => { if (d.success) setJobInfo(d.job || null); })
      .catch(() => {});
  };
  useEffect(() => {
    if (!conversation?.public_id) return;
    refreshJob();
    const iv = setInterval(refreshJob, 5000);
    return () => clearInterval(iv);
  }, [conversation?.public_id]);

  const cancelJob = async (reason: string, note: string) => {
    if (!jobInfo || jobBusy) return;
    setJobBusy(true);
    try {
      const res = await fetch(`${API}/chat-requests/job/${jobInfo.job_id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ reason, note }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (res.ok && data.success) { setShowCancelJob(false); setJobInfo({ ...jobInfo, status: "cancelled" }); }
      else Alert.alert("Could not cancel", data.message || "Please try again.");
    } catch { Alert.alert("Network error", "Check your connection and try again."); }
    setJobBusy(false);
    refreshJob();
  };
  const isLight          = !!bgTheme.light;
  const hasText          = !!input.trim();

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

  // ── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!conversation) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`${API}/guest/conversations/${conversation.public_id}`, {
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
        const data = await res.json();
        if (!cancelled && data.success) { setMessages(data.messages || []); applyConvInfo(data.conversation); }
        fetch(`${API}/guest/conversations/${conversation.public_id}/read`, {
          method: "POST",
          headers: { Authorization: `Bearer ${sessionToken}` },
        }).catch(() => {});
      } catch {}
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [conversation?.public_id]);

  // ── Socket.IO — merge, never replace ────────────────────────────────────
  useEffect(() => {
      if (!conversation?.public_id) return;
    if (conversation.job_id) (socketService as any).joinJobRoom?.(conversation.job_id);
    if (conversation?.room) socketService.joinChatRoom(conversation.room);

    const unsubMsg = socketService.onChatMessage((msg: any) => {
      if (msg.conversation_public_id !== conversation.public_id) return;
      // Our own messages are reconciled directly from the REST response
      // (see sendTextMessage/uploadMedia below) — no need to also process
      // the socket echo of our own send.
      if (msg.sender_type === "guest") return;
      setMessages(prev => upsertIncomingMessage(prev, msg));
    });
    const unsubTyping = socketService.onTyping((data: any) => {
          if (conversation.job_id && String(data?.job_id) === String(conversation.job_id) && data?.sender_type !== "guest") {
        setOtherTyping(!!data.typing);
      }
    });
    return () => { unsubMsg?.(); unsubTyping?.(); };
  }, [conversation?.job_id]);

  // ── Poll — merge, never replace ─────────────────────────────────────────
  useEffect(() => {
    if (!conversation) return;
    const interval = setInterval(() => {
      fetch(`${API}/guest/conversations/${conversation.public_id}`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      })
        .then(r => r.json())
        .then(d => {
        if (!d.success) return;
          applyConvInfo(d.conversation);
          setMessages(prev => {
            const merged = mergeServerMessages(prev, d.messages || []);
            return shouldSkipUpdate(prev, merged) ? prev : merged;
          });
        })
        .catch(() => {});
       }, 4000);
    return () => clearInterval(interval);
  }, [conversation?.public_id, sessionToken]);

  // Auto-scroll to the newest message whenever the list grows AND the user
  // is at (or near) the bottom already — this covers: initial load, every
  // message the user sends (send functions force isNearBottomRef to true
  // before appending), and incoming messages while already at the bottom.
  // If the user has scrolled up to read older messages, this does nothing,
  // and the floating "scroll to bottom" button takes over instead.
  useEffect(() => {
    if (!loading && messages.length > 0 && isNearBottomRef.current) {
      setShowScrollBtn(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
    }
  }, [loading, messages.length]);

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

  // ── Text send — optimistic AND reconciled/failable ──────────────────────
  const sendTextMessage = useCallback(async (text: string, existingClientId?: string) => {
    if (!conversation || !text.trim()) return;
    const clientId = existingClientId || genClientId();

    if (existingClientId) {
      setMessages(prev => markRetrying(prev, clientId, "sending"));
    } else {
      isNearBottomRef.current = true;
      setMessages(prev => [...prev, {
        public_id: clientId,
        client_id: clientId,
        sender_type: "guest",
        message_type: "text",
        message_body: text,
        created_at: new Date().toISOString(),
        upload_status: "sending",
        retry_text: text,
      }]);
    }

    try {
      const res = await fetch(`${API}/guest/conversations/${conversation.public_id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ message: text }),
      });
           const data = await res.json().catch(() => ({} as any));
      console.log("[send guest]", res.status, conversation.public_id, JSON.stringify(data));
      if (res.ok && data.success && data.message) {
        setMessages(prev => reconcileWithServerResponse(prev, clientId, data.message));
      } else {
        setMessages(prev => markFailed(prev, clientId, data.message || "Could not send message"));
      }
    } catch (err: any) {
      setMessages(prev => markFailed(prev, clientId, err?.message || "Network error"));
    }
  }, [conversation, sessionToken]);

  const send = () => {
    if (!input.trim() || !conversation) return;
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
    if (!conversation) return;
    const clientId = existingClientId || genClientId();
    const fallback = kind === "image" ? "📷 Photo" : kind === "video" ? "🎥 Video" : kind === "voice" ? "🎤 Voice message" : `📎 ${fileName}`;

    if (existingClientId) {
      setMessages(prev => markRetrying(prev, clientId, "uploading"));
    } else {
      isNearBottomRef.current = true;
      setMessages(prev => [...prev, {
        public_id: clientId,
        client_id: clientId,
        sender_type: "guest",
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
      url: `${API}/guest/conversations/${conversation.public_id}/messages/media`,
      token: sessionToken,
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
  }, [conversation, sessionToken]);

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
    if (!conversation || !messagePublicId || messagePublicId.startsWith("temp_")) return;
    Alert.alert("Delete message?", "This message will be removed for both of you.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: () => {
          setMessages(prev => prev.filter(m => m.public_id !== messagePublicId));
          fetch(`${API}/guest/conversations/${conversation.public_id}/messages/${messagePublicId}`, {
            method: "DELETE", headers: { Authorization: `Bearer ${sessionToken}` },
          }).catch(() => {});
        },
      },
    ]);
  };

  const clearChat = () => {
    setShowMoreMenu(false);
    if (!conversation) return;
    Alert.alert("Clear chat?", "All messages will be deleted for both of you. This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear", style: "destructive",
        onPress: () => {
          setMessages([]);
          fetch(`${API}/guest/conversations/${conversation.public_id}/messages`, {
            method: "DELETE", headers: { Authorization: `Bearer ${sessionToken}` },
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
      `You and ${conversation.artisan_name || "this contact"} will no longer be able to message each other.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block", style: "destructive",
          onPress: async () => {
            try {
              await fetch(`${API}/guest/conversations/${conversation.public_id}/block`, {
                method: "POST", headers: { Authorization: `Bearer ${sessionToken}` },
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
    if (!conversation || blockBusy) return;
    Alert.alert(
      "Block this artisan?",
      `You won't be able to send or receive messages from ${conversation.artisan_name || "this artisan"}. You can unblock them anytime.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block", style: "destructive",
          onPress: async () => {
            setBlockBusy(true);
            try {
              const res = await fetch(`${API}/guest/conversations/${conversation.public_id}/block`, {
                method: "POST", headers: { Authorization: `Bearer ${sessionToken}` },
              });
              const data = await res.json().catch(() => ({} as any));
              if (res.ok && data.success) { setIsBlocked(true); setBlockedBy("guest"); }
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
    if (!conversation || blockBusy) return;
    Alert.alert(
      "Unblock this artisan?",
      "You will be able to send and receive messages again.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Unblock",
          onPress: async () => {
            setBlockBusy(true);
            try {
              const res = await fetch(`${API}/guest/conversations/${conversation.public_id}/unblock`, {
                method: "POST", headers: { Authorization: `Bearer ${sessionToken}` },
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

  const toggleFavorite = async () => {
    setShowMoreMenu(false);
    if (!artisanId) return;
    const next = !isSaved;
    try {
      const res = await fetch(
        next ? `${API}/guest/saved-artisans` : `${API}/guest/saved-artisans/${artisanId}`,
        {
          method: next ? "POST" : "DELETE",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
          body: next ? JSON.stringify({ artisan_id: artisanId }) : undefined,
        }
      );
      const data = await res.json().catch(() => ({} as any));
      if (res.ok && data.success) setIsSaved(next);
      else Alert.alert("Could not update favorites", data.message || "Please try again.");
    } catch {
      Alert.alert("Network error", "Check your connection and try again.");
    }
  };

  const reportArtisan = async (reason: string) => {
    if (!conversation) return;
    try {
      const res = await fetch(`${API}/guest/conversations/${conversation.public_id}/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json().catch(() => ({} as any));
      Alert.alert(res.ok && data.success ? "Report sent" : "Could not send report", data.message || "Please try again.");
    } catch {
      Alert.alert("Network error", "Check your connection and try again.");
    }
  };

  const loadProfile = async () => {
    setProfileData(null);
    if (!artisanId) { setProfileData({ error: true }); return; }
    try {
      const res = await fetch(`${API}/artisan/public/${artisanId}`);
      const data = await res.json();
      if (data.success) setProfileData({ artisan: data.artisan, reviews: data.reviews || [] });
      else setProfileData({ error: true });
    } catch {
      setProfileData({ error: true });
    }
  };

  const REPORT_REASONS = [
    "Scam or fraud",
    "Harassment or abuse",
    "Fake profile",
    "Inappropriate content",
    "Asked me to pay outside Zuno",
    "Other",
  ];

  if (!conversation) return null;

  const renderMessage = ({ item: m, index: i }: { item: ChatMessage; index: number }) => (
    <MessageBubble
      message={m}
      previousMessage={messages[i - 1]}
      isMe={m.sender_type === "guest"}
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
         <TouchableOpacity style={cd.moreMenuItem} onPress={() => { setShowMoreMenu(false); setShowProfile(true); }}>
            <Ionicons name="person-circle-outline" size={17} color={isLight ? "#111827" : "#fff"} />
            <Text style={[cd.moreMenuItemDangerTxt, { color: isLight ? "#111827" : "#fff" }]}>View Profile</Text>
          </TouchableOpacity>
          <TouchableOpacity style={cd.moreMenuItem} onPress={toggleFavorite}>
            <Ionicons name={isSaved ? "star" : "star-outline"} size={17} color="#f59e0b" />
            <Text style={[cd.moreMenuItemDangerTxt, { color: isLight ? "#111827" : "#fff" }]}>{isSaved ? "Remove from Favorites" : "Add to Favorites"}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={cd.moreMenuItem} onPress={() => { setShowMoreMenu(false); setShowReport(true); }}>
            <Ionicons name="warning-outline" size={17} color="#f59e0b" />
            <Text style={[cd.moreMenuItemDangerTxt, { color: isLight ? "#111827" : "#fff" }]}>Report</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={cd.moreMenuItem}
            onPress={isBlocked
              ? ((!blockedBy || blockedBy === "guest")
                  ? doUnblock
                  : () => { setShowMoreMenu(false); Alert.alert("Chat restricted", blockedBy === "admin" ? "This chat was restricted by Zuno Support." : "This artisan has blocked this chat."); })
              : doBlock}
          >
           <Ionicons name={isBlocked ? "shield-checkmark-outline" : "ban-outline"} size={17} color={isBlocked ? "#22c55e" : "#ef4444"} />
          <Text style={[cd.moreMenuItemDangerTxt, isBlocked && { color: "#22c55e" }]}>{isBlocked ? "Unblock Artisan" : "Block Artisan"}</Text>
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

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {loading ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <ActivityIndicator color="#f97316" />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={m => m.client_id || m.public_id}
            renderItem={renderMessage}
            style={cd.messagesArea}
            contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8 }}
            onScroll={handleListScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={[cd.emptyTxt, isLight && cd.emptyTxtLight]}>No messages yet. Say hello 👋</Text>}
            removeClippedSubviews={Platform.OS === "android"}
            initialNumToRender={15}
            maxToRenderPerBatch={15}
            windowSize={5}
          />
        )}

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


        {jobInfo && (
          <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: isLight ? "#e5e7eb" : "#222", backgroundColor: isLight ? "#f9fafb" : "#0f0f0f", flexDirection: "row", alignItems: "center", gap: 10 }}>
            {(jobInfo.status === "assigned" || jobInfo.status === "in_progress") ? (
              <>
                <Text style={{ flex: 1, color: isLight ? "#374151" : "#d1d5db", fontSize: 12.5 }}>Job in progress. The artisan will mark it complete.</Text>
                <TouchableOpacity onPress={() => setShowCancelJob(true)} disabled={jobBusy} activeOpacity={0.8}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: "rgba(239,68,68,0.08)", borderWidth: 1, borderColor: "rgba(239,68,68,0.25)" }}>
                  <Ionicons name="close-circle-outline" size={16} color="#ef4444" />
                  <Text style={{ color: "#ef4444", fontWeight: "700", fontSize: 12.5 }}>Cancel Job</Text>
                </TouchableOpacity>
              </>
            ) : jobInfo.status === "completed" ? (
              <Text style={{ color: "#22c55e", fontWeight: "800", fontSize: 13 }}>Job completed</Text>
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
              {blockedBy === "admin" ? "Chat restricted" : blockedBy === "artisan" ? "This artisan has blocked this chat" : "You have blocked this artisan"}
            </Text>
            <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 13, textAlign: "center", lineHeight: 19 }}>
              {blockedBy === "admin"
                ? "This conversation was restricted by Zuno Support. You cannot send messages right now."
                : blockedBy === "artisan"
                  ? "You cannot send messages in this conversation."
                  : "You cannot send or receive messages in this conversation while the block is active."}
            </Text>
            {(!blockedBy || blockedBy === "guest") && (
              <TouchableOpacity onPress={doUnblock} activeOpacity={0.85} style={{ backgroundColor: "#f97316", borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28, marginTop: 4 }}>
                <Text style={{ color: "#fff", fontWeight: "800", fontSize: 14 }}>Unblock artisan</Text>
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
          {/* No `disabled` here on purpose — the composer stays fully usable
              while a previous message is still sending/uploading, so
              multiple messages can be in flight at once. */}
                    <TouchableOpacity style={cd.sendBtn} onPress={hasText ? send : startRecording}>
            <Ionicons name={hasText ? "send" : "mic"} size={18} color="#fff" />
          </TouchableOpacity>
        </View>
        )}
      </KeyboardAvoidingView>

           <Modal visible={showProfile} transparent animationType="slide" onShow={loadProfile} onRequestClose={() => setShowProfile(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }} activeOpacity={1} onPress={() => setShowProfile(false)}>
          <TouchableOpacity activeOpacity={1} style={{ backgroundColor: isLight ? "#ffffff" : "#1a1a1a", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, maxHeight: "80%" }}>
            {!profileData ? (
              <ActivityIndicator color="#f97316" style={{ marginVertical: 40 }} />
            ) : profileData.error ? (
              <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", textAlign: "center", marginVertical: 40 }}>Could not load this profile. Please try again.</Text>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ alignItems: "center", marginBottom: 14 }}>
                  <AvatarCircle
                    uri={mediaFullUrl(profileData.artisan?.profile_photo)}
                    label={profileData.artisan?.full_name}
                    size={84}
                    fallbackStyle={cd.headerAvatarFallback}
                    initialStyle={cd.headerAvatarInitial}
                  />
                  <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 19, fontWeight: "900", marginTop: 10 }}>{profileData.artisan?.full_name}</Text>
                  <Text style={{ color: "#f97316", fontSize: 13, fontWeight: "700", marginTop: 2 }}>
                    {profileData.artisan?.category}{profileData.artisan?.subcategory ? ` • ${profileData.artisan.subcategory}` : ""}
                  </Text>
                  {!!profileData.artisan?.is_verified && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 }}>
                      <Ionicons name="checkmark-circle" size={16} color="#22c55e" />
                      <Text style={{ color: "#22c55e", fontSize: 12, fontWeight: "800" }}>Verified</Text>
                    </View>
                  )}
                </View>
                <View style={{ flexDirection: "row", justifyContent: "space-around", marginBottom: 14 }}>
                  <View style={{ alignItems: "center" }}>
                    <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 17, fontWeight: "900" }}>{Number(profileData.artisan?.rating || 0).toFixed(1)} ★</Text>
                    <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 11 }}>{profileData.artisan?.total_reviews || 0} reviews</Text>
                  </View>
                  <View style={{ alignItems: "center" }}>
                    <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 17, fontWeight: "900" }}>{profileData.artisan?.jobs_completed || 0}</Text>
                    <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 11 }}>Jobs done</Text>
                  </View>
                  <View style={{ alignItems: "center" }}>
                    <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 17, fontWeight: "900" }}>{profileData.artisan?.years_experience || 0} yrs</Text>
                    <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 11 }}>Experience</Text>
                  </View>
                </View>
                {!!profileData.artisan?.lga && (
                  <Text style={{ color: isLight ? "#374151" : "#d1d5db", fontSize: 13, marginBottom: 8 }}>📍 {profileData.artisan.lga}</Text>
                )}
                {!!profileData.artisan?.bio && (
                  <Text style={{ color: isLight ? "#374151" : "#d1d5db", fontSize: 14, lineHeight: 21 }}>{profileData.artisan.bio}</Text>
                )}
              </ScrollView>
            )}
            <TouchableOpacity onPress={() => setShowProfile(false)} activeOpacity={0.85} style={{ backgroundColor: isLight ? "#f3f4f6" : "#2a2a2a", borderRadius: 12, paddingVertical: 13, alignItems: "center", marginTop: 16 }}>
              <Text style={{ color: isLight ? "#111827" : "#fff", fontWeight: "800", fontSize: 14 }}>Close</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal visible={showReport} transparent animationType="slide" onRequestClose={() => setShowReport(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" }} activeOpacity={1} onPress={() => setShowReport(false)}>
          <TouchableOpacity activeOpacity={1} style={{ backgroundColor: isLight ? "#ffffff" : "#1a1a1a", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36 }}>
            <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 17, fontWeight: "900" }}>Report this artisan</Text>
            <Text style={{ color: isLight ? "#6b7280" : "#9ca3af", fontSize: 13, marginTop: 4, marginBottom: 10 }}>Choose a reason. Zuno will review your report.</Text>
            {REPORT_REASONS.map(r => (
              <TouchableOpacity
                key={r}
                activeOpacity={0.7}
                onPress={() => { setShowReport(false); reportArtisan(r); }}
                style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: isLight ? "#e5e7eb" : "#2a2a2a" }}
              >
                <Text style={{ color: isLight ? "#111827" : "#fff", fontSize: 15, fontWeight: "600" }}>{r}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity onPress={() => setShowReport(false)} activeOpacity={0.85} style={{ backgroundColor: isLight ? "#f3f4f6" : "#2a2a2a", borderRadius: 12, paddingVertical: 13, alignItems: "center", marginTop: 14 }}>
              <Text style={{ color: isLight ? "#111827" : "#fff", fontWeight: "800", fontSize: 14 }}>Cancel</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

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
// ─── Helper to push to the real chat route ────────────────────────────────
// Exported so other guest-side screens (e.g. Ask Zuno's Smart Match / Find
// an Artisan) can open a chat the same way this screen does, instead of
// duplicating this navigation logic. Room naming now matches the backend
// convention exactly (routes/guest.js): job-based chats use 'job_'+job_id,
// direct (job_id=NULL) chats use 'conv_'+public_id — previously this always
// used job_id, so a direct chat's room/socketRoom silently became an empty
// string here, breaking real-time delivery for direct chats.
export function pushToChat(router: any, c: any) {
  const roomName = c.job_id ? `job_${c.job_id}` : `conv_${c.public_id}`;
  router.push({
    pathname: "/chat/(room)",
    params: {
      publicId:      c.public_id      || "",
      room:          roomName,
      socketRoom:    roomName,
      customerName:  c.artisan_name   || "Artisan",
      customerPhoto: c.profile_photo  || "",
      role:          "guest",
    },
  });
}

// ─── GuestMessagesScreen — conversation list only, chat opens as real route ───
export default function GuestMessagesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [sessionToken,    setSessionToken]    = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [conversations,   setConversations]   = useState<any[]>([]);
  const [loadingConvs,    setLoadingConvs]    = useState(false);
  const [refreshing,      setRefreshing]      = useState(false);
  const [notifySoundPath, setNotifySoundPath] = useState<string | null>(null);
  const [actionConv, setActionConv] = useState<any | null>(null);

  const goToDashboard = useCallback(() => {
    try {
      // @ts-ignore
      if (router.canGoBack && router.canGoBack()) router.back();
      else router.replace(DASHBOARD_ROUTE);
    } catch {
      router.replace(DASHBOARD_ROUTE);
    }
  }, [router]);

  useEffect(() => {
    if (!sessionToken) return;
    socketService.connectGuest(sessionToken);
    setupGuestPushNotifications(sessionToken);
  }, [sessionToken]);

  useEffect(() => {
    const base64Data = NOTIFY_SOUND_URI.split(",")[1];
    const fileUri = FileSystem.cacheDirectory + "notify_sound.wav";
    FileSystem.writeAsStringAsync(fileUri, base64Data, { encoding: FileSystem.EncodingType.Base64 })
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
    try { notifyPlayer.seekTo(0); notifyPlayer.play(); } catch {}
  };

  // Session check — never shows phone form, redirects to dashboard if invalid
  useEffect(() => {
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
            goToDashboard();
          }
        } else {
          goToDashboard();
        }
      } catch {
        goToDashboard();
      }
      setCheckingSession(false);
    })();
  }, []);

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
    if (!sessionToken) return;
    conversations.forEach(c => { if (c.room) socketService.joinChatRoom(c.room); });
  }, [sessionToken, conversations.length]);

  useEffect(() => {
    if (!sessionToken) return;
    const unsubMsg = socketService.onChatMessage((msg: any) => {
      if (msg.sender_type === "guest") return;

      setConversations(prev => {
        let matched: any = null;
        let next = prev.map(c => {
          if (c.public_id !== msg.conversation_public_id) return c;
          matched = c;
          return {
            ...c,
            last_message: msg.message_body || (c as any).last_message,
            last_message_time: msg.created_at || new Date().toISOString(),
            // Always increment — user is on the list screen, not inside the chat
            guest_unread_count: ((c as any).guest_unread_count || 0) + 1,
          };
        });

        if (!matched) { fetchConversations(sessionToken); return prev; }

        const idx = next.findIndex(c => c.public_id === msg.conversation_public_id);
        if (idx > 0) { const [moved] = next.splice(idx, 1); next.unshift(moved); }

        playIncomingPeep();
        showIncomingBanner(matched.artisan_name, msg.message_body || "📎 Attachment", { ...matched });
        return next;
      });
    });
    return () => unsubMsg?.();
  }, [sessionToken]);

  const deleteConversation = (c: any, scope: "me" | "everyone") => {
    setActionConv(null);
    const name = c.artisan_name || "this artisan";
    Alert.alert(
      scope === "everyone" ? "Delete for everyone?" : "Delete for me?",
      scope === "everyone"
        ? `This deletes the chat with ${name} for both of you.`
        : `This removes the chat from your list. ${name} will still have it.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete", style: "destructive",
          onPress: async () => {
            setConversations(prev => prev.filter(x => x.public_id !== c.public_id));
            try {
              const res = await fetch(`${API}/guest/conversations/${c.public_id}?scope=${scope}`, {
                method: "DELETE", headers: { Authorization: `Bearer ${sessionToken}` },
              });
              if (!res.ok) throw new Error("fail");
            } catch {
              Alert.alert("Could not delete", "Check your connection and try again.");
              if (sessionToken) fetchConversations(sessionToken);
            }
          },
        },
      ]
    );
  };

  const onRefresh = async () => {
    if (!sessionToken) return;
    setRefreshing(true);
    await fetchConversations(sessionToken);
    setRefreshing(false);
  };

  return (
    <View style={ms.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />

      <View style={[ms.header, { paddingTop: insets.top + 10 }]}>
        <Text style={ms.headerTitle}>Messages</Text>
        <TouchableOpacity style={ms.closeIconBtn} onPress={goToDashboard} activeOpacity={0.8}>
          <Ionicons name="close" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Incoming message banner — tapping pushes to real chat route */}
      {incomingBanner && (
        <TouchableOpacity
          style={ms.incomingBanner}
          activeOpacity={0.85}
          onPress={() => {
            setIncomingBanner(null);
            pushToChat(router, incomingBanner.conv);
          }}
        >
          <Ionicons name="chatbubble-ellipses" size={16} color="#fff" />
          <View style={{ flex: 1, marginLeft: 8 }}>
            <Text style={ms.incomingBannerName}>{incomingBanner.name}</Text>
            <Text style={ms.incomingBannerTxt} numberOfLines={1}>{incomingBanner.text}</Text>
          </View>
        </TouchableOpacity>
      )}

           {actionConv && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setActionConv(null)}>
          <TouchableOpacity style={ca.overlay} activeOpacity={1} onPress={() => setActionConv(null)}>
            <View style={ca.sheet}>
              <Text style={ca.name}>{actionConv.artisan_name}</Text>
              <Text style={ca.job}>{actionConv.category || "Job"}</Text>
              <View style={ca.divider} />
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
      )}

      {checkingSession || !sessionToken ? (

        
        <View style={ms.center}>
          <ActivityIndicator color="#f97316" size="large" />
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
              <TouchableOpacity
                key={c.public_id}
                style={cl.row}
                activeOpacity={0.7}
                onPress={() => pushToChat(router, c)}
                onLongPress={() => setActionConv(c)}
              >
                <AvatarCircle
                  uri={mediaFullUrl(c.profile_photo)}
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
        </ScrollView>
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────
const ms = StyleSheet.create({
  root:               { flex: 1, backgroundColor: "#0a0a0a" },
  header:             { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  headerTitle:        { color: "#fff", fontSize: 20, fontWeight: "800" },
  closeIconBtn:       { width: 40, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  center:             { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyBox:           { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 8 },
  emptyEmoji:         { fontSize: 36 },
  emptyTxt:           { color: "#666", fontSize: 13 },
  incomingBanner:     { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginBottom: 10, backgroundColor: "#f97316", borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  incomingBannerName: { color: "#fff", fontWeight: "800", fontSize: 13 },
  incomingBannerTxt:  { color: "rgba(255,255,255,0.9)", fontSize: 12, marginTop: 1 },
});

const ca = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet:   { backgroundColor: "#1a1a1a", borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36, borderWidth: 1, borderColor: "#2a2a2a" },
  name:    { color: "#fff", fontWeight: "800", fontSize: 16 },
  job:     { color: "#f97316", fontSize: 12, marginTop: 2 },
  divider: { height: 1, backgroundColor: "#2a2a2a", marginVertical: 12 },
  item:    { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#222" },
  itemTxt: { color: "#fff", fontSize: 15, fontWeight: "600" },
});

const cl = StyleSheet.create({
  row:            { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#161616" },
  avatarWrap:     { position: "relative" },
  avatarFallback: { backgroundColor: "#222", alignItems: "center", justifyContent: "center" },
  avatarInitial:  { color: "#fff", fontWeight: "800", fontSize: 18 },
  rowTop:         { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  name:           { color: "#fff", fontWeight: "800", fontSize: 15, flex: 1, marginRight: 8 },
  jobLine:        { color: "#f97316", fontSize: 12, marginTop: 2 },
  unreadBadge:    { backgroundColor: "#ef4444", borderRadius: 10, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  unreadBadgeTxt: { color: "#fff", fontSize: 11, fontWeight: "800" },
});

const cd = StyleSheet.create({
  sheet:                 { flex: 1 },
  header:                { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 18, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: "#222" },
  headerLight:           { borderBottomColor: "#e5e7eb" },
  headerLeft:            { flexDirection: "row", alignItems: "center", gap: 10 },
  headerAvatarFallback:  { width: 34, height: 34, borderRadius: 17, backgroundColor: "#333", alignItems: "center", justifyContent: "center" },
  headerAvatarInitial:   { color: "#fff", fontWeight: "800", fontSize: 14 },
  headerTitle:           { color: "#fff", fontSize: 17, fontWeight: "900" },
  headerTitleLight:      { color: "#111827" },
  typingTxt:             { color: "#22c55e", fontSize: 11, fontWeight: "600", marginTop: 1 },
  iconBtn:               { width: 38, height: 38, borderRadius: 19, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center" },
  iconBtnLight:          { backgroundColor: "#f3f4f6" },
  closeBtn:              { width: 40, height: 40, borderRadius: 20, backgroundColor: "#2a2a2a", borderWidth: 1.5, borderColor: "#4b5563", alignItems: "center", justifyContent: "center" },
  closeBtnLight:         { backgroundColor: "#f3f4f6", borderColor: "#d1d5db" },
  moreMenu:              { position: "absolute", right: 18, backgroundColor: "#1e1e1e", borderRadius: 12, paddingVertical: 6, borderWidth: 1, borderColor: "#333", zIndex: 20, elevation: 8, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 8 },
  moreMenuLight:         { backgroundColor: "#ffffff", borderColor: "#e5e7eb" },
  moreMenuItem:          { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  moreMenuItemDangerTxt: { color: "#ef4444", fontSize: 14, fontWeight: "700" },
  bgPickerRow:           { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#222" },
  bgPickerRowLight:      { borderBottomColor: "#e5e7eb" },
  bgSwatch:              { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.15)" },
  bgSwatchBorder:        { borderColor: "#d1d5db" },
  bgSwatchActive:        { borderWidth: 2.5, borderColor: "#f97316" },
  messagesArea:          { flex: 1 },
  emptyTxt:              { color: "#555", fontSize: 14, textAlign: "center", marginTop: 40 },
  emptyTxtLight:         { color: "#9ca3af" },
  dateSeparatorRow:      { alignItems: "center", marginVertical: 8 },
  dateSeparatorTxt:      { color: "#9ca3af", fontSize: 12, fontWeight: "700", backgroundColor: "rgba(255,255,255,0.06)", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10, overflow: "hidden" },
  dateSeparatorTxtLight: { color: "#6b7280", backgroundColor: "rgba(0,0,0,0.05)" },
  bubbleRow:             { flexDirection: "row", marginBottom: 6 },
  bubbleRowMe:           { justifyContent: "flex-end" },
  bubble:                { maxWidth: "80%", borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
 bubbleMe:              { backgroundColor: "#22c55e", borderBottomRightRadius: 4 },
  bubbleThem:            { backgroundColor: "#1e1e1e", borderBottomLeftRadius: 4 },
  bubbleImageWrap:       { padding: 6 },
  bubbleImage:           { width: 210, height: 210, borderRadius: 12 },
  mediaRelative:         { position: "relative" },
  mediaRelativeInline:   { position: "relative" },
  bubbleTxt:             { color: "#fff", fontSize: 16, lineHeight: 22, fontWeight: "500" },
  bubbleMetaRow:         { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", marginTop: 2, paddingHorizontal: 2, gap: 2 },
  bubbleTime:            { color: "#ffffff", fontSize: 10, fontWeight: "600" },
  fileChip:              { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 160, maxWidth: 220 },
  fileChipTxt:           { color: "#fff", fontSize: 14, fontWeight: "600", flex: 1 },
  replyBanner:           { flexDirection: "row", alignItems: "center", backgroundColor: "#1e1e1e", paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#222", gap: 10 },
  replyBannerLight:      { backgroundColor: "#f3f4f6", borderTopColor: "#e5e7eb" },
  replyBannerLabel:      { color: "#f97316", fontSize: 11, fontWeight: "800" },
  replyBannerLabelLight: { color: "#ea6c0a" },
  replyBannerTxt:        { color: "#ccc", fontSize: 13, marginTop: 1 },
  replyBannerTxtLight:   { color: "#374151" },
  recordingBanner:       { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#1e1e1e", paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#222" },
  recordingDot:          { width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444" },
  recordingTxt:          { flex: 1, color: "#fff", fontSize: 13, fontWeight: "700" },
  recordingCancelTxt:    { color: "#f97316", fontSize: 13, fontWeight: "800" },
  emojiPanel:            { height: 260, borderTopWidth: 1, borderTopColor: "#222", backgroundColor: "#111111" },
  emojiPanelLight:       { backgroundColor: "#ffffff", borderTopColor: "#e5e7eb" },
  emojiTabsRow:          { flexGrow: 0, paddingHorizontal: 10, paddingTop: 10 },
  emojiTabBtn:           { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, marginRight: 6, backgroundColor: "#1e1e1e" },
  emojiTabBtnActive:     { backgroundColor: "#f97316" },
  emojiTabTxt:           { color: "#ccc", fontSize: 12, fontWeight: "700" },
  emojiTabTxtLight:      { color: "#374151" },
  emojiGrid:             { flexDirection: "row", flexWrap: "wrap", padding: 10 },
  emojiCell:             { width: "12.5%", alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  emojiChar:             { fontSize: 26 },
  attachMenu:            { flexDirection: "row", gap: 20, paddingHorizontal: 18, paddingVertical: 16, borderTopWidth: 1, borderTopColor: "#222", backgroundColor: "#111111" },
  attachMenuLight:       { backgroundColor: "#ffffff", borderTopColor: "#e5e7eb" },
  attachMenuItem:        { alignItems: "center", gap: 6 },
  attachMenuIcon:        { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  attachMenuTxt:         { color: "#ccc", fontSize: 12, fontWeight: "700" },
  attachMenuTxtLight:    { color: "#374151" },
  actionOverlay:         { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  actionMenu:            { backgroundColor: "#1e1e1e", borderRadius: 14, paddingVertical: 8, width: 220, borderWidth: 1, borderColor: "#333" },
  actionMenuLight:       { backgroundColor: "#ffffff", borderColor: "#e5e7eb" },
  actionMenuItem:        { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 13 },
  actionMenuTxt:         { color: "#fff", fontSize: 14, fontWeight: "700" },
  actionMenuTxtLight:    { color: "#111827" },
  inputRow:              { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 10, gap: 8, borderTopWidth: 1, borderTopColor: "#222" },
  inputRowLight:         { borderTopColor: "#e5e7eb" },
  inputBox:              { flex: 1, backgroundColor: "#1a1a1a", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 0, minHeight: 48, maxHeight: 140, flexDirection: "row", alignItems: "center", gap: 10 },
  inputBoxLight:         { backgroundColor: "#f3f4f6" },
  inputBoxText:          { color: "#fff", fontSize: 16, lineHeight: 21, maxHeight: 90, paddingVertical: 8, flex: 1 },
  inputBoxTextLight:     { color: "#111827" },
  inputBoxIconsRow:      { flexDirection: "row", gap: 14, alignItems: "center" },
  sendBtn:               { width: 46, height: 46, borderRadius: 23, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  sendBtnRecording:      { backgroundColor: "#ef4444" },
  scrollToBottomBtn:      { position: "absolute", right: 16, width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(30,30,30,0.9)", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.12)", elevation: 6, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 6, zIndex: 15 },
  scrollToBottomBtnLight: { backgroundColor: "rgba(255,255,255,0.95)", borderColor: "#e5e7eb" },
  imageViewerOverlay:    { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" },
  imageViewerImg:        { width: "92%", height: "70%" },
  imageViewerClose:      { position: "absolute", top: 50, right: 20, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
});