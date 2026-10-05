import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Alert, FlatList, Modal, StyleSheet, Text, TouchableOpacity, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const API = "https://zuno.ng/api";
const SESSION_KEY = "zuno_guest_session";

const FREQ_LABEL: Record<string, string> = {
  one_time: "One Time",
  weekly: "Weekly",
  biweekly: "Every 2 Weeks",
  monthly: "Every Month",
  quarterly: "Every 3 Months",
  semiannual: "Every 6 Months",
  yearly: "Yearly",
  custom: "Custom Schedule",
};

const STATUS_COLOR: Record<string, string> = {
  upcoming: "#22c55e",
  today: "#f97316",
  active: "#22c55e",
  paused: "#f59e0b",
  completed: "#60a5fa",
  missed: "#ef4444",
  cancelled: "#888888",
  expired: "#555555",
};

const CATEGORY_ICON: Record<string, string> = {
  "AC Technician": "snow",
  "Washing Machine Repair": "water",
  "Generator Repair": "flash",
  "Solar Panel Cleaning": "sunny",
  "Water Tank Cleaning": "water",
  "Pest Control": "bug",
  "CCTV / Security": "videocam",
  "Painter": "color-palette",
};

const ACTIVE_STATUSES = ["upcoming", "today", "active"];
const CLOSED_STATUSES = ["cancelled", "completed", "expired", "missed"];

// The backend doesn't yet run a cron to flip a schedule's stored status
// once its next_date passes — so we derive the real status client-side
// instead of trusting the (possibly stale) value from the API. A job
// still marked "upcoming"/"today"/"active"/"paused" whose date is in the
// past is treated as "missed" for display and tab-filtering purposes.
function isPastDate(dateStr?: string | null) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  d.setHours(23, 59, 59, 999); // due jobs stay "upcoming" through the end of their day
  return d.getTime() < Date.now();
}

function effectiveStatus(job: any): string {
  if (CLOSED_STATUSES.includes(job.status) || job.status === "cancelled") return job.status;
  if (isPastDate(job.next_date)) return "missed";
  return job.status;
}

