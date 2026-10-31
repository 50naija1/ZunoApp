// screens/promotions/MyPromotionsScreen.tsx
// The My Promotions dashboard: summary, filters and the owner's campaigns.

import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    RefreshControl,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { setBoostToken } from "../../services/boostApi";
import {
    deletePromotion,
    fetchMyPromotions,
    type MyPromotion,
    type PromoFilter,
    type PromoSummary,
} from "../../services/promotionsApi";
import CampaignCard from "./CampaignCard";
import { C, formatCount } from "./theme";

const FILTERS: { key: PromoFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "paused", label: "Paused" },
  { key: "completed", label: "Completed" },
  { key: "pending", label: "Pending" },
];

const EMPTY_TITLE: Record<PromoFilter, string> = {
  all: "No promotions yet",
  active: "No active promotions",
  paused: "No paused promotions",
  completed: "No completed promotions",
  pending: "Nothing waiting for payment or approval",
};

function deleteMessage(item: MyPromotion): string {
  switch (item.status) {
    case "active":
    case "paused":
      return "This stops your promotion right away and removes it from your list. Your payment is not refunded. We keep the payment record for our accounts.";
    case "draft":
    case "pending_payment":
      return "This unpaid promotion will be removed. You have not been charged.";
    case "rejected":
      return "This removes the promotion from your list. We keep the payment record, so if you paid, you can still contact support with your reference.";
    default:
      return "This removes the promotion, its picture or video, and its numbers from your list. We keep the payment record for our accounts.";
  }
}

