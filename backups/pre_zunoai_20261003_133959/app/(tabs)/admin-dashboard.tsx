import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { useAuth } from "../../services/context";
import { setupAdminNotificationListeners, setupAdminPushNotifications } from "../../services/notificationService";
import { socketService } from "../../services/socketService";

const API = "https://zuno.ng/api";

// ── Theme palettes ────────────────────────────────────────────────────────
const DARK = {
  mode: "dark" as const,
  bg:       "#0a0a0c",
  surface:  "#131316",
  surface2: "#1a1a1e",
  border:   "#232327",
  purple:   "#a78bfa",
  purpleDim:"rgba(167,139,250,0.12)",
  green:    "#22c55e",
  greenDim: "rgba(34,197,94,0.12)",
  amber:    "#f59e0b",
  amberDim: "rgba(245,158,11,0.12)",
  red:      "#ef4444",
  redDim:   "rgba(239,68,68,0.12)",
  blue:     "#60a5fa",
  blueDim:  "rgba(96,165,250,0.12)",
  white:    "#ffffff",
  grey1:    "#c4c4cc",
  grey2:    "#84848c",
  grey3:    "#4a4a52",
  statusBarStyle: "light-content" as const,
};

const LIGHT = {
  mode: "light" as const,
  bg:       "#f5f5f7",
  surface:  "#ffffff",
  surface2: "#eeeef1",
  border:   "#e2e2e6",
  purple:   "#7c3aed",
  purpleDim:"rgba(124,58,237,0.08)",
  green:    "#16a34a",
  greenDim: "rgba(22,163,74,0.08)",
  amber:    "#d97706",
  amberDim: "rgba(217,119,6,0.08)",
  red:      "#dc2626",
  redDim:   "rgba(220,38,38,0.08)",
  blue:     "#2563eb",
  blueDim:  "rgba(37,99,235,0.08)",
  white:    "#0a0a0c",
  grey1:    "#3f3f46",
  grey2:    "#6b6b74",
  grey3:    "#9b9ba3",
  statusBarStyle: "dark-content" as const,
};

type Theme = typeof DARK;

type Stats = {
  artisans?: number;
  jobs?: number;
  open_jobs?: number;
  users?: number;
  subscriptions?: number;
  pending_artisans?: number;
  featured_artisans?: number;
};

type MonitorJob = {
  id: number;
  category: string;
  location: string;
  lga: string;
  budget: string;
  status: string;
  client_name: string;
  notified_count: number;
  accepted_count: number;
  created_at: string;
};

const STATUS_FILTERS = [
  { key: "all",       label: "All" },
  { key: "open",      label: "Waiting" },
  { key: "assigned",  label: "Accepted" },
  { key: "expired",   label: "No Response" },
  { key: "completed", label: "Completed" },
];

function statusColor(status: string, C: Theme) {
  switch (status) {
    case "open":        return C.amber;
    case "assigned":    return C.green;
    case "completed":   return C.blue;
    case "expired":     return C.red;
    case "cancelled":   return C.grey2;
    case "in_progress": return C.purple;
    default:            return C.grey2;
  }
}

function statusDim(status: string, C: Theme) {
  switch (status) {
    case "open":        return C.amberDim;
    case "assigned":    return C.greenDim;
    case "completed":   return C.blueDim;
    case "expired":     return C.redDim;
    case "in_progress": return C.purpleDim;
    default:            return C.mode === "dark" ? "rgba(132,132,140,0.12)" : "rgba(107,107,116,0.08)";
  }
}