export default function ScheduledJobsScreen({
  onClose,
  onScheduleNew,
}: {
  onClose: () => void;
  onScheduleNew: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);

  // ── Action sheet state (three-dot menu) ─────────────────────────────────
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [showActions, setShowActions] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  const fetchScheduled = useCallback(async () => {
    setLoading(true);
    try {
      const stored = await AsyncStorage.getItem(SESSION_KEY);
      if (!stored) { setLoading(false); return; }
      const { token: t } = JSON.parse(stored);
      setToken(t);
      const res = await fetch(`${API}/guest/scheduled-jobs`, {
        headers: { Authorization: `Bearer ${t}` },
      });
      const data = await res.json();
      if (data.success) setJobs(data.scheduled_jobs || []);
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { fetchScheduled(); }, [fetchScheduled]);

  // Re-derived every render off the current clock — a job can cross into
  // "missed" purely by time passing, with no new data from the server.
  const jobsWithEffectiveStatus = useMemo(
    () => jobs.map(j => ({ ...j, _effectiveStatus: effectiveStatus(j) })),
    [jobs]
  );

  const filtered = useMemo(
    () => jobsWithEffectiveStatus.filter(j =>
      tab === "upcoming"
        ? ["upcoming", "today", "active", "paused"].includes(j._effectiveStatus)
        : ["completed", "missed", "cancelled", "expired"].includes(j._effectiveStatus)
    ),
    [jobsWithEffectiveStatus, tab]
  );

  const openActions = (job: any) => {
    setSelectedJob(job);
    setShowActions(true);
  };
  const closeActions = () => {
    if (actionLoading) return;
    setShowActions(false);
    setSelectedJob(null);
  };

  const runPatch = async (action: "pause" | "resume" | "cancel") => {
    if (!selectedJob || !token) return;
    setActionLoading(true);
    try {
      await fetch(`${API}/guest/scheduled-jobs/${selectedJob.schedule_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action }),
      });
      setShowActions(false);
      setSelectedJob(null);
      await fetchScheduled();
    } catch {
      Alert.alert("Something went wrong", "Please check your connection and try again.");
    }
    setActionLoading(false);
  };

  const runDelete = async () => {
    if (!selectedJob || !token) return;
    setActionLoading(true);
    try {
      await fetch(`${API}/guest/scheduled-jobs/${selectedJob.schedule_id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      setShowActions(false);
      setSelectedJob(null);
      await fetchScheduled();
    } catch {
      Alert.alert("Something went wrong", "Please check your connection and try again.");
    }
    setActionLoading(false);
  };

  const confirmCancel = () => {
    Alert.alert(
      "Cancel this schedule?",
      "You'll stop getting reminders and no future bookings will be created for it.",
      [
        { text: "Keep it", style: "cancel" },
        { text: "Yes, cancel", style: "destructive", onPress: () => runPatch("cancel") },
      ]
    );
  };

  const confirmDelete = () => {
    Alert.alert(
      "Delete permanently?",
      "This removes the schedule completely. This can't be undone.",
      [
        { text: "Keep it", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: runDelete },
      ]
    );
  };

  const confirmReschedule = () => {
    Alert.alert(
      "This job is overdue",
      "Its scheduled date has already passed. Cancel it and create a new schedule with a fresh date?",
      [
        { text: "Not now", style: "cancel" },
        { text: "Cancel & Reschedule", onPress: async () => { await runPatch("cancel"); onScheduleNew(); } },
      ]
    );
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={22} color="#ffffff" />
        </TouchableOpacity>
        <Text style={styles.title}>Scheduled Jobs</Text>
        <TouchableOpacity
          style={styles.headerAddBtn}
          onPress={onScheduleNew}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="add" size={20} color="#ffffff" />
        </TouchableOpacity>
      </View>

      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === "upcoming" && styles.tabBtnActive]}
          onPress={() => setTab("upcoming")}
        >
          <Text style={[styles.tabTxt, tab === "upcoming" && styles.tabTxtActive]}>Upcoming</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === "past" && styles.tabBtnActive]}
          onPress={() => setTab("past")}
        >
          <Text style={[styles.tabTxt, tab === "past" && styles.tabTxtActive]}>Past</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color="#f97316" style={{ marginTop: 40 }} />
      ) : filtered.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyEmoji}>📅</Text>
          <Text style={styles.emptyTitle}>
            {tab === "upcoming" ? "No scheduled jobs yet." : "No past scheduled jobs."}
          </Text>
          <Text style={styles.emptySub}>
            Plan routine maintenance like AC servicing or generator care so you never miss it.
          </Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(j) => String(j.schedule_id)}
          contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
          renderItem={({ item }) => (
            <ScheduledCard
              job={item}
              onMenuPress={() => openActions(item)}
              onReschedulePress={item._effectiveStatus === "missed" ? confirmReschedule : undefined}
            />
          )}
        />
      )}

      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 20 }]}
        activeOpacity={0.85}
        onPress={onScheduleNew}
      >
        <Ionicons name="add" size={20} color="#ffffff" />
        <Text style={styles.fabTxt}>  Schedule New Job</Text>
      </TouchableOpacity>

      {/* ── Action sheet (three-dot menu) ─────────────────────────────────── */}
      <Modal visible={showActions} transparent animationType="slide" statusBarTranslucent onRequestClose={closeActions}>
        <View style={as.overlay}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={closeActions} />
          <View style={[as.sheet, { paddingBottom: insets.bottom + 20 }]}>
            <View style={as.handle} />
            {selectedJob && (
              <>
                <Text style={as.title} numberOfLines={1}>{selectedJob.category}</Text>
                <Text style={as.sub}>{FREQ_LABEL[selectedJob.frequency] || selectedJob.frequency}</Text>

                {ACTIVE_STATUSES.includes(effectiveStatus(selectedJob)) && (
                  <TouchableOpacity style={as.row} activeOpacity={0.75} onPress={() => runPatch("pause")} disabled={actionLoading}>
                    <View style={as.rowIconWrap}><Ionicons name="pause" size={18} color="#f59e0b" /></View>
                    <Text style={as.rowTxt}>Pause This Schedule</Text>
                  </TouchableOpacity>
                )}
                {selectedJob.status === "paused" && (
                  <TouchableOpacity style={as.row} activeOpacity={0.75} onPress={() => runPatch("resume")} disabled={actionLoading}>
                    <View style={as.rowIconWrap}><Ionicons name="play" size={18} color="#22c55e" /></View>
                    <Text style={as.rowTxt}>Resume Schedule</Text>
                  </TouchableOpacity>
                )}
                {effectiveStatus(selectedJob) !== "cancelled" && effectiveStatus(selectedJob) !== "completed" && (
                  <TouchableOpacity style={as.row} activeOpacity={0.75} onPress={confirmCancel} disabled={actionLoading}>
                    <View style={as.rowIconWrap}><Ionicons name="close-circle-outline" size={18} color="#ef4444" /></View>
                    <Text style={[as.rowTxt, { color: "#ef4444" }]}>Cancel Schedule</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={as.row} activeOpacity={0.75} onPress={confirmDelete} disabled={actionLoading}>
                  <View style={as.rowIconWrap}><Ionicons name="trash-outline" size={18} color="#ef4444" /></View>
                  <Text style={[as.rowTxt, { color: "#ef4444" }]}>Delete Permanently</Text>
                </TouchableOpacity>

                {actionLoading && <ActivityIndicator color="#f97316" style={{ marginTop: 14 }} />}

                <TouchableOpacity style={as.cancelBtn} onPress={closeActions} disabled={actionLoading}>
                  <Text style={as.cancelBtnTxt}>Nevermind</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function ScheduledCard({ job, onMenuPress, onReschedulePress }: any) {
  const status = job._effectiveStatus || job.status;
  const color = STATUS_COLOR[status] || "#888888";
  const icon = CATEGORY_ICON[job.category] || "construct";
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.iconWrap}>
          <Ionicons name={icon as any} size={20} color="#f97316" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{job.category}</Text>
          <Text style={styles.cardFreq}>{FREQ_LABEL[job.frequency] || job.frequency}</Text>
        </View>
        <TouchableOpacity onPress={onMenuPress} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="ellipsis-vertical" size={18} color="#888888" />
        </TouchableOpacity>
      </View>
      <View style={styles.cardBody}>
        <Text style={styles.cardLabel}>Next Service</Text>
        <Text style={styles.cardDate}>
          {job.next_date
            ? new Date(job.next_date).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })
            : "—"}
          {job.preferred_time ? `  •  ${job.preferred_time}` : ""}
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={[styles.statusPill, { backgroundColor: color + "22", borderColor: color + "55" }]}>
          <Text style={[styles.statusTxt, { color }]}>
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </Text>
        </View>
        {onReschedulePress && (
          <TouchableOpacity onPress={onReschedulePress}>
            <Text style={styles.rescheduleLink}>Reschedule →</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root:       { flex: 1, backgroundColor: "#080808" },
  header:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14 },
  title:      { color: "#ffffff", fontSize: 17, fontWeight: "900" },
  headerAddBtn:{ width: 32, height: 32, borderRadius: 16, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  tabRow:     { flexDirection: "row", marginHorizontal: 16, backgroundColor: "#111111", borderRadius: 12, padding: 4, marginBottom: 10 },
  tabBtn:     { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: "center" },
  tabBtnActive:{ backgroundColor: "#f97316" },
  tabTxt:     { color: "#888888", fontWeight: "800", fontSize: 13 },
  tabTxtActive:{ color: "#ffffff" },
  emptyBox:   { alignItems: "center", paddingHorizontal: 32, paddingTop: 70, gap: 8 },
  emptyEmoji: { fontSize: 40, marginBottom: 6 },
  emptyTitle: { color: "#ffffff", fontSize: 16, fontWeight: "800", textAlign: "center" },
  emptySub:   { color: "#888888", fontSize: 13, textAlign: "center", lineHeight: 19 },
  card:       { backgroundColor: "#111111", borderRadius: 18, borderWidth: 1, borderColor: "#242424", padding: 14, marginBottom: 12 },
  cardTop:    { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 },
  iconWrap:   { width: 40, height: 40, borderRadius: 12, backgroundColor: "rgba(249,115,22,0.13)", alignItems: "center", justifyContent: "center" },
  cardTitle:  { color: "#ffffff", fontSize: 14.5, fontWeight: "800" },
  cardFreq:   { color: "#888888", fontSize: 12, marginTop: 2 },
  cardBody:   { marginBottom: 10 },
  cardLabel:  { color: "#888888", fontSize: 11, marginBottom: 2 },
  cardDate:   { color: "#cccccc", fontSize: 13, fontWeight: "700" },
  statusPill: { alignSelf: "flex-start", borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
  statusTxt:  { fontSize: 11, fontWeight: "800" },
  rescheduleLink: { color: "#f97316", fontSize: 12, fontWeight: "800" },
  fab:        { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: "#f97316", borderRadius: 30, paddingVertical: 16 },
  fabTxt:     { color: "#ffffff", fontWeight: "900", fontSize: 14.5 },
});

// ─── Action sheet styles ───────────────────────────────────────────────────
const as = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "flex-end" },
  sheet:        { backgroundColor: "#111111", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  handle:       { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  title:        { color: "#ffffff", fontSize: 16, fontWeight: "900", textAlign: "center" },
  sub:          { color: "#888888", fontSize: 12.5, textAlign: "center", marginTop: 2, marginBottom: 16 },
  row:          { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 4 },
  rowIconWrap:  { width: 32, height: 32, borderRadius: 16, backgroundColor: "#1a1a1a", alignItems: "center", justifyContent: "center" },
  rowTxt:       { color: "#ffffff", fontSize: 14.5, fontWeight: "700" },
  cancelBtn:    { marginTop: 8, paddingVertical: 14, alignItems: "center", borderTopWidth: 1, borderTopColor: "#1e1e1e" },
  cancelBtnTxt: { color: "#666666", fontSize: 14, fontWeight: "700" },
});