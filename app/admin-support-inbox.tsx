// app/admin-support-inbox.tsx
//
// Admin Support Inbox: ONE inbox for BOTH customers and artisans.
//
// Press and hold any message to open the action menu:
//   emoji reactions, Copy, Reply, Forward, React, Delete for me,
//   Delete for everyone, More.
//
// Customer chats use:
//   GET    /api/customer-care/admin/inbox
//   GET    /api/customer-care/admin/conversation/:id
//   POST   /api/customer-care/admin/send
//   POST   /api/customer-care/admin/resolve
//   DELETE /api/customer-care/admin/message/:public_id
// Artisan chats use:
//   GET    /api/customer-care/admin/artisan-inbox
//   GET    /api/customer-care/admin/artisan-chat/:artisan_id
//   POST   /api/customer-care/admin/artisan-send
//   POST   /api/customer-care/admin/artisan-resolve
//   DELETE /api/customer-care/admin/artisan-message/:public_id
// Both kinds also use:
//   POST   /api/customer-care/admin/support-meta        (reactions, hidden, reply quotes)
//   POST   /api/customer-care/admin/support-react
//   POST   /api/customer-care/admin/support-hide
//   POST   /api/customer-care/admin/support-reply-meta

import { Ionicons } from "@expo/vector-icons";
import { AudioModule, RecordingPresets, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder } from "expo-audio";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../services/context";

// Copy uses expo-clipboard when the app has it. If not, it opens the share sheet instead.
let ClipboardMod: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  ClipboardMod = require("expo-clipboard");
} catch {
  ClipboardMod = null;
}

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";
const ADMIN_HOME = "/admin-dashboard";

const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const MORE_EMOJIS = ["🔥", "👏", "😍", "🎉", "✅", "😡", "💯"];

type Kind = "customer" | "artisan";

type Conv = {
  id: number;
  kind: Kind;
  status: string;
  last_message_at?: string | null;
  created_at?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  unread?: number;
  last_message?: string | null;
};

type Msg = {
  public_id: string;
  sender_type: string;
  message_body: string;
  message_type?: string;
  media_url?: string | null;
  created_at: string;
};

type Reaction = { by_type: string; emoji: string };

type Meta = {
  reactions: Record<string, Reaction[]>;
  hidden: Set<string>;
  replies: Record<string, { reply_to_ref: string; reply_preview: string | null }>;
};

const EMPTY_META: Meta = { reactions: {}, hidden: new Set<string>(), replies: {} };

type MsgRow = {
  kind: "msg";
  key: string;
  msg: Msg;
  first: boolean;
  last: boolean;
  reactions: Reaction[];
  reply: { ref: string; preview: string; who: string } | null;
};

type Row = { kind: "date"; key: string; label: string } | MsgRow;

type Rect = { x: number; y: number; w: number; h: number };

type Filter = "all" | "open" | "resolved" | "artisan" | "customer";

type ConfirmCfg = {
  title: string;
  body: string;
  label: string;
  onConfirm: () => void;
};

type ReplyTo = { ref: string; who: string; snippet: string };

function fmtTime(d?: string | null) {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  const today = new Date();
  const same = dt.toDateString() === today.toDateString();
  return same
    ? dt.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })
    : dt.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function clock(d?: string | null) {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
}

function fullDate(d?: string | null) {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "long", year: "numeric" }) +
    ", " + clock(d);
}

function dayLabel(d: string) {
  const dt = new Date(d);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (dt.toDateString() === today.toDateString()) return "Today";
  if (dt.toDateString() === yest.toDateString()) return "Yesterday";
  return dt.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "long" });
}

function typeLabel(type?: string) {
  if (type === "voice") return "Voice message";
  if (type === "video") return "Video";
  if (type === "image") return "Photo";
  if (type && type !== "text") return "Attachment";
  return "Text";
}

function snippetOf(m: Msg) {
  const t = m.message_type || "text";
  if (t === "image") return "📷 Photo";
  if (t === "video") return "🎥 Video";
  if (t === "voice") return "🎤 Voice message";
  if (t !== "text") return "📎 Attachment";
  return (m.message_body || "").slice(0, 120);
}

function fmtSecs(n: number) {
  const s2 = Math.max(0, Math.floor(n));
  return Math.floor(s2 / 60) + ":" + String(s2 % 60).padStart(2, "0");
}

// ── Voice note player inside a bubble (play / pause + progress) ─────────────
function VoiceBubble({ url, isAdmin, body }: { url: string; isAdmin: boolean; body: string }) {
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
    <View style={s.voiceRow}>
      <TouchableOpacity
        onPress={toggle}
        activeOpacity={0.8}
        style={[s.voicePlay, isAdmin && { backgroundColor: "rgba(255,255,255,0.25)" }]}
      >
        <Ionicons name={status.playing ? "pause" : "play"} size={18} color="#fff" />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <View style={[s.voiceTrack, isAdmin && { backgroundColor: "rgba(255,255,255,0.3)" }]}>
          <View style={[s.voiceFill, { width: `${pct * 100}%` as any }, isAdmin && { backgroundColor: "#fff" }]} />
        </View>
        <Text style={[s.voiceTime, isAdmin && { color: "rgba(255,255,255,0.8)" }]}>{label}</Text>
      </View>
    </View>
  );
}

// ── Bubble content (used in the chat list AND in the menu preview) ──────────
function BubbleContent({
  msg, isAdmin, last, reply, onReplyPress, preview,
}: {
  msg: Msg;
  isAdmin: boolean;
  last: boolean;
  reply: MsgRow["reply"];
  onReplyPress?: () => void;
  preview?: boolean;
}) {
  const type = msg.message_type || "text";
  const url = msg.media_url ? `${ORIGIN}${msg.media_url}` : "";
  const isMedia = type !== "text" && !!msg.media_url;
  const label = type === "voice" ? "Voice message" : type === "video" ? "Video" : type === "image" ? "Photo" : "Attachment";
  const icon = type === "voice" ? "mic" : type === "video" ? "videocam" : type === "image" ? "image" : "attach";

  const radius = {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderBottomLeftRadius: isAdmin ? 18 : last ? 5 : 18,
    borderBottomRightRadius: isAdmin ? (last ? 5 : 18) : 18,
  };

  return (
    <View
      style={[
        s.bubble,
        isAdmin ? s.bubbleMe : s.bubbleThem,
        radius,
        isMedia && type === "image" && !reply && s.bubbleImg,
      ]}
    >
      {reply ? (
        <Pressable onPress={onReplyPress} style={[s.quote, isAdmin ? s.quoteMe : s.quoteThem]}>
          <View style={[s.quoteBar, { backgroundColor: isAdmin ? "#fff" : "#FF5C00" }]} />
          <View style={{ flex: 1 }}>
            <Text style={[s.quoteWho, { color: isAdmin ? "#fff" : "#FF7A33" }]} numberOfLines={1}>{reply.who}</Text>
            <Text style={[s.quoteTxt, isAdmin && { color: "rgba(255,255,255,0.85)" }]} numberOfLines={2}>
              {reply.preview || "Message"}
            </Text>
          </View>
        </Pressable>
      ) : null}

      {isMedia && type === "voice" && !preview ? (
        <VoiceBubble url={url} isAdmin={isAdmin} body={msg.message_body || ""} />
      ) : isMedia && type === "image" ? (
        <Image source={{ uri: url }} style={s.photo} resizeMode="cover" />
      ) : isMedia ? (
        <View style={[s.mediaCard, isAdmin && { backgroundColor: "rgba(255,255,255,0.18)" }]}>
          <View style={[s.mediaIcon, isAdmin && { backgroundColor: "rgba(255,255,255,0.25)" }]}>
            <Ionicons name={icon as any} size={18} color={isAdmin ? "#fff" : "#FF7A33"} />
          </View>
          <View>
            <Text style={[s.bubbleTxt, isAdmin && s.bubbleTxtMe, { fontWeight: "700" }]}>{label}</Text>
            <Text style={[s.mediaSub, isAdmin && { color: "rgba(255,255,255,0.75)" }]}>Tap to open</Text>
          </View>
        </View>
      ) : (
        <Text style={[s.bubbleTxt, isAdmin && s.bubbleTxtMe]}>{msg.message_body}</Text>
      )}
      <Text style={[s.time, isAdmin && { color: "rgba(255,255,255,0.75)" }]}>{clock(msg.created_at)}</Text>
    </View>
  );
}

