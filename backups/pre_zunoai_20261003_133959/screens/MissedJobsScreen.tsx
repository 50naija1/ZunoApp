// screens/MissedJobsScreen.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Missed Jobs UI. Two exports, both used by screens/ArtisanDashboard.tsx:
//   • <MissedJobsCard />           – compact card on the artisan Home
//   • default <MissedJobsScreen /> – full-screen list (opened in a slide-up Modal)
// It uses the missed-jobs data the dashboard ALREADY loads (fetchMissedJobs →
// /jobs/missed/:id plus the live socket updates) — no extra request.
// ─────────────────────────────────────────────────────────────────────────────
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const ORIGIN = "https://zuno.ng";

const INITIAL_VISIBLE = 4; // "See More (n more)" reveals the rest

const C = {
  bg:      "#0a0a0a",
  card:    "#111318",
  card2:   "#171a21",
  border:  "#22262c",
  red:     "#ef4444",
  redDeep: "#f04438",
  redDim:  "rgba(239,68,68,0.12)",
  orange:  "#FF6B00",
  white:   "#ffffff",
  g1:      "#cccccc",
  g2:      "#888888",
  g3:      "#555555",
};

// ─── Types + helpers ──────────────────────────────────────────────────────────
export type MissedJob = {
  id: string;
  ref: string;
  category: string;
  location: string;
  amount: number | null;
  missedAt: string | null;
  photo: string | null;
};

const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `${ORIGIN}${p}`;

function normalize(j: any): MissedJob {
  const id = String(j.id ?? j.job_id ?? "");
  const n  = parseInt(id, 10);
  const firstPhoto = Array.isArray(j.photos) ? j.photos[0] : null;
  const amountRaw  = Number(j.budget ?? j.amount ?? j.price ?? j.offer ?? 0);
  return {
    id,
    ref:      j.reference || j.ref || (isNaN(n) ? `#MJ-${id}` : `#MJ-${String(n).padStart(3, "0")}`),
    category: j.category || j.skill || j.service || j.title || "Job",
    location: j.location || j.address || j.lga || "Lagos",
    amount:   amountRaw > 0 ? amountRaw : null,
    missedAt: j.missed_at || j.created_at || j.alert_sent_at || j.timestamp || null,
    photo:    photoUrl(j.photo || j.job_photo || j.image || j.image_url || firstPhoto),
  };
}

const naira = (n: number) => "₦" + Number(n).toLocaleString("en-NG");

function timeAgo(iso: string | null) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (m < 1)  return "Missed just now";
  if (m < 60) return `Missed ${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Missed ${h}h ago`;
  return `Missed ${Math.floor(h / 24)}d ago`;
}

function iconFor(category: string): string {
  const c = (category || "").toLowerCase();
  if (/\bac\b|air|aircon|refriger|fridge|cool/.test(c)) return "snowflake";
  if (/plumb|pipe|tap/.test(c))                          return "faucet";
  if (/electric|wiring/.test(c))                         return "flash";
  if (/carpent|wood/.test(c))                            return "hammer";
  if (/paint/.test(c))                                   return "format-paint";
  if (/generator/.test(c))                               return "engine";
  if (/clean/.test(c))                                   return "broom";
  if (/pest|fumig/.test(c))                              return "bug";
  if (/cctv|secur/.test(c))                              return "cctv";
  if (/mechanic|auto|driver/.test(c))                    return "car-wrench";
  if (/weld/.test(c))                                    return "fire";
  if (/tile/.test(c))                                    return "home-variant";
  return "briefcase";
}

// ─── Compact card for the artisan Home (placed after "Promote Another Service") ─
export const MissedJobsCard = memo(function MissedJobsCard({ count, onPress, hideWhenEmpty = false }: {
  count: number; onPress: () => void; hideWhenEmpty?: boolean;
}) {
  const empty = !count || count < 1;
  if (empty && hideWhenEmpty) return null;
  return (
    <TouchableOpacity style={[s.homeCard, empty && s.homeCardEmpty]} activeOpacity={0.88} onPress={onPress}>
      <View style={[s.homeBadge, empty && s.homeBadgeEmpty]}>
        <Text style={s.homeBadgeTxt}>{empty ? "0" : count > 99 ? "99+" : count}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.homeTitle}>Missed Jobs</Text>
        <Text style={s.homeSub} numberOfLines={1}>
          {empty ? "No missed jobs yet" : `You have ${count} missed job(s)`}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={empty ? C.g3 : C.red} />
    </TouchableOpacity>
  );
});

