// app/admin-artisan-control.tsx
//
// Artisan Control Centre (admin):
//   1. Online / Offline cards (with a Broadcast shortcut on each)
//   2. Recent chats (last 14 days + unread) with remove, undo and clear all
//   3. Quick filter chips, plan filter, searchable paginated directory
//   4. Select mode (long-press or "Select") + full-screen Broadcast composer
// Tapping an artisan outside select mode opens the existing one-to-one support chat.

import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    BackHandler,
    FlatList,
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
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";
const ADMIN_HOME = "/admin-dashboard";
const PAGE_SIZE = 20;
const RECENT_PREVIEW = 4;
const RECENT_MAX = 50;
const MSG_MAX = 1000;

type Filter = "all" | "online" | "offline" | "available" | "busy" | "new";
type Plan = "all" | "basic" | "standard" | "pro" | "premium";
type StatusKey = "available" | "busy" | "offline";
type Audience = "online" | "available" | "busy" | "offline" | "all" | "selected";

type Overview = {
  total: number;
  online: number;
  offline: number;
  available: number;
  busy: number;
  new_registrations: number;
  new_days: number;
  unread_messages: number;
  app_open_now: number;
};

type ArtisanRow = {
  id: number;
  full_name: string;
  profile_photo?: string | null;
  category?: string | null;
  location?: string | null;
  subscription_plan?: string | null;
  subscription_status?: string | null;
  is_suspended: boolean;
  status: StatusKey;
  app_open_now: boolean;
  last_active?: string | null;
  unread_messages: number;
};

type RecentChat = {
  artisan_id: number;
  full_name: string;
  profile_photo?: string | null;
  status: StatusKey;
  last_message?: string | null;
  last_message_at?: string | null;
  unread_messages: number;
};

type BcPreview = { total: number; push_ready: number; no_push: number };
type BcResult = { sent: number; push_ready: number; no_push: number };

const STATUS: Record<StatusKey, { label: string; color: string }> = {
  available: { label: "Available", color: "#22c55e" },
  busy: { label: "Busy", color: "#f5b014" },
  offline: { label: "Offline", color: "#6b6b6b" },
};

const FILTER_TITLE: Record<Filter, string> = {
  all: "All artisans",
  online: "Online artisans",
  offline: "Offline artisans",
  available: "Available artisans",
  busy: "Busy artisans",
  new: "New registrations",
};

const CHIPS: { key: Filter; label: string; color: string; value: (o: Overview) => number }[] = [
  { key: "all", label: "Total", color: "#60a5fa", value: o => o.total },
  { key: "available", label: "Available", color: "#2dd4bf", value: o => o.available },
  { key: "busy", label: "Busy", color: "#f5b014", value: o => o.busy },
  { key: "new", label: "New", color: "#a78bfa", value: o => o.new_registrations },
];

const PLANS: { key: Plan; label: string }[] = [
  { key: "all", label: "All plans" },
  { key: "basic", label: "Basic" },
  { key: "standard", label: "Standard" },
  { key: "pro", label: "Pro" },
  { key: "premium", label: "Premium" },
];

const AUDIENCES: { key: Exclude<Audience, "selected">; label: string; color: string }[] = [
  { key: "online", label: "Online", color: "#22c55e" },
  { key: "available", label: "Available", color: "#2dd4bf" },
  { key: "busy", label: "Busy", color: "#f5b014" },
  { key: "offline", label: "Offline", color: "#8f8c86" },
  { key: "all", label: "All artisans", color: "#60a5fa" },
];

