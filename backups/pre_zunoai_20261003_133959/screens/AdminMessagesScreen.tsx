import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
    ActivityIndicator,
    Image,
    RefreshControl,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";

const C = {
  bg: "#0a0a0a",
  card: "#131316",
  border: "#232327",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.14)",
  red: "#ef4444",
  white: "#ffffff",
  grey1: "#c4c4cc",
  grey2: "#84848c",
  grey3: "#4a4a52",
};

type ConversationRow = {
  conversation_id: number;
  conversation_public_id: string;
  job_id: number | null;
  conversation_status: string;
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
  last_message_preview: string | null;
  message_count: number;
  admin_unread_count: number;
};

type FilterKey = "all" | "active" | "unread" | "completed";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active Jobs" },
  { key: "unread", label: "Unread" },
  { key: "completed", label: "Completed" },
];

const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `https://zuno.ng${p}`;

function formatTimestamp(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();

  const time = d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  if (isToday) return `TODAY • ${time}`;
  if (isYesterday) return `YESTERDAY • ${time}`;
  const date = d.toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" });
  return `${date.toUpperCase()} • ${time}`;
}

export default function AdminMessagesScreen() {
  const router = useRouter();
  const { adminToken } = useAuth();

  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  const fetchConversations = useCallback(async (opts?: { silent?: boolean }) => {
    if (!adminToken) return;
    if (!opts?.silent) setLoadError(false);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (filter !== "all") params.set("filter", filter);

      const res = await fetch(`${API}/admin/messages/conversations?${params.toString()}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) {
        setConversations(data.conversations || []);
      } else {
        setLoadError(true);
      }
    } catch (e) {
      console.error("[AdminMessages] fetch error:", e);
      setLoadError(true);
    }
    setLoading(false);
  }, [adminToken, search, filter]);

  useEffect(() => {
    setLoading(true);
    fetchConversations();
  }, [adminToken, filter]);

  useEffect(() => {
    const t = setTimeout(() => fetchConversations({ silent: true }), 400);
    return () => clearTimeout(t);
  }, [search]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchConversations();
    setRefreshing(false);
  };

  const openConversation = (c: ConversationRow) => {
    router.push({
      pathname: "/admin-chat-detail",
      params: { public_id: c.conversation_public_id },
    });
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.header}>
        <Text style={s.headerTitle}>Messages</Text>
      </View>

      <View style={s.searchBar}>
        <Ionicons name="search" size={16} color={C.grey2} />
        <TextInput
          style={s.searchInput}
          placeholder="Search customers, artisans, jobs..."
          placeholderTextColor={C.grey3}
          value={search}
          onChangeText={setSearch}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch("")}>
            <Ionicons name="close-circle" size={16} color={C.grey2} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabsRow} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
        {FILTERS.map(f => {
          const active = filter === f.key;
          return (
            <TouchableOpacity key={f.key} style={[s.tab, active && s.tabActive]} onPress={() => setFilter(f.key)} activeOpacity={0.8}>
              <Text style={[s.tabTxt, active && s.tabTxtActive]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.orange} size="large" /></View>
      ) : loadError ? (
        <View style={s.center}>
          <Ionicons name="alert-circle-outline" size={36} color={C.red} />
          <Text style={s.errorTxt}>Unable to load conversations.</Text>
          <TouchableOpacity style={s.retryBtn} onPress={() => { setLoading(true); fetchConversations(); }}>
            <Text style={s.retryBtnTxt}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.orange} />}
        >
          {conversations.length === 0 ? (
            <View style={s.emptyBox}>
              <Ionicons name="chatbubbles-outline" size={36} color={C.grey3} />
              <Text style={s.emptyTxt}>
                {search.trim() ? "No conversations match your search." : "No conversations yet."}
              </Text>
            </View>
          ) : (
            conversations.map(c => {
              const artisanPhoto = photoUrl(c.artisan_photo);
              return (
                <TouchableOpacity
                  key={c.conversation_id}
                  style={s.card}
                  activeOpacity={0.75}
                  onPress={() => openConversation(c)}
                >
                  {artisanPhoto ? (
                    <Image source={{ uri: artisanPhoto }} style={s.avatar} />
                  ) : (
                    <View style={[s.avatar, s.avatarFallback]}>
                      <Text style={s.avatarInitial}>{(c.artisan_name || "?")[0]}</Text>
                    </View>
                  )}

                  <View style={{ flex: 1 }}>
                    <Text style={s.artisanName} numberOfLines={1}>{c.artisan_name || "Unknown Artisan"}</Text>
                    <View style={s.roleRow}>
                      <View style={s.roleBadge}><Text style={s.roleBadgeTxt}>ARTISAN</Text></View>
                      <Text style={s.roleMeta}>{c.artisan_category || ""}</Text>
                    </View>

                    <Text style={s.customerLine} numberOfLines={1}>
                      Customer: {c.customer_name || "Unknown Customer"}
                    </Text>
                    {(c.job_category || c.job_location) && (
                      <Text style={s.jobLine} numberOfLines={1}>
                        {c.job_category || "Job"} {c.job_location ? `• ${c.job_location}` : ""}
                      </Text>
                    )}
                    <Text style={s.preview} numberOfLines={1}>{c.last_message_preview || "No messages"}</Text>
                  </View>

                  <View style={s.rightCol}>
                    <Text style={s.timestamp}>{formatTimestamp(c.last_message_at)}</Text>
                    <View style={s.rightBottomRow}>
                      {c.admin_unread_count > 0 && (
                        <View style={s.unreadBadge}>
                          <Text style={s.unreadBadgeTxt}>{c.admin_unread_count > 99 ? "99+" : c.admin_unread_count}</Text>
                        </View>
                      )}
                      <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { paddingTop: 56, paddingHorizontal: 16, paddingBottom: 12 },
  headerTitle: { color: C.white, fontSize: 26, fontWeight: "900" },
  searchBar: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border,
    paddingHorizontal: 14, height: 44, marginHorizontal: 16, marginBottom: 12,
  },
  searchInput: { flex: 1, color: C.white, fontSize: 14 },
  tabsRow: { marginBottom: 14, flexGrow: 0 },
  tab: {
    paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.border,
  },
  tabActive: { backgroundColor: C.orange, borderColor: C.orange },
  tabTxt: { color: C.grey2, fontSize: 13, fontWeight: "700" },
  tabTxtActive: { color: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 30 },
  errorTxt: { color: C.grey1, fontSize: 14, textAlign: "center" },
  retryBtn: { marginTop: 6, backgroundColor: C.orange, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  retryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },
  emptyBox: { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 10 },
  emptyTxt: { color: C.grey2, fontSize: 13 },
  card: {
    flexDirection: "row", alignItems: "flex-start", gap: 12,
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border,
    marginHorizontal: 16, marginBottom: 10, padding: 14,
  },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  avatarFallback: { backgroundColor: "#2a2a2e", alignItems: "center", justifyContent: "center" },
  avatarInitial: { color: "#fff", fontWeight: "800", fontSize: 18 },
  artisanName: { color: C.white, fontSize: 15, fontWeight: "800" },
  roleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2, marginBottom: 4 },
  roleBadge: { backgroundColor: C.orangeDim, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  roleBadgeTxt: { color: C.orange, fontSize: 9.5, fontWeight: "800" },
  roleMeta: { color: C.grey2, fontSize: 11.5 },
  customerLine: { color: C.grey1, fontSize: 12.5, marginBottom: 2 },
  jobLine: { color: C.grey2, fontSize: 11.5, marginBottom: 3 },
  preview: { color: C.grey2, fontSize: 12.5 },
  rightCol: { alignItems: "flex-end", gap: 8 },
  timestamp: { color: C.grey1, fontSize: 11, fontWeight: "700" },
  rightBottomRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  unreadBadge: { backgroundColor: C.red, borderRadius: 10, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  unreadBadgeTxt: { color: "#fff", fontSize: 11, fontWeight: "800" },
});