// ─── One job row ──────────────────────────────────────────────────────────────
const JobRow = memo(function JobRow({ job, onPress }: {
  job: MissedJob; onPress?: (j: MissedJob) => void;
}) {
  return (
    <TouchableOpacity
      style={s.row}
      activeOpacity={onPress ? 0.85 : 1}
      onPress={onPress ? () => onPress(job) : undefined}>
      {job.photo ? (
        <Image source={{ uri: job.photo }} style={s.thumb} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
      ) : (
        <View style={[s.thumb, s.thumbFallback]}>
          <MaterialCommunityIcons name={iconFor(job.category) as any} size={28} color={C.orange} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <View style={s.rowTop}>
          <Text style={s.ref} numberOfLines={1}>{job.ref}</Text>
          {!!job.missedAt && (
            <View style={s.timeWrap}>
              <Ionicons name="time-outline" size={12} color={C.red} />
              <Text style={s.timeTxt}>{timeAgo(job.missedAt)}</Text>
            </View>
          )}
        </View>
        <View style={s.catRow}>
          <MaterialCommunityIcons name={iconFor(job.category) as any} size={16} color={C.white} />
          <Text style={s.cat} numberOfLines={1}>{job.category}</Text>
        </View>
        <View style={s.rowBottom}>
          <Ionicons name="location" size={13} color={C.g1} />
          <Text style={s.loc} numberOfLines={1}>{job.location}</Text>
          {job.amount != null && (
            <View style={s.pricePill}><Text style={s.priceTxt}>{naira(job.amount)}</Text></View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
});

const keyOf = (j: MissedJob) => j.id;

// ─── Full-screen list ─────────────────────────────────────────────────────────
export default function MissedJobsScreen({ jobs, total, loading, onClose, onRefresh, onSelectJob }: {
  jobs: any[];                 // raw missed jobs exactly as the dashboard holds them
  total?: number;              // server total (may be larger than the list)
  loading?: boolean;
  onClose: () => void;
  onRefresh?: () => Promise<void> | void;
  onSelectJob?: (j: MissedJob) => void;
}) {
  const insets = useSafeAreaInsets();
  const list = useMemo<MissedJob[]>(() => (jobs || []).map(normalize), [jobs]);
  const shownTotal = Math.max(total || 0, list.length);
  const [filter,     setFilter]     = useState("All");
  const [showAll,    setShowAll]    = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Category chips with counts, built once per data change
  const chips = useMemo(() => {
    const m: Record<string, number> = {};
    for (const j of list) m[j.category] = (m[j.category] || 0) + 1;
    return [{ key: "All", count: list.length }, ...Object.keys(m).map(k => ({ key: k, count: m[k] }))];
  }, [list]);

  // If the chosen category disappears after a refresh, fall back to All
  useEffect(() => {
    if (filter !== "All" && !chips.some(c => c.key === filter)) setFilter("All");
  }, [chips, filter]);

  const filtered = useMemo(
    () => (filter === "All" ? list : list.filter(j => j.category === filter)),
    [list, filter]
  );
  const expanded = showAll || filter !== "All";
  const visible  = expanded ? filtered : filtered.slice(0, INITIAL_VISIBLE);
  const hidden   = filtered.length - visible.length;

  const renderItem = useCallback(
    ({ item }: { item: MissedJob }) => <JobRow job={item} onPress={onSelectJob} />,
    [onSelectJob]
  );

  const doRefresh = useCallback(async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try { await onRefresh(); } catch {}
    setRefreshing(false);
  }, [onRefresh]);

  const header = (
    <View>
      <View style={s.banner}>
        <View style={s.bannerIcon}>
          <MaterialCommunityIcons name="bell-off" size={26} color={C.white} />
        </View>
        <Text style={s.bannerCount}>{shownTotal}</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.bannerTitle}>Missed Jobs</Text>
          <Text style={s.bannerSub} numberOfLines={2}>
            You have {shownTotal} job(s) that you missed.
          </Text>
        </View>
      </View>

      {chips.length > 2 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipsRow} style={{ flexGrow: 0 }}>
          {chips.map(c => {
            const on = filter === c.key;
            return (
              <TouchableOpacity
                key={c.key}
                style={[s.chip, on && s.chipOn]}
                activeOpacity={0.85}
                onPress={() => setFilter(c.key)}>
                <Text style={[s.chipTxt, on && s.chipTxtOn]}>{c.key} ({c.count})</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const footer = hidden > 0 ? (
    <TouchableOpacity style={s.moreBtn} activeOpacity={0.85} onPress={() => setShowAll(true)}>
      <Text style={s.moreTxt}>See More ({hidden} more)</Text>
      <Ionicons name="arrow-forward" size={16} color={C.white} />
    </TouchableOpacity>
  ) : null;

  const empty = loading ? (
    <ActivityIndicator color={C.orange} style={{ marginTop: 50 }} />
  ) : (
    <View style={s.emptyBox}>
      <View style={s.emptyIcon}>
        <MaterialCommunityIcons name="bell-check" size={40} color={C.orange} />
      </View>
      <Text style={s.emptyTitle}>No missed jobs</Text>
      <Text style={s.emptySub}>You're all caught up. Stay online to get new jobs.</Text>
    </View>
  );

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.topBar}>
        <TouchableOpacity onPress={onClose} style={s.backBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.topTitle}>Missed Jobs</Text>
      </View>

      <FlatList
        data={visible}
        keyExtractor={keyOf}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={empty}
        showsVerticalScrollIndicator={false}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={7}
        removeClippedSubviews
        refreshControl={onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={doRefresh} tintColor={C.orange} colors={[C.orange]} />
        ) : undefined}
        contentContainerStyle={{ paddingBottom: 40 }}
      />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  // Home card
  homeCard:     { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#1c0d0f", borderRadius: 16, borderWidth: 1.5, borderColor: C.red, paddingHorizontal: 14, paddingVertical: 12 },
  homeBadge:    { width: 46, height: 46, borderRadius: 23, backgroundColor: C.redDeep, alignItems: "center", justifyContent: "center" },
  homeBadgeTxt: { color: C.white, fontSize: 24, fontWeight: "900" },
  homeCardEmpty:{ backgroundColor: "#11141B", borderColor: "rgba(255,255,255,0.13)", borderWidth: 1 },
  homeBadgeEmpty:{ backgroundColor: "#242833" },
  homeTitle:    { color: C.white, fontSize: 16, fontWeight: "900" },
  homeSub:      { color: C.g1, fontSize: 13, marginTop: 2 },

  // Screen
  root:         { flex: 1, backgroundColor: C.bg },
  topBar:       { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  backBtn:      { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  topTitle:     { color: C.white, fontSize: 22, fontWeight: "900" },

  banner:       { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 16, marginBottom: 14, backgroundColor: "#1c0d0f", borderRadius: 18, borderWidth: 1, borderColor: "rgba(239,68,68,0.35)", padding: 14 },
  bannerIcon:   { width: 50, height: 50, borderRadius: 25, backgroundColor: C.redDeep, alignItems: "center", justifyContent: "center" },
  bannerCount:  { color: C.redDeep, fontSize: 46, fontWeight: "900", lineHeight: 52 },
  bannerTitle:  { color: C.white, fontSize: 18, fontWeight: "900" },
  bannerSub:    { color: C.g1, fontSize: 12.5, marginTop: 2 },

  chipsRow:     { paddingHorizontal: 16, gap: 8, paddingBottom: 14 },
  chip:         { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  chipOn:       { backgroundColor: C.orange, borderColor: C.orange },
  chipTxt:      { color: C.g1, fontSize: 12.5, fontWeight: "700" },
  chipTxtOn:    { color: C.white },

  row:          { flexDirection: "row", gap: 12, marginHorizontal: 16, marginBottom: 12, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 10 },
  thumb:        { width: 78, height: 78, borderRadius: 12, backgroundColor: C.card2 },
  thumbFallback:{ alignItems: "center", justifyContent: "center" },
  rowTop:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  ref:          { color: C.red, fontSize: 12, fontWeight: "800", flexShrink: 1 },
  timeWrap:     { flexDirection: "row", alignItems: "center", gap: 3 },
  timeTxt:      { color: C.red, fontSize: 11.5, fontWeight: "600" },
  catRow:       { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 5 },
  cat:          { color: C.white, fontSize: 17, fontWeight: "800", flexShrink: 1 },
  rowBottom:    { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 7 },
  loc:          { flex: 1, color: C.g1, fontSize: 12.5 },
  pricePill:    { backgroundColor: C.redDeep, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 5 },
  priceTxt:     { color: C.white, fontSize: 13, fontWeight: "900" },

  moreBtn:      { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginHorizontal: 16, marginTop: 2, paddingVertical: 15, borderRadius: 16, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  moreTxt:      { color: C.white, fontSize: 15, fontWeight: "700" },

  emptyBox:     { alignItems: "center", paddingHorizontal: 32, paddingTop: 70, gap: 10 },
  emptyIcon:    { width: 84, height: 84, borderRadius: 42, backgroundColor: "rgba(255,107,0,0.12)", alignItems: "center", justifyContent: "center", marginBottom: 6 },
  emptyTitle:   { color: C.white, fontSize: 19, fontWeight: "900" },
  emptySub:     { color: C.g2, fontSize: 13.5, textAlign: "center", lineHeight: 20 },
});