function lastActive(d?: string | null, now?: boolean) {
  if (now) return "Active now";
  if (!d) return "Never opened the app";
  const t = new Date(d).getTime();
  if (isNaN(t)) return "";
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 2) return "Active just now";
  if (mins < 60) return `Active ${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Active ${hrs} h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `Active ${days} day${days === 1 ? "" : "s"} ago`;
  return "Active " + new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function chatTime(d?: string | null) {
  if (!d) return "";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  const today = new Date();
  if (dt.toDateString() === today.toDateString()) {
    return dt.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  }
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (dt.toDateString() === yest.toDateString()) return "Yesterday";
  return dt.toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

function planLabel(a: ArtisanRow) {
  const p = a.subscription_plan ? a.subscription_plan.charAt(0).toUpperCase() + a.subscription_plan.slice(1) : "Basic";
  return a.subscription_status === "expired" ? `${p} · Expired` : p;
}

function Avatar({ name, photo, size, dot, ring }: {
  name: string; photo?: string | null; size: number; dot?: string; ring: string;
}) {
  const uri = photo ? (photo.startsWith("http") ? photo : ORIGIN + photo) : "";
  const r = size / 2;
  const d = Math.max(10, Math.round(size * 0.28));
  return (
    <View style={{ width: size, height: size }}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size, borderRadius: r, backgroundColor: "#1c1c1c" }} />
      ) : (
        <View style={{ width: size, height: size, borderRadius: r, backgroundColor: "rgba(255,92,0,0.16)", alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: "#FF5C00", fontSize: size * 0.38, fontWeight: "900" }}>
            {(name || "A").trim().charAt(0).toUpperCase()}
          </Text>
        </View>
      )}
      {!!dot && (
        <View style={{ position: "absolute", right: 0, bottom: 0, width: d, height: d, borderRadius: d / 2, backgroundColor: dot, borderWidth: 2, borderColor: ring }} />
      )}
    </View>
  );
}

export default function AdminArtisanControl() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { adminToken } = useAuth();
  const headers = useMemo(() => ({ Authorization: `Bearer ${adminToken}` }), [adminToken]);
  const jsonHeaders = useMemo(() => ({ "Content-Type": "application/json", ...headers }), [headers]);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [items, setItems] = useState<ArtisanRow[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [plan, setPlan] = useState<Plan>("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [recent, setRecent] = useState<RecentChat[]>([]);
  const [recentTotal, setRecentTotal] = useState(0);
  const [recentAll, setRecentAll] = useState(false);
  const [recentLoaded, setRecentLoaded] = useState(false);
  const [undo, setUndo] = useState<{ ids: number[]; text: string } | null>(null);
  const undoTimer = useRef<any>(null);

  // Select mode + broadcast
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
const [allPicked, setAllPicked] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [bcOpen, setBcOpen] = useState(false);
  const [bcAudience, setBcAudience] = useState<Audience>("online");
  const [bcPlan, setBcPlan] = useState<Plan>("all");
  const [bcText, setBcText] = useState("");
  const [bcPreview, setBcPreview] = useState<BcPreview | null>(null);
  const [bcLoading, setBcLoading] = useState(false);
  const [bcError, setBcError] = useState("");
  const [bcSending, setBcSending] = useState(false);
  const [bcResult, setBcResult] = useState<BcResult | null>(null);
  const bcReqId = useRef("");

  const reqId = useRef(0);
  const flatRef = useRef<FlatList<ArtisanRow>>(null);
  const firstFocus = useRef(true);

  // Wait a moment after typing before searching
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  const goBack = useCallback(() => {
    try {
      // @ts-ignore
      if (router.canGoBack && router.canGoBack()) router.back();
      else router.replace(ADMIN_HOME as any);
    } catch {
      router.replace(ADMIN_HOME as any);
    }
  }, [router]);

  const loadOverview = useCallback(async () => {
    if (!adminToken) return;
    try {
      const res = await fetch(`${API}/admin/artisan-control/overview`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) setOverview(data.overview);
    } catch {}
  }, [adminToken, headers]);

  const loadRecent = useCallback(async () => {
    if (!adminToken) return;
    try {
      const res = await fetch(
        `${API}/admin/artisan-control/recent?limit=${recentAll ? RECENT_MAX : RECENT_PREVIEW}`,
        { headers }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setRecent(data.chats || []);
        setRecentTotal(data.total || 0);
      }
    } catch {}
    setRecentLoaded(true);
  }, [adminToken, headers, recentAll]);

  useEffect(() => { loadRecent(); }, [loadRecent]);

  const loadList = useCallback(async (p: number, replace: boolean) => {
    if (!adminToken) return;
    const id = ++reqId.current;
    try {
      const qs =
        `status=${filter}&page=${p}&limit=${PAGE_SIZE}` +
        (plan !== "all" ? `&plan=${plan}` : "") +
        (query ? `&q=${encodeURIComponent(query)}` : "");
      const res = await fetch(`${API}/admin/artisan-control?${qs}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (id !== reqId.current) return; // an older request, ignore it
      if (res.ok && data.success) {
        const rows: ArtisanRow[] = data.artisans || [];
        setItems(prev => {
          if (replace) return rows;
          const seen = new Set(prev.map(x => x.id));
          return [...prev, ...rows.filter(x => !seen.has(x.id))];
        });
        setPage(data.pagination?.page || p);
        setPages(data.pagination?.pages || 1);
        setTotal(data.pagination?.total || 0);
        setError("");
      } else {
        setError(data.message || `Could not load artisans (error ${res.status}).`);
      }
    } catch {
      if (id === reqId.current) setError("Network error. Check your connection.");
    }
    if (id === reqId.current) {
      setLoading(false);
      setLoadingMore(false);
      setRefreshing(false);
    }
  }, [adminToken, headers, filter, plan, query]);

  // Reload the directory when the filter, plan or search changes
  useEffect(() => {
    setLoading(true);
    setAllPicked(false);
    flatRef.current?.scrollToOffset({ offset: 0, animated: false });
    loadList(1, true);
  }, [loadList]);

  const listRef = useRef(loadList);
  useEffect(() => { listRef.current = loadList; }, [loadList]);

  // Live feel: counts and recent chats refresh every 10 s while this screen is open.
  useFocusEffect(
    useCallback(() => {
      loadOverview();
      loadRecent();
      if (!firstFocus.current) listRef.current(1, true);
      firstFocus.current = false;
      const iv = setInterval(() => { loadOverview(); loadRecent(); }, 10000);
      return () => clearInterval(iv);
    }, [loadOverview, loadRecent])
  );

  const loadMore = () => {
    if (loading || loadingMore || refreshing || page >= pages) return;
    setLoadingMore(true);
    loadList(page + 1, false);
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadOverview();
    loadRecent();
    loadList(1, true);
  };

  const clearAll = () => { setFilter("all"); setPlan("all"); setSearch(""); };

  const openChat = (id: number, name: string) => {
    router.push({
      pathname: "/admin-support-inbox",
      params: { artisanId: String(id), name },
    } as any);
  };

  // ── Recent chats: remove from the shortcut list (messages are never deleted) ──
  const showUndo = (ids: number[], text: string) => {
    setUndo({ ids, text });
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
  };

  const removeRecent = async (ids: number[], text: string, all = false) => {
    setRecent(prev => (all ? [] : prev.filter(c => !ids.includes(c.artisan_id))));
    setRecentTotal(prev => (all ? 0 : Math.max(0, prev - ids.length)));
    try {
      const res = await fetch(`${API}/admin/artisan-control/recent/${all ? "hide-all" : "hide"}`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ artisan_ids: ids }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if ((data.ids || []).length) showUndo(data.ids, text);
      } else {
        Alert.alert("Could not remove", data.message || `Please try again (error ${res.status}).`);
      }
    } catch {
      Alert.alert("Could not remove", "Network error. Please try again.");
    }
    loadRecent();
  };

  const undoRemove = async () => {
    if (!undo) return;
    const ids = undo.ids;
    setUndo(null);
    clearTimeout(undoTimer.current);
    try {
      await fetch(`${API}/admin/artisan-control/recent/restore`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ artisan_ids: ids }),
      });
    } catch {}
    loadRecent();
  };

  const confirmClearAll = () => {
    Alert.alert(
      "Clear recent chats?",
      "This only empties this shortcut list. Conversations and messages are kept, and a chat comes back when there is a new message.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Clear all", style: "destructive", onPress: () => removeRecent([], "Recent chats cleared", true) },
      ]
    );
  };

  // ── Select mode ───────────────────────────────────────────────────────────
  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
    setAllPicked(false);
  };

  const toggleSel = (id: number) => {
    setAllPicked(false);
    setSelected(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const selectAllMatching = async () => {
    try {
      const qs =
        `status=${filter}` +
        (plan !== "all" ? `&plan=${plan}` : "") +
        (query ? `&q=${encodeURIComponent(query)}` : "");
      const res = await fetch(`${API}/admin/artisan-control/ids?${qs}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSelected(new Set<number>(data.ids || []));
        setAllPicked(true);
        if (data.capped) Alert.alert("Limit reached", "A broadcast can go to 500 artisans at most, so the first 500 were selected.");
      } else {
        Alert.alert("Could not select", data.message || "Please try again.");
      }
    } catch {
      Alert.alert("Could not select", "Network error. Please try again.");
    }
  };

  // ── Broadcast ─────────────────────────────────────────────────────────────
 // Top checkbox: nothing picked -> select everything in the current list; anything picked -> clear all
  const toggleAll = async () => {
    if (selecting) return;
    if (selected.size > 0) {
      setSelected(new Set());
      setAllPicked(false);
      return;
    }
    setSelecting(true);
    await selectAllMatching();
    setSelecting(false);
  };

  const openBroadcast = (aud: Audience) => {
    bcReqId.current = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    setBcAudience(aud);
    setBcPlan("all");
    setBcText("");
    setBcPreview(null);
    setBcResult(null);
    setBcError("");
    setBcOpen(true);
  };

  const closeBroadcast = () => {
    const wasSent = !!bcResult;
    setBcOpen(false);
    if (wasSent) {
      exitSelect();
      loadRecent();
      loadOverview();
    }
  };

  const bcBody = () =>
    bcAudience === "selected"
      ? { artisan_ids: Array.from(selected) }
      : { filter: { status: bcAudience, plan: bcPlan !== "all" ? bcPlan : undefined } };

  const audienceLabel =
    bcAudience === "selected"
      ? `Selected artisans (${selected.size})`
      : (AUDIENCES.find(a => a.key === bcAudience)?.label || "Artisans") + (bcPlan !== "all" ? ` · ${bcPlan}` : "");

  // Live recipient count while the composer is open
  useEffect(() => {
    if (!bcOpen || bcResult) return;
    let dead = false;
    setBcLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API}/admin/artisan-control/broadcast/preview`, {
          method: "POST",
          headers: jsonHeaders,
          body: JSON.stringify(bcBody()),
        });
        const data = await res.json().catch(() => ({}));
        if (!dead) {
          if (res.ok && data.success) {
            setBcPreview({ total: data.total || 0, push_ready: data.push_ready || 0, no_push: data.no_push || 0 });
            setBcError(data.too_many ? "More than 500 match. Narrow the audience." : "");
          } else {
            setBcPreview(null);
            setBcError(data.message || `Could not count recipients (error ${res.status}).`);
          }
        }
      } catch {
        if (!dead) {
          setBcPreview(null);
          setBcError("Network error. Check your connection.");
        }
      }
      if (!dead) setBcLoading(false);
    }, 250);
    return () => { dead = true; clearTimeout(t); };
  }, [bcOpen, bcAudience, bcPlan, selected, bcResult]);

  const doSendBroadcast = async () => {
    setBcSending(true);
    try {
      const res = await fetch(`${API}/admin/artisan-control/broadcast/send`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({ ...bcBody(), message: bcText.trim(), request_id: bcReqId.current, label: audienceLabel }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const sent = data.sent || 0;
        const pr = data.push_ready || 0;
        setBcResult({ sent, push_ready: pr, no_push: Math.max(0, sent - pr) });
      } else {
        Alert.alert("Not sent", data.message || `Error ${res.status}. Please try again.`);
      }
    } catch {
      Alert.alert("Not sent", "Network error. Check your connection and try again.");
    }
    setBcSending(false);
  };

  const confirmSend = () => {
    const n = bcPreview ? bcPreview.total : 0;
    Alert.alert(
      "Send broadcast?",
      `This message goes to ${n} artisan${n === 1 ? "" : "s"} and cannot be taken back.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send", onPress: doSendBroadcast },
      ]
    );
  };

  // Phone back button: close the composer first, then leave select mode
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (bcOpen) { setBcOpen(false); return true; }
      if (selectMode) { exitSelect(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [bcOpen, selectMode]);

  const unread = overview ? overview.unread_messages : 0;
  const searching = search.trim().length > 0;
  const filtered = filter !== "all" || plan !== "all" || searching;

  const header = (
    <View>
      {/* Online / Offline */}
      <View style={s.topRow}>
        <TouchableOpacity
          activeOpacity={0.8}
          style={[s.bigCard, filter === "online" && { borderColor: "#22c55e" }]}
          onPress={() => setFilter(filter === "online" ? "all" : "online")}
        >
          <View style={s.bigTop}>
            <View style={[s.bigIcon, { backgroundColor: "rgba(34,197,94,0.16)" }]}>
              <Ionicons name="radio-button-on" size={18} color="#22c55e" />
            </View>
            <Text style={s.bigNum}>{overview ? overview.online.toLocaleString("en-NG") : "–"}</Text>
          </View>
          <Text style={s.bigLabel}>Online</Text>
          <Text style={s.bigSub} numberOfLines={1}>
            {overview ? `${overview.available} free · ${overview.busy} busy` : " "}
          </Text>
          <TouchableOpacity
            style={s.cardMega}
            onPress={() => openBroadcast("online")}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="megaphone" size={15} color="#FF5C00" />
          </TouchableOpacity>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          style={[s.bigCard, filter === "offline" && { borderColor: "#8f8c86" }]}
          onPress={() => setFilter(filter === "offline" ? "all" : "offline")}
        >
          <View style={s.bigTop}>
            <View style={[s.bigIcon, { backgroundColor: "rgba(143,140,134,0.16)" }]}>
              <Ionicons name="moon" size={18} color="#8f8c86" />
            </View>
            <Text style={s.bigNum}>{overview ? overview.offline.toLocaleString("en-NG") : "–"}</Text>
          </View>
          <Text style={s.bigLabel}>Offline</Text>
          <Text style={s.bigSub} numberOfLines={1}>Not taking jobs</Text>
          <TouchableOpacity
            style={s.cardMega}
            onPress={() => openBroadcast("offline")}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="megaphone" size={15} color="#FF5C00" />
          </TouchableOpacity>
        </TouchableOpacity>
      </View>

      {/* Recent chats */}
      {!searching && !selectMode && (
        <View style={s.recentCard}>
          <View style={s.recentHead}>
            <Text style={s.recentTitle}>Recent chats</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
              <Text style={s.recentSub}>Last 14 days</Text>
              {recent.length > 0 && (
                <TouchableOpacity onPress={confirmClearAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={s.recentClear}>Clear all</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {!recentLoaded ? (
            <ActivityIndicator color="#FF5C00" style={{ marginVertical: 18 }} />
          ) : recent.length === 0 ? (
            <Text style={s.recentEmpty}>No recent chats yet. Tap an artisan below to start one.</Text>
          ) : (
            recent.map(c => {
              const st = STATUS[c.status] || STATUS.offline;
              const has = c.unread_messages > 0;
              return (
                <TouchableOpacity
                  key={c.artisan_id}
                  style={s.recentRow}
                  activeOpacity={0.75}
                  onPress={() => openChat(c.artisan_id, c.full_name)}
                >
                  <Avatar name={c.full_name} photo={c.profile_photo} size={44} dot={st.color} ring="#141414" />
                  <TouchableOpacity
                    style={s.removeBtn}
                    onPress={() => removeRecent([c.artisan_id], `${c.full_name} removed`)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close" size={14} color="#8f8c86" />
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <View style={s.lineRow}>
                      <Text style={[s.recentName, has && { color: "#fff" }]} numberOfLines={1}>{c.full_name}</Text>
                      <Text style={[s.recentTime, has && { color: "#22c55e", fontWeight: "800" }]}>
                        {chatTime(c.last_message_at)}
                      </Text>
                    </View>
                    <View style={s.lineRow}>
                      <Text style={[s.recentPreview, has && { color: "#e5e5e5", fontWeight: "700" }]} numberOfLines={1}>
                        {c.last_message}
                      </Text>
                      {has && (
                        <View style={s.greenBadge}>
                          <Text style={s.greenBadgeTxt}>{c.unread_messages > 99 ? "99+" : c.unread_messages}</Text>
                        </View>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}

          {recentTotal > RECENT_PREVIEW && (
            <TouchableOpacity onPress={() => setRecentAll(v => !v)} activeOpacity={0.7}>
              <Text style={s.recentMore}>
                {recentAll ? "Show fewer" : `View all recent chats (${recentTotal})`}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Quick filters */}
      <View style={s.chipRow}>
        {CHIPS.map(c => (
          <TouchableOpacity
            key={c.key}
            activeOpacity={0.8}
            style={[s.miniChip, filter === c.key && { borderColor: c.color }]}
            onPress={() => setFilter(filter === c.key ? "all" : c.key)}
          >
            <Text style={[s.miniNum, { color: c.color }]}>
              {overview ? c.value(overview).toLocaleString("en-NG") : "–"}
            </Text>
            <Text style={s.miniLabel} numberOfLines={1}>{c.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Plan filter */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.planScroll} contentContainerStyle={s.planContent}>
        {PLANS.map(p => (
          <TouchableOpacity
            key={p.key}
            style={[s.planChip, plan === p.key && s.planChipOn]}
            onPress={() => setPlan(p.key)}
            activeOpacity={0.8}
          >
            <Text style={[s.planChipTxt, plan === p.key && s.planChipTxtOn]}>{p.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Directory title */}
      <View style={s.resultRow}>
        <Text style={s.resultTxt}>
          {filter === "new" && overview
            ? `New registrations (${overview.new_days} days)`
            : FILTER_TITLE[filter]} · {total.toLocaleString("en-NG")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {filtered && !selectMode && (
            <TouchableOpacity onPress={clearAll} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={s.clearTxt}>Clear</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => (selectMode ? exitSelect() : setSelectMode(true))}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={s.selectTxt}>{selectMode ? "Cancel" : "Select"}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  const renderItem = ({ item }: { item: ArtisanRow }) => {
    const st = STATUS[item.status] || STATUS.offline;
    const meta = [item.category, item.location].filter(Boolean).join(" · ");
    const picked = selected.has(item.id);
    return (
      <TouchableOpacity
        style={[s.row, picked && s.rowPicked]}
        activeOpacity={0.75}
        onPress={() => (selectMode ? toggleSel(item.id) : openChat(item.id, item.full_name))}
        onLongPress={() => {
          if (!selectMode) {
            setSelectMode(true);
            setSelected(new Set([item.id]));
          }
        }}
        delayLongPress={350}
      >
        {selectMode && (
          <Ionicons
            name={picked ? "checkbox" : "square-outline"}
            size={24}
            color={picked ? "#FF5C00" : "#555"}
          />
        )}
        <Avatar name={item.full_name} photo={item.profile_photo} size={50} dot={st.color} ring="#0a0a0a" />
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>{item.full_name}</Text>
          {!!meta && <Text style={s.meta} numberOfLines={1}>{meta}</Text>}
          <View style={s.pillRow}>
            <View style={[s.pill, { backgroundColor: st.color + "26" }]}>
              <Text style={[s.pillTxt, { color: st.color }]}>{st.label}</Text>
            </View>
            <Text style={s.planTxt} numberOfLines={1}>
              {planLabel(item)}{item.is_suspended ? " · Suspended" : ""}
            </Text>
          </View>
          <Text style={s.activeTxt}>{lastActive(item.last_active, item.app_open_now)}</Text>
        </View>
        {!selectMode && (
          <View style={s.chatBtn}>
            <Ionicons name="chatbubble-ellipses" size={20} color="#FF5C00" />
            {item.unread_messages > 0 && (
              <View style={s.badge}>
                <Text style={s.badgeTxt}>{item.unread_messages > 99 ? "99+" : item.unread_messages}</Text>
              </View>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  // ════════════════ BROADCAST COMPOSER (full screen) ════════════════
  if (bcOpen) {
    const n = bcPreview ? bcPreview.total : 0;
    const canSend = !!bcText.trim() && n > 0 && !bcSending && !bcLoading && !bcError;
    return (
      <View style={s.root}>
        <Stack.Screen options={{ headerShown: false }} />
        <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
        <View style={[s.header, { paddingTop: insets.top + 10 }]}>
          <TouchableOpacity onPress={closeBroadcast} style={s.hBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={s.hTitle}>New broadcast</Text>
            <Text style={s.hSub}>Delivered into each artisan's Customer Care chat</Text>
          </View>
        </View>

        {bcResult ? (
          <View style={s.doneWrap}>
            <View style={s.doneIcon}>
              <Ionicons name="checkmark" size={42} color="#fff" />
            </View>
            <Text style={s.doneTitle}>Broadcast sent</Text>
            <Text style={s.doneSub}>
              {bcResult.sent} artisan{bcResult.sent === 1 ? "" : "s"} received it in Customer Care.
            </Text>
            <Text style={s.doneSub}>
              {bcResult.push_ready} sound alert{bcResult.push_ready === 1 ? " is" : "s are"} on the way. Large groups take a few seconds.
            </Text>
            {bcResult.no_push > 0 && (
              <Text style={[s.doneSub, { color: "#f5b014" }]}>
                {bcResult.no_push} have no alerts set up yet. They will see it when they open the app.
              </Text>
            )}
            <TouchableOpacity style={s.doneBtn} onPress={closeBroadcast} activeOpacity={0.85}>
              <Text style={s.doneBtnTxt}>Done</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 14, paddingBottom: 24 }}
            >
              <Text style={s.fieldLabel}>Send to</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.planContent} style={s.planScroll}>
                {selected.size > 0 && (
                  <TouchableOpacity
                    style={[s.audChip, bcAudience === "selected" && { borderColor: "#FF5C00", backgroundColor: "rgba(255,92,0,0.14)" }]}
                    onPress={() => setBcAudience("selected")}
                    activeOpacity={0.8}
                  >
                    <Text style={[s.audChipTxt, bcAudience === "selected" && { color: "#FF5C00" }]}>
                      Selected ({selected.size})
                    </Text>
                  </TouchableOpacity>
                )}
                {AUDIENCES.map(a => (
                  <TouchableOpacity
                    key={a.key}
                    style={[s.audChip, bcAudience === a.key && { borderColor: a.color, backgroundColor: a.color + "22" }]}
                    onPress={() => setBcAudience(a.key)}
                    activeOpacity={0.8}
                  >
                    <Text style={[s.audChipTxt, bcAudience === a.key && { color: a.color }]}>{a.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {bcAudience !== "selected" && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.planContent} style={s.planScroll}>
                  {PLANS.map(p => (
                    <TouchableOpacity
                      key={p.key}
                      style={[s.planChip, bcPlan === p.key && s.planChipOn]}
                      onPress={() => setBcPlan(p.key)}
                      activeOpacity={0.8}
                    >
                      <Text style={[s.planChipTxt, bcPlan === p.key && s.planChipTxtOn]}>{p.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              <View style={s.recipCard}>
                {bcLoading ? (
                  <ActivityIndicator color="#FF5C00" style={{ marginVertical: 8 }} />
                ) : bcError ? (
                  <Text style={[s.recipTxt, { color: "#ef4444" }]}>{bcError}</Text>
                ) : bcPreview && bcPreview.total === 0 ? (
                  <Text style={s.recipTxt}>No artisans match this choice.</Text>
                ) : bcPreview ? (
                  <>
                    <View style={s.recipTop}>
                      <Text style={s.recipNum}>{bcPreview.total}</Text>
                      <Text style={s.recipLbl}>artisan{bcPreview.total === 1 ? "" : "s"} will receive this</Text>
                    </View>
                    <View style={s.recipLine}>
                      <Ionicons name="notifications" size={14} color="#22c55e" />
                      <Text style={s.recipTxt}>{bcPreview.push_ready} will get a sound alert</Text>
                    </View>
                    {bcPreview.no_push > 0 && (
                      <View style={s.recipLine}>
                        <Ionicons name="chatbubble-ellipses-outline" size={14} color="#f5b014" />
                        <Text style={[s.recipTxt, { flex: 1 }]}>
                          {bcPreview.no_push} have no alerts set up yet. They still get it in Customer Care.
                        </Text>
                      </View>
                    )}
                  </>
                ) : null}
              </View>

              <View style={s.msgHead}>
                <Text style={s.fieldLabel}>Message</Text>
                <Text style={s.counter}>{bcText.length}/{MSG_MAX}</Text>
              </View>
              <TextInput
                style={s.bcInput}
                placeholder="Type or paste your message here..."
                placeholderTextColor="#555"
                value={bcText}
                onChangeText={setBcText}
                multiline
                maxLength={MSG_MAX}
                textAlignVertical="top"
                editable={!bcSending}
              />
              <View style={s.tipRow}>
                <TouchableOpacity
                  style={s.tipChip}
                  onPress={() => setBcText(t => t + (t && !t.endsWith(" ") ? " " : "") + "{name}")}
                  activeOpacity={0.8}
                >
                  <Ionicons name="person-outline" size={13} color="#FF5C00" />
                  <Text style={s.tipChipTxt}>Insert {"{name}"}</Text>
                </TouchableOpacity>
                <Text style={s.tipTxt}>Each artisan sees their own first name.</Text>
              </View>
            </ScrollView>

            <View style={[s.sendBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
              <TouchableOpacity
                style={[s.sendBtn, !canSend && { opacity: 0.4 }]}
                onPress={confirmSend}
                disabled={!canSend}
                activeOpacity={0.85}
              >
                {bcSending ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="megaphone" size={18} color="#fff" />
                    <Text style={s.sendBtnTxt}>{n > 0 ? `Send to ${n} artisan${n === 1 ? "" : "s"}` : "Send broadcast"}</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        )}
      </View>
    );
  }

  // ════════════════ MAIN SCREEN ════════════════
  return (
    <View style={s.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />

      {undo && (
        <View style={[s.toast, { bottom: insets.bottom + 20 }]}>
          <Text style={s.toastTxt} numberOfLines={1}>{undo.text}</Text>
          <TouchableOpacity onPress={undoRemove} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={s.toastUndo}>Undo</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={goBack} style={s.hBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={s.hTitle}>Artisan Control Centre</Text>
          <Text style={s.hSub} numberOfLines={1}>
            {unread > 0 ? `${unread} unread message${unread === 1 ? "" : "s"}` : "No unread messages"}
            {overview && overview.app_open_now > 0 ? `  ·  ${overview.app_open_now} using the app now` : ""}
          </Text>
        </View>
        <TouchableOpacity style={s.bcHead} onPress={() => openBroadcast("online")} activeOpacity={0.85}>
          <Ionicons name="megaphone" size={15} color="#FF5C00" />
          <Text style={s.bcHeadTxt}>Broadcast</Text>
        </TouchableOpacity>
        {unread > 0 && (
          <View style={s.hBadge}>
            <Text style={s.hBadgeTxt}>{unread > 99 ? "99+" : unread}</Text>
          </View>
        )}
      </View>

     {selectMode && (
        <View style={s.selTop}>
          <TouchableOpacity style={s.selTopMain} onPress={toggleAll} activeOpacity={0.7}>
            {selecting ? (
              <ActivityIndicator size="small" color="#FF5C00" style={{ width: 26 }} />
            ) : allPicked ? (
              <Ionicons name="checkbox" size={26} color="#FF5C00" />
            ) : selected.size > 0 ? (
              <View style={s.partialBox}><View style={s.partialBar} /></View>
            ) : (
              <Ionicons name="square-outline" size={26} color="#666" />
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.selTopTitle}>
                {selected.size > 0 ? `${selected.size} selected` : `Select all ${total}`}
              </Text>
              <Text style={s.selTopSub} numberOfLines={1}>
                {selected.size > 0
                  ? "Tap the box to deselect all"
                  : FILTER_TITLE[filter] + (plan !== "all" ? ` · ${plan}` : "")}
              </Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity onPress={exitSelect} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={s.selTopCancel}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={s.searchBar}>
        <Ionicons name="search" size={16} color="#888" />
        <TextInput
          style={s.searchInput}
          placeholder="Search name, phone, ID, category, location"
          placeholderTextColor="#555"
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
          autoCorrect={false}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-circle" size={16} color="#888" />
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        ref={flatRef}
        data={items}
        extraData={{ selectMode, selected }}
        keyExtractor={a => String(a.id)}
        renderItem={renderItem}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FF5C00" colors={["#FF5C00"]} />
        }
        contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: selectMode ? 130 : 40 }}
        ListEmptyComponent={
          loading ? (
            <View style={s.center}><ActivityIndicator color="#FF5C00" size="large" /></View>
          ) : error ? (
            <View style={s.center}>
              <Ionicons name="alert-circle-outline" size={34} color="#ef4444" />
              <Text style={s.emptyTxt}>{error}</Text>
              <TouchableOpacity style={s.retryBtn} onPress={onRefresh}>
                <Text style={s.retryTxt}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={s.center}>
              <Ionicons name="people-outline" size={34} color="#555" />
              <Text style={s.emptyTxt}>{filtered ? "No artisans match your search or filters." : "No artisans found."}</Text>
              {filtered && (
                <TouchableOpacity style={s.retryBtn} onPress={clearAll}>
                  <Text style={s.retryTxt}>Clear filters</Text>
                </TouchableOpacity>
              )}
            </View>
          )
        }
        ListFooterComponent={
          loadingMore ? <ActivityIndicator color="#FF5C00" style={{ marginVertical: 16 }} /> : null
        }
      />

      {selectMode && (
        <View style={[s.selBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.selCount}>{selected.size} selected</Text>
            <TouchableOpacity
              onPress={allPicked ? () => { setSelected(new Set()); setAllPicked(false); } : selectAllMatching}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={s.selLink}>{allPicked ? "Deselect all" : `Select all ${total}`}</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={[s.selBtn, selected.size === 0 && { opacity: 0.4 }]}
            disabled={selected.size === 0}
            onPress={() => openBroadcast("selected")}
            activeOpacity={0.85}
          >
            <Ionicons name="megaphone" size={16} color="#fff" />
            <Text style={s.selBtnTxt}>Broadcast</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  selTop: {
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: "#141414", borderBottomWidth: 1, borderBottomColor: "#242424",
    paddingHorizontal: 16, paddingVertical: 12,
  },
  selTopMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  selTopTitle: { color: "#fff", fontSize: 15, fontWeight: "800" },
  selTopSub: { color: "#8f8c86", fontSize: 12, marginTop: 1 },
  selTopCancel: { color: "#60a5fa", fontSize: 13.5, fontWeight: "800" },
  partialBox: {
    width: 22, height: 22, borderRadius: 5, borderWidth: 2, borderColor: "#FF5C00",
    alignItems: "center", justifyContent: "center", marginHorizontal: 2,
  },
  partialBar: { width: 10, height: 2.5, borderRadius: 2, backgroundColor: "#FF5C00" },
  root: { flex: 1, backgroundColor: "#0a0a0a" },
  header: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 12, paddingBottom: 14,
    borderBottomWidth: 1, borderBottomColor: "#1c1c1c", backgroundColor: "#0a0a0a",
  },
  hBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: "#141414" },
  hTitle: { color: "#fff", fontSize: 16, fontWeight: "800" },
  hSub: { color: "#8f8c86", fontSize: 12, marginTop: 1 },
  hBadge: { minWidth: 24, height: 24, borderRadius: 12, backgroundColor: "#22c55e", alignItems: "center", justifyContent: "center", paddingHorizontal: 7, marginLeft: 8 },
  hBadgeTxt: { color: "#fff", fontSize: 12, fontWeight: "900" },
  bcHead: {
    flexDirection: "row", alignItems: "center", gap: 6, marginLeft: 8,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18,
    backgroundColor: "rgba(255,92,0,0.14)", borderWidth: 1, borderColor: "rgba(255,92,0,0.4)",
  },
  bcHeadTxt: { color: "#FF5C00", fontSize: 12.5, fontWeight: "800" },

  searchBar: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: "#141414", borderRadius: 14, borderWidth: 1, borderColor: "#242424",
    marginHorizontal: 14, marginTop: 14, paddingHorizontal: 14, height: 44,
  },
  searchInput: { flex: 1, color: "#fff", fontSize: 13.5 },

  topRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  bigCard: {
    flex: 1, backgroundColor: "#141414", borderRadius: 16,
    borderWidth: 1, borderColor: "#242424", padding: 14,
  },
  bigTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bigIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  bigNum: { color: "#fff", fontSize: 28, fontWeight: "900" },
  bigLabel: { color: "#cfccc6", fontSize: 13.5, fontWeight: "800", marginTop: 10 },
  bigSub: { color: "#666", fontSize: 11.5, marginTop: 2, paddingRight: 34 },
  cardMega: {
    position: "absolute", right: 10, bottom: 10, width: 32, height: 32, borderRadius: 16,
    backgroundColor: "rgba(255,92,0,0.14)", alignItems: "center", justifyContent: "center",
  },

  recentCard: {
    backgroundColor: "#141414", borderRadius: 16, borderWidth: 1, borderColor: "#242424",
    paddingHorizontal: 14, paddingTop: 12, marginBottom: 10,
  },
  recentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  recentTitle: { color: "#fff", fontSize: 15, fontWeight: "800" },
  recentSub: { color: "#666", fontSize: 11.5 },
  recentClear: { color: "#ef4444", fontSize: 12, fontWeight: "800" },
  recentEmpty: { color: "#666", fontSize: 12.5, paddingVertical: 16, textAlign: "center", lineHeight: 18 },
  recentRow: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingVertical: 11, borderTopWidth: 1, borderTopColor: "#1c1c1c",
  },
  removeBtn: {
    position: "absolute", top: 4, right: 0, width: 24, height: 24, borderRadius: 12,
    backgroundColor: "#1c1c1c", alignItems: "center", justifyContent: "center", zIndex: 2,
  },
  lineRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  recentName: { color: "#cfccc6", fontSize: 14.5, fontWeight: "800", flex: 1 },
  recentTime: { color: "#666", fontSize: 11, marginRight: 30 },
  recentPreview: { color: "#8f8c86", fontSize: 12.5, marginTop: 3, flex: 1 },
  greenBadge: {
    minWidth: 21, height: 21, borderRadius: 11, backgroundColor: "#22c55e",
    alignItems: "center", justifyContent: "center", paddingHorizontal: 6, marginTop: 3,
  },
  greenBadgeTxt: { color: "#fff", fontSize: 11, fontWeight: "900" },
  recentMore: {
    color: "#FF5C00", fontSize: 13, fontWeight: "800", textAlign: "center",
    paddingVertical: 13, borderTopWidth: 1, borderTopColor: "#1c1c1c",
  },

  chipRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  miniChip: {
    flex: 1, backgroundColor: "#141414", borderRadius: 14, borderWidth: 1, borderColor: "#242424",
    paddingVertical: 10, alignItems: "center",
  },
  miniNum: { fontSize: 18, fontWeight: "900" },
  miniLabel: { color: "#8f8c86", fontSize: 11, fontWeight: "700", marginTop: 2 },

  planScroll: { flexGrow: 0, marginBottom: 12 },
  planContent: { gap: 8, paddingRight: 8 },
  planChip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18,
    backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424",
  },
  planChipOn: { backgroundColor: "rgba(255,92,0,0.14)", borderColor: "rgba(255,92,0,0.4)" },
  planChipTxt: { color: "#8f8c86", fontSize: 12.5, fontWeight: "700" },
  planChipTxtOn: { color: "#FF5C00" },

  resultRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  resultTxt: { color: "#a8a5a0", fontSize: 12.5, fontWeight: "700", flex: 1 },
  clearTxt: { color: "#FF5C00", fontSize: 12.5, fontWeight: "800" },
  selectTxt: { color: "#60a5fa", fontSize: 12.5, fontWeight: "800" },

  row: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#161616",
  },
  rowPicked: { backgroundColor: "rgba(255,92,0,0.07)" },
  name: { color: "#fff", fontSize: 15, fontWeight: "800" },
  meta: { color: "#8f8c86", fontSize: 12.5, marginTop: 2 },
  pillRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  pillTxt: { fontSize: 10.5, fontWeight: "800" },
  planTxt: { color: "#a8a5a0", fontSize: 11.5, fontWeight: "600", flexShrink: 1 },
  activeTxt: { color: "#666", fontSize: 11.5, marginTop: 4 },
  chatBtn: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(255,92,0,0.12)",
    alignItems: "center", justifyContent: "center",
  },
  badge: {
    position: "absolute", top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9,
    backgroundColor: "#22c55e", alignItems: "center", justifyContent: "center", paddingHorizontal: 5,
  },
  badgeTxt: { color: "#fff", fontSize: 10.5, fontWeight: "900" },

  center: { alignItems: "center", justifyContent: "center", padding: 30, gap: 10, marginTop: 30 },
  emptyTxt: { color: "#666", fontSize: 13, textAlign: "center", lineHeight: 19 },
  retryBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 18, backgroundColor: "rgba(255,92,0,0.14)" },
  retryTxt: { color: "#FF5C00", fontSize: 13, fontWeight: "800" },

  // select bar
  selBar: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: "#141414", borderTopWidth: 1, borderTopColor: "#242424",
    paddingHorizontal: 16, paddingTop: 12,
  },
  selCount: { color: "#fff", fontSize: 15, fontWeight: "800" },
  selLink: { color: "#60a5fa", fontSize: 12.5, fontWeight: "800", marginTop: 3 },
  selBtn: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: "#FF5C00", borderRadius: 22, paddingHorizontal: 20, paddingVertical: 12,
  },
  selBtnTxt: { color: "#fff", fontSize: 14.5, fontWeight: "800" },

  // broadcast composer
  fieldLabel: { color: "#cfccc6", fontSize: 13, fontWeight: "800", marginBottom: 8 },
  audChip: {
    paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20,
    backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424",
  },
  audChipTxt: { color: "#8f8c86", fontSize: 13, fontWeight: "800" },
  recipCard: {
    backgroundColor: "#141414", borderRadius: 16, borderWidth: 1, borderColor: "#242424",
    padding: 14, marginBottom: 16, minHeight: 64, justifyContent: "center",
  },
  recipTop: { flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 8 },
  recipNum: { color: "#fff", fontSize: 30, fontWeight: "900" },
  recipLbl: { color: "#a8a5a0", fontSize: 13.5, fontWeight: "700", flex: 1 },
  recipLine: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  recipTxt: { color: "#a8a5a0", fontSize: 12.5, lineHeight: 18 },
  msgHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  counter: { color: "#666", fontSize: 11.5, marginBottom: 8 },
  bcInput: {
    backgroundColor: "#141414", borderRadius: 16, borderWidth: 1, borderColor: "#242424",
    color: "#fff", fontSize: 14.5, lineHeight: 21, minHeight: 170, padding: 14,
  },
  tipRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
  tipChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16,
    backgroundColor: "rgba(255,92,0,0.12)", borderWidth: 1, borderColor: "rgba(255,92,0,0.35)",
  },
  tipChipTxt: { color: "#FF5C00", fontSize: 12.5, fontWeight: "800" },
  tipTxt: { color: "#666", fontSize: 11.5, flex: 1 },
  sendBar: { paddingHorizontal: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#1c1c1c", backgroundColor: "#0a0a0a" },
  sendBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
    backgroundColor: "#FF5C00", borderRadius: 26, height: 52,
  },
  sendBtnTxt: { color: "#fff", fontSize: 15.5, fontWeight: "800" },
  doneWrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 30, gap: 10 },
  doneIcon: { width: 84, height: 84, borderRadius: 42, backgroundColor: "#22c55e", alignItems: "center", justifyContent: "center", marginBottom: 8 },
  doneTitle: { color: "#fff", fontSize: 22, fontWeight: "900" },
  doneSub: { color: "#a8a5a0", fontSize: 13.5, textAlign: "center", lineHeight: 20 },
  doneBtn: { marginTop: 22, backgroundColor: "#FF5C00", borderRadius: 26, paddingHorizontal: 48, paddingVertical: 14 },
  doneBtnTxt: { color: "#fff", fontSize: 15.5, fontWeight: "800" },

  // undo toast
  toast: {
    position: "absolute", left: 16, right: 16, zIndex: 50, elevation: 12,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12,
    backgroundColor: "#1c1c1e", borderWidth: 1, borderColor: "#2c2c2e", borderRadius: 14,
    paddingHorizontal: 16, paddingVertical: 13,
  },
  toastTxt: { color: "#f2f2f2", fontSize: 13.5, fontWeight: "600", flex: 1 },
  toastUndo: { color: "#FF5C00", fontSize: 13.5, fontWeight: "900" },
});