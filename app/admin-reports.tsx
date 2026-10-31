// app/admin-reports.tsx
// Admin screen: customer reports about artisans.
// Lists reports (Pending / Reviewed / Resolved / All) and lets the admin
// change a report's status. Uses the protected routes in
// routes/adminMessages.js:
//   GET  /api/admin/messages/reports?status=...
//   POST /api/admin/messages/reports/:id/status

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Image,
    RefreshControl,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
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
  green: "#22c55e",
  greenDim: "rgba(34,197,94,0.14)",
  amber: "#f5b014",
  amberDim: "rgba(245,176,20,0.14)",
  blue: "#60a5fa",
  blueDim: "rgba(96,165,250,0.14)",
  red: "#ef4444",
  white: "#ffffff",
  grey1: "#c4c4cc",
  grey2: "#84848c",
  grey3: "#4a4a52",
};

type ReportStatus = "pending" | "reviewed" | "resolved";
type FilterKey = ReportStatus | "all";

type Report = {
  id: number;
  artisan_id: number;
  artisan_name: string | null;
  artisan_photo: string | null;
  artisan_category: string | null;
  reporter_name: string | null;
  reporter_phone: string | null;
  reason: string;
  details: string | null;
  status: ReportStatus;
  created_at: string;
};

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "reviewed", label: "Reviewed" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
];

const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `https://zuno.ng${p.startsWith("/") ? "" : "/"}${p}`;

function formatTimestamp(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  const date = d.toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" });
  const time = d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  return `${date.toUpperCase()} • ${time}`;
}

function statusColors(status: ReportStatus) {
  if (status === "pending") return { fg: C.amber, bg: C.amberDim };
  if (status === "reviewed") return { fg: C.blue, bg: C.blueDim };
  return { fg: C.green, bg: C.greenDim };
}