// ── One chat message in the list ────────────────────────────────────────────
function Bubble({
  row, onMenu, onJump,
}: {
  row: MsgRow;
  onMenu: (row: MsgRow, rect: Rect) => void;
  onJump: (ref: string) => void;
}) {
  const { msg, first, last, reactions, reply } = row;
  const isAdmin = msg.sender_type === "admin";
  const type = msg.message_type || "text";
  const isMedia = type !== "text" && !!msg.media_url;
  const url = msg.media_url ? `${ORIGIN}${msg.media_url}` : "";
  const holder = useRef<View>(null);

  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: true }).start();
  }, []);

  const emojis = Array.from(new Set(reactions.map(r => r.emoji)));

  return (
    <Animated.View
      style={[
        s.bubbleRow,
        isAdmin && s.bubbleRowMe,
        {
          marginTop: first ? 8 : 2,
          marginBottom: emojis.length ? 12 : 0,
          opacity: fade,
          transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
        },
      ]}
    >
      <View ref={holder} collapsable={false} style={{ maxWidth: "78%" }}>
        <Pressable
          delayLongPress={320}
          onPress={() => { if (isMedia && type !== "voice") Linking.openURL(url).catch(() => {}); }}
          onLongPress={() => {
            holder.current?.measureInWindow((x, y, w, h) => onMenu(row, { x, y, w, h }));
          }}
          style={({ pressed }) => [pressed && { opacity: 0.85 }]}
        >
          <BubbleContent
            msg={msg}
            isAdmin={isAdmin}
            last={last}
            reply={reply}
            onReplyPress={() => reply && onJump(reply.ref)}
          />
        </Pressable>
        {emojis.length > 0 && (
          <View style={[s.reactPill, isAdmin ? { right: 10 } : { left: 10 }]}>
            <Text style={s.reactTxt}>{emojis.join("")}{reactions.length > 1 ? " " + reactions.length : ""}</Text>
          </View>
        )}
      </View>
    </Animated.View>
  );
}

// ── The press-and-hold action menu (emoji bar + preview + actions) ──────────
type MenuAction = "copy" | "reply" | "forward" | "del_me" | "del_all" | "more";