function statusLabel(status: string) {
  switch (status) {
    case "open":        return "Waiting";
    case "assigned":    return "Accepted";
    case "completed":   return "Completed";
    case "expired":     return "No Response";
    case "cancelled":   return "Cancelled";
    case "in_progress": return "In Progress";
    default:            return status;
  }
}

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}d ago`;
  if (h > 0) return `${h}h ago`;
  if (m > 0) return `${m}m ago`;
  return "Just now";
}

export default function AdminDashboardScreen() {
  const router = useRouter();
  const { adminToken, adminData, logoutAdmin } = useAuth();

  const [isDark,       setIsDark]      = useState(true);
  const C = isDark ? DARK : LIGHT;
  const s = useMemo(() => makeStyles(C), [C]);

  const [stats,        setStats]       = useState<Stats>({});
  const [jobs,         setJobs]        = useState<MonitorJob[]>([]);
  const [unreadCount,  setUnreadCount] = useState(0);
  const [loading,      setLoading]     = useState(true);
  const [refreshing,   setRefreshing]  = useState(false);
  const [lastUpdated,  setLastUpdated] = useState<Date | null>(null);
  const [search,       setSearch]      = useState("");
  const [statusFilter, setStatusFilter]= useState("all");

  const fetchStats = async () => {
    try {
      const res  = await fetch(`${API}/admin/stats`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) setStats(data.stats || {});
    } catch {}
  };

  const fetchJobs = async () => {
    try {
      const res  = await fetch(`${API}/admin/jobs-monitor`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) setJobs(data.jobs || []);
    } catch {}
  };

  const fetchUnread = async () => {
    try {
      const res  = await fetch(`${API}/admin/alerts`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) setUnreadCount(data.unread_count || 0);
    } catch {}
  };

  const loadAll = async () => {
    await Promise.all([fetchStats(), fetchJobs(), fetchUnread()]);
    setLastUpdated(new Date());
  };

  useEffect(() => {
    if (!adminToken) return;
    loadAll().finally(() => setLoading(false));

    const unsub = socketService.onAdminAlert(() => {
      fetchStats();
      fetchJobs();
      fetchUnread();
      setLastUpdated(new Date());
    });

    return () => unsub();
  }, [adminToken]);

  // ── Register this device for push notifications, and handle taps ─────────
  useEffect(() => {
    if (!adminToken) return;
    setupAdminPushNotifications(adminToken).catch(() => {});

    const removeSub = setupAdminNotificationListeners((jobId) => {
      router.push({ pathname: "/admin-job-details", params: { id: jobId } });
    });

    return () => removeSub();
  }, [adminToken]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  }, [adminToken]);

  const confirmLogout = () => {
    if (Platform.OS === "web") {
      if (window.confirm("Log out of Admin Dashboard?")) logoutAdmin();
      return;
    }
    Alert.alert("Logout", "Log out of Admin Dashboard?", [
      { text: "Cancel", style: "cancel" },
      { text: "Logout", style: "destructive", onPress: logoutAdmin },
    ]);
  };

  const totalJobs      = stats.jobs ?? 0;
  const newJobs        = stats.open_jobs ?? 0;
  const acceptedJobs   = jobs.filter(j => j.status === "assigned" || j.status === "in_progress").length;
  const waitingJobs    = jobs.filter(j => j.status === "open").length;
  const noResponseJobs = jobs.filter(j => j.status === "expired").length;
  const completedJobs  = jobs.filter(j => j.status === "completed").length;

  const filteredJobs = useMemo(() => {
    let list = jobs;
    if (statusFilter !== "all") list = list.filter(j => j.status === statusFilter);
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(j =>
        String(j.id).includes(q) ||
        (j.category || "").toLowerCase().includes(q) ||
        (j.client_name || "").toLowerCase().includes(q) ||
        (j.lga || "").toLowerCase().includes(q) ||
        (j.location || "").toLowerCase().includes(q)
      );
    }
    return list;
  }, [jobs, search, statusFilter]);

  const lastUpdatedLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })
    : "";

  if (loading) {
    return (
      <View style={[s.root, { alignItems: "center", justifyContent: "center" }]}>
        <StatusBar barStyle={C.statusBarStyle} backgroundColor={C.bg} />
        <ActivityIndicator color={C.purple} size="large" />
        <Text style={{ color: C.grey2, marginTop: 12 }}>Loading dashboard...</Text>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle={C.statusBarStyle} backgroundColor={C.bg} />

      {/* ── Header ─────────────────────────────────────────────────── */}
      <View style={s.header}>
        <View style={s.headerTopRow}>
          <View style={s.brandRow}>
            <View style={s.brandDot} />
            <Text style={s.brandTag}>ZUNO ADMIN</Text>
          </View>
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-settings")}
            activeOpacity={0.7}
          >
            <Ionicons name="settings-outline" size={18} color={C.white} />
          </TouchableOpacity>
        </View>

        <Text style={s.headerTitle}>Dashboard</Text>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.headerActionsScroll}
          contentContainerStyle={s.headerActions}
        >
          {/* Withdrawals */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-withdrawals")}
            activeOpacity={0.7}
          >
            <Ionicons name="wallet-outline" size={19} color={C.green} />
          </TouchableOpacity>

          {/* Artisan Payments / Spending History — its own dedicated page */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-spending")}
            activeOpacity={0.7}
          >
            <Ionicons name="cash-outline" size={19} color={C.green} />
          </TouchableOpacity>

          {/* Spotlight list */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-spotlight")}
            activeOpacity={0.7}
          >
            <Ionicons name="megaphone-outline" size={19} color={C.purple} />
          </TouchableOpacity>

                  {/* Create spotlight */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-spotlight-create")}
            activeOpacity={0.7}
          >
            <Ionicons name="add-circle-outline" size={19} color={C.green} />
          </TouchableOpacity>

          {/* Admin Chat */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/(tabs)/admin-chat")}
            activeOpacity={0.7}
          >
            <Ionicons name="chatbubbles-outline" size={19} color={C.blue} />
          </TouchableOpacity>

          {/* Artisan Chat */}
          <TouchableOpacity
            style={s.iconBtn}
          onPress={() => router.push("/(tabs)/admin-chat")}
            activeOpacity={0.7}
          >
            <Ionicons name="people-outline" size={19} color={C.purple} />
          </TouchableOpacity>

          {/* Customer Chat */}
          <TouchableOpacity
            style={s.iconBtn}
          onPress={() => router.push("/(tabs)/admin-chat")}
            activeOpacity={0.7}
          >
            <Ionicons name="person-outline" size={19} color={C.green} />
          </TouchableOpacity>

          {/* Support Tickets (PIN resets + contact form) */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-support-tickets")}
            activeOpacity={0.7}
          >
            <Ionicons name="ticket-outline" size={19} color={C.amber} />
          </TouchableOpacity>

          {/* Help Center */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-help-center")}
            activeOpacity={0.7}
          >
            <Ionicons name="help-circle-outline" size={19} color={C.amber} />
          </TouchableOpacity>

          {/* Dark/Light toggle */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => setIsDark(v => !v)}
            activeOpacity={0.7}
          >
            <Ionicons name={isDark ? "moon" : "sunny"} size={19} color={isDark ? C.purple : C.amber} />
          </TouchableOpacity>

          {/* Alerts */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={() => router.push("/admin-alerts")}
            activeOpacity={0.7}
          >
            <Ionicons name="notifications-outline" size={20} color={C.white} />
            {unreadCount > 0 && (
              <View style={s.alertBadge}>
                <Text style={s.alertBadgeTxt}>{unreadCount > 99 ? "99+" : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>

          {/* Logout */}
          <TouchableOpacity
            style={s.iconBtn}
            onPress={confirmLogout}
            activeOpacity={0.7}
          >
            <Ionicons name="log-out-outline" size={20} color={C.grey2} />
          </TouchableOpacity>
        </ScrollView>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.purple} />}
      >
        {/* ── Welcome + live status row ──────────────────────────────── */}
        <View style={s.welcomeRow}>
          <Text style={s.welcomeTxt}>
            Welcome back, <Text style={{ color: C.white, fontWeight: "800" }}>{adminData?.username || "Admin"}</Text>
          </Text>
          <View style={s.liveDotRow}>
            <View style={s.liveDot} />
            <Text style={s.liveTxt}>Live{lastUpdatedLabel ? ` · ${lastUpdatedLabel}` : ""}</Text>
          </View>
        </View>

        {/* ── Stat cards ─────────────────────────────────────────────── */}
        <View style={s.statsGrid}>
          {[
            { label: "TOTAL JOBS",   num: totalJobs,      sub: "All time",         color: C.blue,   bg: C.blueDim,   icon: "briefcase-outline" as const },
            { label: "NEW JOBS",     num: newJobs,         sub: "Open now",         color: C.amber,  bg: C.amberDim,  icon: "flash-outline" as const },
            { label: "ACCEPTED",     num: acceptedJobs,    sub: "In progress",      color: C.green,  bg: C.greenDim,  icon: "checkmark-circle-outline" as const },
            { label: "WAITING",      num: waitingJobs,     sub: "Need attention",   color: C.purple, bg: C.purpleDim, icon: "time-outline" as const },
            { label: "NO RESPONSE",  num: noResponseJobs,  sub: "Over time limit",  color: C.red,    bg: C.redDim,    icon: "alert-circle-outline" as const },
            { label: "COMPLETED",    num: completedJobs,   sub: "This session",     color: C.blue,   bg: C.blueDim,   icon: "checkmark-done-outline" as const },
          ].map((card, i) => (
            <View key={i} style={s.statCard}>
              <View style={s.statTopRow}>
                <View style={[s.statIconBox, { backgroundColor: card.bg }]}>
                  <Ionicons name={card.icon} size={15} color={card.color} />
                </View>
                <Text style={[s.statLabel, { color: card.color }]}>{card.label}</Text>
              </View>
              <Text style={s.statNum}>{card.num}</Text>
              <Text style={s.statSub}>{card.sub}</Text>
            </View>
          ))}
        </View>

        {/* ── Live Job Monitor ──────────────────────────────────────── */}
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Text style={s.sectionTitle}>Live Job Monitor</Text>
            <Text style={s.sectionCount}>{filteredJobs.length} of {jobs.length}</Text>
          </View>

          {/* Search bar */}
          <View style={s.searchBar}>
            <Ionicons name="search" size={16} color={C.grey2} />
            <TextInput
              style={s.searchInput}
              placeholder="Search job ID, category, customer, area..."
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

          {/* Status filter chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll}>
            {STATUS_FILTERS.map(f => (
              <TouchableOpacity
                key={f.key}
                style={[s.filterChip, statusFilter === f.key && s.filterChipActive]}
                onPress={() => setStatusFilter(f.key)}
                activeOpacity={0.7}
              >
                <Text style={[s.filterChipTxt, statusFilter === f.key && s.filterChipTxtActive]}>{f.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {filteredJobs.length === 0 ? (
            <View style={s.emptyBox}>
              <Ionicons name="briefcase-outline" size={30} color={C.grey3} />
              <Text style={s.emptyTxt}>
                {jobs.length === 0 ? "No jobs yet" : "No jobs match your search"}
              </Text>
            </View>
          ) : (
            filteredJobs.map((job) => (
              <TouchableOpacity
                key={job.id}
                style={s.jobRow}
                activeOpacity={0.75}
                onPress={() => router.push({ pathname: "/admin-job-details", params: { id: String(job.id) } })}
              >
                <View style={[s.jobAccent, { backgroundColor: statusColor(job.status, C) }]} />
                <View style={{ flex: 1 }}>
                  <View style={s.jobTopRow}>
                    <Text style={s.jobId}>#{job.id}</Text>
                    <View style={[s.statusPill, { backgroundColor: statusDim(job.status, C) }]}>
                      <Text style={[s.statusPillTxt, { color: statusColor(job.status, C) }]}>{statusLabel(job.status)}</Text>
                    </View>
                  </View>
                  <Text style={s.jobCategory} numberOfLines={1}>{job.category}</Text>
                  <Text style={s.jobMeta} numberOfLines={1}>
                    📍 {job.lga || job.location}  ·  {job.client_name || "Customer"}
                  </Text>
                  <View style={s.jobBottomRow}>
                    <View style={s.jobBudgetPill}>
                      <Text style={s.jobBudgetTxt}>₦{Number(job.budget || 0).toLocaleString()}</Text>
                    </View>
                    <Text style={s.jobCounts}>
                      {job.notified_count} notified · {job.accepted_count} accepted
                    </Text>
                  </View>
                  <Text style={s.jobTime}>{timeAgo(job.created_at)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.grey3} />
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function makeStyles(C: Theme) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg },

    header: {
      paddingTop: 56, paddingHorizontal: 20, paddingBottom: 14,
    },
    headerTopRow: {
      flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    },
    brandRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    brandDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.purple },
    brandTag: { color: C.purple, fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
    headerTitle: {
      color: C.white, fontSize: 28, fontWeight: "900", letterSpacing: -0.5,
      marginTop: 4, marginBottom: 12,
    },
    headerActionsScroll: { flexGrow: 0 },
    headerActions: { flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 4 },
    iconBtn: {
      width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface,
      alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border,
    },
    alertBadge: {
      position: "absolute", top: -3, right: -3, minWidth: 17, height: 17, borderRadius: 9,
      backgroundColor: C.red, alignItems: "center", justifyContent: "center", paddingHorizontal: 4,
      borderWidth: 1.5, borderColor: C.bg,
    },
    alertBadgeTxt: { color: "#ffffff", fontSize: 9.5, fontWeight: "900" },

    welcomeRow: {
      flexDirection: "row", justifyContent: "space-between", alignItems: "center",
      paddingHorizontal: 20, marginBottom: 18,
    },
    welcomeTxt: { color: C.grey2, fontSize: 13.5 },
    liveDotRow: { flexDirection: "row", alignItems: "center", gap: 5 },
    liveDot:    { width: 6, height: 6, borderRadius: 3, backgroundColor: C.green },
    liveTxt:    { color: C.green, fontSize: 11.5, fontWeight: "700" },

    statsGrid: {
      flexDirection: "row", flexWrap: "wrap", gap: 10,
      paddingHorizontal: 16,
    },
    statCard: {
      width: "31.3%", backgroundColor: C.surface, borderRadius: 16, padding: 13,
      borderWidth: 1, borderColor: C.border,
    },
    statTopRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 10 },
    statIconBox: { width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center" },
    statLabel: { fontSize: 9.5, fontWeight: "800", letterSpacing: 0.4, flexShrink: 1 },
    statNum:   { color: C.white, fontSize: 24, fontWeight: "900", letterSpacing: -0.5 },
    statSub:   { color: C.grey3, fontSize: 10.5, marginTop: 2 },

    section: { paddingHorizontal: 16, paddingTop: 28 },
    sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
    sectionTitle:  { color: C.white, fontSize: 18, fontWeight: "900", letterSpacing: -0.3 },
    sectionCount:  { color: C.grey2, fontSize: 12, fontWeight: "600" },

    searchBar: {
      flexDirection: "row", alignItems: "center", gap: 8,
      backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border,
      paddingHorizontal: 14, height: 44, marginBottom: 12,
    },
    searchInput: { flex: 1, color: C.white, fontSize: 13.5 },

    filterScroll: { marginBottom: 16 },
    filterChip: {
      paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8,
      backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    },
    filterChipActive: { backgroundColor: C.purpleDim, borderColor: C.purple },
    filterChipTxt:     { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
    filterChipTxtActive: { color: C.purple },

    emptyBox: {
      backgroundColor: C.surface, borderRadius: 16, padding: 36, alignItems: "center", gap: 10,
      borderWidth: 1, borderColor: C.border,
    },
    emptyTxt: { color: C.grey2, fontSize: 13 },

    jobRow: {
      flexDirection: "row", alignItems: "center", backgroundColor: C.surface,
      borderRadius: 16, marginBottom: 10, borderWidth: 1, borderColor: C.border,
      overflow: "hidden", paddingRight: 14, paddingVertical: 14,
    },
    jobAccent: { width: 4, alignSelf: "stretch", marginRight: 14, borderRadius: 2 },
    jobTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 5 },
    jobId:     { color: C.grey2, fontSize: 12, fontWeight: "700" },
    statusPill:    { paddingHorizontal: 9, paddingVertical: 3.5, borderRadius: 8 },
    statusPillTxt: { fontSize: 10.5, fontWeight: "800" },
    jobCategory: { color: C.white, fontSize: 15.5, fontWeight: "800", marginBottom: 3 },
    jobMeta:     { color: C.grey2, fontSize: 12.5, marginBottom: 8 },
    jobBottomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    jobBudgetPill: {
      backgroundColor: C.greenDim, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7,
    },
    jobBudgetTxt: { color: C.green, fontSize: 11.5, fontWeight: "800" },
    jobCounts:   { color: C.grey2, fontSize: 11 },
    jobTime:     { color: C.grey3, fontSize: 10.5, marginTop: 6 },
  });
}