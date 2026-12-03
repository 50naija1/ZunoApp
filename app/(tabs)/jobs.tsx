import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import RatingPopup from "../../components/RatingPopup";
import { useAuth } from "../../services/context";
import { socketService } from "../../services/socketService";
import { useRatingPrompt } from "../../services/useRatingPrompt";

const API = "https://zuno.ng/api";

/**
 * ────────────────────────────────────────────────────────────────────────────
 * BACKEND FIELDS THIS SCREEN CAN USE ONCE THEY EXIST (not invented, not shown
 * until the API actually returns them):
 *
 *   job_ref            -> formatted reference e.g. ZN-20260921-48291
 *   completed_at        -> ISO timestamp, needed for the 30-day rolling history
 *   accepted_at / started_at -> needed for the Job Timeline section
 *   work_summary        -> free text written by artisan/customer
 *   rating               -> per-job customer rating
 *   job_value            -> ₦ value of completed job (for monthly stats)
 *   cancellation_reason  -> already collected client-side on cancel, but must
 *                           be persisted and returned back on the job object
 *
 * The monthly stats card, 30-day rolling expiry, and Premium insights section
 * from the spec all depend on these existing server-side and are intentionally
 * left out of this file until they're available — showing them now would mean
 * showing fake numbers, which the spec explicitly forbids.
 * ────────────────────────────────────────────────────────────────────────────
 */

const CANCEL_REASONS = [
  { icon: "💰", label: "We could not agree on the price" },
  { icon: "🙅", label: "The customer no longer needs the service" },
  { icon: "🚫", label: "The artisan is unavailable" },
  { icon: "📝", label: "The job details have changed" },
  { icon: "📅", label: "The appointment cannot be completed" },
  { icon: "❓", label: "The wrong service was requested" },
  { icon: "✏️", label: "Other" },
];

type TabKey = "active" | "completed" | "cancelled";

// ─── Complete Job Modal ───────────────────────────────────────────────────────
function CompleteJobModal({ visible, jobTitle, onConfirm, onCancel }: {
  visible: boolean; jobTitle: string;
  onConfirm: (amount: string) => void; onCancel: () => void;
}) {
  const [amount, setAmount] = useState("");
  const scaleAnim = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    if (visible) {
      Animated.spring(scaleAnim, {
        toValue: 1, useNativeDriver: true, tension: 120, friction: 8
      }).start();
    } else {
      scaleAnim.setValue(0.9);
    }
  }, [visible]);

  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent>
      <View style={m.overlay}>
        <Animated.View style={[m.sheet, { transform: [{ scale: scaleAnim }] }]}>
          <Text style={m.emoji}>✅</Text>
          <Text style={m.title}>Mark Job as Complete?</Text>
          <Text style={m.sub}>
            This will notify the customer that <Text style={{ color: "#fff", fontWeight: "700" }}>{jobTitle}</Text> is done and prompt them to leave a review.{"\n\n"}Make sure the work is fully finished before confirming.
          </Text>
             <TextInput
            value={amount}
            onChangeText={t => setAmount(t.replace(/[^0-9]/g, ""))}
            keyboardType="numeric"
            placeholder="Final price in ₦ (optional)"
            placeholderTextColor="#666"
            style={{ width: "100%", backgroundColor: "#111", borderRadius: 12, borderWidth: 1, borderColor: "#333", color: "#fff", fontSize: 15, padding: 14, marginBottom: 14 }}
          />
          <TouchableOpacity style={m.confirmBtn} onPress={() => { onConfirm(amount); setAmount(""); }} activeOpacity={0.85}>
            <Text style={m.confirmBtnTxt}>✅ Yes, Job is Complete</Text>
          </TouchableOpacity>
          <TouchableOpacity style={m.cancelBtn} onPress={onCancel} activeOpacity={0.85}>
            <Text style={m.cancelBtnTxt}>Not Yet — Go Back</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Cancel Job Modal ─────────────────────────────────────────────────────────
