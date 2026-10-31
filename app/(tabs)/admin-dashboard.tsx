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

// ── Zuno brand palettes ───────────────────────────────────────────────────
// Brand orange matches zuno.ng. Status colours keep their meaning:
// amber = waiting, green = accepted, blue = completed, red = no response,
// violet = in progress.
const DARK = {
  mode: "dark" as const,
  bg:        "#0a0a0a",
  surface:   "#141414",
  surface2:  "#1c1c1c",
  border:    "rgba(255,255,255,0.08)",
  brand:     "#FF5C00",
  brandSoft: "#FF7A33",
  brandDim:  "rgba(255,92,0,0.14)",
  brandLine: "rgba(255,92,0,0.32)",
  violet:    "#a78bfa",
  violetDim: "rgba(167,139,250,0.14)",
  green:     "#22c55e",
  greenDim:  "rgba(34,197,94,0.14)",
  amber:     "#f5b014",
  amberDim:  "rgba(245,176,20,0.14)",
  red:       "#ef4444",
  redDim:    "rgba(239,68,68,0.14)",
  blue:      "#60a5fa",
  blueDim:   "rgba(96,165,250,0.14)",
  white:     "#f8f5f0",
  grey1:     "#cfccc6",
  grey2:     "#8f8c86",
  grey3:     "#55534f",
  onBrand:   "#ffffff",
  statusBarStyle: "light-content" as const,
};

const LIGHT = {
  mode: "light" as const,
  bg:        "#f6f4f0",
  surface:   "#ffffff",
  surface2:  "#efece6",
  border:    "rgba(10,10,10,0.09)",
  brand:     "#E85200",
  brandSoft: "#FF5C00",
  brandDim:  "rgba(232,82,0,0.10)",
  brandLine: "rgba(232,82,0,0.30)",
  violet:    "#7c3aed",
  violetDim: "rgba(124,58,237,0.09)",
  green:     "#16a34a",
  greenDim:  "rgba(22,163,74,0.10)",
  amber:     "#c98a00",
  amberDim:  "rgba(201,138,0,0.11)",
  red:       "#dc2626",
  redDim:    "rgba(220,38,38,0.09)",
  blue:      "#2563eb",
  blueDim:   "rgba(37,99,235,0.09)",
  white:     "#0a0a0a",
  grey1:     "#3d3a36",
  grey2:     "#6b6862",
  grey3:     "#a19e97",
  onBrand:   "#ffffff",
  statusBarStyle: "dark-content" as const,
};

type Theme = typeof DARK | typeof LIGHT;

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
    case "in_progress": return C.violet;
    default:            return C.grey2;
  }
}

