import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Linking,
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
  bg:       "#0a0a0c",
  surface:  "#131316",
  surface2: "#1a1a1e",
  border:   "#232327",
  purple:   "#a78bfa",
  green:    "#22c55e",
  greenDim: "rgba(34,197,94,0.12)",
  amber:    "#f59e0b",
  amberDim: "rgba(245,158,11,0.12)",
  red:      "#ef4444",
  redDim:   "rgba(239,68,68,0.12)",
  blue:     "#60a5fa",
  white:    "#ffffff",
  grey1:    "#c4c4cc",
  grey2:    "#84848c",
  grey3:    "#4a4a52",
};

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

export default function AdminSpendingScreen() {
  const router = useRouter();
  const { adminToken } = useAuth();

  const [loading,     setLoading]     = useState(true);
  const [refreshing,  setRefreshing]  = useState(false);
  const [artisans,    setArtisans]    = useState<any[]>([]);

  const [viewingArtisan, setViewingArtisan] = useState<{ artisan_id: number; artisan_name: string; artisan_phone: string } | null>(null);
  const [transactions,   setTransactions]   = useState<any[]>([]);
  const [loadingTx,      setLoadingTx]      = useState(false);
  const [deletingId,     setDeletingId]     = useState<number | null>(null);

  const fetchArtisans = async () => {
    try {
      const res = await fetch(`${API}/admin/spending/by-artisan`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) setArtisans(data.artisans || []);
    } catch {}
  };

  const fetchTransactions = async (artisanId: number) => {
    setLoadingTx(true);
    try {
      const res = await fetch(`${API}/admin/spending/by-artisan/${artisanId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) setTransactions(data.transactions || []);
    } catch {}
    setLoadingTx(false);
  };

  useEffect(() => {
    if (!adminToken) return;
    fetchArtisans().finally(() => setLoading(false));
  }, [adminToken]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    if (viewingArtisan) {
      await fetchTransactions(viewingArtisan.artisan_id);
    } else {
      await fetchArtisans();
    }
    setRefreshing(false);
  }, [adminToken, viewingArtisan]);

  const openArtisan = (a: any) => {
    setViewingArtisan(a);
    fetchTransactions(a.artisan_id);
  };

  const backToList = () => {
    setViewingArtisan(null);
    setTransactions([]);
    fetchArtisans(); // refresh totals in case anything was deleted
  };

  const confirmDelete = (tx: any) => {
    Alert.alert(
      "Delete this transaction?",
      `₦${Number(tx.amount || 0).toLocaleString()} — ${tx.job_title || `Job #${tx.job_id}`}\n\nThis cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteTransaction(tx.id) },
      ]
    );
  };

  const deleteTransaction = async (id: number) => {
    setDeletingId(id);
    try {
      const res = await fetch(`${API}/admin/spending/expense/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) {
        setTransactions(prev => prev.filter(t => t.id !== id));
      } else {
        Alert.alert("Couldn't delete", data.message || "Please try again.");
      }
    } catch {
      Alert.alert("Couldn't delete", "Check your connection and try again.");
    }
    setDeletingId(null);
  };

  const overall = useMemo(() => {
    return artisans.reduce(
      (acc, a) => {
        acc.total += Number(a.total_collected || 0);
        acc.app   += Number(a.zuno_total || 0);
        acc.cash  += Number(a.cash_total || 0);
        acc.transfer += Number(a.transfer_total || 0);
        return acc;
      },
      { total: 0, app: 0, cash: 0, transfer: 0 }
    );
  }, [artisans]);

  if (loading) {
    return (
      <View style={[s.root, { alignItems: "center", justifyContent: "center" }]}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <ActivityIndicator color={C.purple} size="large" />
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.header}>
        <TouchableOpacity
          style={s.backBtn}
          onPress={viewingArtisan ? backToList : () => router.back()}
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>
            {viewingArtisan ? viewingArtisan.artisan_name : "Artisan Payments"}
          </Text>
          <Text style={s.headerSub}>
            {viewingArtisan
              ? (viewingArtisan.artisan_phone || "No phone on file")
              : "All-time spending, per artisan"}
          </Text>
        </View>
        {viewingArtisan && !!viewingArtisan.artisan_phone && (
          <TouchableOpacity
            style={s.callBtn}
            onPress={() => Linking.openURL(`tel:${viewingArtisan.artisan_phone}`)}
          >
            <Ionicons name="call" size={16} color="#fff" />
            <Text style={s.callBtnTxt}>Call</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.purple} />}
      >
        {!viewingArtisan ? (
          <>
            <View style={s.totalCard}>
              <Text style={s.totalLabel}>Total Recorded (all-time)</Text>
              <Text style={s.totalAmount}>₦{overall.total.toLocaleString()}</Text>
              <View style={s.splitRow}>
                <View style={s.splitItem}>
                  <View style={[s.dot, { backgroundColor: C.blue }]} />
                  <Text style={s.splitTxt}>App: ₦{overall.app.toLocaleString()}</Text>
                </View>
                <View style={s.splitItem}>
                  <View style={[s.dot, { backgroundColor: C.amber }]} />
                  <Text style={s.splitTxt}>Manual: ₦{(overall.cash + overall.transfer).toLocaleString()}</Text>
                </View>
              </View>
            </View>

            {artisans.length === 0 ? (
              <View style={s.emptyBox}>
                <Ionicons name="people-outline" size={28} color={C.grey3} />
                <Text style={s.emptyTxt}>No payments recorded yet</Text>
              </View>
            ) : (
              artisans.map((a: any) => (
                <TouchableOpacity
                  key={a.artisan_id}
                  style={s.artisanCard}
                  activeOpacity={0.75}
                  onPress={() => openArtisan(a)}
                >
                  <View style={s.artisanTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.artisanName} numberOfLines={1}>{a.artisan_name || "Unknown Artisan"}</Text>
                      <Text style={s.artisanPhone}>{a.artisan_phone || "No phone on file"}</Text>
                    </View>
                    <Text style={s.artisanTotal}>₦{Number(a.total_collected || 0).toLocaleString()}</Text>
                  </View>
                  <View style={s.breakdownRow}>
                    <Text style={s.breakdownTxt}>App: ₦{Number(a.zuno_total || 0).toLocaleString()}</Text>
                    <Text style={s.breakdownTxt}>Cash: ₦{Number(a.cash_total || 0).toLocaleString()}</Text>
                    <Text style={s.breakdownTxt}>Transfer: ₦{Number(a.transfer_total || 0).toLocaleString()}</Text>
                  </View>
                  <View style={s.cardBottomRow}>
                    <Text style={s.txCount}>{a.transaction_count} transaction{a.transaction_count === 1 ? "" : "s"}</Text>
                    <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                  </View>
                </TouchableOpacity>
              ))
            )}
          </>
        ) : loadingTx ? (
          <ActivityIndicator color={C.purple} style={{ marginTop: 40 }} />
        ) : transactions.length === 0 ? (
          <View style={s.emptyBox}>
            <Ionicons name="receipt-outline" size={28} color={C.grey3} />
            <Text style={s.emptyTxt}>No transactions found</Text>
          </View>
        ) : (
          transactions.map((t: any) => (
            <View key={t.id} style={s.txRow}>
              <TouchableOpacity
                style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}
                activeOpacity={0.75}
                onPress={() => router.push({ pathname: "/admin-job-details", params: { id: String(t.job_id) } })}
              >
                <View style={s.txIconWrap}>
                  <Ionicons
                    name={t.source === "zuno" ? "phone-portrait-outline" : "cash-outline"}
                    size={16}
                    color={t.source === "zuno" ? C.blue : C.amber}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.txTitle} numberOfLines={1}>{t.job_title || `Job #${t.job_id}`}</Text>
                  <Text style={s.txMeta} numberOfLines={1}>
                    {t.customer_name || "Customer"} · {t.payment_method === "zuno_payment" ? "App" : t.payment_method === "cash" ? "Cash" : t.payment_method === "bank_transfer" ? "Transfer" : "Other"}
                  </Text>
                  <Text style={s.txTime}>{timeAgo(t.created_at)}</Text>
                </View>
                <Text style={s.txAmount}>₦{Number(t.amount || 0).toLocaleString()}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.deleteBtn}
                onPress={() => confirmDelete(t)}
                disabled={deletingId === t.id}
              >
                {deletingId === t.id ? (
                  <ActivityIndicator size="small" color={C.red} />
                ) : (
                  <Ionicons name="trash-outline" size={18} color={C.red} />
                )}
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingTop: 56, paddingHorizontal: 16, paddingBottom: 16,
    borderBottomWidth: 1, borderBottomColor: C.border,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: C.surface,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border,
  },
  headerTitle: { color: C.white, fontSize: 19, fontWeight: "900" },
  headerSub:   { color: C.grey2, fontSize: 12, marginTop: 2 },
  callBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.green,
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10,
  },
  callBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 13 },

  totalCard: {
    backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border,
    padding: 16, marginBottom: 20,
  },
  totalLabel: { color: C.grey2, fontSize: 12, fontWeight: "700", marginBottom: 4 },
  totalAmount: { color: C.white, fontSize: 26, fontWeight: "900" },
  splitRow: { flexDirection: "row", gap: 16, marginTop: 12 },
  splitItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  splitTxt: { color: C.grey1, fontSize: 12, fontWeight: "600" },

  emptyBox: {
    backgroundColor: C.surface, borderRadius: 16, padding: 36, alignItems: "center", gap: 10,
    borderWidth: 1, borderColor: C.border,
  },
  emptyTxt: { color: C.grey2, fontSize: 13 },

  artisanCard: {
    backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border,
    padding: 14, marginBottom: 10,
  },
  artisanTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 },
  artisanName: { color: C.white, fontSize: 15, fontWeight: "800" },
  artisanPhone: { color: C.grey2, fontSize: 12, marginTop: 2 },
  artisanTotal: { color: C.green, fontSize: 16, fontWeight: "900" },
  breakdownRow: { flexDirection: "row", gap: 12, marginBottom: 8 },
  breakdownTxt: { color: C.grey1, fontSize: 11, fontWeight: "600" },
  cardBottomRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  txCount: { color: C.grey3, fontSize: 10.5 },

  txRow: {
    flexDirection: "row", alignItems: "center", backgroundColor: C.surface,
    borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 12, marginBottom: 8, gap: 8,
  },
  txIconWrap: {
    width: 34, height: 34, borderRadius: 10, backgroundColor: C.amberDim,
    alignItems: "center", justifyContent: "center",
  },
  txTitle: { color: C.white, fontSize: 13.5, fontWeight: "700" },
  txMeta:  { color: C.grey2, fontSize: 11.5, marginTop: 2 },
  txTime:  { color: C.grey3, fontSize: 10, marginTop: 3 },
  txAmount:{ color: C.green, fontSize: 13.5, fontWeight: "800" },
  deleteBtn: {
    width: 36, height: 36, borderRadius: 10, backgroundColor: C.redDim,
    alignItems: "center", justifyContent: "center",
  },
});