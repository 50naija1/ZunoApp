// screens/myStatus.tsx
// My Status — a management VIEW over the owner's existing statuses.
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, FlatList, Modal, RefreshControl,
  StatusBar, StyleSheet, Text, TouchableOpacity, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  authedFetch, CLR, deleteStatus, mediaUrl, setStatusAuthToken,
  StatusViewer,
  type StatusGroup, type StatusItem,
} from "./status";

type MyStatus = {
  id: number; type: StatusItem["type"]; caption: string | null;
  text_background: string | null; media_url: string | null;
  media_urls: string[]; thumbnail_url: string | null;
  visibility: StatusItem["visibility"];
  created_at: string; expires_at: string;
  seconds_remaining: number; views: number; likes: number; replies: number;
};
type Summary = { posts: number; views: number; likes: number } | null;

function formatLeft(sec: number) {
  if (sec <= 0) return "Expired";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m left` : `${Math.max(m, 1)}m left`;
}

export default function MyStatusScreen({
  token, onClose, onCreate,
}: {
  token?: string;
  onClose: () => void;
  onCreate: () => void; // opens your EXISTING Add Status sheet
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [items, setItems] = useState<MyStatus[]>([]);
  const [summary, setSummary] = useState<Summary>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [viewerStart, setViewerStart] = useState<number | null>(null);
  const firstFocus = useRef(true);

   useEffect(() => {
   if (token) setStatusAuthToken(token);
  }, [token]);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await authedFetch(`/statuses/me?tab=active`);
      setItems(data.statuses || []);
      setSummary(data.summary || null);
      setLoadedAt(Date.now());
      setNow(Date.now());
    } catch {
      setError("Unable to load your statuses. Please try again.");
    }
  }, []);

  // First load (shows spinner)
  useEffect(() => {
    (async () => { setLoading(true); await load(); setLoading(false); })();
  }, [load]);

  // Silent refresh whenever the screen comes back into view
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) { firstFocus.current = false; return; }
      load();
    }, [load])
  );

   // Refresh counts every 30s while the screen is open
  useEffect(() => {
    const t = setInterval(() => { load(); }, 30000);
    return () => clearInterval(t);
  }, [load]);

  // Tick the countdown every 30s (based on server seconds, not device date)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const remaining = (s: MyStatus) =>
    Math.max(0, s.seconds_remaining - Math.floor((now - loadedAt) / 1000));

  const openInsights = (id: number) =>
    router.push({ pathname: "/status-insights", params: { id: String(id) } });
  const openViewers = (id: number) =>
    router.push({ pathname: "/status-views", params: { id: String(id) } });

  const confirmDelete = (s: MyStatus) =>
    Alert.alert("Delete status?", "This removes it for everyone and can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: async () => {
          try {
            await deleteStatus(s.id);
            setItems((prev) => prev.filter((x) => x.id !== s.id)); // after server OK
          } catch {
            Alert.alert("Couldn't delete", "Please try again.");
          }
        },
      },
    ]);

  const openMenu = (s: MyStatus) =>
    Alert.alert("Manage status", undefined, [
      { text: "View insights", onPress: () => openInsights(s.id) },
      { text: "View viewers", onPress: () => openViewers(s.id) },
      { text: "Delete", style: "destructive", onPress: () => confirmDelete(s) },
      { text: "Cancel", style: "cancel" },
    ]);

  const toViewerItem = (s: MyStatus): StatusItem => ({
    id: s.id,
    user: { id: 0, name: "My status", profile_photo: null },
    type: s.type, media_url: s.media_url, media_urls: s.media_urls,
    thumbnail_url: s.thumbnail_url, caption: s.caption,
    text_background: s.text_background, visibility: s.visibility,
    is_promoted: false, view_count: s.views, reaction_count: s.likes,
    viewed: true, created_at: s.created_at, expires_at: s.expires_at,
  });

  const viewerGroup: StatusGroup | null =
    viewerStart === null ? null : {
      user: { id: 0, name: "My status", profile_photo: null },
      statuses: items.slice(viewerStart).map(toViewerItem),
      all_viewed: true,
      latest_at: items[0]?.created_at ?? "",
    };

  const renderCard = ({ item, index }: { item: MyStatus; index: number }) => {
    const uri = mediaUrl(item.thumbnail_url || item.media_url);
    const left = remaining(item);
    return (
      <View style={st.card}>
        <TouchableOpacity activeOpacity={0.85} onPress={() => setViewerStart(index)}>
          {uri ? (
            <Image source={{ uri }} style={st.thumb} />
          ) : (
            <View style={[st.thumb, { backgroundColor: item.text_background || CLR.surface2, alignItems: "center", justifyContent: "center", padding: 6 }]}>
              <Text numberOfLines={4} style={st.thumbText}>{item.caption}</Text>
            </View>
          )}
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={st.caption} numberOfLines={2}>
            {item.caption || (item.type === "video" ? "Video status" : "Photo status")}
          </Text>
          <View style={st.metrics}>
            <Ionicons name="eye-outline" size={14} color={CLR.grey1} />
            <Text style={st.metricTxt}>{item.views}</Text>
            <Ionicons name="heart-outline" size={14} color={CLR.grey1} style={{ marginLeft: 12 }} />
            <Text style={st.metricTxt}>{item.likes}</Text>
            <Ionicons name="chatbubble-outline" size={14} color={CLR.grey1} style={{ marginLeft: 12 }} />
            <Text style={st.metricTxt}>{item.replies ?? 0}</Text>
          </View>
          <Text style={[st.left, left <= 0 && { color: "#f87171" }]}>
            Active · {formatLeft(left)}
          </Text>
                   <View style={st.btnRow}>
            <TouchableOpacity style={[st.insightsBtn, { marginTop: 0 }]} onPress={() => openInsights(item.id)}>
              <Text style={st.insightsTxt}>Insights</Text>
            </TouchableOpacity>
            {item.type !== "text" && left > 0 && (
              <TouchableOpacity
                style={st.boostBtn}
                onPress={() =>
                  router.push({
                   pathname: "/my-promotions",
                    params: { status_id: String(item.id), thumb: uri || "" },
                  })
                }
              >
                <Text style={st.boostTxt}>Boost</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        <TouchableOpacity
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={() => openMenu(item)}
        >
          <Ionicons name="ellipsis-vertical" size={20} color="#fff" />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={st.root}>
      <StatusBar barStyle="light-content" backgroundColor={CLR.bg} />
      <View style={[st.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
         <Text style={st.title}>My Status</Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          onPress={() => router.push("/my-promotions")}
          style={{ borderWidth: 1, borderColor: CLR.orange, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 }}
        >
          <Text style={{ color: CLR.orange, fontWeight: "800", fontSize: 12 }}>Promotions</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={st.center}><ActivityIndicator color={CLR.orange} size="large" /></View>
      ) : error ? (
        <View style={st.center}>
          <Text style={st.emptyTitle}>{error}</Text>
          <TouchableOpacity style={st.btn} onPress={async () => { setLoading(true); await load(); setLoading(false); }}>
            <Text style={st.btnTxt}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(s) => String(s.id)}
          renderItem={renderCard}
          contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 12 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} tintColor={CLR.orange}
              onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />
          }
          ListHeaderComponent={
            <View style={{ gap: 14, marginBottom: 6 }}>
              {summary && (
                <View style={st.summary}>
                  <Text style={st.sumTitle}>Your status performance</Text>
                  <Text style={st.sumSub}>Last 7 days</Text>
                  <View style={st.sumRow}>
                    <Stat label="Posts" value={summary.posts} />
                    <Stat label="Views" value={summary.views} />
                    <Stat label="Likes" value={summary.likes} />
                  </View>
                </View>
              )}
              <TouchableOpacity style={st.btn} onPress={onCreate}>
                <Ionicons name="add" size={18} color="#fff" />
                <Text style={st.btnTxt}>Create Status</Text>
              </TouchableOpacity>
              <Text style={st.section}>ACTIVE ({items.length})</Text>
            </View>
          }
          ListEmptyComponent={
            <View style={st.center}>
              <Text style={st.emptyTitle}>You haven't posted a status yet.</Text>
              <Text style={st.emptySub}>Share a photo, video, text, product or service with Zuno.</Text>
            </View>
          }
        />
      )}

      <Modal visible={viewerGroup !== null} animationType="fade" statusBarTranslucent
        onRequestClose={() => setViewerStart(null)}>
        {viewerGroup && (
          <StatusViewer
            groups={[viewerGroup]}
            startGroupIndex={0}
            isOwner
            onClose={() => setViewerStart(null)}
            onItemDeleted={(id) => setItems((prev) => prev.filter((x) => x.id !== id))}
            onChat={() => {}} onBook={() => {}} onViewProduct={() => {}}
          />
        )}
      </Modal>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={{ alignItems: "center", flex: 1 }}>
      <Text style={st.statVal}>{value}</Text>
      <Text style={st.statLbl}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: CLR.bg },
  header: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingBottom: 14 },
  title: { color: CLR.text, fontSize: 22, fontWeight: "900" },
  center: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32, gap: 10 },
  summary: { backgroundColor: CLR.surface, borderRadius: 16, borderWidth: 1, borderColor: CLR.border, padding: 16 },
  sumTitle: { color: CLR.text, fontSize: 15, fontWeight: "800" },
  sumSub: { color: CLR.grey2, fontSize: 11.5, marginTop: 2, marginBottom: 12 },
  sumRow: { flexDirection: "row" },
  statVal: { color: CLR.text, fontSize: 22, fontWeight: "900" },
  statLbl: { color: CLR.grey2, fontSize: 11.5, marginTop: 2 },
  btn: { flexDirection: "row", gap: 6, backgroundColor: CLR.orange, borderRadius: 26, paddingVertical: 14, paddingHorizontal: 24, alignItems: "center", justifyContent: "center" },
  btnTxt: { color: "#fff", fontWeight: "900", fontSize: 15 },
  section: { color: CLR.grey2, fontSize: 12, fontWeight: "800", letterSpacing: 0.8 },
  card: { flexDirection: "row", gap: 12, alignItems: "center", backgroundColor: CLR.surface, borderRadius: 16, borderWidth: 1, borderColor: CLR.border, padding: 10 },
  thumb: { width: 76, height: 96, borderRadius: 12, backgroundColor: CLR.surface2 },
  thumbText: { color: "#fff", fontSize: 11, fontWeight: "700", textAlign: "center" },
  caption: { color: CLR.text, fontSize: 14, fontWeight: "700" },
  metrics: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8 },
  metricTxt: { color: CLR.grey1, fontSize: 13, fontWeight: "700" },
  left: { color: CLR.green, fontSize: 12, fontWeight: "700", marginTop: 8 },
  insightsBtn: { alignSelf: "flex-start", marginTop: 10, borderWidth: 1, borderColor: CLR.orange, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 5 },
  insightsTxt: { color: CLR.orange, fontWeight: "800", fontSize: 12 },
   btnRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  boostBtn: { backgroundColor: CLR.orange, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 5 },
  boostTxt: { color: "#fff", fontWeight: "800", fontSize: 12 },
  emptyTitle: { color: CLR.text, fontSize: 16, fontWeight: "800", textAlign: "center" },
  emptySub: { color: CLR.grey2, fontSize: 13, textAlign: "center", lineHeight: 19 },
});