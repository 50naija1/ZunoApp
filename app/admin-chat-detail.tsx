// app/admin-chat-detail.tsx
// Full conversation history for Admin monitoring — customer <-> artisan.
// Read-only view of the archive. Admin can delete only their own archive
// copy per message; this never touches the live customer/artisan chat.
// Now with tap-to-zoom images and tap-to-play video, matching the
// customer/artisan chat screens' own image/video viewers.
//
// NEW: "Block this chat" switch (right = block, left = unblock).
// An admin block can only be lifted by an admin. Support chats are never
// blocked (the server refuses). Every action is written to admin_audit_logs.

import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { VideoPlayerModal } from "../components/chat/VideoPlayerModal";
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";

const C = {
  bg: "#0a0a0a",
  card: "#131316",
  border: "#232327",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.14)",
  green: "#22c55e",
  greenDim: "rgba(34,197,94,0.14)",
  red: "#ef4444",
  white: "#ffffff",
  grey1: "#c4c4cc",
  grey2: "#84848c",
  grey3: "#4a4a52",
};

type ArchivedMessage = {
  id: number;
  original_message_public_id: string;
  sender_type: "guest" | "artisan" | "system" | "admin";
  sender_id: number | null;
  message_type: string;
  message_body: string | null;
  media_url: string | null;
  media_mime: string | null;
  media_duration_secs: number | null;
  media_filename: string | null;
  original_created_at: string;
};

type ConversationDetail = {
  conversation_id: number;
  conversation_public_id: string;
  job_id: number | null;
  conversation_status: string;
  blocked_by?: string | null;
  started_at: string;
  last_message_at: string | null;
  job_category: string | null;
  job_location: string | null;
  job_lga: string | null;
  job_status: string | null;
  artisan_id: number | null;
  artisan_name: string | null;
  artisan_category: string | null;
  artisan_photo: string | null;
  guest_user_id: number | null;
  customer_name: string | null;
  customer_photo: string | null;
};

const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `https://zuno.ng${p}`;

const mediaFullUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `https://zuno.ng${p}`;

function formatFullTimestamp(dateStr: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  const date = d.toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" });
  const time = d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  return `${date.toUpperCase()} • ${time}`;
}

