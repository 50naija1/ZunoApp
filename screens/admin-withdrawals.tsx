import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator, Alert, Platform, RefreshControl, ScrollView,
    StatusBar, StyleSheet, Text,
    TouchableOpacity, View
} from "react-native";
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";

const C = {
  bg: "#0a0a0c", surface: "#131316", surface2: "#1a1a1e", border: "#232327",
  purple: "#a78bfa", green: "#22c55e", greenDim: "rgba(34,197,94,0.12)",
  amber: "#f59e0b", amberDim: "rgba(245,158,11,0.12)",
  red: "#ef4444", redDim: "rgba(239,68,68,0.12)",
  white: "#ffffff", grey1: "#c4c4cc", grey2: "#84848c", grey3: "#4a4a52",
};

type Withdrawal = {
  id: number;
  artisan_id: number;
  artisan_name: string;
  artisan_phone: string;
  amount: string;
  bank_name: string;
  account_number: string;
  account_number_masked: string;
  account_name: string;
  status: "PENDING" | "PROCESSING" | "PAID" | "FAILED" | "REJECTED" | "CANCELLED";
  reference: string;
  requested_at: string;
};

const FILTERS = [
  { key: "", label: "All" },
  { key: "PENDING", label: "Pending" },
  { key: "PAID", label: "Paid" },
  { key: "REJECTED", label: "Rejected" },
];

function statusColor(status: string) {
  if (status === "PENDING" || status === "PROCESSING") return C.amber;
  if (status === "PAID") return C.green;
  return C.red;
}
function statusDim(status: string) {
  if (status === "PENDING" || status === "PROCESSING") return C.amberDim;
  if (status === "PAID") return C.greenDim;
  return C.redDim;
}
function fmtNaira(v: string | number) {
  return "\u20a6" + Number(v || 0).toLocaleString();
}