function MessageMenu({
  target, myEmoji, onClose, onEmoji, onAction,
}: {
  target: { row: MsgRow; rect: Rect } | null;
  myEmoji: string | null;
  onClose: () => void;
  onEmoji: (emoji: string) => void;
  onAction: (a: MenuAction) => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  const [showMore, setShowMore] = useState(false);

  useEffect(() => {
    if (target) {
      setShowMore(false);
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 8, tension: 120 }).start();
    }
  }, [target]);

  if (!target) return null;

  const { row, rect } = target;
  const isAdmin = row.msg.sender_type === "admin";
  const previewH = Math.min(rect.h, 140);
  const MENU_H = 360;
  const colH = 52 + 10 + previewH + 10 + MENU_H + (showMore ? 60 : 0);
  const minTop = insets.top + 8;
  const maxTop = Math.max(minTop, height - colH - insets.bottom - 8);
  const top = Math.min(Math.max(rect.y - 62, minTop), maxTop);

  const Item = ({ icon, label, onPress }: { icon: any; label: string; onPress: () => void }) => (
    <TouchableOpacity style={s.menuRow} activeOpacity={0.6} onPress={onPress}>
      <Ionicons name={icon} size={21} color="#f2f2f2" />
      <Text style={s.menuTxt}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <Animated.View
        pointerEvents="box-none"
        style={[
          s.menuCol,
          {
            top,
            alignItems: isAdmin ? "flex-end" : "flex-start",
            ...(isAdmin ? { right: 14 } : { left: 14 }),
            opacity: anim,
            transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
          },
        ]}
      >
        {/* Emoji bar */}
        <View style={s.emojiBar}>
          {QUICK_EMOJIS.map(e => (
            <TouchableOpacity
              key={e}
              style={[s.emojiBtn, myEmoji === e && s.emojiOn]}
              onPress={() => onEmoji(e)}
              activeOpacity={0.6}
            >
              <Text style={s.emojiTxt}>{e}</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={s.plusBtn} onPress={() => setShowMore(v => !v)} activeOpacity={0.7}>
            <Ionicons name={showMore ? "close" : "add"} size={18} color="#fff" />
          </TouchableOpacity>
        </View>
        {showMore && (
          <View style={[s.emojiBar, { marginTop: 8 }]}>
            {MORE_EMOJIS.map(e => (
              <TouchableOpacity
                key={e}
                style={[s.emojiBtn, myEmoji === e && s.emojiOn]}
                onPress={() => onEmoji(e)}
                activeOpacity={0.6}
              >
                <Text style={s.emojiTxt}>{e}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* The message you pressed */}
        <View style={[s.previewWrap, { maxHeight: 140, maxWidth: width * 0.78 }]}>
          <BubbleContent
            msg={row.msg}
            isAdmin={isAdmin}
            last={row.last}
            reply={row.reply}
            preview
          />
        </View>

        {/* Actions */}
        <View style={s.menuCard}>
          <Item icon="copy-outline" label="Copy" onPress={() => onAction("copy")} />
          <Item icon="arrow-undo-outline" label="Reply" onPress={() => onAction("reply")} />
          <Item icon="paper-plane-outline" label="Forward" onPress={() => onAction("forward")} />
          <View style={s.menuDiv} />
          <Item icon="happy-outline" label="React" onPress={() => setShowMore(true)} />
          <View style={s.menuDiv} />
          <Item icon="trash-outline" label="Delete for me" onPress={() => onAction("del_me")} />
          <Item icon="trash-outline" label="Delete for everyone" onPress={() => onAction("del_all")} />
          <View style={s.menuDiv} />
          <Item icon="ellipsis-horizontal" label="More" onPress={() => onAction("more")} />
        </View>
      </Animated.View>
    </Modal>
  );
}

// ── Dark confirm card (replaces the grey system pop-up) ─────────────────────
function ConfirmModal({ cfg, onClose }: { cfg: ConfirmCfg | null; onClose: () => void }) {
  if (!cfg) return null;
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.confirmWrap} pointerEvents="box-none">
        <View style={s.confirmCard}>
          <Text style={s.confirmTitle}>{cfg.title}</Text>
          <Text style={s.confirmBody}>{cfg.body}</Text>
          <View style={s.confirmBtns}>
            <TouchableOpacity style={s.confirmBtn} onPress={onClose} activeOpacity={0.7}>
              <Text style={s.confirmCancel}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.confirmBtn}
              activeOpacity={0.7}
              onPress={() => { const fn = cfg.onConfirm; onClose(); fn(); }}
            >
              <Text style={s.confirmOk}>{cfg.label}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default function AdminSupportInbox() {
  const router = useRouter();
  const params = useLocalSearchParams<{ artisanId?: string; name?: string }>();
  const fromControl = useRef(false);
  const insets = useSafeAreaInsets();
  const { adminToken } = useAuth();

  const [convs, setConvs] = useState<Conv[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const [active, setActive] = useState<Conv | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [meta, setMeta] = useState<Meta>(EMPTY_META);
  const [chatLoading, setChatLoading] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const chatRef = useRef<FlatList>(null);
  const inputRef = useRef<TextInput>(null);
  const pending = useRef(0);

  // Voice notes and attachments (customer chats)
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const recordStart = useRef(0);

  const [menu, setMenu] = useState<{ row: MsgRow; rect: Rect } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmCfg | null>(null);
  const [replyTo, setReplyTo] = useState<ReplyTo | null>(null);
  const [fwd, setFwd] = useState<Msg | null>(null);
  const [fwdSearch, setFwdSearch] = useState("");
  const [moreFor, setMoreFor] = useState<Msg | null>(null);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<any>(null);

  // Live status for the chat header: "Online" when the person has this chat open,
  // "typing..." while they type. Otherwise the header shows Artisan / Customer.
  const [presence, setPresence] = useState<"typing" | "online" | null>(null);
  const typedAt = useRef(0);
  const lastPing = useRef(0);
  const inputText = useRef("");

  const headers = useMemo(() => ({ Authorization: `Bearer ${adminToken}` }), [adminToken]);

  const showToast = useCallback((t: string) => {
    setToast(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 1800);
  }, []);

  const later = (fn: () => void) => setTimeout(fn, 260);

  const goBack = useCallback(() => {
       if (active) {
      setActive(null);
      if (fromControl.current) { fromControl.current = false; router.back(); }
      return;
    }
    try {
      // @ts-ignore
      if (router.canGoBack && router.canGoBack()) router.back();
      else router.replace(ADMIN_HOME as any);
    } catch {
      router.replace(ADMIN_HOME as any);
    }
  }, [active, router]);

  // Phone back button: inside a chat -> back to the list first.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
          if (active) {
        setActive(null);
        if (fromControl.current) { fromControl.current = false; router.back(); }
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [active]);

  // ── Inbox list (customers + artisans together) ────────────────────────────
  const loadList = useCallback(async (silent = false) => {
    if (!adminToken) return;
    let custOk = false;
    let artOk = false;
    let custList: Conv[] = [];
    let artList: Conv[] = [];
    let errMsg = "";

    try {
      const res = await fetch(`${API}/customer-care/admin/inbox`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        custOk = true;
        custList = (data.conversations || []).map((c: any) => ({ ...c, kind: "customer" as Kind }));
      } else {
        errMsg = data.message || `Could not load customer chats (error ${res.status}).`;
      }
    } catch {
      errMsg = "Network error. Check your connection.";
    }

    try {
      const res = await fetch(`${API}/customer-care/admin/artisan-inbox`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        artOk = true;
        artList = (data.conversations || []).map((c: any) => ({ ...c, kind: "artisan" as Kind }));
      } else if (!errMsg) {
        errMsg = data.message || `Could not load artisan chats (error ${res.status}).`;
      }
    } catch {
      if (!errMsg) errMsg = "Network error. Check your connection.";
    }

    if (custOk || artOk) {
      const merged = [...custList, ...artList].sort((a, b) => {
        const ta = new Date(a.last_message_at || a.created_at || 0).getTime() || 0;
        const tb = new Date(b.last_message_at || b.created_at || 0).getTime() || 0;
        return tb - ta;
      });
      setConvs(merged);
      setListError(custOk && artOk ? "" : errMsg);
    } else {
      setListError(errMsg || "Could not load inbox.");
    }
    if (!silent) setLoading(false);
  }, [adminToken, headers]);

  useEffect(() => {
    if (active) return;
    loadList();
    const iv = setInterval(() => loadList(true), 8000);
    return () => clearInterval(iv);
  }, [active, loadList]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadList(true);
    setRefreshing(false);
  };

  // ── Open chat ─────────────────────────────────────────────────────────────
  const loadMeta = useCallback(async (list: Msg[]) => {
    const refs = list.map(m => m.public_id).filter(Boolean);
    if (!refs.length) return;
    try {
      const res = await fetch(`${API}/customer-care/admin/support-meta`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ refs }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && pending.current === 0) {
        setMeta({
          reactions: data.reactions || {},
          hidden: new Set<string>(data.hidden || []),
          replies: data.replies || {},
        });
      }
    } catch {}
  }, [headers]);

  const loadMessages = useCallback(async (silent = false) => {
    if (!active) return;
    try {
      const url = active.kind === "artisan"
        ? `${API}/customer-care/admin/artisan-thread/${active.id}`
        : `${API}/customer-care/admin/conversation/${active.id}`;
      const res = await fetch(url, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const list: Msg[] = data.messages || [];
        setMessages(list);
        loadMeta(list);
      }
    } catch {}
    if (!silent) setChatLoading(false);
  }, [active, headers, loadMeta]);

  useEffect(() => {
    if (!active) return;
    setChatLoading(true);
    loadMessages();
    const iv = setInterval(() => loadMessages(true), 4000);
    return () => clearInterval(iv);
  }, [active?.id, active?.kind, loadMessages]);

  useEffect(() => {
    if (messages.length > 0) setTimeout(() => chatRef.current?.scrollToEnd({ animated: true }), 60);
  }, [messages.length]);

  useEffect(() => { inputText.current = input; }, [input]);

  // Tell the server we are in this chat (and whether we are typing),
  // and read whether the other person is online or typing.
  const pingPresence = useCallback(async () => {
    if (!active) return;
    lastPing.current = Date.now();
    const typing = Date.now() - typedAt.current < 4000 && inputText.current.trim().length > 0;
    try {
      const res = await fetch(`${API}/customer-care/admin/presence`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ kind: active.kind, id: active.id, typing }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) setPresence(data.typing ? "typing" : data.online ? "online" : null);
    } catch {}
  }, [active, headers]);

  useEffect(() => {
    if (!active) { setPresence(null); return; }
    pingPresence();
    const iv = setInterval(pingPresence, 2500);
    return () => { clearInterval(iv); setPresence(null); };
  }, [active?.id, active?.kind, pingPresence]);

  // Opened from the Artisan Control Centre: go straight into that artisan's chat.
  useEffect(() => {
    const id = parseInt(String(params.artisanId || ""), 10);
    if (!id) return;
    fromControl.current = true;
    setMessages([]);
    setMeta(EMPTY_META);
    setInput("");
    setReplyTo(null);
    setActive({
      id,
      kind: "artisan",
      status: "active",
      customer_name: params.name ? String(params.name) : "Artisan",
    });
  }, [params.artisanId]);

  const openChat = (c: Conv) => {
    setMessages([]);
    setMeta(EMPTY_META);
    setInput("");
    setReplyTo(null);
    setActive(c);
  };

  // ── Send (also used by Forward) ───────────────────────────────────────────
  const postMessage = useCallback(async (conv: Conv, text: string) => {
    const isArt = conv.kind === "artisan";
    const res = await fetch(
      isArt ? `${API}/customer-care/admin/artisan-send` : `${API}/customer-care/admin/send`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(
          isArt ? { artisan_id: conv.id, message: text } : { conversation_id: conv.id, message: text }
        ),
      }
    );
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && !!data.success, data, status: res.status };
  }, [headers]);

  const send = async () => {
    const text = input.trim();
    if (!text || !active || sending) return;
    setSending(true);
    const rt = replyTo;
    try {
      const { ok, data, status } = await postMessage(active, text);
      if (ok) {
        setInput("");
        setReplyTo(null);
        if (data.message) {
          setMessages(prev => [...prev, data.message]);
          const ref: string | undefined = data.message.public_id;
          if (rt && ref) {
            setMeta(prev => ({
              ...prev,
              replies: { ...prev.replies, [ref]: { reply_to_ref: rt.ref, reply_preview: rt.snippet } },
            }));
            pending.current++;
            fetch(`${API}/customer-care/admin/support-reply-meta`, {
              method: "POST",
              headers: { "Content-Type": "application/json", ...headers },
              body: JSON.stringify({ message_ref: ref, reply_to_ref: rt.ref, reply_preview: rt.snippet }),
            })
              .catch(() => {})
              .finally(() => { pending.current--; });
          }
        }
        loadMessages(true);
      } else {
        Alert.alert("Reply not sent", data.message || `Error ${status}. Please try again.`);
      }
    } catch {
      Alert.alert("Reply not sent", "Network error. Check your connection and try again.");
    }
    setSending(false);
  };

  // ── Voice notes + photos / videos (customer chats) ────────────────────────
  useEffect(() => {
    if (!isRecording) return;
    const iv = setInterval(() => setRecSecs(Math.floor((Date.now() - recordStart.current) / 1000)), 500);
    return () => clearInterval(iv);
  }, [isRecording]);

  const uploadMedia = useCallback(async (file: { uri: string; type: string; name: string }, durationSecs = 0) => {
    if (!active) return;
    const isArtChat = active.kind === "artisan";
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append(isArtChat ? "artisan_id" : "conversation_id", String(active.id));
      fd.append("duration_secs", String(durationSecs));
      fd.append("media", file as any);
      const res = await fetch(
        isArtChat ? `${API}/customer-care/admin/artisan-send-media` : `${API}/customer-care/admin/send-media`,
        { method: "POST", headers, body: fd }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.message) setMessages(prev => [...prev, data.message]);
        loadMessages(true);
      } else {
        Alert.alert("Not sent", data.message || `Error ${res.status}. Files must be under 20 MB.`);
      }
    } catch {
      Alert.alert("Not sent", "Network error. Check your connection and try again.");
    }
    setUploading(false);
  }, [active, headers, loadMessages]);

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

  const startRecording = async () => {
    try {
      const st = await AudioModule.requestRecordingPermissionsAsync();
      if (!st.granted) {
        Alert.alert("Microphone permission needed", "Allow microphone access in your phone settings.");
        return;
      }
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      recordStart.current = Date.now();
      setRecSecs(0);
      setIsRecording(true);
    } catch {
      Alert.alert("Recording error", "Could not start recording. Please try again.");
    }
  };

  const stopRecording = async (sendIt: boolean) => {
    if (!isRecording) return;
    setIsRecording(false);
    const secs = Math.round((Date.now() - recordStart.current) / 1000);
    try { await audioRecorder.stop(); } catch {}
    if (!sendIt || secs < 1) return;
    await new Promise(r => setTimeout(r, 300));
    const uri = audioRecorder.uri;
    if (!uri) {
      Alert.alert("Recording error", "Could not save the recording.");
      return;
    }
    await uploadMedia({ uri, type: "audio/m4a", name: `voice_${Date.now()}.m4a` }, secs);
  };

  // ── Message actions ───────────────────────────────────────────────────────
  const copyMsg = async (m: Msg) => {
    const t = m.message_type && m.message_type !== "text" && m.media_url
      ? ORIGIN + m.media_url
      : m.message_body;
    try {
      if (ClipboardMod && ClipboardMod.setStringAsync) {
        await ClipboardMod.setStringAsync(t);
        showToast("Copied");
      } else {
        await Share.share({ message: t });
      }
    } catch {}
  };

  const reactTo = async (m: Msg, emoji: string) => {
    const mine = (meta.reactions[m.public_id] || []).find(r => r.by_type === "admin")?.emoji || null;
    const next = mine === emoji ? null : emoji;
    setMeta(prev => {
      const list = (prev.reactions[m.public_id] || []).filter(r => r.by_type !== "admin");
      if (next) list.push({ by_type: "admin", emoji: next });
      return { ...prev, reactions: { ...prev.reactions, [m.public_id]: list } };
    });
    pending.current++;
    try {
      const res = await fetch(`${API}/customer-care/admin/support-react`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ message_ref: m.public_id, emoji: next || "" }),
      });
      if (!res.ok) showToast("Could not save reaction");
    } catch {
      showToast("Could not save reaction");
    } finally {
      pending.current--;
    }
  };

  const hideForMe = async (m: Msg) => {
    setMeta(prev => {
      const h = new Set(prev.hidden);
      h.add(m.public_id);
      return { ...prev, hidden: h };
    });
    pending.current++;
    try {
      const res = await fetch(`${API}/customer-care/admin/support-hide`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ message_ref: m.public_id }),
      });
      if (!res.ok) showToast("Could not delete");
      else showToast("Deleted for you");
    } catch {
      showToast("Could not delete");
    } finally {
      pending.current--;
    }
  };

  const deleteForAll = async (m: Msg) => {
    if (!active) return;
    const isArt = active.kind === "artisan";
    try {
      const res = await fetch(
        isArt
          ? `${API}/customer-care/admin/artisan-message/${m.public_id}`
          : `${API}/customer-care/admin/message/${m.public_id}`,
        { method: "DELETE", headers }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setMessages(prev => prev.filter(x => x.public_id !== m.public_id));
        showToast("Deleted for everyone");
      } else {
        Alert.alert("Could not delete", data.message || `Error ${res.status}. Please try again.`);
      }
    } catch {
      Alert.alert("Could not delete", "Network error. Please try again.");
    }
  };

  const forwardTo = async (conv: Conv) => {
    if (!fwd) return;
    const m = fwd;
    const text = m.message_type && m.message_type !== "text" && m.media_url
      ? ORIGIN + m.media_url
      : m.message_body;
    setFwd(null);
    setFwdSearch("");
    try {
      const { ok } = await postMessage(conv, text);
      if (ok) {
        showToast(`Forwarded to ${conv.customer_name || (conv.kind === "artisan" ? "Artisan" : "Customer")}`);
        if (active && conv.id === active.id && conv.kind === active.kind) loadMessages(true);
      } else {
        showToast("Could not forward");
      }
    } catch {
      showToast("Could not forward");
    }
  };

  const openMenu = useCallback((row: MsgRow, rect: Rect) => {
    setMenu({ row, rect });
  }, []);

  const onMenuAction = (a: MenuAction) => {
    if (!menu || !active) return;
    const row = menu.row;
    const m = row.msg;
    const isArt = active.kind === "artisan";
    setMenu(null);

    if (a === "copy") { copyMsg(m); return; }
    if (a === "reply") {
      const who = m.sender_type === "admin" ? "You" : (active.customer_name || (isArt ? "Artisan" : "Customer"));
      setReplyTo({ ref: m.public_id, who, snippet: snippetOf(m) });
      later(() => inputRef.current?.focus());
      return;
    }
    if (a === "forward") { later(() => setFwd(m)); return; }
    if (a === "del_me") { hideForMe(m); return; }
    if (a === "del_all") {
      later(() =>
        setConfirm({
          title: "Delete for everyone?",
          body: isArt
            ? "This message will be permanently removed for you and the artisan."
            : "This message will be removed from this chat for you and the customer.",
          label: "Delete",
          onConfirm: () => deleteForAll(m),
        })
      );
      return;
    }
    if (a === "more") { later(() => setMoreFor(m)); return; }
  };

  const onMenuEmoji = (emoji: string) => {
    if (!menu) return;
    const m = menu.row.msg;
    setMenu(null);
    reactTo(m, emoji);
  };

  // ── Resolve ───────────────────────────────────────────────────────────────
  const doResolve = async () => {
    if (!active) return;
    const isArt = active.kind === "artisan";
    try {
      const res = await fetch(
        isArt ? `${API}/customer-care/admin/artisan-resolve` : `${API}/customer-care/admin/resolve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(isArt ? { artisan_id: active.id } : { conversation_id: active.id }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setActive(null);
        loadList(true);
      } else {
        Alert.alert("Could not resolve", data.message || "Please try again.");
      }
    } catch {
      Alert.alert("Could not resolve", "Network error.");
    }
  };

  const resolve = () => {
    if (!active) return;
    const isArt = active.kind === "artisan";
    setConfirm({
      title: "Mark as resolved?",
      body: isArt
        ? "If the artisan writes again, this chat opens again."
        : "The customer can still start a new chat later.",
      label: "Resolve",
      onConfirm: doResolve,
    });
  };

  // ── Filtered list ─────────────────────────────────────────────────────────
  const shown = useMemo(() => {
    let list = convs;
    if (filter === "open") list = list.filter(c => c.status !== "completed");
    if (filter === "resolved") list = list.filter(c => c.status === "completed");
    if (filter === "artisan") list = list.filter(c => c.kind === "artisan");
    if (filter === "customer") list = list.filter(c => c.kind === "customer");
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(c =>
        (c.customer_name || "").toLowerCase().includes(q) ||
        (c.customer_phone || "").toLowerCase().includes(q) ||
        String(c.id).includes(q)
      );
    }
    return list;
  }, [convs, filter, search]);

  const fwdList = useMemo(() => {
    const q = fwdSearch.trim().toLowerCase();
    if (!q) return convs;
    return convs.filter(c =>
      (c.customer_name || "").toLowerCase().includes(q) ||
      (c.customer_phone || "").toLowerCase().includes(q)
    );
  }, [convs, fwdSearch]);

  const totalUnread = convs.reduce((n, c) => n + (Number(c.unread) || 0), 0);

  // ── Chat rows with date separators, grouping, reactions and reply quotes ──
  const rows = useMemo<Row[]>(() => {
    const visible = messages.filter(m => !meta.hidden.has(m.public_id));
    const byRef = new Map<string, Msg>();
    visible.forEach(m => byRef.set(m.public_id, m));
    const otherName = active?.customer_name || (active?.kind === "artisan" ? "Artisan" : "Customer");

    const out: Row[] = [];
    let lastDay = "";
    visible.forEach((m, i) => {
      const day = new Date(m.created_at).toDateString();
      if (day !== lastDay) {
        out.push({ kind: "date", key: "d_" + day, label: dayLabel(m.created_at) });
        lastDay = day;
      }
      const prev = visible[i - 1];
      const next = visible[i + 1];
      const first = !prev || prev.sender_type !== m.sender_type || new Date(prev.created_at).toDateString() !== day;
      const last = !next || next.sender_type !== m.sender_type || new Date(next.created_at).toDateString() !== day;

      const rp = meta.replies[m.public_id];
      let reply: MsgRow["reply"] = null;
      if (rp) {
        const orig = byRef.get(rp.reply_to_ref);
        reply = {
          ref: rp.reply_to_ref,
          preview: orig ? snippetOf(orig) : rp.reply_preview || "Message",
          who: !orig ? "Message" : orig.sender_type === "admin" ? "You" : otherName,
        };
      }

      out.push({
        kind: "msg",
        key: m.public_id || "m_" + i,
        msg: m,
        first,
        last,
        reactions: meta.reactions[m.public_id] || [],
        reply,
      });
    });
    return out;
  }, [messages, meta, active?.customer_name, active?.kind]);

  const jumpTo = useCallback((ref: string) => {
    const idx = rows.findIndex(r => r.kind === "msg" && r.msg.public_id === ref);
    if (idx < 0) { showToast("Original message not found"); return; }
    try {
      chatRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.3 });
    } catch {}
  }, [rows, showToast]);

  const filterLabel: Record<Filter, string> = {
    all: "All", open: "Open", resolved: "Resolved", artisan: "Artisans", customer: "Customers",
  };

  // ════════════════ CHAT VIEW ════════════════
  if (active) {
    const resolved = active.status === "completed";
    const isArt = active.kind === "artisan";
    const myEmoji = menu
      ? (meta.reactions[menu.row.msg.public_id] || []).find(r => r.by_type === "admin")?.emoji || null
      : null;

    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
        <View style={[s.header, { paddingTop: insets.top + 10 }]}>
          <TouchableOpacity onPress={goBack} style={s.hBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={[s.hAvatar, isArt && { backgroundColor: "rgba(167,139,250,0.18)" }]}>
            <Text style={[s.hAvatarTxt, isArt && { color: "#a78bfa" }]}>
              {(active.customer_name || "G").trim().charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={s.hTitle} numberOfLines={1}>{active.customer_name || (isArt ? "Artisan" : "Guest")}</Text>
            {presence ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                <View style={s.liveDot} />
                <Text style={s.liveTxt}>{presence === "typing" ? "typing..." : "Online"}</Text>
              </View>
            ) : (
              <Text style={s.hSub} numberOfLines={1}>
                {isArt ? "Artisan" : "Customer"}{active.customer_phone ? "  ·  " + active.customer_phone : ""}{resolved ? "  ·  Resolved" : ""}
              </Text>
            )}
          </View>
          {!resolved && (
            <TouchableOpacity onPress={resolve} style={s.resolveBtn}>
              <Ionicons name="checkmark-circle-outline" size={16} color="#22c55e" />
              <Text style={s.resolveTxt}> Resolve</Text>
            </TouchableOpacity>
          )}
        </View>

        {chatLoading ? (
          <View style={s.center}><ActivityIndicator color="#FF5C00" size="large" /></View>
        ) : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <FlatList
              ref={chatRef}
              data={rows}
              keyExtractor={r => r.key}
              onScrollToIndexFailed={info => {
                chatRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
              }}
              renderItem={({ item }) =>
                item.kind === "date" ? (
                  <View style={s.dateWrap}><Text style={s.dateChip}>{item.label}</Text></View>
                ) : (
                  <Bubble row={item} onMenu={openMenu} onJump={jumpTo} />
                )
              }
              contentContainerStyle={{ padding: 14, paddingBottom: 20 }}
              ListHeaderComponent={
                rows.length > 0 ? <Text style={s.hint}>Press and hold a message for options</Text> : null
              }
              ListEmptyComponent={<Text style={s.emptyTxt}>No messages in this chat yet.</Text>}
            />

            {resolved ? (
              <View style={[s.resolvedBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                <Text style={s.resolvedTxt}>
                  {isArt
                    ? "This chat is resolved. If the artisan writes again, it opens again in the inbox."
                    : "This chat is resolved. If the customer writes again, a new chat appears in the inbox."}
                </Text>
              </View>
            ) : (
              <View style={[s.composerWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                {isRecording && (
                  <View style={s.recBar}>
                    <View style={s.recDot} />
                    <Text style={s.recTxt}>Recording  {fmtSecs(recSecs)}</Text>
                    <TouchableOpacity onPress={() => stopRecording(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Ionicons name="close-circle" size={28} color="#ef4444" />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => stopRecording(true)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Ionicons name="checkmark-circle" size={28} color="#22c55e" />
                    </TouchableOpacity>
                  </View>
                )}
                {replyTo && (
                  <View style={s.replyBar}>
                    <View style={s.replyAccent} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.replyWho} numberOfLines={1}>Replying to {replyTo.who}</Text>
                      <Text style={s.replySnippet} numberOfLines={1}>{replyTo.snippet}</Text>
                    </View>
                    <TouchableOpacity onPress={() => setReplyTo(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <Ionicons name="close" size={20} color="#9a9a9a" />
                    </TouchableOpacity>
                  </View>
                )}
                <View style={s.composerPill}>
                  {(
                    <TouchableOpacity
                      style={s.attachBtn}
                      onPress={() => setAttachOpen(true)}
                      disabled={uploading || isRecording}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="attach" size={24} color={uploading || isRecording ? "#555" : "#a8a5a0"} />
                    </TouchableOpacity>
                  )}
                  <TextInput
                    ref={inputRef}
                    style={s.input}
                    placeholder="Type your reply..."
                    placeholderTextColor="#666"
                    value={input}
                    onChangeText={(v) => {
                      setInput(v);
                      inputText.current = v;
                      typedAt.current = Date.now();
                      if (Date.now() - lastPing.current > 1500) pingPresence();
                    }}
                    multiline
                    maxLength={1000}
                    editable={!sending && !isRecording}
                  />
                  {!input.trim() ? (
                    <TouchableOpacity
                      style={[s.micBtn, (uploading || isRecording) && s.sendBtnDim]}
                      onPress={startRecording}
                      disabled={uploading || isRecording}
                      activeOpacity={0.8}
                    >
                      {uploading ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="mic" size={19} color="#fff" />}
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[s.sendBtn, (!input.trim() || sending) && s.sendBtnDim]}
                      onPress={send}
                      disabled={!input.trim() || sending}
                      activeOpacity={0.8}
                    >
                      {sending ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="send" size={18} color="#fff" />}
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}
          </KeyboardAvoidingView>
        )}

        {/* Long-press menu */}
        <MessageMenu
          target={menu}
          myEmoji={myEmoji}
          onClose={() => setMenu(null)}
          onEmoji={onMenuEmoji}
          onAction={onMenuAction}
        />

        {/* Confirm card */}
        <ConfirmModal cfg={confirm} onClose={() => setConfirm(null)} />

        {/* Attach: photo / video */}
        <Modal visible={attachOpen} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setAttachOpen(false)}>
          <Pressable style={s.backdrop} onPress={() => setAttachOpen(false)} />
          <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 6 }]}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Send a file</Text>
            <TouchableOpacity style={s.menuRow} activeOpacity={0.6} onPress={() => pickMedia(false)}>
              <Ionicons name="images-outline" size={22} color="#f2f2f2" />
              <Text style={s.menuTxt}>Photo or video from gallery</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.menuRow} activeOpacity={0.6} onPress={() => pickMedia(true)}>
              <Ionicons name="camera-outline" size={22} color="#f2f2f2" />
              <Text style={s.menuTxt}>Take a photo or video</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.menuRow} activeOpacity={0.6} onPress={() => setAttachOpen(false)}>
              <Ionicons name="close-outline" size={22} color="#9a9a9a" />
              <Text style={[s.menuTxt, { color: "#9a9a9a" }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </Modal>

        {/* Forward picker */}
        <Modal visible={!!fwd} transparent animationType="slide" statusBarTranslucent onRequestClose={() => { setFwd(null); setFwdSearch(""); }}>
          <Pressable style={s.backdrop} onPress={() => { setFwd(null); setFwdSearch(""); }} />
          <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Forward to</Text>
            <View style={[s.searchBar, { marginHorizontal: 0, marginTop: 4, marginBottom: 6 }]}>
              <Ionicons name="search" size={16} color="#888" />
              <TextInput
                style={s.searchInput}
                placeholder="Search name or phone"
                placeholderTextColor="#555"
                value={fwdSearch}
                onChangeText={setFwdSearch}
              />
            </View>
            <FlatList
              data={fwdList}
              keyExtractor={c => `${c.kind}_${c.id}`}
              style={{ maxHeight: 360 }}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={[s.emptyTxt, { marginVertical: 20 }]}>No chats found.</Text>}
              renderItem={({ item }) => {
                const art = item.kind === "artisan";
                return (
                  <TouchableOpacity style={s.fwdRow} activeOpacity={0.7} onPress={() => forwardTo(item)}>
                    <View style={[s.avatar, { width: 40, height: 40, borderRadius: 20 }, art && { backgroundColor: "rgba(167,139,250,0.18)" }]}>
                      <Text style={[s.avatarTxt, { fontSize: 16 }, art && { color: "#a78bfa" }]}>
                        {(item.customer_name || "G").trim().charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.rowName} numberOfLines={1}>{item.customer_name || (art ? "Artisan" : "Guest")}</Text>
                      <Text style={s.rowPreview} numberOfLines={1}>{art ? "Artisan" : "Customer"}</Text>
                    </View>
                    <Ionicons name="paper-plane-outline" size={18} color="#FF5C00" />
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </Modal>

        {/* More */}
        <Modal visible={!!moreFor} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setMoreFor(null)}>
          <Pressable style={s.backdrop} onPress={() => setMoreFor(null)} />
          <View style={s.confirmWrap} pointerEvents="box-none">
            {moreFor && (
              <View style={s.confirmCard}>
                <Text style={s.confirmTitle}>Message info</Text>
                <View style={s.infoRow}>
                  <Text style={s.infoKey}>From</Text>
                  <Text style={s.infoVal}>
                    {moreFor.sender_type === "admin" ? "You (Zuno Support)" : (active.customer_name || (isArt ? "Artisan" : "Customer"))}
                  </Text>
                </View>
                <View style={s.infoRow}>
                  <Text style={s.infoKey}>Sent</Text>
                  <Text style={s.infoVal}>{fullDate(moreFor.created_at)}</Text>
                </View>
                <View style={s.infoRow}>
                  <Text style={s.infoKey}>Type</Text>
                  <Text style={s.infoVal}>{typeLabel(moreFor.message_type)}</Text>
                </View>
                <View style={s.confirmBtns}>
                  {moreFor.media_url ? (
                    <TouchableOpacity
                      style={s.confirmBtn}
                      onPress={() => { const u = ORIGIN + moreFor.media_url; setMoreFor(null); Linking.openURL(u).catch(() => {}); }}
                    >
                      <Text style={s.confirmOk}>Open attachment</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity style={s.confirmBtn} onPress={() => setMoreFor(null)}>
                    <Text style={s.confirmCancel}>Close</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </Modal>

        {toast ? (
          <View style={s.toastWrap} pointerEvents="none">
            <Text style={s.toastTxt}>{toast}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  // ════════════════ LIST VIEW ════════════════
  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={goBack} style={s.hBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={s.hTitle}>Support inbox</Text>
          <Text style={s.hSub}>{totalUnread > 0 ? `${totalUnread} unread message${totalUnread === 1 ? "" : "s"}` : "No unread messages"}</Text>
        </View>
      </View>

      <View style={s.searchBar}>
        <Ionicons name="search" size={16} color="#888" />
        <TextInput
          style={s.searchInput}
          placeholder="Search name, phone or number"
          placeholderTextColor="#555"
          value={search}
          onChangeText={setSearch}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch("")}>
            <Ionicons name="close-circle" size={16} color="#888" />
          </TouchableOpacity>
        )}
      </View>

      <View style={{ height: 52 }}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={["all", "open", "resolved", "artisan", "customer"] as Filter[]}
          keyExtractor={f => f}
          contentContainerStyle={s.filterRow}
          renderItem={({ item: f }) => (
            <TouchableOpacity style={[s.chip, filter === f && s.chipOn]} onPress={() => setFilter(f)}>
              <Text style={[s.chipTxt, filter === f && s.chipTxtOn]}>{filterLabel[f]}</Text>
            </TouchableOpacity>
          )}
        />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color="#FF5C00" size="large" /></View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={c => `${c.kind}_${c.id}`}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FF5C00" colors={["#FF5C00"]} />}
          contentContainerStyle={{ paddingBottom: 40 }}
          ListHeaderComponent={
            listError && shown.length > 0 ? <Text style={s.partialErr}>{listError}</Text> : null
          }
          ListEmptyComponent={
            <View style={s.center}>
              <Ionicons name={listError ? "alert-circle-outline" : "chatbubbles-outline"} size={34} color={listError ? "#ef4444" : "#555"} />
              <Text style={s.emptyTxt}>{listError || "No support chats yet."}</Text>
            </View>
          }
          renderItem={({ item }) => {
            const unread = Number(item.unread) || 0;
            const resolved = item.status === "completed";
            const isArt = item.kind === "artisan";
            return (
              <TouchableOpacity style={s.row} activeOpacity={0.75} onPress={() => openChat(item)}>
                <View style={[s.avatar, isArt && { backgroundColor: "rgba(167,139,250,0.18)" }]}>
                  <Text style={[s.avatarTxt, isArt && { color: "#a78bfa" }]}>
                    {(item.customer_name || "G").trim().charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={s.rowTop}>
                    <Text style={s.rowName} numberOfLines={1}>{item.customer_name || (isArt ? "Artisan" : "Guest")}</Text>
                    <Text style={s.rowTime}>{fmtTime(item.last_message_at || item.created_at)}</Text>
                  </View>
                  <Text style={s.rowPreview} numberOfLines={1}>{item.last_message || "No messages yet"}</Text>
                  <View style={s.rowBottom}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={[s.kindPill, isArt ? s.kindArt : s.kindCust]}>
                        <Text style={[s.kindTxt, { color: isArt ? "#a78bfa" : "#60a5fa" }]}>{isArt ? "Artisan" : "Customer"}</Text>
                      </View>
                      <Text style={[s.status, { color: resolved ? "#22c55e" : "#f5b014" }]}>{resolved ? "Resolved" : "Open"}</Text>
                    </View>
                    {unread > 0 && (
                      <View style={s.badge}><Text style={s.badgeTxt}>{unread > 99 ? "99+" : unread}</Text></View>
                    )}
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0a0a0a" },
  header: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 12, paddingBottom: 14,
    borderBottomWidth: 1, borderBottomColor: "#1c1c1c", backgroundColor: "#0a0a0a",
  },
  hBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: "#141414" },
  hAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,92,0,0.16)", alignItems: "center", justifyContent: "center", marginLeft: 10 },
  hAvatarTxt: { color: "#FF5C00", fontSize: 15, fontWeight: "900" },
  hTitle: { color: "#fff", fontSize: 16, fontWeight: "800" },
  hSub: { color: "#8f8c86", fontSize: 12, marginTop: 1 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#22c55e" },
  liveTxt: { color: "#22c55e", fontSize: 12, fontWeight: "700" },
  resolveBtn: {
    flexDirection: "row", alignItems: "center",
    borderWidth: 1, borderColor: "rgba(34,197,94,0.4)", backgroundColor: "rgba(34,197,94,0.1)",
    borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8,
  },
  resolveTxt: { color: "#22c55e", fontSize: 12.5, fontWeight: "800" },

  searchBar: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: "#141414", borderRadius: 14, borderWidth: 1, borderColor: "#242424",
    marginHorizontal: 14, marginTop: 14, paddingHorizontal: 14, height: 44,
  },
  searchInput: { flex: 1, color: "#fff", fontSize: 13.5 },
  filterRow: { gap: 8, paddingHorizontal: 14, paddingVertical: 12, alignItems: "center" },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424" },
  chipOn: { backgroundColor: "rgba(255,92,0,0.14)", borderColor: "rgba(255,92,0,0.4)" },
  chipTxt: { color: "#8f8c86", fontSize: 12.5, fontWeight: "700" },
  chipTxtOn: { color: "#FF5C00" },

  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 30, gap: 10, marginTop: 40 },
  emptyTxt: { color: "#666", fontSize: 13, textAlign: "center", lineHeight: 19 },
  partialErr: { color: "#f5b014", fontSize: 12, textAlign: "center", paddingVertical: 8, paddingHorizontal: 14 },

  row: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 14, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: "#161616",
  },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: "rgba(255,92,0,0.16)", alignItems: "center", justifyContent: "center" },
  avatarTxt: { color: "#FF5C00", fontSize: 18, fontWeight: "900" },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowName: { color: "#fff", fontSize: 15, fontWeight: "800", flex: 1, marginRight: 8 },
  rowTime: { color: "#666", fontSize: 11.5 },
  rowPreview: { color: "#8f8c86", fontSize: 13, marginTop: 3 },
  rowBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  status: { fontSize: 11.5, fontWeight: "800" },
  kindPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  kindArt: { backgroundColor: "rgba(167,139,250,0.14)" },
  kindCust: { backgroundColor: "rgba(96,165,250,0.14)" },
  kindTxt: { fontSize: 10.5, fontWeight: "800" },
  badge: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: "#FF5C00", alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  badgeTxt: { color: "#fff", fontSize: 11, fontWeight: "900" },

  hint: { color: "#555", fontSize: 11.5, textAlign: "center", marginBottom: 6 },
  dateWrap: { alignItems: "center", marginVertical: 12 },
  dateChip: {
    color: "#8f8c86", fontSize: 11.5, fontWeight: "700",
    backgroundColor: "#141414", borderWidth: 1, borderColor: "#222",
    paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, overflow: "hidden",
  },

  bubbleRow: { flexDirection: "row" },
  bubbleRowMe: { justifyContent: "flex-end" },
  bubble: { paddingHorizontal: 13, paddingTop: 9, paddingBottom: 6 },
  bubbleImg: { padding: 4 },
  bubbleMe: { backgroundColor: "#FF5C00" },
  bubbleThem: { backgroundColor: "#171717", borderWidth: 1, borderColor: "#262626" },
  bubbleTxt: { color: "#ececec", fontSize: 14.5, lineHeight: 21 },
  bubbleTxtMe: { color: "#fff" },
  time: { color: "#6b6b6b", fontSize: 10, marginTop: 3, alignSelf: "flex-end" },
  photo: { width: 220, height: 180, borderRadius: 14 },
  mediaCard: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: "rgba(255,255,255,0.05)", borderRadius: 12, padding: 8, minWidth: 170,
  },
  mediaIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,92,0,0.16)", alignItems: "center", justifyContent: "center" },
  mediaSub: { color: "#8f8c86", fontSize: 11, marginTop: 1 },

  quote: { flexDirection: "row", borderRadius: 10, overflow: "hidden", marginBottom: 6, paddingVertical: 6, paddingRight: 10, minWidth: 140 },
  quoteMe: { backgroundColor: "rgba(0,0,0,0.18)" },
  quoteThem: { backgroundColor: "rgba(255,255,255,0.06)" },
  quoteBar: { width: 3, borderRadius: 2, marginRight: 8 },
  quoteWho: { fontSize: 12, fontWeight: "800" },
  quoteTxt: { color: "#b5b2ac", fontSize: 12.5, marginTop: 1 },

  reactPill: {
    position: "absolute", bottom: -13,
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#1f1f1f", borderWidth: 1, borderColor: "#333",
    borderRadius: 12, paddingHorizontal: 7, paddingVertical: 2,
  },
  reactTxt: { fontSize: 13, color: "#ddd" },

  composerWrap: { paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#1c1c1c", backgroundColor: "#0a0a0a" },
  composerPill: {
    flexDirection: "row", alignItems: "flex-end",
    backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424",
    borderRadius: 24, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, gap: 8,
  },
  input: { flex: 1, color: "#fff", fontSize: 14.5, maxHeight: 110, paddingVertical: 8 },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#FF5C00", alignItems: "center", justifyContent: "center" },
  sendBtnDim: { backgroundColor: "#3a2a1a" },
  resolvedBar: { paddingHorizontal: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: "#1c1c1c", backgroundColor: "#0a0a0a" },
  resolvedTxt: { color: "#8f8c86", fontSize: 12.5, textAlign: "center", lineHeight: 18 },

  replyBar: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: "#141414", borderRadius: 14, borderWidth: 1, borderColor: "#242424",
    paddingVertical: 8, paddingHorizontal: 12, marginBottom: 8,
  },
  replyAccent: { width: 3, alignSelf: "stretch", borderRadius: 2, backgroundColor: "#FF5C00" },
  replyWho: { color: "#FF7A33", fontSize: 12, fontWeight: "800" },
  replySnippet: { color: "#a8a5a0", fontSize: 12.5, marginTop: 1 },

  // long-press menu
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.74)" },
  menuCol: { position: "absolute" },
  emojiBar: {
    flexDirection: "row", alignItems: "center", gap: 2,
    backgroundColor: "#1c1c1e", borderWidth: 1, borderColor: "#2c2c2e",
    borderRadius: 30, paddingHorizontal: 8, height: 52,
  },
  emojiBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  emojiOn: { backgroundColor: "rgba(255,92,0,0.3)" },
  emojiTxt: { fontSize: 24 },
  plusBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: "#3a3a3c", alignItems: "center", justifyContent: "center", marginLeft: 4 },
  previewWrap: { marginVertical: 10, overflow: "hidden", borderRadius: 18 },
  menuCard: {
    width: 250, backgroundColor: "#1c1c1e", borderRadius: 18,
    borderWidth: 1, borderColor: "#2c2c2e", paddingVertical: 4,
  },
  menuRow: { flexDirection: "row", alignItems: "center", height: 46, paddingHorizontal: 18, gap: 16 },
  menuTxt: { color: "#f2f2f2", fontSize: 15.5 },
  menuDiv: { height: 1, backgroundColor: "#2c2c2e", marginVertical: 4 },

  // confirm + info cards
  confirmWrap: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  confirmCard: {
    width: "100%", maxWidth: 360, backgroundColor: "#1c1c1e", borderRadius: 20,
    borderWidth: 1, borderColor: "#2c2c2e", padding: 22,
  },
  confirmTitle: { color: "#fff", fontSize: 18, fontWeight: "800", marginBottom: 8 },
  confirmBody: { color: "#b5b2ac", fontSize: 14.5, lineHeight: 21 },
  confirmBtns: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 20, flexWrap: "wrap" },
  confirmBtn: { paddingHorizontal: 14, paddingVertical: 10 },
  confirmCancel: { color: "#9a9a9a", fontSize: 14.5, fontWeight: "700" },
  confirmOk: { color: "#FF5C00", fontSize: 14.5, fontWeight: "800" },
  infoRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, gap: 14 },
  infoKey: { color: "#8f8c86", fontSize: 13.5 },
  infoVal: { color: "#f2f2f2", fontSize: 13.5, fontWeight: "600", flex: 1, textAlign: "right" },

  // forward sheet
  sheet: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    backgroundColor: "#141414", borderTopLeftRadius: 24, borderTopRightRadius: 24,
    borderWidth: 1, borderColor: "#242424", paddingHorizontal: 16, paddingTop: 10,
  },
  sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "#3a3a3c", marginBottom: 12 },
  sheetTitle: { color: "#fff", fontSize: 17, fontWeight: "800", marginBottom: 8 },
  fwdRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11 },

  toastWrap: { position: "absolute", left: 0, right: 0, bottom: 96, alignItems: "center" },
  toastTxt: {
    color: "#fff", backgroundColor: "rgba(40,40,42,0.96)", borderRadius: 18,
    paddingHorizontal: 16, paddingVertical: 9, fontSize: 13.5, fontWeight: "600", overflow: "hidden",
  },

  // voice + attachments
  voiceRow: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 200, paddingVertical: 2 },
  voicePlay: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#FF5C00", alignItems: "center", justifyContent: "center" },
  voiceTrack: { height: 4, borderRadius: 2, backgroundColor: "#333", overflow: "hidden" },
  voiceFill: { height: 4, borderRadius: 2, backgroundColor: "#FF5C00" },
  voiceTime: { color: "#8f8c86", fontSize: 11, marginTop: 4 },
  attachBtn: { width: 36, height: 40, alignItems: "center", justifyContent: "center", marginLeft: -8 },
  micBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#2a2a2a", alignItems: "center", justifyContent: "center" },
  recBar: {
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: "#1a0a0a", borderRadius: 14, borderWidth: 1, borderColor: "#2a1a1a",
    paddingVertical: 8, paddingHorizontal: 14, marginBottom: 8,
  },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444" },
  recTxt: { color: "#ef4444", fontSize: 13, flex: 1, fontWeight: "700" },
});