export default function AdminChatDetailScreen() {
  const router = useRouter();
  const { public_id } = useLocalSearchParams<{ public_id: string }>();
  const { adminToken } = useAuth();

  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<ArchivedMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);

  // ── Full-screen viewers ───────────────────────────────────────────────
  const [viewImage, setViewImage] = useState<string | null>(null);
  const [viewVideo, setViewVideo] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!adminToken || !public_id) return;
    try {
      const res = await fetch(`${API}/admin/messages/conversations/${public_id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) {
        setConversation(data.conversation);
        setMessages(data.messages || []);
        fetch(`${API}/admin/messages/conversations/${public_id}/read`, {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken}` },
        }).catch(() => {});
      } else {
        setLoadError(true);
      }
    } catch (e) {
      console.error("[AdminChatDetail] load error:", e);
      setLoadError(true);
    }
    setLoading(false);
  }, [adminToken, public_id]);

  useEffect(() => {
    load();
  }, [load]);

  const confirmDelete = (m: ArchivedMessage) => {
    Alert.alert(
      "Delete this record from Admin Messages?",
      "This only removes the Admin monitoring copy. It does not delete the customer or artisan message.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteMessage(m.id) },
      ]
    );
  };

  const deleteMessage = async (archiveId: number) => {
    if (!adminToken) return;
    setDeletingId(archiveId);
    try {
      const res = await fetch(`${API}/admin/messages/archive/${archiveId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) {
        setMessages(prev => prev.filter(m => m.id !== archiveId));
      } else {
        Alert.alert("Error", data.message || "Could not delete this record.");
      }
    } catch (e) {
      Alert.alert("Error", "Network error. Please try again.");
    }
    setDeletingId(null);
  };

  // ── Block / unblock this chat (admin) ─────────────────────────────────
  const toggleChatBlock = (turnOn: boolean) => {
    if (!conversation || blockBusy) return;
    Alert.alert(
      turnOn ? "Block this chat?" : "Unblock this chat?",
      turnOn
        ? "Neither the customer nor the artisan will be able to send messages in this chat. Only an admin can unblock it."
        : "The customer and artisan will be able to message each other again.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: turnOn ? "Block" : "Unblock",
          style: turnOn ? "destructive" : "default",
          onPress: async () => {
            setBlockBusy(true);
            try {
              const res = await fetch(
                `${API}/admin/messages/conversations/${public_id}/${turnOn ? "block" : "unblock"}`,
                { method: "POST", headers: { Authorization: `Bearer ${adminToken}` } }
              );
              const data = await res.json().catch(() => ({} as any));
              if (res.ok && data.success) {
                setConversation(prev =>
                  prev
                    ? { ...prev, conversation_status: turnOn ? "blocked" : "active", blocked_by: turnOn ? "admin" : null }
                    : prev
                );
              } else {
                Alert.alert("Could not update", data.message || "Please try again.");
              }
            } catch {
              Alert.alert("Network error", "Check your connection and try again.");
            }
            setBlockBusy(false);
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={[s.root, s.center]}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <ActivityIndicator color={C.orange} size="large" />
      </View>
    );
  }

  if (loadError || !conversation) {
    return (
      <View style={[s.root, s.center]}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <Ionicons name="alert-circle-outline" size={36} color={C.red} />
        <Text style={s.errorTxt}>Unable to load conversations.</Text>
        <TouchableOpacity style={s.retryBtn} onPress={() => { setLoading(true); setLoadError(false); load(); }}>
          <Text style={s.retryBtnTxt}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const artisanPhoto = photoUrl(conversation.artisan_photo);
  const isBlocked = conversation.conversation_status === "blocked";
  const isAdminBlock = isBlocked && conversation.blocked_by === "admin";

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Messages</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={s.infoCard}>
          <View style={s.infoTopRow}>
            {artisanPhoto ? (
              <Image source={{ uri: artisanPhoto }} style={s.infoAvatar} />
            ) : (
              <View style={[s.infoAvatar, s.avatarFallback]}>
                <Text style={s.avatarInitial}>{(conversation.artisan_name || "?")[0]}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.infoArtisanName}>{conversation.artisan_name || "Unknown Artisan"}</Text>
              <Text style={s.infoArtisanRole}>{conversation.artisan_category || "Artisan"}</Text>
            </View>
          </View>

          <View style={s.divider} />

          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Customer</Text>
            <Text style={s.infoValue}>{conversation.customer_name || "Unknown Customer"}</Text>
          </View>
          {(conversation.job_category || conversation.job_location) && (
            <View style={s.infoRow}>
              <Text style={s.infoLabel}>Job</Text>
              <Text style={s.infoValue}>
                {conversation.job_category || ""}{conversation.job_location ? ` — ${conversation.job_location}` : ""}
              </Text>
            </View>
          )}
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Status</Text>
            <View style={s.statusPill}>
              <Text style={s.statusPillTxt}>{(conversation.job_status || conversation.conversation_status || "active").toUpperCase()}</Text>
            </View>
          </View>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Started</Text>
            <Text style={s.infoValueSmall}>{formatFullTimestamp(conversation.started_at)}</Text>
          </View>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Last Message</Text>
            <Text style={s.infoValueSmall}>{formatFullTimestamp(conversation.last_message_at)}</Text>
          </View>
        </View>

        {/* ── Block this chat (admin switch) ─────────────────────────── */}
        <View style={s.blockCard}>
          <View style={{ flex: 1 }}>
            <Text style={s.blockTitle}>Block this chat</Text>
            <Text style={s.blockSub}>
              {isBlocked
                ? conversation.blocked_by === "admin"
                  ? "Blocked by admin. Only an admin can unblock."
                  : conversation.blocked_by === "artisan"
                    ? "Currently blocked by the artisan. Switch on to take over as admin."
                    : "Currently blocked by the customer. Switch on to take over as admin."
                : "Slide right to stop both sides from sending messages."}
            </Text>
          </View>
          {blockBusy ? (
            <ActivityIndicator color={C.orange} />
          ) : (
            <Switch
              value={isAdminBlock}
              onValueChange={toggleChatBlock}
              trackColor={{ false: "#3a3a40", true: C.red }}
              thumbColor="#ffffff"
            />
          )}
        </View>

        <Text style={s.sectionTitle}>MESSAGE HISTORY</Text>

        {messages.length === 0 ? (
          <View style={s.emptyBox}>
            <Text style={s.emptyTxt}>No messages in this conversation.</Text>
          </View>
        ) : (
          messages.map(m => {
            const isCustomer = m.sender_type === "guest";
            const isArtisan = m.sender_type === "artisan";
            const senderLabel = isCustomer ? "CUSTOMER" : isArtisan ? "ARTISAN" : m.sender_type.toUpperCase();
            const senderName = isCustomer ? (conversation.customer_name || "Customer") : isArtisan ? (conversation.artisan_name || "Artisan") : "System";
            const mediaUrl = mediaFullUrl(m.media_url);
            const isDeleting = deletingId === m.id;

            return (
              <View key={m.id} style={s.msgCard}>
                <View style={s.msgTopRow}>
                  <View style={[s.senderBadge, isCustomer ? s.senderBadgeCustomer : s.senderBadgeArtisan]}>
                    <Text style={s.senderBadgeTxt}>{senderLabel}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => confirmDelete(m)}
                    disabled={isDeleting}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    {isDeleting ? (
                      <ActivityIndicator size="small" color={C.red} />
                    ) : (
                      <Ionicons name="trash-outline" size={16} color={C.red} />
                    )}
                  </TouchableOpacity>
                </View>

                <Text style={s.senderName}>{senderName}</Text>
                <Text style={s.msgTime}>{formatFullTimestamp(m.original_created_at)}</Text>

                {m.message_type === "image" && mediaUrl ? (
                  <TouchableOpacity activeOpacity={0.85} onPress={() => setViewImage(mediaUrl)}>
                    <Image source={{ uri: mediaUrl }} style={s.msgImage} resizeMode="cover" />
                    <View style={s.zoomHint}>
                      <Ionicons name="expand-outline" size={14} color="#fff" />
                    </View>
                  </TouchableOpacity>
                ) : m.message_type === "video" && mediaUrl ? (
                  <TouchableOpacity style={s.mediaChip} activeOpacity={0.8} onPress={() => setViewVideo(mediaUrl)}>
                    <View style={s.playIconWrap}>
                      <Ionicons name="play" size={14} color="#fff" />
                    </View>
                    <Text style={s.mediaChipTxt}>Tap to play video</Text>
                  </TouchableOpacity>
                ) : m.message_type === "voice" && mediaUrl ? (
                  <View style={s.mediaChip}>
                    <Ionicons name="mic" size={16} color={C.grey1} />
                    <Text style={s.mediaChipTxt}>Voice message</Text>
                  </View>
                ) : m.message_type === "file" && mediaUrl ? (
                  <View style={s.mediaChip}>
                    <Ionicons name="document" size={16} color={C.grey1} />
                    <Text style={s.mediaChipTxt}>{m.media_filename || "File attachment"}</Text>
                  </View>
                ) : (
                  <Text style={s.msgBody}>{m.message_body}</Text>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Full-screen image viewer */}
      {viewImage && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setViewImage(null)}>
          <TouchableOpacity style={s.imageViewerOverlay} activeOpacity={1} onPress={() => setViewImage(null)}>
            <Image source={{ uri: viewImage }} style={s.imageViewerImg} resizeMode="contain" />
            <TouchableOpacity style={s.imageViewerClose} onPress={() => setViewImage(null)}>
              <Ionicons name="close" size={26} color="#fff" />
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      )}

      {/* Full-screen video player */}
      {viewVideo && (
        <VideoPlayerModal url={viewVideo} onClose={() => setViewVideo(null)} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 30 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingTop: 56, paddingHorizontal: 16, paddingBottom: 14,
    borderBottomWidth: 1, borderBottomColor: C.border,
  },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { color: C.white, fontSize: 18, fontWeight: "800" },
  errorTxt: { color: C.grey1, fontSize: 14, textAlign: "center" },
  retryBtn: { marginTop: 6, backgroundColor: C.orange, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  retryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },

  infoCard: {
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border,
    margin: 16, padding: 16,
  },
  infoTopRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  infoAvatar: { width: 48, height: 48, borderRadius: 24 },
  avatarFallback: { backgroundColor: "#2a2a2e", alignItems: "center", justifyContent: "center" },
  avatarInitial: { color: "#fff", fontWeight: "800", fontSize: 18 },
  infoArtisanName: { color: C.white, fontSize: 16, fontWeight: "800" },
  infoArtisanRole: { color: C.orange, fontSize: 12, marginTop: 2, fontWeight: "600" },
  divider: { height: 1, backgroundColor: C.border, marginBottom: 10 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 7 },
  infoLabel: { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
  infoValue: { color: C.white, fontSize: 13, fontWeight: "600", maxWidth: "65%", textAlign: "right" },
  infoValueSmall: { color: C.grey1, fontSize: 12, fontWeight: "700" },
  statusPill: { backgroundColor: C.greenDim, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  statusPillTxt: { color: C.green, fontSize: 11, fontWeight: "800" },

  blockCard: {
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border,
    marginHorizontal: 16, marginBottom: 16, padding: 14,
  },
  blockTitle: { color: C.white, fontSize: 15, fontWeight: "800" },
  blockSub: { color: C.grey2, fontSize: 12, marginTop: 3, lineHeight: 17 },

  sectionTitle: { color: C.grey2, fontSize: 12, fontWeight: "800", letterSpacing: 1, marginHorizontal: 16, marginBottom: 10 },
  emptyBox: { alignItems: "center", justifyContent: "center", paddingVertical: 40 },
  emptyTxt: { color: C.grey2, fontSize: 13 },

  msgCard: {
    backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border,
    marginHorizontal: 16, marginBottom: 10, padding: 12,
  },
  msgTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  senderBadge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  senderBadgeCustomer: { backgroundColor: "rgba(96,165,250,0.14)" },
  senderBadgeArtisan: { backgroundColor: C.orangeDim },
  senderBadgeTxt: { color: C.white, fontSize: 9.5, fontWeight: "800" },
  senderName: { color: C.white, fontSize: 13.5, fontWeight: "700" },
  msgTime: { color: C.grey3, fontSize: 10.5, fontWeight: "700", marginTop: 1, marginBottom: 8 },
  msgBody: { color: C.grey1, fontSize: 14, lineHeight: 20 },
  msgImage: { width: "100%", height: 200, borderRadius: 8, marginTop: 4 },
  zoomHint: {
    position: "absolute", bottom: 10, right: 10,
    backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 6, padding: 5,
  },
  mediaChip: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#1a1a1e", borderRadius: 8, padding: 10, marginTop: 4 },
  mediaChipTxt: { color: C.grey1, fontSize: 12.5 },
  playIconWrap: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: C.orange,
    alignItems: "center", justifyContent: "center",
  },
  imageViewerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" },
  imageViewerImg: { width: "92%", height: "70%" },
  imageViewerClose: { position: "absolute", top: 50, right: 20, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
});