export default function MyPromotionsScreen({
  token,
  onClose,
  selectedStatusId,
  selectedThumb,
}: {
  token?: string;
  onClose: () => void;
  selectedStatusId?: number;
  selectedThumb?: string;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [filter, setFilter] = useState<PromoFilter>("all");
  const [items, setItems] = useState<MyPromotion[]>([]);
  const [summary, setSummary] = useState<PromoSummary | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const requestId = useRef(0);
  const filterRef = useRef<PromoFilter>("all");
  filterRef.current = filter;
  const firstFocus = useRef(true);
  const deletingRef = useRef(false);

  // Must stay ABOVE the load effect so the token is ready before the first request.
  useEffect(() => {
    setBoostToken(token || null);
  }, [token]);

  const loadFirst = useCallback(async (f: PromoFilter, mode: "full" | "refresh" | "silent") => {
    const id = ++requestId.current;
    if (mode === "full") {
      setLoading(true);
      setItems([]);
      setHasMore(false);
    }
    if (mode === "refresh") setRefreshing(true);
    try {
      setError(null);
      const r = await fetchMyPromotions(f, 1);
      if (id !== requestId.current) return; // a newer request replaced this one
      setItems(r.boosts);
      setSummary(r.summary);
      setPage(1);
      setHasMore(r.has_more);
    } catch (e: any) {
      if (id !== requestId.current) return;
      setError(e?.message || "Unable to load your promotions.");
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadFirst(filter, "full");
  }, [filter, loadFirst]);

  // Quietly refresh when the screen comes back into view.
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      loadFirst(filterRef.current, "silent");
    }, [loadFirst])
  );

  const loadMore = async () => {
    if (loadingMore || !hasMore || loading || refreshing) return;
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const r = await fetchMyPromotions(filter, page + 1);
      if (id !== requestId.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...r.boosts.filter((x) => !seen.has(x.id))];
      });
      setPage(page + 1);
      setHasMore(r.has_more);
    } catch {
      /* keep the list; scrolling again will retry */
    } finally {
      setLoadingMore(false);
    }
  };

  const confirmDelete = (item: MyPromotion) => {
    if (deletingRef.current) return;
    Alert.alert("Delete this promotion?", deleteMessage(item), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          if (deletingRef.current) return;
          deletingRef.current = true;
          setDeletingId(item.id);
          try {
            await deletePromotion(item.id);
            setItems((prev) => prev.filter((x) => x.id !== item.id)); // only after the server said OK
            loadFirst(filterRef.current, "silent"); // refresh the totals at the top
          } catch (e: any) {
            Alert.alert("Couldn't delete", e?.message || "Please try again.");
            loadFirst(filterRef.current, "silent");
          } finally {
            deletingRef.current = false;
            setDeletingId(null);
          }
        },
      },
    ]);
  };

  const startNewPromotion = () => {
    if (selectedStatusId) {
      router.push({
        pathname: "/boost",
        params: { status_id: String(selectedStatusId), thumb: selectedThumb || "" },
      });
      return;
    }
    Alert.alert("Choose a status to promote", "Open My Status and tap Boost on the status you want to promote.", [
      { text: "Cancel", style: "cancel" },
      { text: "Go to My Status", onPress: () => router.push("/my-status") },
    ]);
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>My Promotions</Text>
          <Text style={s.subtitle}>Manage your campaigns and track performance.</Text>
        </View>
      </View>

      <FlatList
        data={items}
        extraData={deletingId}
        keyExtractor={(x) => String(x.id)}
        renderItem={({ item }) => (
          <CampaignCard item={item} onDelete={confirmDelete} deleting={deletingId === item.id} />
        )}
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 100, gap: 12 }}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={C.orange}
            onRefresh={() => loadFirst(filter, "refresh")}
          />
        }
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            <View style={s.tiles}>
              <Tile icon="megaphone-outline" label="Promotions" value={summary ? formatCount(summary.total) : "–"} />
              <Tile icon="flash-outline" label="Active" value={summary ? formatCount(summary.active) : "–"} />
              <Tile icon="eye-outline" label="Views" value={summary ? formatCount(summary.views) : "–"} />
              <Tile icon="hand-left-outline" label="Clicks" value={summary ? formatCount(summary.clicks) : "–"} />
            </View>
            <Text style={s.caption}>
              Views = people who opened your promotion. Clicks = taps on its button. Deleted promotions are not counted.
            </Text>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {FILTERS.map((f) => (
                <TouchableOpacity
                  key={f.key}
                  style={[s.chip, filter === f.key && s.chipOn]}
                  onPress={() => {
                    if (f.key !== filter) setFilter(f.key);
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={[s.chipTxt, filter === f.key && s.chipTxtOn]}>{f.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {!!error && items.length > 0 && <Text style={s.banner}>Couldn't refresh. Pull down to try again.</Text>}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={s.center}>
              <ActivityIndicator color={C.orange} size="large" />
            </View>
          ) : error ? (
            <View style={s.center}>
              <Text style={s.emptyTitle}>{error}</Text>
              <TouchableOpacity style={s.btn} onPress={() => loadFirst(filter, "full")}>
                <Text style={s.btnTxt}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={s.center}>
              <Text style={s.emptyTitle}>{EMPTY_TITLE[filter]}</Text>
              <Text style={s.emptySub}>
                {filter === "all"
                  ? "Boost one of your active statuses from My Status to get it seen by more people in Promoted on Zuno."
                  : "Campaigns will show up here as their status changes."}
              </Text>
            </View>
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator color={C.orange} style={{ marginVertical: 12 }} /> : null}
      />

      <TouchableOpacity
        style={[s.fab, { bottom: insets.bottom + 20 }]}
        onPress={startNewPromotion}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Create promotion"
      >
        <Ionicons name="add" size={30} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

function Tile({ icon, label, value }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }) {
  return (
    <View style={s.tile}>
      <Ionicons name={icon} size={20} color={C.orange} />
      <Text style={s.tileVal}>{value}</Text>
      <Text style={s.tileLbl} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingBottom: 12 },
  title: { color: C.text, fontSize: 22, fontWeight: "900" },
  subtitle: { color: C.grey2, fontSize: 12.5, marginTop: 2 },
  tiles: { flexDirection: "row", gap: 8 },
  tile: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 12,
  },
  tileVal: { color: C.text, fontSize: 20, fontWeight: "900" },
  tileLbl: { color: C.grey2, fontSize: 11 },
  caption: { color: C.grey3, fontSize: 11.5, lineHeight: 16 },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: { backgroundColor: C.orange, borderColor: C.orange },
  chipTxt: { color: C.grey1, fontSize: 13, fontWeight: "700" },
  chipTxtOn: { color: "#fff" },
  banner: { color: C.red, fontSize: 12.5 },
  center: { alignItems: "center", paddingTop: 50, paddingHorizontal: 28, gap: 10 },
  emptyTitle: { color: C.text, fontSize: 16, fontWeight: "800", textAlign: "center" },
  emptySub: { color: C.grey2, fontSize: 13, textAlign: "center", lineHeight: 19 },
  btn: { backgroundColor: C.orange, borderRadius: 24, paddingVertical: 12, paddingHorizontal: 26, marginTop: 6 },
  btnTxt: { color: "#fff", fontWeight: "900", fontSize: 14 },
  fab: {
    position: "absolute",
    right: 20,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: C.orange,
    alignItems: "center",
    justifyContent: "center",
    elevation: 8,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
});