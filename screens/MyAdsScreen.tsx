import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PerformanceScreen from "./PerformanceScreen";

const API = "https://zuno.ng/api";
const PURPLE = "#8B5CF6";

type AdRow = {
  id: number;
  promotion_type: string;
  category: string;
  title: string | null;
  location: string;
  lga: string;
  status: string;
  payment_status: string;
  amount: string;
  starts_at: string | null;
  expires_at: string | null;
  created_at: string;
};

function statusMeta(ad: AdRow) {
  const expiresDate = ad.expires_at ? new Date(ad.expires_at) : null;
  const isLive =
    ad.status === "active" &&
    ad.payment_status === "successful" &&
    (!expiresDate || expiresDate.getTime() > Date.now());
  if (isLive) return { label: "Active", color: "#22c55e", dot: "#22c55e" };
  if (ad.payment_status === "pending_verification") return { label: "Pending", color: "#eab308", dot: "#eab308" };
  if (ad.payment_status === "rejected") return { label: "Rejected", color: "#ef4444", dot: "#ef4444" };
  if (ad.status === "pending_payment" || ad.payment_status === "pending")
    return { label: "Awaiting Payment", color: "#888", dot: "#666" };
  return { label: "Expired", color: "#888", dot: "#666" };
}

const typeLabel = (t: string) => (t === "artisan_profile" ? "Featured Artisan" : "Service Listing");
const typeIcon = (t: string) => (t === "artisan_profile" ? "trophy-outline" : "briefcase-outline");

// ─── My Ads — full list across every promotion type/status ────────────────
// Data source: GET /api/promotions/mine (one call, any type/status).
// Tapping a row opens the same PerformanceScreen used from the dashboard,
// now generic enough to handle any status it's given.
export default function MyAdsScreen({
  visible,
  onClose,
  token,
}: {
  visible: boolean;
  onClose: () => void;
  token: string;
}) {
  const insets = useSafeAreaInsets();
  const [ads, setAds] = useState<AdRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedAd, setSelectedAd] = useState<AdRow | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const fetchAds = async () => {
    try {
      const res = await fetch(`${API}/promotions/mine`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setAds(data.promotions);
    } catch {
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (visible) {
      setLoading(true);
      fetchAds();
    }
  }, [visible]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchAds();
  };

  const deleteAd = (ad: AdRow) => {
    Alert.alert(
      "Delete this listing?",
      "This will permanently remove it and its photos. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeletingId(ad.id);
            const endpoint = ad.promotion_type === "artisan_profile" ? "featured" : "services";
            try {
              const res = await fetch(`${API}/${endpoint}/${ad.id}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
              });
              const data = await res.json();
              if (data.success) {
                setAds((prev) => prev.filter((a) => a.id !== ad.id));
              } else {
                Alert.alert("Error", data.message || "Could not delete listing.");
              }
            } catch {
              Alert.alert("Error", "Could not connect. Check your internet.");
            }
            setDeletingId(null);
          },
        },
      ]
    );
  };

  const activeCount = ads.filter((a) => statusMeta(a).label === "Active").length;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={ma.root}>
        <StatusBar barStyle="light-content" />
        <View style={[ma.topBar, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={onClose} style={ma.backBtn} activeOpacity={0.8}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
          <View>
            <Text style={ma.topBarTitle}>My Ads</Text>
            {!loading && <Text style={ma.topBarSub}>{activeCount} active · {ads.length} total</Text>}
          </View>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={PURPLE} />}
        >
          {loading ? (
            <ActivityIndicator color={PURPLE} style={{ marginTop: 40 }} />
          ) : ads.length === 0 ? (
            <View style={ma.emptyBox}>
              <Text style={ma.emptyEmoji}>📢</Text>
              <Text style={ma.emptyText}>No ads yet. Promote your profile or a service to get started.</Text>
            </View>
          ) : (
            ads.map((ad) => {
              const meta = statusMeta(ad);
              return (
                <TouchableOpacity
                  key={ad.id}
                  style={ma.row}
                  onPress={() => setSelectedAd(ad)}
                  activeOpacity={0.85}
                >
                  <View style={ma.rowIcon}>
                    <Ionicons name={typeIcon(ad.promotion_type) as any} size={18} color={PURPLE} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={ma.rowTitle}>{ad.title || ad.category}</Text>
                    <Text style={ma.rowSub}>
                      {typeLabel(ad.promotion_type)} • {ad.location || ad.lga}
                    </Text>
                  </View>
                  <View style={ma.rowRight}>
                    <View style={ma.statusRow}>
                      <View style={[ma.dot, { backgroundColor: meta.dot }]} />
                      <Text style={[ma.statusTxt, { color: meta.color }]}>{meta.label}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#444" />
                  </View>
                  <TouchableOpacity
                    onPress={(e) => { e.stopPropagation(); deleteAd(ad); }}
                    style={ma.deleteBtn}
                    activeOpacity={0.7}
                    disabled={deletingId === ad.id}
                  >
                    {deletingId === ad.id ? (
                      <ActivityIndicator size="small" color="#ef4444" />
                    ) : (
                      <Ionicons name="trash-outline" size={18} color="#ef4444" />
                    )}
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>

        <PerformanceScreen
          visible={!!selectedAd}
          onClose={() => setSelectedAd(null)}
          promotion={selectedAd}
        />
      </View>
    </Modal>
  );
}

const ma = StyleSheet.create({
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
  topBarSub: { color: "#888", fontSize: 12, marginTop: 1 },
  emptyBox: { backgroundColor: "#161616", borderRadius: 14, padding: 36, alignItems: "center", borderWidth: 1, borderColor: "#222", marginTop: 20 },
  emptyEmoji: { fontSize: 36, marginBottom: 10 },
  emptyText: { color: "#888", textAlign: "center", fontSize: 13, lineHeight: 20 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#161616",
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: "#222",
  },
  rowIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: "rgba(139,92,246,0.12)", alignItems: "center", justifyContent: "center" },
  rowTitle: { color: "#fff", fontWeight: "700", fontSize: 14 },
  rowSub: { color: "#888", fontSize: 12, marginTop: 2 },
  rowRight: { alignItems: "flex-end", gap: 4 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusTxt: { fontSize: 11, fontWeight: "700" },
  deleteBtn: { width: 34, height: 34, borderRadius: 9, backgroundColor: "rgba(239,68,68,0.1)", alignItems: "center", justifyContent: "center", marginLeft: 4 },
});