export default function AdminReportsScreen() {
  const router = useRouter();
  const { adminToken } = useAuth();

  const [reports, setReports] = useState<Report[]>([]);
  const [filter, setFilter] = useState<FilterKey>("pending");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!adminToken) return;
    setLoadError(false);
    try {
      const qs = filter === "all" ? "" : `?status=${filter}`;
      const res = await fetch(`${API}/admin/messages/reports${qs}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) {
        setReports(data.reports || []);
      } else {
        setLoadError(true);
      }
    } catch (e) {
      console.error("[AdminReports] load error:", e);
      setLoadError(true);
    }
    setLoading(false);
  }, [adminToken, filter]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const setStatus = async (report: Report, status: ReportStatus) => {
    if (!adminToken || busyId) return;
    setBusyId(report.id);
    try {
      const res = await fetch(`${API}/admin/messages/reports/${report.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (res.ok && data.success) {
        setReports(prev =>
          filter === "all"
            ? prev.map(r => (r.id === report.id ? { ...r, status } : r))
            : prev.filter(r => r.id !== report.id)
        );
      } else {
        Alert.alert("Could not update", data.message || "Please try again.");
      }
    } catch {
      Alert.alert("Network error", "Check your connection and try again.");
    }
    setBusyId(null);
  };

  const confirmStatus = (report: Report, status: ReportStatus) => {
    const label = status === "reviewed" ? "reviewed" : status === "resolved" ? "resolved" : "pending";
    Alert.alert("Update report", `Mark this report as ${label}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Yes", onPress: () => setStatus(report, status) },
    ]);
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Reports</Text>
        <View style={{ width: 40 }} />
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
          <Text style={s.errorTxt}>Unable to load reports.</Text>
          <TouchableOpacity style={s.retryBtn} onPress={() => { setLoading(true); load(); }}>
            <Text style={s.retryBtnTxt}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.orange} />}
        >
          {reports.length === 0 ? (
            <View style={s.emptyBox}>
              <Ionicons name="flag-outline" size={36} color={C.grey3} />
              <Text style={s.emptyTxt}>
                {filter === "all" ? "No reports yet." : `No ${filter} reports.`}
              </Text>
            </View>
          ) : (
            reports.map(r => {
              const photo = photoUrl(r.artisan_photo);
              const sc = statusColors(r.status);
              const busy = busyId === r.id;
              return (
                <View key={r.id} style={s.card}>
                  <View style={s.topRow}>
                    {photo ? (
                      <Image source={{ uri: photo }} style={s.avatar} />
                    ) : (
                      <View style={[s.avatar, s.avatarFallback]}>
                        <Text style={s.avatarInitial}>{(r.artisan_name || "?")[0]}</Text>
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={s.artisanName} numberOfLines={1}>{r.artisan_name || "Unknown artisan"}</Text>
                      <Text style={s.artisanRole} numberOfLines={1}>{r.artisan_category || "Artisan"} • ID {r.artisan_id}</Text>
                    </View>
                    <View style={[s.statusPill, { backgroundColor: sc.bg }]}>
                      <Text style={[s.statusPillTxt, { color: sc.fg }]}>{r.status.toUpperCase()}</Text>
                    </View>
                  </View>

                  <View style={s.reasonBox}>
                    <Ionicons name="warning-outline" size={15} color={C.orange} />
                    <Text style={s.reasonTxt}>{r.reason}</Text>
                  </View>

                  {!!r.details && <Text style={s.details}>{r.details}</Text>}

                  <View style={s.metaRow}>
                    <Text style={s.metaLabel}>Reported by</Text>
                    <Text style={s.metaValue}>{r.reporter_name || "Unknown"}</Text>
                  </View>
                  {!!r.reporter_phone && (
                    <View style={s.metaRow}>
                      <Text style={s.metaLabel}>Phone</Text>
                      <Text style={s.metaValue}>{r.reporter_phone}</Text>
                    </View>
                  )}
                  <View style={s.metaRow}>
                    <Text style={s.metaLabel}>When</Text>
                    <Text style={s.metaValueSmall}>{formatTimestamp(r.created_at)}</Text>
                  </View>

                  <View style={s.actionsRow}>
                    {busy ? (
                      <ActivityIndicator color={C.orange} />
                    ) : (
                      <>
                        {r.status !== "reviewed" && (
                          <TouchableOpacity style={[s.actionBtn, { backgroundColor: C.blueDim }]} onPress={() => confirmStatus(r, "reviewed")} activeOpacity={0.8}>
                            <Text style={[s.actionTxt, { color: C.blue }]}>Mark reviewed</Text>
                          </TouchableOpacity>
                        )}
                        {r.status !== "resolved" && (
                          <TouchableOpacity style={[s.actionBtn, { backgroundColor: C.greenDim }]} onPress={() => confirmStatus(r, "resolved")} activeOpacity={0.8}>
                            <Text style={[s.actionTxt, { color: C.green }]}>Mark resolved</Text>
                          </TouchableOpacity>
                        )}
                        {r.status !== "pending" && (
                          <TouchableOpacity style={[s.actionBtn, { backgroundColor: C.amberDim }]} onPress={() => confirmStatus(r, "pending")} activeOpacity={0.8}>
                            <Text style={[s.actionTxt, { color: C.amber }]}>Reopen</Text>
                          </TouchableOpacity>
                        )}
                      </>
                    )}
                  </View>
                </View>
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
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 30 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingTop: 56, paddingHorizontal: 16, paddingBottom: 14,
    borderBottomWidth: 1, borderBottomColor: C.border,
  },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { color: C.white, fontSize: 18, fontWeight: "800" },

  tabsRow: { marginTop: 14, marginBottom: 14, flexGrow: 0 },
  tab: {
    paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20,
    backgroundColor: C.card, borderWidth: 1, borderColor: C.border,
  },
  tabActive: { backgroundColor: C.orange, borderColor: C.orange },
  tabTxt: { color: C.grey2, fontSize: 13, fontWeight: "700" },
  tabTxtActive: { color: "#fff" },

  errorTxt: { color: C.grey1, fontSize: 14, textAlign: "center" },
  retryBtn: { marginTop: 6, backgroundColor: C.orange, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  retryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },
  emptyBox: { alignItems: "center", justifyContent: "center", paddingVertical: 60, gap: 10 },
  emptyTxt: { color: C.grey2, fontSize: 13 },

  card: {
    backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border,
    marginHorizontal: 16, marginBottom: 12, padding: 14,
  },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarFallback: { backgroundColor: "#2a2a2e", alignItems: "center", justifyContent: "center" },
  avatarInitial: { color: "#fff", fontWeight: "800", fontSize: 17 },
  artisanName: { color: C.white, fontSize: 15, fontWeight: "800" },
  artisanRole: { color: C.grey2, fontSize: 12, marginTop: 2 },
  statusPill: { borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
  statusPillTxt: { fontSize: 10.5, fontWeight: "800" },

  reasonBox: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: C.orangeDim, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 10,
  },
  reasonTxt: { color: C.white, fontSize: 14, fontWeight: "700", flex: 1 },
  details: { color: C.grey1, fontSize: 13.5, lineHeight: 20, marginBottom: 10 },

  metaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 5 },
  metaLabel: { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
  metaValue: { color: C.white, fontSize: 13, fontWeight: "600", maxWidth: "65%", textAlign: "right" },
  metaValueSmall: { color: C.grey1, fontSize: 12, fontWeight: "700" },

  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  actionBtn: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  actionTxt: { fontSize: 13, fontWeight: "800" },
});