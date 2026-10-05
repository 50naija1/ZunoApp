import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const API = "https://zuno.ng/api";
const PURPLE = "#8B5CF6";

// ─── Promotion Performance Modal ───────────────────────────────────────────
// Now generic across ANY promotion (Featured Artisan or a service listing),
// any status — not just the single preloaded active Featured Artisan promo.
// If `promotion.analytics` is already attached (the dashboard's preload
// case), it's used as-is with zero extra network calls. If not (e.g. opened
// from MyAdsScreen's list, which doesn't preload analytics for every row),
// it's fetched here via GET /api/promotions/:id/analytics — the same
// endpoint that already works for any promotion_type.
export default function PerformanceScreen({
  visible,
  onClose,
  promotion,
}: {
  visible: boolean;
  onClose: () => void;
  promotion: any;
}) {
  const insets = useSafeAreaInsets();
  const [analytics, setAnalytics] = useState<any>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  useEffect(() => {
    if (!visible || !promotion) return;

    if (promotion.analytics) {
      setAnalytics(promotion.analytics);
      return;
    }

    if (!promotion.id) return;
    setLoadingAnalytics(true);
    fetch(`${API}/promotions/${promotion.id}/analytics`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success) setAnalytics(data.data);
      })
      .catch(() => {})
      .finally(() => setLoadingAnalytics(false));
  }, [visible, promotion?.id]);

  if (!promotion) return null;

  const a = analytics || {};
  const expiresDate = promotion.expires_at ? new Date(promotion.expires_at) : null;
  const startDate = promotion.starts_at ? new Date(promotion.starts_at) : null;
  const daysLeft = expiresDate
    ? Math.max(0, Math.ceil((expiresDate.getTime() - Date.now()) / 86400000))
    : null;

  const impressions = a.impressions ?? 0;
  const profileViews = a.profile_views ?? 0;
  const chatClicks = a.chat_clicks ?? 0;
  const jobEnquiries = a.job_enquiries ?? 0;
  const saves = a.saves ?? 0;

  const clickRate = impressions > 0 ? ((profileViews / impressions) * 100).toFixed(1) : "0.0";

  const fmtDate = (d: Date | null) =>
    d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";

  // Real status, derived the same way FeaturedArtisanCard already does it —
  // no more assuming every promotion opened here is Active.
  const isLive =
    promotion.status === "active" &&
    promotion.payment_status === "successful" &&
    (!expiresDate || expiresDate.getTime() > Date.now());
  const isPending = promotion.payment_status === "pending_verification";
  const isRejected = promotion.payment_status === "rejected";

  const statusMeta = isLive
    ? { dot: "#22c55e", label: "Active", color: "#22c55e" }
    : isPending
    ? { dot: "#eab308", label: "Payment Verification Pending", color: "#eab308" }
    : isRejected
    ? { dot: "#666", label: "Payment Could Not Be Verified", color: "#888" }
    : { dot: "#666", label: "Expired", color: "#888" };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={st.root}>
        <StatusBar barStyle="light-content" />
        <View style={[st.topBar, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={onClose} style={st.backBtn} activeOpacity={0.8}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={st.topBarTitle}>Promotion Performance</Text>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {/* ── Status Card ── */}
          <View style={st.statusCard}>
            <View style={st.statusRow}>
              <View style={[st.dot, { backgroundColor: statusMeta.dot }]} />
              <Text style={[st.statusTxt, { color: statusMeta.color }]}>{statusMeta.label}</Text>
              {isLive && daysLeft !== null && (
                <View style={st.daysBadge}>
                  <Text style={st.daysBadgeTxt}>{daysLeft}</Text>
                  <Text style={st.daysBadgeLbl}>Days Left</Text>
                </View>
              )}
            </View>
            <Text style={st.metaTxt}>
              {promotion.title || promotion.category} • {promotion.location || promotion.lga}
            </Text>

            <View style={st.dateRow}>
              <View style={st.dateBox}>
                <Text style={st.dateLabel}>START</Text>
                <Text style={st.dateValue}>{fmtDate(startDate)}</Text>
              </View>
              <View style={st.dateBox}>
                <Text style={st.dateLabel}>EXPIRES</Text>
                <Text style={st.dateValue}>{fmtDate(expiresDate)}</Text>
              </View>
            </View>
          </View>

          {/* ── Analytics ── */}
          <Text style={st.sectionLabel}>Promotion Analytics</Text>
          {loadingAnalytics ? (
            <ActivityIndicator color={PURPLE} style={{ marginVertical: 30 }} />
          ) : (
            <>
              <View style={st.statsGrid}>
                <View style={st.statCard}>
                  <Ionicons name="eye-outline" size={18} color={PURPLE} />
                  <Text style={st.statNum}>{impressions.toLocaleString()}</Text>
                  <Text style={st.statLbl}>Impressions</Text>
                </View>
                <View style={st.statCard}>
                  <Ionicons name="person-outline" size={18} color={PURPLE} />
                  <Text style={st.statNum}>{profileViews.toLocaleString()}</Text>
                  <Text style={st.statLbl}>Profile Views</Text>
                </View>
                <View style={st.statCard}>
                  <Ionicons name="chatbubble-ellipses-outline" size={18} color={PURPLE} />
                  <Text style={st.statNum}>{chatClicks.toLocaleString()}</Text>
                  <Text style={st.statLbl}>Chat Clicks</Text>
                </View>
                <View style={st.statCard}>
                  <Ionicons name="briefcase-outline" size={18} color={PURPLE} />
                  <Text style={st.statNum}>{jobEnquiries.toLocaleString()}</Text>
                  <Text style={st.statLbl}>Job Enquiries</Text>
                </View>
                <View style={st.statCard}>
                  <Ionicons name="bookmark-outline" size={18} color={PURPLE} />
                  <Text style={st.statNum}>{saves.toLocaleString()}</Text>
                  <Text style={st.statLbl}>Saves</Text>
                </View>
                <View style={st.statCard}>
                  <Ionicons name="trending-up-outline" size={18} color={PURPLE} />
                  <Text style={st.statNum}>{clickRate}%</Text>
                  <Text style={st.statLbl}>Click Rate</Text>
                </View>
              </View>

              <Text style={st.footNote}>
                Click rate is the share of impressions that led to a profile view. Numbers update as customers see
                and interact with your ad.
              </Text>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0a0a0a" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: "#0a0a0a",
    borderBottomWidth: 1,
    borderBottomColor: "#1a1a1a",
  },
  backBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: "#161616", alignItems: "center", justifyContent: "center" },
  topBarTitle: { color: "#fff", fontSize: 17, fontWeight: "800" },

  statusCard: { backgroundColor: "#1a0f2e", borderRadius: 16, padding: 18, borderWidth: 1.5, borderColor: "#8B5CF6", marginTop: 16, marginBottom: 24 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusTxt: { fontWeight: "800", fontSize: 14, flex: 1 },
  daysBadge: { backgroundColor: "rgba(139,92,246,0.15)", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, alignItems: "center", borderWidth: 1, borderColor: "#8B5CF6" },
  daysBadgeTxt: { color: "#A78BFA", fontWeight: "900", fontSize: 15 },
  daysBadgeLbl: { color: "#888", fontSize: 9 },
  metaTxt: { color: "#ccc", fontSize: 13, fontWeight: "600", marginBottom: 14 },
  dateRow: { flexDirection: "row", gap: 10 },
  dateBox: { flex: 1, backgroundColor: "rgba(255,255,255,0.03)", borderRadius: 10, padding: 12 },
  dateLabel: { color: "#666", fontSize: 10, fontWeight: "800", letterSpacing: 0.6, marginBottom: 4 },
  dateValue: { color: "#fff", fontSize: 13, fontWeight: "700" },

  sectionLabel: { color: "#888", fontSize: 12, fontWeight: "800", letterSpacing: 0.5, marginBottom: 12, textTransform: "uppercase" },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 20 },
  statCard: {
    width: "31%",
    backgroundColor: "#161616",
    borderRadius: 14,
    padding: 14,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#222",
    gap: 6,
  },
  statNum: { color: "#fff", fontWeight: "900", fontSize: 17 },
  statLbl: { color: "#777", fontSize: 10, textAlign: "center" },

  footNote: { color: "#555", fontSize: 12, lineHeight: 18, textAlign: "center", paddingHorizontal: 8 },
});