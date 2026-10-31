// app/admin-password-resets.tsx
// Admin screen: pending artisan password reset requests, live, with Approve / Reject.

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Linking,
    Platform,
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

const API = "https://zuno.ng/api/password-reset";
const ORANGE = "#FF6B00";

type ResetReq = {
  id: number;
  artisan_id: number;
  full_name: string;
  phone: string | null;
  email: string | null;
  category: string | null;
  created_at: string;
};

function timeAgo(dateStr: string) {
  const m = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)}h ago`;
}

function ask(title: string, message: string, okLabel: string, destructive: boolean, onOk: () => void) {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: okLabel, style: destructive ? "destructive" : "default", onPress: onOk },
  ]);
}

export default function AdminPasswordResets() {
  const router = useRouter();
  const { adminToken } = useAuth();
  const [requests, setRequests] = useState<ResetReq[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}/admin/pending`, { headers: { Authorization: `Bearer ${adminToken}` } });
      const data = await res.json();
      if (data.success) setRequests(data.requests || []);
    } catch {}
  }, [adminToken]);

  useEffect(() => {
    if (!adminToken) return;
    socketService.authAdmin(adminToken);
    load().finally(() => setLoading(false));
    const offNew = socketService.onResetNew(() => load());
    const offDone = socketService.onResetResolved((d: any) => {
      setRequests(prev => prev.filter(r => r.id !== d?.id));
    });
    return () => { offNew(); offDone(); };
  }, [adminToken]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const decide = async (r: ResetReq, action: "approve" | "reject") => {
    setBusyId(r.id);
    try {
      const res = await fetch(`${API}/admin/${r.id}/${action}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) {
        setRequests(prev => prev.filter(x => x.id !== r.id));
      } else {
        Alert.alert("Not done", data.message || "Please try again.");
        load();
      }
    } catch {
      Alert.alert("No connection", "Check your internet and try again.");
    }
    setBusyId(null);
  };

  const approve = (r: ResetReq) =>
    ask(
      "Approve this reset?",
      `Have you confirmed that ${r.full_name} really asked for this? Call them first. Approving lets whoever is on their waiting screen set a new password.`,
      "Approve",
      false,
      () => decide(r, "approve")
    );

  const reject = (r: ResetReq) =>
    ask("Reject this request?", `${r.full_name} will see that the request was declined.`, "Reject", true, () => decide(r, "reject"));

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Password resets</Text>
          <Text style={s.sub}>{requests.length === 0 ? "No requests waiting" : `${requests.length} waiting for you`}</Text>
        </View>
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={ORANGE} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={ORANGE} />}
          showsVerticalScrollIndicator={false}>
          {requests.length === 0 ? (
            <View style={s.empty}>
              <Ionicons name="shield-checkmark-outline" size={38} color="#55534f" />
              <Text style={s.emptyTitle}>All clear</Text>
              <Text style={s.emptySub}>New requests appear here instantly. Pull down to refresh.</Text>
            </View>
          ) : (
            requests.map(r => (
              <View key={r.id} style={s.card}>
                <View style={s.cardTop}>
                  <View style={s.avatar}><Ionicons name="person" size={20} color="#fff" /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{r.full_name}</Text>
                    <Text style={s.meta} numberOfLines={1}>{r.category || "Artisan"}  ·  {timeAgo(r.created_at)}</Text>
                  </View>
                </View>

                <View style={s.infoBox}>
                  <Text style={s.infoRow}>Phone: <Text style={s.infoVal}>{r.phone || "Not set"}</Text></Text>
                  <Text style={s.infoRow}>Email: <Text style={s.infoVal}>{r.email || "Not set"}</Text></Text>
                </View>

                {!!r.phone && (
                  <TouchableOpacity style={s.callBtn} onPress={() => Linking.openURL(`tel:${r.phone}`)} activeOpacity={0.8}>
                    <Ionicons name="call-outline" size={17} color={ORANGE} />
                    <Text style={s.callTxt}>Call to confirm</Text>
                  </TouchableOpacity>
                )}

                <View style={s.btnRow}>
                  <TouchableOpacity style={s.rejectBtn} onPress={() => reject(r)} disabled={busyId === r.id} activeOpacity={0.8}>
                    <Text style={s.rejectTxt}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.approveBtn} onPress={() => approve(r)} disabled={busyId === r.id} activeOpacity={0.85}>
                    {busyId === r.id ? <ActivityIndicator color="#0a0a0a" /> : <Text style={s.approveTxt}>Approve</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root:       { flex: 1, backgroundColor: "#0a0a0a" },
  header:     { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 56, paddingHorizontal: 16, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.08)" },
  backBtn:    { width: 40, height: 40, borderRadius: 12, backgroundColor: "#141414", borderWidth: 1, borderColor: "rgba(255,255,255,0.08)", alignItems: "center", justifyContent: "center" },
  title:      { color: "#f8f5f0", fontSize: 20, fontWeight: "800" },
  sub:        { color: "#8f8c86", fontSize: 12.5, marginTop: 2 },
  center:     { flex: 1, alignItems: "center", justifyContent: "center" },
  empty:      { alignItems: "center", padding: 40, gap: 8, marginTop: 40 },
  emptyTitle: { color: "#f8f5f0", fontSize: 17, fontWeight: "800" },
  emptySub:   { color: "#8f8c86", fontSize: 13, textAlign: "center", lineHeight: 19 },
  card:       { backgroundColor: "#141414", borderRadius: 18, borderWidth: 1, borderColor: "rgba(255,92,0,0.32)", padding: 16, marginBottom: 14 },
  cardTop:    { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  avatar:     { width: 42, height: 42, borderRadius: 21, backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" },
  name:       { color: "#f8f5f0", fontSize: 16, fontWeight: "800" },
  meta:       { color: "#8f8c86", fontSize: 12.5, marginTop: 2 },
  infoBox:    { backgroundColor: "#1c1c1c", borderRadius: 12, padding: 12, gap: 4, marginBottom: 12 },
  infoRow:    { color: "#8f8c86", fontSize: 13 },
  infoVal:    { color: "#f8f5f0", fontWeight: "700" },
  callBtn:    { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: "rgba(255,92,0,0.4)", borderRadius: 12, paddingVertical: 12, marginBottom: 12 },
  callTxt:    { color: ORANGE, fontSize: 14, fontWeight: "700" },
  btnRow:     { flexDirection: "row", gap: 10 },
  rejectBtn:  { flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: "rgba(239,68,68,0.14)", borderWidth: 1, borderColor: "#ef4444" },
  rejectTxt:  { color: "#ef4444", fontWeight: "800", fontSize: 15 },
  approveBtn: { flex: 1.4, borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: ORANGE },
  approveTxt: { color: "#0a0a0a", fontWeight: "800", fontSize: 15 },
});