function statusDim(status: string, C: Theme) {
  switch (status) {
    case "open":        return C.amberDim;
    case "assigned":    return C.greenDim;
    case "completed":   return C.blueDim;
    case "expired":     return C.redDim;
    case "in_progress": return C.violetDim;
    default:            return C.mode === "dark" ? "rgba(143,140,134,0.14)" : "rgba(107,104,98,0.10)";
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

  const [resetCount, setResetCount] = useState(0);
useEffect(() => {
  if (!adminToken) return;
  const loadResets = async () => {
    try {
      const r = await fetch(`${API}/password-reset/admin/pending`, { headers: { Authorization: `Bearer ${adminToken}` } });
      const d = await r.json();
      if (d.success) setResetCount((d.requests || []).length);
    } catch {}
  };
  socketService.authAdmin(adminToken);
  loadResets();
  const a = socketService.onResetNew(loadResets);
  const b = socketService.onResetResolved(loadResets);
  return () => { a(); b(); };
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
  const attentionJobs  = waitingJobs + noResponseJobs;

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
        <Text style={s.wordmarkLarge}>
          Zu<Text style={{ color: C.brand }}>n</Text>o
        </Text>
        <ActivityIndicator color={C.brand} size="small" style={{ marginTop: 18 }} />
        <Text style={{ color: C.grey2, marginTop: 12, fontSize: 13 }}>Loading dashboard...</Text>
      </View>
    );
  }

  // Quick actions: same destinations as before, now with labels.
  const quickActions: { label: string; icon: keyof typeof Ionicons.glyphMap; color: string; dim: string; route: string }[] = [
    { label: "Artisan map",   icon: "location-outline",       color: C.blue,   dim: C.blueDim,   route: "/admin-location" },
    { label: "Withdrawals",   icon: "wallet-outline",         color: C.green,  dim: C.greenDim,  route: "/admin-withdrawals" },
    { label: "Payments",      icon: "cash-outline",           color: C.green,  dim: C.greenDim,  route: "/admin-spending" },
    { label: "Spotlight",     icon: "megaphone-outline",      color: C.brand,  dim: C.brandDim,  route: "/admin-spotlight" },
    { label: "New spotlight", icon: "add-circle-outline",     color: C.green,  dim: C.greenDim,  route: "/admin-spotlight-create" },
    { label: "Boosts",        icon: "rocket-outline",         color: C.amber,  dim: C.amberDim,  route: "/admin-boosts" },
    { label: "Admin chat",    icon: "chatbubbles-outline",    color: C.blue,   dim: C.blueDim,   route: "/(tabs)/admin-chat" },
    { label: "Artisan chat",  icon: "people-outline",         color: C.violet, dim: C.violetDim, route: "/(tabs)/admin-chat" },
    { label: "Customer chat", icon: "person-outline",         color: C.green,  dim: C.greenDim,  route: "/(tabs)/admin-chat" },
    { label: "Tickets",       icon: "ticket-outline",         color: C.amber,  dim: C.amberDim,  route: "/admin-support-tickets" },
    { label: "Help center",   icon: "help-circle-outline",    color: C.amber,  dim: C.amberDim,  route: "/admin-help-center" },
  ];

  const statCards: { label: string; num: number; sub: string; color: string; bg: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { label: "Total jobs",  num: totalJobs,      sub: "All time",        color: C.blue,   bg: C.blueDim,   icon: "briefcase-outline" },
    { label: "New jobs",    num: newJobs,        sub: "Open now",        color: C.brand,  bg: C.brandDim,  icon: "flash-outline" },
    { label: "Accepted",    num: acceptedJobs,   sub: "In progress",     color: C.green,  bg: C.greenDim,  icon: "checkmark-circle-outline" },
    { label: "Waiting",     num: waitingJobs,    sub: "Need attention",  color: C.amber,  bg: C.amberDim,  icon: "time-outline" },
    { label: "No response", num: noResponseJobs, sub: "Over time limit", color: C.red,    bg: C.redDim,    icon: "alert-circle-outline" },
    { label: "Completed",   num: completedJobs,  sub: "This session",    color: C.blue,   bg: C.blueDim,   icon: "checkmark-done-outline" },
  ];

  return (
    <View style={s.root}>
      <StatusBar barStyle={C.statusBarStyle} backgroundColor={C.bg} />

      {/* ── Header ─────────────────────────────────────────────────── */}
      <View style={s.header}>
        <View style={s.headerTopRow}>
          <View>
            <Text style={s.wordmark}>
              Zu<Text style={{ color: C.brand }}>n</Text>o
            </Text>
            <Text style={s.consoleTag}>Admin console</Text>
          </View>

          <View style={s.utilRow}>
            {/* Dark/Light toggle */}
            <TouchableOpacity style={s.iconBtn} onPress={() => setIsDark(v => !v)} activeOpacity={0.7}>
              <Ionicons name={isDark ? "moon" : "sunny"} size={18} color={isDark ? C.white : C.brand} />
            </TouchableOpacity>

            {/* Alerts */}
            <TouchableOpacity style={s.iconBtn} onPress={() => router.push("/admin-alerts")} activeOpacity={0.7}>
              <Ionicons name="notifications-outline" size={19} color={C.white} />
              {unreadCount > 0 && (
                <View style={s.alertBadge}>
                  <Text style={s.alertBadgeTxt}>{unreadCount > 99 ? "99+" : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>

            {/* Settings */}
            <TouchableOpacity style={s.iconBtn} onPress={() => router.push("/admin-settings")} activeOpacity={0.7}>
              <Ionicons name="settings-outline" size={18} color={C.white} />
            </TouchableOpacity>

            {/* Logout */}
            <TouchableOpacity style={s.iconBtn} onPress={confirmLogout} activeOpacity={0.7}>
              <Ionicons name="log-out-outline" size={19} color={C.grey2} />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.brand} colors={[C.brand]} />}
      >
        {/* ── Welcome + live status ──────────────────────────────────── */}
        <View style={s.welcomeCard}>
          <View style={s.welcomeAccent} />
          <View style={{ flex: 1 }}>
            <Text style={s.welcomeTxt}>
              Welcome back, <Text style={{ color: C.white, fontWeight: "800" }}>{adminData?.username || "Admin"}</Text>
            </Text>
            <Text style={s.welcomeSub}>
              {attentionJobs > 0
                ? `${attentionJobs} ${attentionJobs === 1 ? "job needs" : "jobs need"} your attention`
                : "All jobs are on track"}
            </Text>
          </View>
          <View style={s.livePill}>
            <View style={s.liveDot} />
            <Text style={s.liveTxt}>{lastUpdatedLabel ? `Live ${lastUpdatedLabel}` : "Live"}</Text>
          </View>
        </View>

         {/* ── Quick actions ──────────────────────────────────────────── */}
        <TouchableOpacity
          style={{ marginHorizontal: 16, marginTop: 14, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.brandLine, padding: 14 }}
                  onPress={() => router.push("/admin-support-inbox" as any)}
          activeOpacity={0.8}>
          <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.brandDim, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="headset" size={19} color={C.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.white, fontSize: 15, fontWeight: "800" }}>Support inbox</Text>
            <Text style={{ color: C.grey2, fontSize: 12.5, marginTop: 2 }}>Read and reply to users and artisans</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.grey3} />
        </TouchableOpacity>
        
        <TouchableOpacity
  style={{ marginHorizontal: 16, marginTop: 14, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: resetCount > 0 ? C.brandLine : C.border, padding: 14 }}
  onPress={() => router.push("/admin-password-resets" as any)}
  activeOpacity={0.8}>
  <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.brandDim, alignItems: "center", justifyContent: "center" }}>
    <Ionicons name="key-outline" size={19} color={C.brand} />
  </View>
  <View style={{ flex: 1 }}>
    <Text style={{ color: C.white, fontSize: 15, fontWeight: "800" }}>Password resets</Text>
    <Text style={{ color: C.grey2, fontSize: 12.5, marginTop: 2 }}>
      {resetCount > 0 ? `${resetCount} waiting for approval` : "No requests waiting"}
    </Text>
  </View>
  {resetCount > 0 && (
    <View style={{ minWidth: 24, height: 24, borderRadius: 12, backgroundColor: C.brand, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}>
      <Text style={{ color: "#fff", fontSize: 12, fontWeight: "900" }}>{resetCount}</Text>
    </View>
  )}
  <Ionicons name="chevron-forward" size={18} color={C.grey3} />
</TouchableOpacity>

      <TouchableOpacity
          style={{ marginHorizontal: 16, marginTop: 14, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.brandLine, padding: 14 }}
          onPress={() => router.push("/admin-artisan-control" as any)}
          activeOpacity={0.8}>
          <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.violetDim, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="people" size={19} color={C.violet} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.white, fontSize: 15, fontWeight: "800" }}>Artisan Control Centre</Text>
            <Text style={{ color: C.grey2, fontSize: 12.5, marginTop: 2 }}>See who is online and message any artisan</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.grey3} />
        </TouchableOpacity>

          <TouchableOpacity
          style={{ marginHorizontal: 16, marginTop: 14, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14 }}
          onPress={() => router.push("/admin-reports" as any)}
          activeOpacity={0.8}>
          <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.redDim, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="flag-outline" size={19} color={C.red} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.white, fontSize: 15, fontWeight: "800" }}>Reports</Text>
            <Text style={{ color: C.grey2, fontSize: 12.5, marginTop: 2 }}>Customer reports about artisans</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.grey3} />
        </TouchableOpacity>

        <Text style={s.blockTitle}>Manage</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.quickScroll}
          contentContainerStyle={s.quickContent}
        >
          {quickActions.map((a, i) => (
            <TouchableOpacity
              key={i}
              style={s.quickChip}
              onPress={() => router.push(a.route as any)}
              activeOpacity={0.7}
            >
              <View style={[s.quickIcon, { backgroundColor: a.dim }]}>
                <Ionicons name={a.icon} size={18} color={a.color} />
              </View>
              <Text style={s.quickLabel} numberOfLines={1}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* ── Stat cards ─────────────────────────────────────────────── */}
        <Text style={s.blockTitle}>Overview</Text>
        <View style={s.statsGrid}>
          {statCards.map((card, i) => (
            <View key={i} style={s.statCard}>
              <View style={s.statTopRow}>
                <View style={[s.statIconBox, { backgroundColor: card.bg }]}>
                  <Ionicons name={card.icon} size={15} color={card.color} />
                </View>
              </View>
              <Text style={s.statNum}>{card.num}</Text>
              <Text style={[s.statLabel, { color: card.color }]} numberOfLines={1}>{card.label}</Text>
              <Text style={s.statSub} numberOfLines={1}>{card.sub}</Text>
            </View>
          ))}
        </View>

        {/* ── Live Job Monitor ──────────────────────────────────────── */}
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Text style={s.sectionTitle}>Live job monitor</Text>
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
              selectionColor={C.brand}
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
                      <View style={[s.statusDot, { backgroundColor: statusColor(job.status, C) }]} />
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
                      {job.notified_count} notified, {job.accepted_count} accepted
                    </Text>
                  </View>
                  <Text style={s.jobTime}>{timeAgo(job.created_at)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.grey3} />
              </TouchableOpacity>
            ))
          )}
        </View>

        <Text style={s.footerTxt}>
          Zu<Text style={{ color: C.brand }}>n</Text>o.ng admin console
        </Text>
      </ScrollView>
    </View>
  );
}

