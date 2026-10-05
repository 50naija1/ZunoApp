import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { authedFetch, CLR, mediaUrl, relativeTime, setStatusAuthToken } from "./status";

type Data = {
  status: { id: number; type: string; caption: string | null; text_background: string | null;
    media_url: string | null; thumbnail_url: string | null; created_at: string; seconds_remaining: number };
  metrics: { unique_viewers: number; likes: number; replies: number };
};

function left(sec: number) {
  if (sec <= 0) return "Expired";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m left` : `${Math.max(m, 1)}m left`;
}

export default function StatusInsightsScreen({
  token, statusId, onClose, onViewers,
}: { token?: string; statusId: number; onClose: () => void; onViewers: () => void }) {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

   useEffect(() => {
    if (token) setStatusAuthToken(token);
  }, [token]);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await authedFetch(`/statuses/${statusId}/insights`));
    } catch {
      setError("Unable to load status insights. Please try again.");
    }
  }, [statusId]);

   useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const uri = data ? mediaUrl(data.status.thumbnail_url || data.status.media_url) : null;

  return (
    <View style={st.root}>
      <View style={[st.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={st.title}>Status Insights</Text>
      </View>
      {error ? (
        <View style={st.center}>
          <Text style={st.txt}>{error}</Text>
          <TouchableOpacity style={st.btn} onPress={load}><Text style={st.btnTxt}>Try again</Text></TouchableOpacity>
        </View>
      ) : !data ? (
        <View style={st.center}><ActivityIndicator color={CLR.orange} size="large" /></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}>
          <View style={st.preview}>
            {uri ? <Image source={{ uri }} style={st.thumb} /> :
              <View style={[st.thumb, { backgroundColor: data.status.text_background || CLR.surface2, alignItems: "center", justifyContent: "center", padding: 6 }]}>
                <Text numberOfLines={4} style={{ color: "#fff", fontSize: 11, fontWeight: "700", textAlign: "center" }}>{data.status.caption}</Text>
              </View>}
            <View style={{ flex: 1 }}>
              <Text style={st.caption} numberOfLines={2}>{data.status.caption || "Status"}</Text>
              <Text style={st.sub}>Posted {relativeTime(data.status.created_at)}</Text>
              <Text style={st.green}>Active · {left(data.status.seconds_remaining)}</Text>
            </View>
          </View>

          <Text style={st.section}>PERFORMANCE</Text>
          <View style={st.card}>
            <Row icon="eye-outline" label="Unique viewers" value={data.metrics.unique_viewers} />
            <Row icon="heart-outline" label="Likes" value={data.metrics.likes} />
            <Row icon="chatbubble-outline" label="Replies" value={data.metrics.replies} />
          </View>

          <Text style={st.section}>AUDIENCE</Text>
          <TouchableOpacity style={st.btn} onPress={onViewers}>
            <Text style={st.btnTxt}>View all viewers ({data.metrics.unique_viewers})</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
}

function Row({ icon, label, value }: { icon: any; label: string; value: number }) {
  return (
    <View style={st.row}>
      <Ionicons name={icon} size={18} color={CLR.grey1} />
      <Text style={st.rowLbl}>{label}</Text>
      <Text style={st.rowVal}>{value}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: CLR.bg },
  header: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingBottom: 14 },
  title: { color: CLR.text, fontSize: 22, fontWeight: "900" },
  center: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32, gap: 12 },
  txt: { color: CLR.grey1, fontSize: 14, textAlign: "center" },
  preview: { flexDirection: "row", gap: 12, backgroundColor: CLR.surface, borderRadius: 16, borderWidth: 1, borderColor: CLR.border, padding: 10 },
  thumb: { width: 76, height: 96, borderRadius: 12, backgroundColor: CLR.surface2 },
  caption: { color: CLR.text, fontSize: 15, fontWeight: "700" },
  sub: { color: CLR.grey2, fontSize: 12, marginTop: 6 },
  green: { color: CLR.green, fontSize: 12, fontWeight: "700", marginTop: 6 },
  section: { color: CLR.grey2, fontSize: 12, fontWeight: "800", letterSpacing: 0.8 },
  card: { backgroundColor: CLR.surface, borderRadius: 16, borderWidth: 1, borderColor: CLR.border, paddingHorizontal: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14 },
  rowLbl: { color: CLR.grey1, fontSize: 14, flex: 1 },
  rowVal: { color: CLR.text, fontSize: 18, fontWeight: "900" },
  btn: { backgroundColor: CLR.orange, borderRadius: 26, paddingVertical: 14, paddingHorizontal: 24, alignItems: "center" },
  btnTxt: { color: "#fff", fontWeight: "900", fontSize: 15 },
});