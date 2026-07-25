import { Ionicons } from "@expo/vector-icons";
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
import { useAuth } from "../services/context";
import { socketService } from "../services/socketService";

const API      = "https://zuno.ng/api";
const ADMIN_WA = "2348144202404";

export default function AlertsScreen() {
  const { artisanToken } = useAuth();
  const [alerts,     setAlerts]     = useState<any[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [clearing,   setClearing]   = useState(false);

  // ── NEW: booking modal state ──────────────────────────────────────────────
  const [bookingAlert, setBookingAlert] = useState<any>(null);

  useEffect(() => {
    fetchAlerts();

    // Existing job alert listener — unchanged
    const unsub = socketService.onJobAlert((job: any) => {
      console.log("[Alerts] Realtime alert received:", job.job_id);
      setAlerts(prev => {
        const exists = prev.find(a => String(a.id) === String(job.job_id));
        if (exists) return prev;
        return [{
          id:         job.job_id,
          title:      job.title || job.category,
          message:    job.message,
          lga:        job.lga,
          budget:     job.budget,
          type:       "job",
          read:       false,
          created_at: new Date().toLocaleTimeString(),
        }, ...prev];
      });
    });

    // ── NEW: booking alert listener ────────────────────────────────────────
    const unsubBooking = socketService.onNewBooking((booking: any) => {
      console.log("[Alerts] New booking received:", booking.booking_id);
      // Show the booking modal immediately
      setBookingAlert(booking);
      // Also add to alerts list
      setAlerts(prev => [{
        id:         `booking_${booking.booking_id}`,
        title:      `📅 New Booking — ${booking.trade || "Service Request"}`,
        message:    `${booking.client_name} needs ${booking.trade} in ${booking.lga}`,
        lga:        booking.lga,
        budget:     null,
        type:       "booking",
        read:       false,
        created_at: new Date().toLocaleTimeString(),
        booking,
      }, ...prev]);
    });

    const interval = setInterval(fetchAlerts, 60000);

    return () => {
      unsub();
      unsubBooking();
      clearInterval(interval);
    };
  }, []);

  const fetchAlerts = async () => {
    try {
      const res  = await fetch(`${API}/artisan/alerts`, {
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
      const data = await res.json();
      setAlerts(Array.isArray(data.alerts) ? data.alerts : Array.isArray(data) ? data : []);
    } catch {}
    setLoading(false);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchAlerts();
    setRefreshing(false);
  };

  const deleteAlert = (id: any) => {
    Alert.alert("Delete Alert", "Remove this alert?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: async () => {
          setAlerts(prev => prev.filter(a => a.id !== id));
          try {
            await fetch(`${API}/artisan/alerts/${id}`, {
              method:  "DELETE",
              headers: { Authorization: `Bearer ${artisanToken}` },
            });
          } catch {}
        },
      },
    ]);
  };

  const clearAll = () => {
    Alert.alert("Clear All Alerts", "Remove all your alerts permanently?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear All", style: "destructive",
        onPress: async () => {
          setClearing(true);
          setAlerts([]);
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

  // ── NEW: Accept booking → WhatsApp admin ─────────────────────────────────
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

  // ── NEW: Decline booking → update status ─────────────────────────────────
  const declineBooking = async (booking: any) => {
    try {
      await fetch(`${API}/booking/${booking.booking_id}/status`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ status: "cancelled" }),
      });
    } catch {}
    setBookingAlert(null);
    setAlerts(prev => prev.filter(a => a.id !== `booking_${booking.booking_id}`));
  };

  const iconFor  = (t: string) =>
    t === "job" ? "🔔" : t === "booking" ? "📅" : t === "accepted" ? "✅" : t === "warning" ? "⚠️" : "ℹ️";
  const colorFor = (t: string) =>
    t === "job" ? "#f97316" : t === "booking" ? "#a78bfa" : t === "accepted" ? "#22c55e" : t === "warning" ? "#facc15" : "#3b82f6";
  const unread   = alerts.filter(a => !a.read).length;

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d0d" />
      <View style={s.header}>
        <Text style={s.title}>Alerts</Text>
        <View style={s.headerRight}>
          {unread > 0 && (
            <View style={s.badge}>
              <Text style={s.badgeTxt}>{unread > 99 ? "99+" : unread} new</Text>
            </View>
          )}
          {alerts.length > 0 && (
            <TouchableOpacity style={s.clearBtn} onPress={clearAll} disabled={clearing}>
              {clearing
                ? <ActivityIndicator color="#ef4444" size="small" />
                : <Text style={s.clearBtnTxt}>🗑 Clear All</Text>
              }
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#f97316" />}>

        {loading ? (
          <View style={s.center}>
            <ActivityIndicator color="#f97316" size="large" />
            <Text style={s.loadingTxt}>Loading alerts...</Text>
          </View>
        ) : alerts.length === 0 ? (
          <View style={s.center}>
            <Text style={s.emptyEmoji}>🔕</Text>
            <Text style={s.emptyTitle}>No Alerts Yet</Text>
            <Text style={s.emptySub}>Go online to start receiving job alerts near you.</Text>
          </View>
        ) : (
          alerts.map((a, i) => (
            <View key={a.id ?? i} style={s.cardWrap}>
              <TouchableOpacity
                activeOpacity={a.type === "booking" ? 0.8 : 1}
                onPress={() => a.type === "booking" && a.booking && setBookingAlert(a.booking)}>
                <View style={[s.card, !a.read && s.cardUnread, a.type === "booking" && s.cardBooking]}>
                  <View style={[s.iconBox, { backgroundColor: colorFor(a.type) + "22" }]}>
                    <Text style={s.iconTxt}>{iconFor(a.type)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={s.cardTop}>
                      <Text style={s.alertTitle}>{a.title || a.service || a.category || "New Alert"}</Text>
                      {!a.read && <View style={s.dot} />}
                    </View>
                    <Text style={s.alertMsg}>{a.message || a.description || ""}</Text>
                    {(a.lga || a.budget) && (
                      <Text style={s.alertMeta}>
                        {a.lga ? `📍 ${a.lga}` : ""}
                        {a.budget ? `  ·  ₦${Number(a.budget).toLocaleString()}` : ""}
                      </Text>
                    )}
                    <Text style={s.alertTime}>{a.time || a.created_at || ""}</Text>
                    {/* Tap hint for booking alerts */}
                    {a.type === "booking" && (
                      <Text style={{ color: "#a78bfa", fontSize: 11, fontWeight: "700", marginTop: 4 }}>
                        Tap to Accept or Decline →
                      </Text>
                    )}
                  </View>
                  <TouchableOpacity style={s.deleteBtn} onPress={() => deleteAlert(a.id)}>
                    <Text style={s.deleteBtnTxt}>✕</Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            </View>
          ))
        )}

        {alerts.length > 0 && (
          <View style={s.footer}>
            <Text style={s.footerTxt}>⚡ Realtime · Tap ✕ to delete</Text>
          </View>
        )}
      </ScrollView>

      {/* ── NEW: Booking Alert Modal ────────────────────────────────────── */}
      {bookingAlert && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setBookingAlert(null)} statusBarTranslucent>
          <View style={bm.overlay}>
            <View style={bm.sheet}>
              <View style={bm.handle} />

              {/* Header */}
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

              {/* Details — NO phone number shown */}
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

              {/* Privacy note */}
              <View style={bm.privacyNote}>
                <Ionicons name="shield-checkmark" size={14} color="#a78bfa" />
                <Text style={bm.privacyTxt}>  Client contact shared by admin after you accept</Text>
              </View>

              {/* Buttons */}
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
  root:         { flex: 1, backgroundColor: "#0d0d0d" },
  header:       { paddingTop: 56, paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: "#1e1e1e", flexDirection: "row", alignItems: "center" },
  title:        { color: "#fff", fontSize: 22, fontWeight: "900", flex: 1 },
  headerRight:  { flexDirection: "row", alignItems: "center", gap: 8 },
  badge:        { backgroundColor: "#f97316", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  badgeTxt:     { color: "#fff", fontSize: 12, fontWeight: "700" },
  clearBtn:     { backgroundColor: "rgba(239,68,68,0.12)", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)" },
  clearBtnTxt:  { color: "#ef4444", fontSize: 12, fontWeight: "700" },
  center:       { alignItems: "center", paddingTop: 80, paddingHorizontal: 30, gap: 12 },
  loadingTxt:   { color: "#888", fontSize: 14 },
  emptyEmoji:   { fontSize: 48 },
  emptyTitle:   { color: "#fff", fontSize: 18, fontWeight: "800" },
  emptySub:     { color: "#888", textAlign: "center", lineHeight: 20, fontSize: 14 },
  cardWrap:     { paddingHorizontal: 16, paddingTop: 10 },
  card:         { flexDirection: "row", padding: 16, backgroundColor: "#1a1a1a", borderRadius: 14, borderWidth: 1, borderColor: "#2a2a2a", gap: 12, alignItems: "center" },
  cardUnread:   { borderLeftWidth: 3, borderLeftColor: "#f97316" },
  cardBooking:  { borderLeftWidth: 3, borderLeftColor: "#a78bfa", backgroundColor: "#1a1226" },
  cardTop:      { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  iconBox:      { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  iconTxt:      { fontSize: 20 },
  alertTitle:   { color: "#fff", fontWeight: "700", fontSize: 14, flex: 1 },
  dot:          { width: 8, height: 8, borderRadius: 4, backgroundColor: "#f97316" },
  alertMsg:     { color: "#aaa", fontSize: 13, lineHeight: 18, marginBottom: 4 },
  alertMeta:    { color: "#22c55e", fontSize: 12, marginBottom: 4 },
  alertTime:    { color: "#555", fontSize: 12 },
  deleteBtn:    { width: 32, height: 32, borderRadius: 16, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center" },
  deleteBtnTxt: { color: "#fff", fontSize: 14, fontWeight: "900" },
  footer:       { margin: 16, marginTop: 20, backgroundColor: "#1a1a1a", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "#2a2a2a" },
  footerTxt:    { color: "#555", fontSize: 12, lineHeight: 18, textAlign: "center" },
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