function CancelJobModal({ visible, jobTitle, onConfirm, onClose }: {
  visible: boolean; jobTitle: string;
  onConfirm: (reason: string, note: string) => void; onClose: () => void;
}) {
  const [selected, setSelected] = useState<string>("");
  const [custom,   setCustom]   = useState("");

  const handleConfirm = () => {
    if (!selected) return;
    onConfirm(selected, custom.trim());
    setSelected("");
    setCustom("");
  };

  const canSubmit = selected !== "";

  return (
    <Modal transparent visible={visible} animationType="slide" statusBarTranslucent>
      <View style={cm.overlay}>
        <View style={cm.sheet}>
          <View style={cm.handle} />
          <Text style={cm.emoji}>❌</Text>
          <Text style={cm.title}>Cancel This Job?</Text>
          <Text style={cm.sub}>
            Cancelling: <Text style={{ color: "#fff", fontWeight: "700" }}>{jobTitle}</Text>{"\n"}
            Please select a reason. The customer will be notified.
          </Text>

          <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
            {CANCEL_REASONS.map((r, i) => (
              <TouchableOpacity
                key={i}
                style={[cm.reasonRow, selected === r.label && cm.reasonRowSelected]}
                onPress={() => setSelected(r.label)}
                activeOpacity={0.8}>
                <View style={[cm.radio, selected === r.label && cm.radioSelected]}>
                  {selected === r.label && <View style={cm.radioDot} />}
                </View>
                <Text style={cm.reasonIcon}>{r.icon}</Text>
                <Text style={[cm.reasonTxt, selected === r.label && cm.reasonTxtSelected]}>
                  {r.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <TextInput
            style={cm.textInput}
            placeholder="Describe your reason (optional)..."
            placeholderTextColor="#555"
            multiline
            numberOfLines={3}
            value={custom}
            onChangeText={setCustom}
          />

          <TouchableOpacity
            style={[cm.submitBtn, !canSubmit && cm.submitBtnOff]}
            onPress={handleConfirm}
            disabled={!canSubmit}
            activeOpacity={0.85}>
            <Text style={cm.submitBtnTxt}>Cancel This Job</Text>
          </TouchableOpacity>

          <TouchableOpacity style={cm.goBackBtn} onPress={onClose} activeOpacity={0.85}>
            <Text style={cm.goBackTxt}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Active Job Warning Modal ─────────────────────────────────────────────────
function ActiveJobWarningModal({ visible, onStayOffline, onGoOnline }: {
  visible: boolean; onStayOffline: () => void; onGoOnline: () => void;
}) {
  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent>
      <View style={m.overlay}>
        <View style={[m.sheet, { borderColor: "#f97316" }]}>
          <Text style={m.emoji}>⚠️</Text>
          <Text style={m.title}>Active Job In Progress</Text>
          <Text style={m.sub}>
            You still have an active job. Going online may allow more job requests.{"\n\n"}
            <Text style={{ color: "#ef4444", fontWeight: "700" }}>
              Repeated no-shows or abandoned jobs may lead to temporary account suspension.
            </Text>
          </Text>
          <TouchableOpacity style={m.confirmBtn} onPress={onGoOnline} activeOpacity={0.85}>
            <Text style={m.confirmBtnTxt}>Go Online Anyway</Text>
          </TouchableOpacity>
          <TouchableOpacity style={m.cancelBtn} onPress={onStayOffline} activeOpacity={0.85}>
            <Text style={m.cancelBtnTxt}>Stay Offline</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Upgrade Bottom Sheet ─────────────────────────────────────────────────────
const WHATSAPP_NUMBER = "2349164096900";
function UpgradeSheet({ visible, job, artisan, onClose }: {
  visible: boolean; job: any; artisan: any; onClose: () => void;
}) {
  const openWhatsApp = () => {
    const msg = encodeURIComponent(
      `Hello Zuno! 👋\n\nI want to upgrade to *Premium Plan* (₦12,000/mo) to accept jobs.\n\nMy details:\n- Name: ${artisan?.full_name || "—"}\n- Phone: ${artisan?.phone || "—"}\n- Category: ${artisan?.category || "—"}\n- LGA: ${artisan?.lga || "—"}\n\nPlease confirm my subscription. Thank you!`
    );
    Linking.openURL(`https://wa.me/${WHATSAPP_NUMBER}?text=${msg}`);
    onClose();
  };

  return (
    <Modal transparent visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <TouchableOpacity style={up.overlay} activeOpacity={1} onPress={onClose}>
        <View style={up.sheet}>
          <View style={up.handle} />
          <Text style={up.lockEmoji}>🔒</Text>
          <Text style={up.title}>Premium Feature</Text>
          <Text style={up.sub}>
            Upgrade to accept this job and all future jobs in real time.
          </Text>

          {job && (
            <View style={up.jobPreview}>
              <Text style={up.jobPreviewTitle}>
                {job.title || job.category || "New Job"}
              </Text>
              <View style={up.jobPreviewMeta}>
                {!!job.lga && (
                  <Text style={up.jobPreviewLga}>📍 {job.lga}</Text>
                )}
                {!!job.budget && (
                  <Text style={up.jobPreviewBudget}>
                    ₦{Number(job.budget).toLocaleString()}
                  </Text>
                )}
              </View>
            </View>
          )}

          <View style={up.features}>
            {[
              "🔔 Real-time job alerts instantly",
              "⏱️ 10 minutes to accept each job",
              "🏆 Priority over Basic artisans",
              "✅ Verified badge on profile",
            ].map((f, i) => (
              <View key={i} style={up.featureRow}>
                <Text style={up.featureTxt}>{f}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity style={up.whatsappBtn} onPress={openWhatsApp} activeOpacity={0.85}>
            <Text style={up.whatsappBtnTxt}>💬 Upgrade via WhatsApp — ₦12,000/mo</Text>
          </TouchableOpacity>
          <TouchableOpacity style={up.laterBtn} onPress={onClose}>
            <Text style={up.laterTxt}>Maybe later</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── Job Details Modal ────────────────────────────────────────────────────────
// Only ever renders fields that are actually present on the job object.
// No invented timestamps, no invented work summary, no invented customer data.
function JobDetailsModal({ visible, job, onClose }: {
  visible: boolean; job: any; onClose: () => void;
}) {
  if (!job) return null;

  const statusMeta: Record<string, { emoji: string; label: string; color: string }> = {
    completed: { emoji: "✅", label: "COMPLETED", color: "#22c55e" },
    cancelled: { emoji: "❌", label: "CANCELLED", color: "#ef4444" },
    accepted:  { emoji: "🔧", label: "ACTIVE",    color: "#f97316" },
  };
  const meta = statusMeta[job.status] || { emoji: "📋", label: (job.status || "JOB").toUpperCase(), color: "#888" };

  // Timeline only shows steps that have a real timestamp behind them.
  const timelineSteps = [
    { key: "created_at",     label: "Request received" },
    { key: "accepted_at",    label: "Job accepted" },
    { key: "started_at",     label: "Work started" },
    { key: "completed_at",   label: "Job completed" },
    { key: "cancelled_at",   label: "Job cancelled" },
  ].filter(step => !!job[step.key]);

  return (
    <Modal transparent visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={dm.overlay}>
        <View style={dm.sheet}>
          <View style={dm.handle} />
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={dm.header}>JOB DETAILS</Text>

            <View style={[dm.statusBadge, { backgroundColor: `${meta.color}22`, borderColor: meta.color }]}>
              <Text style={[dm.statusBadgeTxt, { color: meta.color }]}>{meta.emoji} {meta.label}</Text>
            </View>

            <Text style={dm.jobTitle}>{job.title || job.category || "Job"}</Text>

            {!!(job.job_ref || job.id) && (
              <View style={dm.refRow}>
                <Text style={dm.refLabel}>Job ID</Text>
                <Text style={dm.refValue}>{job.job_ref || job.id}</Text>
              </View>
            )}

            {!!job.lga && <Text style={dm.metaLine}>📍 {job.lga}</Text>}
            {!!job.created_at && <Text style={dm.metaLine}>🕒 Requested: {job.created_at}</Text>}
            {!!job.budget && <Text style={dm.metaLine}>₦{Number(job.budget).toLocaleString()}</Text>}

            {/* Privacy: no customer phone/contact is ever rendered here, even if present on the object */}
            {job.status !== "cancelled" && (
              <>
                <Text style={dm.sectionLabel}>WORK SUMMARY</Text>
                <Text style={dm.summaryTxt}>
                  {job.work_summary ? job.work_summary : "No work summary was added."}
                </Text>
              </>
            )}

            {job.status === "cancelled" && !!job.reason && (
              <>
                <Text style={dm.sectionLabel}>CANCELLATION REASON</Text>
                <Text style={dm.summaryTxt}>{job.reason}</Text>
              </>
            )}

            {timelineSteps.length > 0 && (
              <>
                <Text style={dm.sectionLabel}>JOB TIMELINE</Text>
                {timelineSteps.map(step => (
                  <View key={step.key} style={dm.timelineRow}>
                    <Text style={dm.timelineCheck}>✓</Text>
                    <Text style={dm.timelineLabel}>{step.label}</Text>
                    <Text style={dm.timelineTime}>{job[step.key]}</Text>
                  </View>
                ))}
              </>
            )}
          </ScrollView>

          <TouchableOpacity style={dm.closeBtn} onPress={onClose} activeOpacity={0.85}>
            <Text style={dm.closeBtnTxt}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Jobs Screen ──────────────────────────────────────────────────────────────
export default function JobsScreen() {
  const { artisanToken, artisanData, refreshArtisanData } = useAuth();
  const router = useRouter();
  const rating = useRatingPrompt("artisan", artisanToken);

  const [jobs,         setJobs]         = useState<any[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [refreshing,   setRefreshing]   = useState(false);
  const [accepting,    setAccepting]    = useState<string | null>(null);
  const [completing,   setCompleting]   = useState<string | null>(null);
  const [cancelling,   setCancelling]   = useState<string | null>(null);
  const [clearing,     setClearing]     = useState(false);

  // Modal states
  const [completeModal, setCompleteModal] = useState<{ visible: boolean; jobId: string; jobTitle: string }>({ visible: false, jobId: "", jobTitle: "" });
  const [cancelModal,   setCancelModal]   = useState<{ visible: boolean; jobId: string; jobTitle: string }>({ visible: false, jobId: "", jobTitle: "" });
  const [activeJobModal, setActiveJobModal] = useState(false);
  const [detailsJob, setDetailsJob] = useState<any>(null);

  // NEW: which tab is showing — Active (pending + accepted), Completed, Cancelled
  const [activeTab, setActiveTab] = useState<TabKey>("active");

  // Active job tracking
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [isOnline,    setIsOnline]    = useState(false);
  const pendingToggleRef = useRef<boolean>(false);

  // free_access=1 means paid plan, free_access=0 means basic
  const isBasicPlan = artisanData?.subscription_plan !== 'premium';
  const [upgradeSheet, setUpgradeSheet] = useState<{ visible: boolean; job: any }>({ visible: false, job: null });

  // Load active job from storage on mount
  useEffect(() => {
    AsyncStorage.getItem("zuno_active_job").then(val => {
      if (val) setActiveJobId(val);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!artisanToken) { setLoading(false); return; }
    fetchJobs();
    const unsub = socketService.onJobAlert((job: any) => {
      setJobs(prev => {
        const exists = prev.find(j => String(j.id) === String(job.job_id));
        if (exists) return prev;
        return [{
          id: job.job_id, title: job.title, category: job.category,
          lga: job.lga, budget: job.budget, status: "pending",
          created_at: new Date().toLocaleTimeString(),
        }, ...prev];
      });
    });
    const interval = setInterval(fetchJobs, 30000);
    return () => { unsub(); clearInterval(interval); };
  }, [artisanToken]);

  const fetchJobs = async () => {
    if (!artisanToken) return;
    try {
      const res  = await fetch(`${API}/artisan/alerts`, {
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
      if (res.status === 401) { setJobs([]); setLoading(false); return; }
      const data = await res.json();
      let list: any[] = data.alerts || data.jobs || [];
      try {
        const r2 = await fetch(`${API}/chat-requests/artisan/jobs`, { headers: { Authorization: `Bearer ${artisanToken}` } });
        const d2 = await r2.json();
        if (d2.success && Array.isArray(d2.jobs)) {
          const ids = new Set(d2.jobs.map((j: any) => String(j.id)));
          list = [...d2.jobs, ...list.filter((j: any) => !ids.has(String(j.id)))];
        }
      } catch {}
      setJobs(list);
    } catch {}
    setLoading(false);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchJobs();
    setRefreshing(false);
  };

  const acceptJob = async (jobId: string) => {
    if (!artisanToken) return;
    setAccepting(jobId);
    try {
      const res  = await fetch(`${API}/artisan/jobs/${jobId}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
      });

      const data = await res.json();
      if (res.ok) {
        // Set as active job
        setActiveJobId(jobId);
        await AsyncStorage.setItem("zuno_active_job", jobId);
        fetchJobs();
        await refreshArtisanData();
      }
    } catch {}
    setAccepting(null);
  };

    // ── Job progress (tracking stage) ─────────────────────────────────────────
  const [stageBusy, setStageBusy] = useState<string | null>(null);

  const STAGE_NEXT: Record<string, { stage: string; label: string }[]> = {
    accepted:          [{ stage: "on_the_way", label: "🚗 On the way" }],
    on_the_way:        [{ stage: "arrived", label: "📍 Arrived" }],
    arrived:           [{ stage: "working", label: "🔧 Start work" }],
    working:           [{ stage: "getting_materials", label: "🧰 Getting materials" }],
    getting_materials: [{ stage: "returning", label: "↩️ Returning" }],
    returning:         [{ stage: "working", label: "🔧 Back to work" }],
  };

  const STAGE_TEXT: Record<string, string> = {
    accepted: "Accepted",
    on_the_way: "On the way",
    arrived: "Arrived",
    working: "Working",
    getting_materials: "Getting materials",
    returning: "Returning",
  };

  const updateStage = async (jobId: string, stage: string) => {
    if (!artisanToken || stageBusy) return;
    setStageBusy(jobId);
    try {
      const res  = await fetch(`${API}/jobs/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ job_id: jobId, stage }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setJobs(prev => prev.map(j => String(j.id) === String(jobId) ? { ...j, tracking_stage: stage } : j));
      } else {
        Alert.alert("Could not update", data.message || "Please try again.");
      }
    } catch {
      Alert.alert("Could not update", "Check your internet connection and try again.");
    }
    setStageBusy(null);
  };

  // ── Complete Job (UNCHANGED LOGIC — do not modify) ────────────────────────
  const showCompleteModal = (jobId: string, jobTitle: string) => {
    setCompleteModal({ visible: true, jobId, jobTitle });
  };

  const confirmComplete = async (amount: string = "") => {
    const { jobId } = completeModal;
    setCompleteModal(p => ({ ...p, visible: false }));
    setCompleting(jobId);
    try {
      const isChat = !!jobs.find(j => String(j.id) === String(jobId))?.chat_request;
      const res  = await fetch(isChat ? `${API}/chat-requests/job/${jobId}/complete` : `${API}/jobs/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ job_id: jobId, artisan_id: artisanData?.id, amount: Number(amount) > 0 ? Number(amount) : undefined }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (res.ok && data.success) {
        if (data.rating_request) rating.openFromCompletion({ ...data.rating_request, show_now: true });
        rating.check();
        setActiveJobId(null);
        await AsyncStorage.removeItem("zuno_active_job");
        fetchJobs();
        await refreshArtisanData();
      } else {
        Alert.alert("Could not complete", data.message || "Please try again.");
      }
    } catch {}
    setCompleting(null);
  };

  // ── Cancel Job (UNCHANGED LOGIC — do not modify) ──────────────────────────
  const showCancelModal = (jobId: string, jobTitle: string) => {
    setCancelModal({ visible: true, jobId, jobTitle });
  };

  const confirmCancelJob = async (reason: string, note: string = "") => {
    const { jobId } = cancelModal;
    setCancelModal(p => ({ ...p, visible: false }));
    setCancelling(jobId);
    try {
      const isChat = !!jobs.find(j => String(j.id) === String(jobId))?.chat_request;
      const res  = await fetch(isChat ? `${API}/chat-requests/job/${jobId}/cancel` : `${API}/jobs/artisan-cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify(isChat ? { reason, note } : { job_id: jobId, artisan_id: artisanData?.id, reason }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        // Clear active job
        setActiveJobId(null);
        await AsyncStorage.removeItem("zuno_active_job");
        fetchJobs();
        await refreshArtisanData();
      }
    } catch {}
    setCancelling(null);
  };

  const deleteJob = (id: any) => {
    setJobs(prev => prev.filter(j => j.id !== id));
    fetch(`${API}/artisan/alerts/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${artisanToken}` },
    }).catch(() => {});
  };

  const clearAll = async () => {
    setClearing(true);
    setJobs([]);
    try {
      await fetch(`${API}/artisan/alerts/clear/all`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
    } catch {}
    setClearing(false);
  };

  const pendingJobs   = jobs.filter(j => j.status !== "accepted" && j.status !== "completed" && j.status !== "cancelled");
  const acceptedJobs  = jobs.filter(j => j.status === "accepted");
  const completedJobs = jobs.filter(j => j.status === "completed");
  const cancelledJobs = jobs.filter(j => j.status === "cancelled");

  const tabCounts: Record<TabKey, number> = {
    active: pendingJobs.length + acceptedJobs.length,
    completed: completedJobs.length,
    cancelled: cancelledJobs.length,
  };

  if (!artisanToken) {
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor="#f97316" />
        <View style={s.header}>
          <Text style={s.headerTag}>MY JOBS</Text>
          <Text style={s.headerTitle}>Job History</Text>
        </View>
        <View style={s.center}>
          <Text style={s.emptyEmoji}>🔒</Text>
          <Text style={s.emptyTitle}>Not Logged In</Text>
          <Text style={s.emptySub}>Please log in as an artisan to see your job alerts.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor="#f97316" />

      {/* Modals */}
       <RatingPopup
        visible={!!rating.current}
        item={rating.current}
        raterRole="artisan"
        submitting={rating.submitting}
        success={rating.success}
        error={rating.error}
        onClose={rating.dismiss}
        onSubmit={rating.submit}
      />
      <CompleteJobModal
        visible={completeModal.visible}
        jobTitle={completeModal.jobTitle}
        onConfirm={confirmComplete}
        onCancel={() => setCompleteModal(p => ({ ...p, visible: false }))}
      />
      <CancelJobModal
        visible={cancelModal.visible}
        jobTitle={cancelModal.jobTitle}
        onConfirm={confirmCancelJob}
        onClose={() => setCancelModal(p => ({ ...p, visible: false }))}
      />
      <ActiveJobWarningModal
        visible={activeJobModal}
        onStayOffline={() => setActiveJobModal(false)}
        onGoOnline={() => {
          setActiveJobModal(false);
          // Proceed with going online
          socketService.emitToggle(artisanData?.id, 1);
        }}
      />
      <UpgradeSheet
        visible={upgradeSheet.visible}
        job={upgradeSheet.job}
        artisan={artisanData}
        onClose={() => setUpgradeSheet({ visible: false, job: null })}
      />
      <JobDetailsModal
        visible={!!detailsJob}
        job={detailsJob}
        onClose={() => setDetailsJob(null)}
      />

      <View style={s.header}>
        <View>
          <Text style={s.headerTag}>JOBS</Text>
          <Text style={s.headerTitle}>Job History</Text>
          <Text style={s.headerSub}>Manage your active jobs and recent work.</Text>
        </View>
        <View style={s.headerRight}>
          {jobs.length > 0 && (
            <TouchableOpacity style={s.clearBtn} onPress={clearAll} disabled={clearing}>
              {clearing
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={s.clearBtnTxt}>🗑 Clear</Text>}
            </TouchableOpacity>
          )}
          <TouchableOpacity style={s.refreshBtn} onPress={onRefresh}>
            <Text style={s.refreshTxt}>🔄 Refresh</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Tabs ── */}
      <View style={s.tabRow}>
        {(["active", "completed", "cancelled"] as TabKey[]).map(tab => (
          <TouchableOpacity
            key={tab}
            style={[s.tabBtn, activeTab === tab && s.tabBtnActive]}
            onPress={() => setActiveTab(tab)}
            activeOpacity={0.85}>
            <Text style={[s.tabBtnTxt, activeTab === tab && s.tabBtnTxtActive]}>
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
              {tabCounts[tab] > 0 ? ` (${tabCounts[tab]})` : ""}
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
            <Text style={s.loadingTxt}>Loading jobs...</Text>
          </View>
        ) : (
          <>
            {/* ── ACTIVE TAB: new alerts + accepted jobs, toggle/cancel unchanged ── */}
            {activeTab === "active" && (
              <>
                {pendingJobs.length === 0 && acceptedJobs.length === 0 && (
                  <View style={s.center}>
                    <Text style={s.emptyEmoji}>📋</Text>
                    <Text style={s.emptyTitle}>No Active Jobs</Text>
                    <Text style={s.emptySub}>You're all caught up. Stay available to receive new job requests.</Text>
                  </View>
                )}

                {pendingJobs.length > 0 && (
                  <>
                    <Text style={s.sectionLabel}>NEW ALERTS</Text>
                    {pendingJobs.map((job: any, i: number) => (
                      <View key={job.id ?? i} style={[s.card, s.cardNew]}>
                        <View style={s.cardTop}>
                          <Text style={s.jobTitle}>{job.title || job.category || "New Job"}</Text>
                          <View style={s.badgeNew}><Text style={s.badgeNewTxt}>NEW</Text></View>
                          <TouchableOpacity style={s.deleteBtn} onPress={() => deleteJob(job.id)}>
                            <Text style={s.deleteBtnTxt}>✕</Text>
                          </TouchableOpacity>
                        </View>
                        {!!job.description && <Text style={s.jobDesc}>{job.description}</Text>}
                        <View style={s.metaRow}>
                          {!!job.lga && <Text style={s.metaItem}>📍 {job.lga}</Text>}
                          {!!job.budget && <Text style={s.metaBudget}>₦{Number(job.budget).toLocaleString()}</Text>}
                        </View>
                        <Text style={s.jobTime}>{job.created_at || "Just now"}</Text>

                        {isBasicPlan ? (
                          <TouchableOpacity
                            style={s.upgradeBtn}
                            onPress={() => setUpgradeSheet({ visible: true, job })}
                            activeOpacity={0.85}>
                            <Text style={s.upgradeBtnTxt}>🔒 Upgrade to Accept This Job →</Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            style={s.acceptBtn}
                            onPress={() => acceptJob(String(job.id))}
                            disabled={accepting === String(job.id)}
                            activeOpacity={0.85}>
                            {accepting === String(job.id)
                              ? <ActivityIndicator color="#fff" />
                              : <Text style={s.acceptBtnTxt}>✅ Accept Job →</Text>}
                          </TouchableOpacity>
                        )}
                      </View>
                    ))}
                  </>
                )}

                {acceptedJobs.length > 0 && (
                  <>
                    <Text style={s.sectionLabel}>ACTIVE JOBS</Text>
                    {acceptedJobs.map((job: any, i: number) => (
                      <View key={job.id ?? i} style={[s.card, s.cardAccepted]}>
                        <View style={s.cardTop}>
                          <Text style={s.jobTitle}>{job.title || job.category || "Job"}</Text>
                          <View style={s.badgeAccepted}><Text style={s.badgeAcceptedTxt}>✓ Active</Text></View>
                          <TouchableOpacity style={s.deleteBtnGreen} onPress={() => deleteJob(job.id)}>
                            <Text style={s.deleteBtnTxt}>✕</Text>
                          </TouchableOpacity>
                        </View>
                        {!!job.description && <Text style={s.jobDesc}>{job.description}</Text>}
                        <View style={s.metaRow}>
                          {!!job.lga && <Text style={s.metaItem}>📍 {job.lga}</Text>}
                          {!!job.budget && <Text style={s.metaBudget}>₦{Number(job.budget).toLocaleString()}</Text>}
                        </View>
                        <Text style={s.jobTime}>{job.created_at || "Just now"}</Text>

                                                {/* Job progress — one allowed next step at a time */}
                        <View style={{ marginBottom: 10 }}>
                          <Text style={s.completeToggleSub}>
                            Job progress: {STAGE_TEXT[job.tracking_stage || "accepted"] || "Accepted"}
                          </Text>
                          {(STAGE_NEXT[job.tracking_stage || "accepted"] || []).map(n => (
                            <TouchableOpacity
                              key={n.stage}
                              style={[s.acceptBtn, { marginTop: 8 }, stageBusy === String(job.id) && { opacity: 0.6 }]}
                              onPress={() => updateStage(String(job.id), n.stage)}
                              disabled={stageBusy === String(job.id)}
                              activeOpacity={0.85}>
                              {stageBusy === String(job.id)
                                ? <ActivityIndicator color="#fff" />
                                : <Text style={s.acceptBtnTxt}>{n.label}</Text>}
                            </TouchableOpacity>
                          ))}
                        </View>

                        {/* Complete Toggle Row — EXACT same logic/handlers as before */}
                        <View style={s.completeToggleRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.completeToggleLabel}>Mark Job Complete</Text>
                            <Text style={s.completeToggleSub}>Toggle ON when job is done</Text>
                          </View>
                          <Switch
                            value={completing === String(job.id)}
                            onValueChange={(val) => {
                              if (val) showCompleteModal(String(job.id), job.title || job.category || "Job");
                            }}
                            trackColor={{ false: "#333", true: "#22c55e" }}
                            thumbColor="#fff"
                            disabled={completing === String(job.id)}
                          />
                        </View>

                        <TouchableOpacity
                          style={[s.cancelJobBtn, cancelling === String(job.id) && s.cancelJobBtnOff]}
                          onPress={() => showCancelModal(String(job.id), job.title || job.category || "Job")}
                          disabled={cancelling === String(job.id)}
                          activeOpacity={0.85}>
                          {cancelling === String(job.id)
                            ? <ActivityIndicator color="#ef4444" size="small" />
                            : <Text style={s.cancelJobBtnTxt}>❌ Cancel Job</Text>}
                        </TouchableOpacity>
                      </View>
                    ))}
                  </>
                )}
              </>
            )}

            {/* ── COMPLETED TAB ── */}
            {activeTab === "completed" && (
              completedJobs.length === 0 ? (
                <View style={s.center}>
                  <Text style={s.emptyEmoji}>✅</Text>
                  <Text style={s.emptyTitle}>No Completed Jobs Yet</Text>
                  <Text style={s.emptySub}>Your completed jobs will appear here.</Text>
                </View>
              ) : (
                <>
                  {completedJobs
                    .slice()
                    .sort((a, b) => (b.completed_at || b.id) > (a.completed_at || a.id) ? 1 : -1)
                    .map((job: any, i: number) => (
                    <View key={job.id ?? i} style={[s.card, s.cardCompleted]}>
                      <View style={s.completedBadgeRow}>
                        <View style={s.badgeCompletedSolid}><Text style={s.badgeCompletedSolidTxt}>✅ COMPLETED</Text></View>
                      </View>
                      <Text style={s.jobTitle}>{job.title || job.category || "Job"}</Text>
                      {!!job.lga && <Text style={s.metaItem}>📍 {job.lga}</Text>}
                      {!!(job.job_ref || job.id) && (
                        <Text style={s.jobRefTxt}>Job ID: {job.job_ref || job.id}</Text>
                      )}
                      <Text style={s.jobTime}>
                        {job.completed_at ? `Completed: ${job.completed_at}` : (job.created_at || "")}
                      </Text>
                      <TouchableOpacity onPress={() => setDetailsJob(job)} activeOpacity={0.7}>
                        <Text style={s.viewDetailsTxt}>View Details →</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                  <Text style={s.historyNotice}>
                    Your job history shows recent completed work. Customer contact details are never shown here.
                  </Text>
                </>
              )
            )}

            {/* ── CANCELLED TAB ── */}
            {activeTab === "cancelled" && (
              cancelledJobs.length === 0 ? (
                <View style={s.center}>
                  <Text style={s.emptyEmoji}>❌</Text>
                  <Text style={s.emptyTitle}>No Cancelled Jobs</Text>
                  <Text style={s.emptySub}>Cancelled jobs will appear here.</Text>
                </View>
              ) : (
                cancelledJobs.map((job: any, i: number) => (
                  <View key={job.id ?? i} style={[s.card, s.cardCancelled]}>
                    <View style={s.cardTop}>
                      <Text style={s.jobTitle}>{job.title || job.category || "Job"}</Text>
                      <View style={s.badgeCancelled}><Text style={s.badgeCancelledTxt}>✕ Cancelled</Text></View>
                      <TouchableOpacity style={s.deleteBtn} onPress={() => deleteJob(job.id)}>
                        <Text style={s.deleteBtnTxt}>✕</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={s.metaRow}>
                      {!!job.lga && <Text style={s.metaItem}>📍 {job.lga}</Text>}
                      {!!job.budget && <Text style={s.metaBudget}>₦{Number(job.budget).toLocaleString()}</Text>}
                    </View>
                    <Text style={s.jobTime}>{job.created_at || "Just now"}</Text>
                    {!!job.reason && (
                      <Text style={s.cancelReasonTxt}>Reason: {job.reason}</Text>
                    )}
                    <TouchableOpacity onPress={() => setDetailsJob(job)} activeOpacity={0.7}>
                      <Text style={s.viewDetailsTxt}>View Details →</Text>
                    </TouchableOpacity>
                  </View>
                ))
              )
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const m = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", justifyContent: "center", alignItems: "center", padding: 24 },
  sheet:        { backgroundColor: "#1a1a1a", borderRadius: 24, padding: 28, width: "100%", borderWidth: 1.5, borderColor: "#22c55e", alignItems: "center" },
  emoji:        { fontSize: 52, marginBottom: 14 },
  title:        { color: "#fff", fontSize: 20, fontWeight: "800", marginBottom: 10, textAlign: "center" },
  sub:          { color: "#888", fontSize: 14, lineHeight: 22, textAlign: "center", marginBottom: 24 },
  confirmBtn:   { width: "100%", backgroundColor: "#22c55e", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10 },
  confirmBtnTxt:{ color: "#fff", fontWeight: "800", fontSize: 16 },
  cancelBtn:    { width: "100%", backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: "#333" },
  cancelBtnTxt: { color: "#888", fontWeight: "600", fontSize: 15 },
});

const cm = StyleSheet.create({
  overlay:           { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", justifyContent: "flex-end" },
  sheet:             { backgroundColor: "#1a1a1a", borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingBottom: 36, paddingHorizontal: 20, paddingTop: 12, maxHeight: "88%" },
  handle:            { width: 40, height: 4, backgroundColor: "#333", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  emoji:             { fontSize: 44, textAlign: "center", marginBottom: 10 },
  title:             { color: "#fff", fontSize: 20, fontWeight: "800", textAlign: "center", marginBottom: 6 },
  sub:               { color: "#888", fontSize: 13, lineHeight: 20, textAlign: "center", marginBottom: 16 },
  reasonRow:         { flexDirection: "row", alignItems: "center", backgroundColor: "#111", borderRadius: 14, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: "#222", gap: 12 },
  reasonRowSelected: { borderColor: "#f97316", backgroundColor: "rgba(249,115,22,0.08)" },
  radio:             { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#444", alignItems: "center", justifyContent: "center" },
  radioSelected:     { borderColor: "#f97316" },
  radioDot:          { width: 10, height: 10, borderRadius: 5, backgroundColor: "#f97316" },
  reasonIcon:        { fontSize: 18 },
  reasonTxt:         { color: "#aaa", fontSize: 14, flex: 1 },
  reasonTxtSelected: { color: "#fff", fontWeight: "700" },
  textInput:         { backgroundColor: "#111", borderRadius: 14, padding: 14, color: "#fff", fontSize: 14, borderWidth: 1, borderColor: "#333", marginTop: 8, marginBottom: 16, minHeight: 80, textAlignVertical: "top" },
  submitBtn:         { backgroundColor: "rgba(239,68,68,0.15)", borderRadius: 14, paddingVertical: 16, alignItems: "center", borderWidth: 1.5, borderColor: "#ef4444", marginBottom: 10 },
  submitBtnOff:      { opacity: 0.4 },
  submitBtnTxt:      { color: "#ef4444", fontWeight: "800", fontSize: 16 },
  goBackBtn:         { backgroundColor: "rgba(255,255,255,0.05)", borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: "#333" },
  goBackTxt:         { color: "#888", fontWeight: "600", fontSize: 15 },
});

// ─── Job Details Modal Styles ─────────────────────────────────────────────────
const dm = StyleSheet.create({
  overlay:         { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", justifyContent: "flex-end" },
  sheet:           { backgroundColor: "#151515", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 30, maxHeight: "85%" },
  handle:          { width: 40, height: 4, backgroundColor: "#333", borderRadius: 2, alignSelf: "center", marginBottom: 14 },
  header:          { color: "#555", fontSize: 11, fontWeight: "800", letterSpacing: 1.5, marginBottom: 10 },
  statusBadge:     { alignSelf: "flex-start", borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 12 },
  statusBadgeTxt:  { fontWeight: "800", fontSize: 12 },
  jobTitle:        { color: "#fff", fontSize: 20, fontWeight: "900", marginBottom: 10 },
  refRow:          { flexDirection: "row", justifyContent: "space-between", backgroundColor: "#0d0d0d", borderRadius: 10, padding: 10, marginBottom: 10 },
  refLabel:        { color: "#888", fontSize: 13 },
  refValue:        { color: "#fff", fontSize: 13, fontWeight: "700" },
  metaLine:        { color: "#ccc", fontSize: 14, marginBottom: 6 },
  sectionLabel:    { color: "#555", fontSize: 11, fontWeight: "800", letterSpacing: 1.2, marginTop: 18, marginBottom: 8 },
  summaryTxt:      { color: "#ccc", fontSize: 14, lineHeight: 21 },
  timelineRow:     { flexDirection: "row", alignItems: "center", marginBottom: 8, gap: 8 },
  timelineCheck:   { color: "#22c55e", fontWeight: "900" },
  timelineLabel:   { color: "#ddd", fontSize: 13, flex: 1 },
  timelineTime:    { color: "#888", fontSize: 12 },
  closeBtn:        { backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 14, paddingVertical: 14, alignItems: "center", marginTop: 18, borderWidth: 1, borderColor: "#333" },
  closeBtnTxt:     { color: "#ccc", fontWeight: "700", fontSize: 15 },
});

const s = StyleSheet.create({
  root:              { flex: 1, backgroundColor: "#111" },
  header:            { backgroundColor: "#f97316", paddingTop: 52, paddingBottom: 18, paddingHorizontal: 20, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  headerTag:         { color: "rgba(255,255,255,0.75)", fontSize: 11, fontWeight: "800", letterSpacing: 1.5 },
  headerTitle:       { color: "#fff", fontSize: 28, fontWeight: "900", marginTop: 2 },
  headerSub:         { color: "rgba(255,255,255,0.85)", fontSize: 12, marginTop: 4 },
  headerRight:       { flexDirection: "row", gap: 8, alignItems: "center" },
  clearBtn:          { backgroundColor: "rgba(0,0,0,0.2)", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: "rgba(255,255,255,0.3)" },
  clearBtnTxt:       { color: "#fff", fontSize: 12, fontWeight: "700" },
  refreshBtn:        { backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  refreshTxt:        { color: "#fff", fontSize: 13, fontWeight: "600" },
  // ── Tabs ──
  tabRow:            { flexDirection: "row", marginHorizontal: 16, marginTop: 14, backgroundColor: "#1a1a1a", borderRadius: 14, padding: 4, gap: 4 },
  tabBtn:            { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: "center" },
  tabBtnActive:      { backgroundColor: "#f97316" },
  tabBtnTxt:         { color: "#888", fontWeight: "700", fontSize: 13 },
  tabBtnTxtActive:   { color: "#fff" },
  center:            { alignItems: "center", paddingTop: 80, paddingHorizontal: 30, gap: 12 },
  loadingTxt:        { color: "#888", fontSize: 14 },
  emptyEmoji:        { fontSize: 48 },
  emptyTitle:        { color: "#fff", fontSize: 18, fontWeight: "800" },
  emptySub:          { color: "#888", textAlign: "center", lineHeight: 20, fontSize: 14 },
  sectionLabel:      { color: "#555", fontSize: 11, fontWeight: "800", letterSpacing: 1.5, marginHorizontal: 16, marginTop: 20, marginBottom: 6 },
  card:              { marginHorizontal: 16, marginTop: 8, borderRadius: 16, padding: 16, borderWidth: 1 },
  cardNew:           { backgroundColor: "#1a1a1a", borderColor: "#f97316" },
  cardAccepted:      { backgroundColor: "#0d1a0d", borderColor: "#22c55e" },
  cardCompleted:     { backgroundColor: "#0d1a1a", borderColor: "#22c55e" },
  cardCancelled:     { backgroundColor: "#1a0d0d", borderColor: "#ef4444" },
  cardTop:           { flexDirection: "row", alignItems: "center", marginBottom: 8, gap: 8 },
  jobTitle:          { color: "#fff", fontWeight: "900", fontSize: 18, flex: 1 },
  badgeNew:          { backgroundColor: "#f97316", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeNewTxt:       { color: "#fff", fontSize: 11, fontWeight: "800" },
  badgeAccepted:     { backgroundColor: "rgba(34,197,94,0.15)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeAcceptedTxt:  { color: "#22c55e", fontSize: 11, fontWeight: "700" },
  completedBadgeRow: { flexDirection: "row", marginBottom: 8 },
  badgeCompletedSolid:    { backgroundColor: "rgba(34,197,94,0.15)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeCompletedSolidTxt: { color: "#22c55e", fontSize: 11, fontWeight: "800" },
  badgeCancelled:    { backgroundColor: "rgba(239,68,68,0.15)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  badgeCancelledTxt: { color: "#ef4444", fontSize: 11, fontWeight: "700" },
  deleteBtn:         { width: 28, height: 28, borderRadius: 14, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center" },
  deleteBtnGreen:    { width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(239,68,68,0.8)", alignItems: "center", justifyContent: "center" },
  deleteBtnTxt:      { color: "#fff", fontSize: 12, fontWeight: "900" },
  jobDesc:           { color: "#aaa", fontSize: 13, lineHeight: 20, marginBottom: 10 },
  metaRow:           { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  metaItem:          { color: "#fff", fontSize: 15, fontWeight: "800" },
  metaBudget:        { color: "#22c55e", fontSize: 18, fontWeight: "900" },
  jobTime:           { color: "#888", fontSize: 13, fontWeight: "700", marginBottom: 6 },
  jobRefTxt:         { color: "#666", fontSize: 12, marginBottom: 6 },
  viewDetailsTxt:    { color: "#f97316", fontSize: 13, fontWeight: "800", textAlign: "right", marginTop: 4 },
  cancelReasonTxt:   { color: "#ef4444", fontSize: 13, marginBottom: 6 },
  historyNotice:     { color: "#555", fontSize: 12, textAlign: "center", marginHorizontal: 24, marginTop: 16, lineHeight: 18 },
  acceptBtn:         { backgroundColor: "#f97316", borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  acceptBtnTxt:      { color: "#fff", fontWeight: "800", fontSize: 15 },
  upgradeBtn:        { backgroundColor: "rgba(249,115,22,0.08)", borderRadius: 12, paddingVertical: 14, alignItems: "center", borderWidth: 1.5, borderColor: "#f97316" },
  upgradeBtnTxt:     { color: "#f97316", fontWeight: "800", fontSize: 15 },
  completeToggleRow: { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.03)", borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: "#1a3a1a" },
  completeToggleLabel:{ color: "#fff", fontWeight: "800", fontSize: 14 },
  completeToggleSub: { color: "#555", fontSize: 11, marginTop: 2 },
  cancelJobBtn:      { backgroundColor: "rgba(239,68,68,0.08)", borderRadius: 12, paddingVertical: 13, alignItems: "center", borderWidth: 1, borderColor: "rgba(239,68,68,0.3)" },
  cancelJobBtnOff:   { opacity: 0.5 },
  cancelJobBtnTxt:   { color: "#ef4444", fontWeight: "800", fontSize: 14 },
});

// ─── Upgrade Sheet Styles ─────────────────────────────────────────────────────
const up = StyleSheet.create({
  overlay:          { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "flex-end" },
  sheet:            { backgroundColor: "#161616", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 44, borderWidth: 1, borderColor: "#2a2a2a", borderBottomWidth: 0 },
  handle:           { width: 44, height: 4, backgroundColor: "#333", borderRadius: 2, alignSelf: "center", marginBottom: 24 },
  lockEmoji:        { fontSize: 40, textAlign: "center", marginBottom: 10 },
  title:            { color: "#fff", fontWeight: "900", fontSize: 22, textAlign: "center", marginBottom: 8 },
  sub:              { color: "#888", fontSize: 14, textAlign: "center", lineHeight: 22, marginBottom: 20 },
  jobPreview:       { backgroundColor: "#1a1a1a", borderRadius: 14, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: "#f97316" },
  jobPreviewTitle:  { color: "#fff", fontWeight: "900", fontSize: 17, marginBottom: 8 },
  jobPreviewMeta:   { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  jobPreviewLga:    { color: "#fff", fontWeight: "800", fontSize: 15 },
  jobPreviewBudget: { color: "#22c55e", fontWeight: "900", fontSize: 18 },
  features:         { backgroundColor: "#0d0d0d", borderRadius: 14, padding: 16, marginBottom: 20, gap: 10 },
  featureRow:       { flexDirection: "row", alignItems: "center" },
  featureTxt:       { color: "#ccc", fontSize: 14, fontWeight: "700" },
  whatsappBtn:      { backgroundColor: "#25D366", borderRadius: 14, paddingVertical: 17, alignItems: "center", marginBottom: 12, elevation: 8, shadowColor: "#25D366", shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  whatsappBtnTxt:   { color: "#fff", fontWeight: "900", fontSize: 15 },
  laterBtn:         { paddingVertical: 14, alignItems: "center" },
  laterTxt:         { color: "#555", fontSize: 14 },
});