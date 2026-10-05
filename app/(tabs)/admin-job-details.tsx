import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../../services/context";

const API = "https://zuno.ng/api";

const C = {
  bg: "#080808", surface: "#111111", border: "#242424",
  purple: "#a78bfa", green: "#22c55e", amber: "#f59e0b",
  red: "#ef4444", blue: "#60a5fa", white: "#ffffff",
  grey1: "#cccccc", grey2: "#888888",
};

function statusColor(status: string) {
  switch (status) {
    case "sent":      return C.grey2;
    case "viewed":    return C.blue;
    case "accepted":  return C.green;
    case "declined":  return C.red;
    case "ignored":   return C.amber;
    default:          return C.grey2;
  }
}

function fmtTime(dateStr: string) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("en-NG", {
    month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

export default function AdminJobDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { adminToken } = useAuth();

  const [job,        setJob]        = useState<any>(null);
  const [artisans,   setArtisans]   = useState<any[]>([]);
  const [timeline,   setTimeline]   = useState<any[]>([]);
  const [loading,    setLoading]    = useState(true);

  useEffect(() => {
    if (!adminToken || !id) return;
    (async () => {
      try {
        const res  = await fetch(`${API}/admin/jobs/${id}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        const data = await res.json();
        if (data.success) {
          setJob(data.job);
          setArtisans(data.artisans_notified || []);
          setTimeline(data.timeline || []);
        }
      } catch {}
      setLoading(false);
    })();
  }, [adminToken, id]);

  if (loading) {
    return (
      <View style={[s.root, { alignItems: "center", justifyContent: "center" }]}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <ActivityIndicator color={C.purple} size="large" />
      </View>
    );
  }

  if (!job) {
    return (
      <View style={[s.root, { alignItems: "center", justifyContent: "center", padding: 24 }]}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <Ionicons name="alert-circle-outline" size={40} color={C.grey2} />
        <Text style={{ color: C.grey2, marginTop: 12 }}>Job not found</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 20 }}>
          <Text style={{ color: C.purple, fontWeight: "700" }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Job Details</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>

        {/* ── Job summary card ──────────────────────────────────────── */}
        <View style={s.card}>
          <View style={s.cardTopRow}>
            <Text style={s.jobId}>JOB #{job.id}</Text>
            <View style={[s.statusPill, { backgroundColor: statusColor(job.status === "assigned" ? "accepted" : job.status) + "22" }]}>
              <Text style={[s.statusPillTxt, { color: statusColor(job.status === "assigned" ? "accepted" : job.status) }]}>
                {job.status}
              </Text>
            </View>
          </View>
          <Text style={s.jobCategory}>{job.category}</Text>

          <View style={s.divider} />

          <View style={s.row}>
            <Text style={s.rowLabel}>Customer</Text>
            <Text style={s.rowValue}>{job.client_name || "—"}</Text>
          </View>
          {job.client_phone && (
            <TouchableOpacity style={s.row} onPress={() => Linking.openURL(`tel:${job.client_phone}`)}>
              <Text style={s.rowLabel}>Phone</Text>
              <Text style={[s.rowValue, { color: C.purple }]}>{job.client_phone}</Text>
            </TouchableOpacity>
          )}
          <View style={s.row}>
            <Text style={s.rowLabel}>Location</Text>
            <Text style={s.rowValue}>{job.location}</Text>
          </View>
          <View style={s.row}>
            <Text style={s.rowLabel}>Budget</Text>
            <Text style={[s.rowValue, { color: C.green }]}>₦{Number(job.budget || 0).toLocaleString()}</Text>
          </View>
          {job.description ? (
            <View style={s.row}>
              <Text style={s.rowLabel}>Description</Text>
              <Text style={[s.rowValue, { flex: 1, textAlign: "right" }]}>{job.description}</Text>
            </View>
          ) : null}
          <View style={s.row}>
            <Text style={s.rowLabel}>Posted</Text>
            <Text style={s.rowValue}>{fmtTime(job.created_at)}</Text>
          </View>
          {job.accepted_artisan_name && (
            <View style={s.row}>
              <Text style={s.rowLabel}>Assigned To</Text>
              <Text style={s.rowValue}>{job.accepted_artisan_name}</Text>
            </View>
          )}
        </View>

        {/* ── Artisans notified ─────────────────────────────────────── */}
        <Text style={s.sectionTitle}>Artisans Notified ({artisans.length})</Text>
        {artisans.length === 0 ? (
          <View style={s.emptyBox}>
            <Text style={s.emptyTxt}>No artisans were notified for this job</Text>
          </View>
        ) : (
          artisans.map((a, i) => (
            <View key={i} style={s.artisanRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.artisanName}>{a.full_name}</Text>
                <Text style={s.artisanMeta}>{a.category}</Text>
              </View>
              <View style={[s.statusPill, { backgroundColor: statusColor(a.status) + "22" }]}>
                <Text style={[s.statusPillTxt, { color: statusColor(a.status) }]}>{a.status}</Text>
              </View>
            </View>
          ))
        )}

        {/* ── Timeline ──────────────────────────────────────────────── */}
        <Text style={s.sectionTitle}>Activity Timeline</Text>
        {timeline.length === 0 ? (
          <View style={s.emptyBox}>
            <Text style={s.emptyTxt}>No timeline events yet</Text>
          </View>
        ) : (
          <View style={s.timeline}>
            {timeline.map((event, i) => (
              <View key={i} style={s.timelineRow}>
                <View style={s.timelineDotCol}>
                  <View style={s.timelineDot} />
                  {i < timeline.length - 1 && <View style={s.timelineLine} />}
                </View>
                <View style={{ flex: 1, paddingBottom: 16 }}>
                  <Text style={s.timelineTime}>{fmtTime(event.time)}</Text>
                  <Text style={s.timelineText}>{event.text}</Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingTop: 56, paddingHorizontal: 16, paddingBottom: 12,
  },
  backBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border,
  },
  headerTitle: { color: C.white, fontSize: 18, fontWeight: "800" },

  card: { backgroundColor: C.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.border, marginBottom: 20 },
  cardTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  jobId: { color: C.grey1, fontSize: 12, fontWeight: "700" },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusPillTxt: { fontSize: 11, fontWeight: "800", textTransform: "capitalize" },
  jobCategory: { color: C.white, fontSize: 20, fontWeight: "900", marginBottom: 12 },
  divider: { height: 1, backgroundColor: C.border, marginBottom: 8 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingVertical: 9 },
  rowLabel: { color: C.grey2, fontSize: 13 },
  rowValue: { color: C.white, fontSize: 13, fontWeight: "700", maxWidth: "65%", textAlign: "right" },

  sectionTitle: { color: C.white, fontSize: 16, fontWeight: "800", marginBottom: 10, marginTop: 6 },
  emptyBox: { backgroundColor: C.surface, borderRadius: 12, padding: 20, alignItems: "center", marginBottom: 20, borderWidth: 1, borderColor: C.border },
  emptyTxt: { color: C.grey2, fontSize: 13 },

  artisanRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    backgroundColor: C.surface, borderRadius: 12, padding: 14, marginBottom: 8,
    borderWidth: 1, borderColor: C.border,
  },
  artisanName: { color: C.white, fontSize: 14, fontWeight: "700" },
  artisanMeta: { color: C.grey2, fontSize: 12, marginTop: 2 },

  timeline: { marginBottom: 20 },
  timelineRow: { flexDirection: "row", gap: 12 },
  timelineDotCol: { alignItems: "center" },
  timelineDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.purple, marginTop: 3 },
  timelineLine: { width: 2, flex: 1, backgroundColor: C.border, marginTop: 4 },
  timelineTime: { color: C.grey2, fontSize: 11, marginBottom: 2 },
  timelineText: { color: C.grey1, fontSize: 13, lineHeight: 19 },
});