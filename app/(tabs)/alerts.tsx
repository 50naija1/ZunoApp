import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../../services/context";
import { socketService } from "../../services/socketService";

const API      = "https://zuno.ng/api";
const ADMIN_WA = "2348144202404";

type TabKey = "live" | "missed" | "history";

export default function AlertsScreen() {
  const { artisanToken, artisanData, refreshArtisanData } = useAuth();
  const router = useRouter();

  const [activeTab,     setActiveTab]     = useState<TabKey>("live");
  const [liveAlerts,    setLiveAlerts]    = useState<any[]>([]);
  const [historyAlerts, setHistoryAlerts] = useState<any[]>([]);
  const [missedJobs,    setMissedJobs]    = useState<any[]>([]);
  const [missedTotal,   setMissedTotal]   = useState(0);
  const [missedEarnings, setMissedEarnings] = useState(0);
  const [loading,       setLoading]       = useState(true);
  const [refreshing,    setRefreshing]    = useState(false);
  const [clearing,      setClearing]      = useState(false);
  const [accepting,     setAccepting]     = useState<string | null>(null);

  // ── Booking modal state — unchanged behaviour from the previous version ──
  const [bookingAlert, setBookingAlert] = useState<any>(null);

  // Eligibility mirrors the server's own rule (free_access OR active,
  // unexpired Premium) so the Accept button here never promises something
  // the server will then reject.
  const subExpired = artisanData?.subscription_expiry
    ? new Date(artisanData.subscription_expiry).getTime() < Date.now()
    : false;
  const isBasic = !(
    artisanData?.free_access == 1 ||
    (artisanData?.subscription_plan === "premium" && artisanData?.subscription_status === "active" && !subExpired)
  );

  useEffect(() => {
    fetchAll();

    // New live job alert arrives in real time while this screen is mounted.
    const unsubJobAlert = socketService.onJobAlert((job: any) => {
      const jid = String(job.job_id ?? job.id);
      setLiveAlerts(prev => {
        if (prev.find(a => String(a.id ?? a.job_id) === jid)) return prev;
        return [{ ...job, id: jid, status: "pending" }, ...prev];
      });
    });

    // Someone (possibly this artisan on another device) accepted — remove
    // it from the live list immediately rather than waiting for a refetch.
    const unsubTaken = socketService.onJobTaken((data: any) => {
      const jid = String(data.job_id ?? data.id ?? "");
      setLiveAlerts(prev => prev.filter(a => String(a.id ?? a.job_id) !== jid));
    });

    const unsubBooking = socketService.onNewBooking((booking: any) => {
      setBookingAlert(booking);
    });

    const interval = setInterval(fetchAll, 60000);

    return () => {
      unsubJobAlert();
      unsubTaken();
      unsubBooking();
      clearInterval(interval);
    };
  }, []);

  const fetchAll = async () => {
    await Promise.all([fetchAlerts(), fetchMissed()]);
    setLoading(false);
  };

  const fetchAlerts = async () => {
    if (!artisanToken) return;
    try {
      const res  = await fetch(`${API}/artisan/alerts`, {
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
      const data = await res.json();
      const jobs: any[] = Array.isArray(data.alerts) ? data.alerts
        : Array.isArray(data.jobs) ? data.jobs
        : Array.isArray(data) ? data
        : [];
      setLiveAlerts(jobs.filter(j => j.status !== "accepted" && j.status !== "completed" && j.status !== "cancelled"));
      setHistoryAlerts(jobs.filter(j => j.status === "completed" || j.status === "cancelled"));
    } catch {}
  };

  const fetchMissed = async () => {
    if (!artisanData?.id || !artisanToken) return;
    try {
      const res  = await fetch(`${API}/jobs/missed/${artisanData.id}`, {
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
      const data = await res.json();
      if (data.success) {
        setMissedJobs(data.jobs || []);
        setMissedTotal(data.totalMissedJobs || 0);
        setMissedEarnings(data.potentialEarnings || 0);
      }
    } catch {}
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchAll(), refreshArtisanData?.().catch(() => {})]);
    setRefreshing(false);
  };

  // ── Accept / Decline a live job alert directly from this screen ──────────
  const acceptJob = async (job: any) => {
    if (isBasic) {
      Alert.alert(
        "Premium required",
        "An active Premium subscription is required to accept jobs.",
        [{ text: "Not now", style: "cancel" }, { text: "Upgrade", onPress: () => router.push("/plans") }]
      );
      return;
    }
    const jobId = job.id ?? job.job_id;
    setAccepting(String(jobId));
    try {
      const res  = await fetch(`${API}/artisan/jobs/${jobId}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
      });
      const data = await res.json();
      if (res.ok) {
        setLiveAlerts(prev => prev.filter(a => String(a.id ?? a.job_id) !== String(jobId)));
        Alert.alert("Job accepted", "Head to your Jobs tab to chat with the client.");
      } else if (data.code === "suspended") {
        Alert.alert(
          "Account suspended",
          "Your account has been suspended. Contact support to resolve this.",
          [{ text: "Cancel", style: "cancel" }, { text: "Contact support", onPress: () => router.push("/support") }]
        );
      } else if (data.code === "premium_required") {
        Alert.alert(
          "Premium required",
          "An active Premium subscription is required to accept jobs.",
          [{ text: "Not now", style: "cancel" }, { text: "Upgrade", onPress: () => router.push("/plans") }]
        );
      } else {
        // Most commonly a 409 — another artisan already accepted it.
        Alert.alert("Job unavailable", data.message || "This job is no longer available.");
        fetchAlerts();
      }
    } catch {
      Alert.alert("Connection error", "Could not reach Zuno. Check your internet and try again.");
    }
    setAccepting(null);
  };

  const declineJob = async (job: any) => {
    const jobId = job.id ?? job.job_id;
    setLiveAlerts(prev => prev.filter(a => String(a.id ?? a.job_id) !== String(jobId)));
    try {
      await fetch(`${API}/artisan/jobs/${jobId}/decline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
    } catch {}
  };

  const clearHistory = () => {
    Alert.alert("Clear history", "Remove all completed and cancelled job records from this list?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear", style: "destructive",
        onPress: async () => {
          setClearing(true);
          setHistoryAlerts([]);
          try {
            await fetch(`${API}/artisan/alerts/clear/all`, {
              method:  "DELETE",
              headers: { Authorization: `Bearer ${artisanToken}` },
            });
          } catch {}
          setClearing(false);
        },
      },
    ]);
  };

  // ── Booking accept/decline — unchanged from the previous version ─────────
  const acceptBooking = (booking: any) => {
    const msg = encodeURIComponent(
      `Hi Zuno Admin 👋\n\nI'm accepting a booking:\n\n` +
      `👤 Client: ${booking.client_name}\n` +
      `🔧 Trade: ${booking.trade}\n` +
      `📍 Area: ${booking.lga}\n` +
      `📝 Job: ${booking.job_desc || "Not specified"}\n\n` +
      `Please share the client's contact so I can proceed. Thank you!`
    );
    Linking.openURL(`https://wa.me/${ADMIN_WA}?text=${msg}`);
    setBookingAlert(null);
  };

  const declineBooking = async (booking: any) => {
    try {
      await fetch(`${API}/booking/${booking.booking_id}/status`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ status: "cancelled" }),
      });
    } catch {}
    setBookingAlert(null);
  };

  const tabCounts: Record<TabKey, number> = {
    live:    liveAlerts.length,
    missed:  missedTotal || missedJobs.length,
    history: historyAlerts.length,
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d0d" />

      <View style={s.header}>
        <View>
          <Text style={s.headerTag}>ALERT CENTER</Text>
          <Text style={s.title}>Alerts</Text>
        </View>
        {activeTab === "history" && historyAlerts.length > 0 && (
          <TouchableOpacity style={s.clearBtn} onPress={clearHistory} disabled={clearing}>
            {clearing
              ? <ActivityIndicator color="#ef4444" size="small" />
              : <Text style={s.clearBtnTxt}>🗑 Clear</Text>}
          </TouchableOpacity>
        )}
      </View>

      <View style={s.tabRow}>
        {([
          { key: "live" as TabKey,    label: "Live" },
          { key: "missed" as TabKey,  label: "Missed" },
          { key: "history" as TabKey, label: "History" },
        ]).map(t => (
          <TouchableOpacity
            key={t.key}
            style={[s.tabBtn, activeTab === t.key && s.tabBtnActive]}
            onPress={() => setActiveTab(t.key)}
            activeOpacity={0.85}>
            <Text style={[s.tabBtnTxt, activeTab === t.key && s.tabBtnTxtActive]}>
              {t.label}{tabCounts[t.key] > 0 ? ` (${tabCounts[t.key]})` : ""}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#f97316" />}>

        {loading ? (
          <View style={s.center}>
            <ActivityIndicator color="#f97316" size="large" />
            <Text style={s.loadingTxt}>Loading alerts...</Text>
          </View>
        ) : (
          <>
            {/* ── LIVE ─────────────────────────────────────────────────── */}
            {activeTab === "live" && (
              liveAlerts.length === 0 ? (
                <View style={s.center}>
                  <Text style={s.emptyEmoji}>🔕</Text>
                  <Text style={s.emptyTitle}>No live alerts</Text>
                  <Text style={s.emptySub}>Go online to start receiving job alerts near you.</Text>
                </View>
              ) : (
                liveAlerts.map((job, i) => {
                  const jobId = String(job.id ?? job.job_id ?? i);
                  const minutesLeft = job.alert_expires_at
                    ? Math.max(0, Math.floor((new Date(job.alert_expires_at).getTime() - Date.now()) / 60000))
                    : null;
                  return (
                    <View key={jobId} style={s.liveCard}>
                      <View style={s.liveCardTop}>
                        <View style={s.liveDot} />
                        <Text style={s.liveBadgeTxt}>LIVE</Text>
                        <View style={{ flex: 1 }} />
                        {minutesLeft !== null && (
                          <Text style={s.liveExpiry}>{minutesLeft}m left</Text>
                        )}
                      </View>
                      <Text style={s.liveTitle}>{job.title || job.category || "New Job"}</Text>
                      <View style={s.liveMetaRow}>
                        {!!job.lga && <Text style={s.liveMetaItem}>📍 {job.lga}</Text>}
                        {!!job.budget && <Text style={s.liveBudget}>₦{Number(job.budget).toLocaleString()}</Text>}
                      </View>
                      <View style={s.liveBtnRow}>
                        <TouchableOpacity
                          style={s.liveAcceptBtn}
                          onPress={() => acceptJob(job)}
                          disabled={accepting === jobId}
                          activeOpacity={0.85}>
                          {accepting === jobId
                            ? <ActivityIndicator color="#fff" size="small" />
                            : <Text style={s.liveAcceptTxt}>{isBasic ? "🔒 Upgrade to accept" : "✅ Accept job"}</Text>}
                        </TouchableOpacity>
                        <TouchableOpacity style={s.liveDeclineBtn} onPress={() => declineJob(job)} activeOpacity={0.85}>
                          <Text style={s.liveDeclineTxt}>✕</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )
            )}

            {/* ── MISSED ───────────────────────────────────────────────── */}
            {activeTab === "missed" && (
              missedJobs.length === 0 ? (
                <View style={s.center}>
                  <Text style={s.emptyEmoji}>📭</Text>
                  <Text style={s.emptyTitle}>No missed jobs</Text>
                  <Text style={s.emptySub}>Jobs you didn't respond to in time will show up here.</Text>
                </View>
              ) : (
                <>
                  {(missedTotal > 0 || missedEarnings > 0) && (
                    <View style={s.missedSummary}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.missedSummaryNum}>{missedTotal}</Text>
                        <Text style={s.missedSummaryLbl}>Missed (24h)</Text>
                      </View>
                      <View style={s.missedSummaryDivider} />
                      <View style={{ flex: 1 }}>
                        <Text style={[s.missedSummaryNum, { color: "#22c55e" }]}>₦{Number(missedEarnings).toLocaleString()}</Text>
                        <Text style={s.missedSummaryLbl}>Potential earnings</Text>
                      </View>
                    </View>
                  )}
                  {missedJobs.map((job, i) => {
                    // Field names are defensive fallbacks — the socket push
                    // shape (skill/area/shortAddress/createdAt) and the
                    // underlying table columns (job_category/job_lga/...)
                    // may not match 1:1 depending on how this endpoint
                    // serializes them.
                    const category = job.job_category ?? job.skill ?? job.category ?? "Job";
                    const lga      = job.job_lga ?? job.area ?? job.lga ?? "";
                    const location = job.job_location ?? job.shortAddress ?? job.location ?? "";
                    const budget   = job.job_budget ?? job.budget ?? 0;
                    const when     = job.missed_at ?? job.createdAt ?? job.created_at ?? "";
                    return (
                      <View key={job.id ?? i} style={s.missedCard}>
                        <View style={s.missedCardTop}>
                          <Text style={s.missedBadgeTxt}>MISSED</Text>
                          {!!when && <Text style={s.missedTime}>{when}</Text>}
                        </View>
                        <Text style={s.missedTitle}>{category}</Text>
                        <View style={s.liveMetaRow}>
                          {!!lga && <Text style={s.liveMetaItem}>📍 {lga}{location ? ` · ${location}` : ""}</Text>}
                          {!!budget && <Text style={s.liveBudget}>₦{Number(budget).toLocaleString()}</Text>}
                        </View>
                        <Text style={s.missedSub}>
                          This job's 10-minute response window closed before it was accepted.
                        </Text>
                        {isBasic && (
                          <TouchableOpacity style={s.missedUpgradeBtn} onPress={() => router.push("/plans")} activeOpacity={0.85}>
                            <Text style={s.missedUpgradeTxt}>👑 Upgrade to Premium to go online</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </>
              )
            )}

            {/* ── HISTORY ──────────────────────────────────────────────── */}
            {activeTab === "history" && (
              historyAlerts.length === 0 ? (
                <View style={s.center}>
                  <Text style={s.emptyEmoji}>📋</Text>
                  <Text style={s.emptyTitle}>No history yet</Text>
                  <Text style={s.emptySub}>Completed and cancelled jobs will appear here.</Text>
                </View>
              ) : (
                historyAlerts
                  .slice()
                  .sort((a, b) => (b.completed_at || b.id) > (a.completed_at || a.id) ? 1 : -1)
                  .map((job, i) => {
                    const isCompleted = job.status === "completed";
                    return (
                      <View key={job.id ?? i} style={[s.historyCard, { borderColor: isCompleted ? "#22c55e" : "#ef4444" }]}>
                        <View style={s.historyBadgeRow}>
                          <View style={[s.historyBadge, { backgroundColor: isCompleted ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.15)" }]}>
                            <Text style={[s.historyBadgeTxt, { color: isCompleted ? "#22c55e" : "#ef4444" }]}>
                              {isCompleted ? "✅ COMPLETED" : "✕ CANCELLED"}
                            </Text>
                          </View>
                        </View>
                        <Text style={s.liveTitle}>{job.title || job.category || "Job"}</Text>
                        {!!job.lga && <Text style={s.liveMetaItem}>📍 {job.lga}</Text>}
                        <Text style={s.historyTime}>
                          {job.completed_at ? `Completed: ${job.completed_at}` : (job.created_at || "")}
                        </Text>
                        {!isCompleted && !!job.reason && (
                          <Text style={s.historyReason}>Reason: {job.reason}</Text>
                        )}
                      </View>
                    );
                  })
              )
            )}
          </>
        )}
      </ScrollView>

      {/* ── Booking Alert Modal — unchanged ─────────────────────────────── */}
      {bookingAlert && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setBookingAlert(null)} statusBarTranslucent>
          <View style={bm.overlay}>
            <View style={bm.sheet}>
              <View style={bm.handle} />

              <View style={bm.headerRow}>
                <View style={bm.headerIcon}>
                  <Text style={{ fontSize: 28 }}>📅</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={bm.headerTitle}>New Booking Request</Text>
                  <Text style={bm.headerSub}>A customer wants to book you</Text>
                </View>
                <TouchableOpacity onPress={() => setBookingAlert(null)} style={bm.closeBtn}>
                  <Ionicons name="close" size={20} color="#888" />
                </TouchableOpacity>
              </View>

              <View style={bm.detailBox}>
                <View style={bm.detailRow}>
                  <Text style={bm.detailLabel}>CLIENT</Text>
                  <Text style={bm.detailValue}>{bookingAlert.client_name || "—"}</Text>
                </View>
                <View style={bm.detailRow}>
                  <Text style={bm.detailLabel}>TRADE</Text>
                  <Text style={[bm.detailValue, { color: "#f97316" }]}>{bookingAlert.trade || "—"}</Text>
                </View>
                <View style={bm.detailRow}>
                  <Text style={bm.detailLabel}>LOCATION</Text>
                  <Text style={[bm.detailValue, { color: "#22c55e" }]}>📍 {bookingAlert.lga || "Lagos"}</Text>
                </View>
                <View style={[bm.detailRow, { borderBottomWidth: 0 }]}>
                  <Text style={bm.detailLabel}>JOB DESC</Text>
                  <Text style={[bm.detailValue, { flex: 1, textAlign: "right" }]}>{bookingAlert.job_desc || "Not specified"}</Text>
                </View>
              </View>

              <View style={bm.privacyNote}>
                <Ionicons name="shield-checkmark" size={14} color="#a78bfa" />
                <Text style={bm.privacyTxt}>  Client contact shared by admin after you accept</Text>
              </View>

              <TouchableOpacity style={bm.acceptBtn} onPress={() => acceptBooking(bookingAlert)} activeOpacity={0.85}>
                <Ionicons name="logo-whatsapp" size={20} color="#fff" />
                <Text style={bm.acceptBtnTxt}>  Accept — Contact Admin</Text>
              </TouchableOpacity>

              <TouchableOpacity style={bm.declineBtn} onPress={() => declineBooking(bookingAlert)} activeOpacity={0.85}>
                <Text style={bm.declineBtnTxt}>Decline</Text>
              </TouchableOpacity>

              <Text style={bm.note}>Admin will share client details after confirming</Text>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root:            { flex: 1, backgroundColor: "#0d0d0d" },
  header:          { paddingTop: 56, paddingHorizontal: 20, paddingBottom: 12, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  headerTag:       { color: "#666", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 },
  title:           { color: "#fff", fontSize: 26, fontWeight: "900", marginTop: 2 },
  clearBtn:        { backgroundColor: "rgba(239,68,68,0.12)", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)" },
  clearBtnTxt:     { color: "#ef4444", fontSize: 12, fontWeight: "700" },

  tabRow:          { flexDirection: "row", marginHorizontal: 16, marginTop: 4, marginBottom: 10, backgroundColor: "#161616", borderRadius: 14, padding: 4, gap: 4, borderWidth: 1, borderColor: "#222" },
  tabBtn:          { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center" },
  tabBtnActive:    { backgroundColor: "#f97316" },
  tabBtnTxt:       { color: "#888", fontWeight: "700", fontSize: 13 },
  tabBtnTxtActive: { color: "#fff" },

  center:          { alignItems: "center", paddingTop: 80, paddingHorizontal: 30, gap: 12 },
  loadingTxt:      { color: "#888", fontSize: 14 },
  emptyEmoji:      { fontSize: 48 },
  emptyTitle:      { color: "#fff", fontSize: 18, fontWeight: "800" },
  emptySub:        { color: "#888", textAlign: "center", lineHeight: 20, fontSize: 14 },

  // Live cards
  liveCard:        { marginHorizontal: 16, marginTop: 10, backgroundColor: "#1a1508", borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: "#f97316" },
  liveCardTop:     { flexDirection: "row", alignItems: "center", marginBottom: 8, gap: 6 },
  liveDot:         { width: 8, height: 8, borderRadius: 4, backgroundColor: "#f97316" },
  liveBadgeTxt:    { color: "#f97316", fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  liveExpiry:      { color: "#facc15", fontSize: 12, fontWeight: "800" },
  liveTitle:       { color: "#fff", fontWeight: "900", fontSize: 17, marginBottom: 6 },
  liveMetaRow:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  liveMetaItem:    { color: "#ccc", fontSize: 13.5, fontWeight: "700" },
  liveBudget:      { color: "#22c55e", fontSize: 16, fontWeight: "900" },
  liveBtnRow:      { flexDirection: "row", gap: 10 },
  liveAcceptBtn:   { flex: 1, backgroundColor: "#22c55e", borderRadius: 12, paddingVertical: 14, alignItems: "center", justifyContent: "center" },
  liveAcceptTxt:   { color: "#fff", fontWeight: "800", fontSize: 14 },
  liveDeclineBtn:  { width: 48, backgroundColor: "rgba(239,68,68,0.12)", borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(239,68,68,0.35)" },
  liveDeclineTxt:  { color: "#ef4444", fontWeight: "900", fontSize: 16 },

  // Missed
  missedSummary:        { flexDirection: "row", marginHorizontal: 16, marginTop: 8, marginBottom: 4, backgroundColor: "#1a1a1a", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#2a2a2a", alignItems: "center" },
  missedSummaryNum:     { color: "#fff", fontSize: 20, fontWeight: "900", textAlign: "center" },
  missedSummaryLbl:     { color: "#888", fontSize: 11, textAlign: "center", marginTop: 2 },
  missedSummaryDivider: { width: 1, height: 32, backgroundColor: "#2a2a2a", marginHorizontal: 12 },
  missedCard:      { marginHorizontal: 16, marginTop: 10, backgroundColor: "#1a1a1a", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#2a2a2a" },
  missedCardTop:   { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  missedBadgeTxt:  { color: "#888", fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  missedTime:      { color: "#555", fontSize: 11 },
  missedTitle:     { color: "#fff", fontWeight: "900", fontSize: 16, marginBottom: 6 },
  missedSub:       { color: "#666", fontSize: 12, lineHeight: 17, marginTop: 4 },
  missedUpgradeBtn:{ marginTop: 12, backgroundColor: "rgba(249,115,22,0.1)", borderRadius: 12, paddingVertical: 12, alignItems: "center", borderWidth: 1, borderColor: "#f97316" },
  missedUpgradeTxt:{ color: "#f97316", fontWeight: "800", fontSize: 13 },

  // History
  historyCard:      { marginHorizontal: 16, marginTop: 10, backgroundColor: "#141414", borderRadius: 16, padding: 16, borderWidth: 1 },
  historyBadgeRow:  { flexDirection: "row", marginBottom: 8 },
  historyBadge:     { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  historyBadgeTxt:  { fontSize: 11, fontWeight: "800" },
  historyTime:      { color: "#888", fontSize: 12.5, fontWeight: "700", marginTop: 4 },
  historyReason:    { color: "#ef4444", fontSize: 12.5, marginTop: 4 },
});

const bm = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "flex-end" },
  sheet:        { backgroundColor: "#0f0f0f", borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingBottom: 40, paddingTop: 8, borderWidth: 1, borderColor: "#1e1e1e" },
  handle:       { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  headerRow:    { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 20 },
  headerIcon:   { width: 56, height: 56, borderRadius: 28, backgroundColor: "rgba(167,139,250,0.15)", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(167,139,250,0.3)" },
  headerTitle:  { color: "#fff", fontSize: 18, fontWeight: "900" },
  headerSub:    { color: "#888", fontSize: 12, marginTop: 2 },
  closeBtn:     { width: 34, height: 34, borderRadius: 17, backgroundColor: "#1a1a1a", alignItems: "center", justifyContent: "center" },
  detailBox:    { backgroundColor: "#1a1a1a", borderRadius: 16, marginBottom: 14, borderWidth: 1, borderColor: "#2a2a2a" },
  detailRow:    { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: "#2a2a2a" },
  detailLabel:  { color: "#555", fontSize: 11, fontWeight: "800", letterSpacing: 0.8 },
  detailValue:  { color: "#fff", fontSize: 14, fontWeight: "700" },
  privacyNote:  { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(167,139,250,0.08)", borderRadius: 10, padding: 12, marginBottom: 16, borderWidth: 1, borderColor: "rgba(167,139,250,0.2)" },
  privacyTxt:   { color: "#a78bfa", fontSize: 12, fontWeight: "600" },
  acceptBtn:    { backgroundColor: "#25D366", borderRadius: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", marginBottom: 10 },
  acceptBtnTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
  declineBtn:   { borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: "#2a2a2a", marginBottom: 12 },
  declineBtnTxt:{ color: "#ef4444", fontWeight: "700", fontSize: 15 },
  note:         { color: "#444", fontSize: 11, textAlign: "center" },
});