export default function AdminWithdrawalsScreen() {
  const router = useRouter();
  const { adminToken } = useAuth();

  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [filter, setFilter] = useState("PENDING");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [processingId, setProcessingId] = useState<number | null>(null);

  const fetchWithdrawals = useCallback(async () => {
    try {
      const url = filter ? `${API}/admin/withdrawals?status=${filter}` : `${API}/admin/withdrawals`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${adminToken}` } });
      const data = await res.json();
      if (data.success) setWithdrawals(data.withdrawals || []);
    } catch {}
  }, [adminToken, filter]);

  useEffect(() => {
    setLoading(true);
    fetchWithdrawals().finally(() => setLoading(false));
  }, [fetchWithdrawals]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchWithdrawals();
    setRefreshing(false);
  };

  const process = async (id: number, action: "paid" | "rejected", note?: string) => {
    setProcessingId(id);
    try {
      const res = await fetch(`${API}/admin/withdrawals/${id}/process`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ action, note }),
      });
      const data = await res.json();
      if (data.success) {
        await fetchWithdrawals();
      } else {
        Alert.alert("Error", data.message || "Could not process withdrawal");
      }
    } catch {
      Alert.alert("Error", "Could not connect");
    }
    setProcessingId(null);
  };

  const confirmApprove = (wd: Withdrawal) => {
    const msg = `Confirm you have sent ${fmtNaira(wd.amount)} to ${wd.account_name} (${wd.bank_name}, ${wd.account_number}) before marking this paid.`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) process(wd.id, "paid");
      return;
    }
    Alert.alert("Confirm payout sent", msg, [
      { text: "Cancel", style: "cancel" },
      { text: "Mark as Paid", onPress: () => process(wd.id, "paid") },
    ]);
  };

  const confirmReject = (wd: Withdrawal) => {
    if (Platform.OS === "web") {
      const note = window.prompt("Reason for rejecting (optional):") || "";
      process(wd.id, "rejected", note);
      return;
    }
    Alert.alert("Reject withdrawal", `Refund ${fmtNaira(wd.amount)} back to ${wd.artisan_name}'s wallet?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Reject & Refund", style: "destructive", onPress: () => process(wd.id, "rejected") },
    ]);
  };

  const totalPending = useMemo(
    () => withdrawals.filter(w => w.status === "PENDING").reduce((sum, w) => sum + Number(w.amount), 0),
    [withdrawals]
  );

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Withdrawals</Text>
        <View style={{ width: 36 }} />
      </View>

      {filter === "PENDING" && withdrawals.length > 0 && (
        <View style={s.pendingBanner}>
          <Ionicons name="alert-circle" size={16} color={C.amber} />
          <Text style={s.pendingBannerTxt}>
            {"  "}{withdrawals.length} pending request{withdrawals.length !== 1 ? "s" : ""} — {fmtNaira(totalPending)} total
          </Text>
        </View>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterScroll} contentContainerStyle={{ paddingHorizontal: 16 }}>
        {FILTERS.map(f => (
          <TouchableOpacity
            key={f.key}
            style={[s.filterChip, filter === f.key && s.filterChipActive]}
            onPress={() => setFilter(f.key)}
          >
            <Text style={[s.filterChipTxt, filter === f.key && s.filterChipTxtActive]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.purple} size="large" /></View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.purple} />}
        >
          {withdrawals.length === 0 ? (
            <View style={s.emptyBox}>
              <Ionicons name="wallet-outline" size={30} color={C.grey3} />
              <Text style={s.emptyTxt}>No withdrawals here</Text>
            </View>
          ) : (
            withdrawals.map(wd => (
              <View key={wd.id} style={s.card}>
                <View style={s.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.artisanName}>{wd.artisan_name}</Text>
                    <Text style={s.artisanPhone}>{wd.artisan_phone}</Text>
                  </View>
                  <View style={[s.statusPill, { backgroundColor: statusDim(wd.status) }]}>
                    <Text style={[s.statusPillTxt, { color: statusColor(wd.status) }]}>{wd.status}</Text>
                  </View>
                </View>

                <Text style={s.amount}>{fmtNaira(wd.amount)}</Text>

                <View style={s.detailBox}>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Bank</Text><Text style={s.detailValue}>{wd.bank_name}</Text></View>
                  <View style={s.detailRow}><Text style={s.detailLabel}>Account No.</Text><Text style={s.detailValue}>{wd.account_number}</Text></View>
                  <View style={[s.detailRow, { borderBottomWidth: 0 }]}><Text style={s.detailLabel}>Account Name</Text><Text style={s.detailValue}>{wd.account_name}</Text></View>
                </View>

                <Text style={s.reference}>Ref: {wd.reference}  ·  {new Date(wd.requested_at).toLocaleString()}</Text>

                {(wd.status === "PENDING" || wd.status === "PROCESSING") && (
                  <View style={s.actionRow}>
                    <TouchableOpacity
                      style={[s.rejectBtn, processingId === wd.id && { opacity: 0.5 }]}
                      onPress={() => confirmReject(wd)}
                      disabled={processingId === wd.id}
                    >
                      <Text style={s.rejectTxt}>Reject</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[s.approveBtn, processingId === wd.id && { opacity: 0.5 }]}
                      onPress={() => confirmApprove(wd)}
                      disabled={processingId === wd.id}
                    >
                      {processingId === wd.id ? <ActivityIndicator color="#fff" size="small" /> : <Text style={s.approveTxt}>Mark as Paid</Text>}
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 56, paddingHorizontal: 16, paddingBottom: 16 },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border },
  headerTitle: { color: C.white, fontSize: 20, fontWeight: "900" },
  pendingBanner: { flexDirection: "row", alignItems: "center", backgroundColor: C.amberDim, marginHorizontal: 16, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: "rgba(245,158,11,0.3)" },
  pendingBannerTxt: { color: C.amber, fontSize: 13, fontWeight: "700" },
  filterScroll: { marginBottom: 12, flexGrow: 0 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
  filterChipActive: { backgroundColor: "rgba(167,139,250,0.12)", borderColor: C.purple },
  filterChipTxt: { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
  filterChipTxtActive: { color: C.purple },
  emptyBox: { backgroundColor: C.surface, borderRadius: 16, padding: 36, alignItems: "center", gap: 10, borderWidth: 1, borderColor: C.border },
  emptyTxt: { color: C.grey2, fontSize: 13 },
  card: { backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 12 },
  cardTop: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  artisanName: { color: C.white, fontSize: 15, fontWeight: "800" },
  artisanPhone: { color: C.grey2, fontSize: 12, marginTop: 1 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusPillTxt: { fontSize: 10.5, fontWeight: "800" },
  amount: { color: C.green, fontSize: 24, fontWeight: "900", marginBottom: 12 },
  detailBox: { backgroundColor: C.surface2, borderRadius: 12, borderWidth: 1, borderColor: C.border, marginBottom: 10 },
  detailRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 0.5, borderBottomColor: C.border },
  detailLabel: { color: C.grey3, fontSize: 11.5, fontWeight: "700" },
  detailValue: { color: C.white, fontSize: 13, fontWeight: "700" },
  reference: { color: C.grey3, fontSize: 11, marginBottom: 12 },
  actionRow: { flexDirection: "row", gap: 10 },
  rejectBtn: { flex: 1, borderRadius: 12, paddingVertical: 13, alignItems: "center", borderWidth: 1, borderColor: C.red },
  rejectTxt: { color: C.red, fontWeight: "800", fontSize: 13.5 },
  approveBtn: { flex: 1, backgroundColor: C.green, borderRadius: 12, paddingVertical: 13, alignItems: "center" },
  approveTxt: { color: "#fff", fontWeight: "800", fontSize: 13.5 },
});