function makeStyles(C: Theme) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg },

    // Header
    header: {
      paddingTop: 56, paddingHorizontal: 20, paddingBottom: 16,
      borderBottomWidth: 1, borderBottomColor: C.border,
    },
    headerTopRow: {
      flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    },
    wordmark: {
      color: C.white, fontSize: 30, fontWeight: "900", letterSpacing: -1.4,
    },
    wordmarkLarge: {
      color: C.white, fontSize: 44, fontWeight: "900", letterSpacing: -2,
    },
    consoleTag: {
      color: C.grey2, fontSize: 12, fontWeight: "600", marginTop: -2,
    },
    utilRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    iconBtn: {
      width: 38, height: 38, borderRadius: 12, backgroundColor: C.surface,
      alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border,
    },
    alertBadge: {
      position: "absolute", top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9,
      backgroundColor: C.brand, alignItems: "center", justifyContent: "center", paddingHorizontal: 4,
      borderWidth: 2, borderColor: C.bg,
    },
    alertBadgeTxt: { color: C.onBrand, fontSize: 9.5, fontWeight: "900" },

    // Welcome card
    welcomeCard: {
      flexDirection: "row", alignItems: "center", gap: 12,
      marginHorizontal: 16, marginTop: 18, marginBottom: 6,
      backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border,
      paddingVertical: 14, paddingRight: 14, overflow: "hidden",
    },
    welcomeAccent: { width: 4, alignSelf: "stretch", backgroundColor: C.brand, borderRadius: 2 },
    welcomeTxt: { color: C.grey1, fontSize: 14 },
    welcomeSub: { color: C.grey2, fontSize: 12.5, marginTop: 3 },
    livePill: {
      flexDirection: "row", alignItems: "center", gap: 6,
      backgroundColor: C.greenDim, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20,
    },
    liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.green },
    liveTxt: { color: C.green, fontSize: 11.5, fontWeight: "700" },

    // Block titles
    blockTitle: {
      color: C.white, fontSize: 16, fontWeight: "800", letterSpacing: -0.3,
      paddingHorizontal: 20, marginTop: 22, marginBottom: 12,
    },

    // Quick actions
    quickScroll: { flexGrow: 0 },
    quickContent: { paddingHorizontal: 16, gap: 10 },
    quickChip: {
      width: 92, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border,
      paddingVertical: 12, paddingHorizontal: 8, alignItems: "center", gap: 8,
    },
    quickIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
    quickLabel: { color: C.grey1, fontSize: 11.5, fontWeight: "700", textAlign: "center" },

    // Stats
    statsGrid: {
      flexDirection: "row", flexWrap: "wrap", gap: 10,
      paddingHorizontal: 16,
    },
    statCard: {
      width: "31.3%", backgroundColor: C.surface, borderRadius: 16, padding: 13,
      borderWidth: 1, borderColor: C.border,
    },
    statTopRow: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
    statIconBox: { width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center" },
    statNum:   { color: C.white, fontSize: 28, fontWeight: "900", letterSpacing: -1 },
    statLabel: { fontSize: 12, fontWeight: "800", marginTop: 2 },
    statSub:   { color: C.grey3, fontSize: 10.5, marginTop: 2 },

    // Job monitor
    section: { paddingHorizontal: 16, paddingTop: 28 },
    sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
    sectionTitle:  { color: C.white, fontSize: 18, fontWeight: "900", letterSpacing: -0.4 },
    sectionCount:  { color: C.grey2, fontSize: 12, fontWeight: "600" },

    searchBar: {
      flexDirection: "row", alignItems: "center", gap: 8,
      backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border,
      paddingHorizontal: 14, height: 46, marginBottom: 12,
    },
    searchInput: { flex: 1, color: C.white, fontSize: 13.5 },

    filterScroll: { marginBottom: 16 },
    filterChip: {
      paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8,
      backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    },
    filterChipActive: { backgroundColor: C.brandDim, borderColor: C.brandLine },
    filterChipTxt:     { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
    filterChipTxtActive: { color: C.brand },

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
    statusPill:    { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 20 },
    statusDot:     { width: 5, height: 5, borderRadius: 3 },
    statusPillTxt: { fontSize: 10.5, fontWeight: "800" },
    jobCategory: { color: C.white, fontSize: 15.5, fontWeight: "800", marginBottom: 3 },
    jobMeta:     { color: C.grey2, fontSize: 12.5, marginBottom: 8 },
    jobBottomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    jobBudgetPill: {
      backgroundColor: C.brandDim, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 7,
    },
    jobBudgetTxt: { color: C.brand, fontSize: 11.5, fontWeight: "800" },
    jobCounts:   { color: C.grey2, fontSize: 11 },
    jobTime:     { color: C.grey3, fontSize: 10.5, marginTop: 6 },

    footerTxt: {
      color: C.grey3, fontSize: 12, fontWeight: "700", textAlign: "center", marginTop: 26,
    },
  });
}