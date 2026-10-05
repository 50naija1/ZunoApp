import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { authedFetch, CLR, mediaUrl, relativeTime, setStatusAuthToken } from "./status";

type Viewer = { viewer_type: string; name: string; profile_photo: string | null; viewed_at: string };

export default function StatusViewsScreen({
  token, statusId, onClose,
}: { token?: string; statusId: number; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Viewer[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

    useEffect(() => {
    if (token) setStatusAuthToken(token);
  }, [token]);

  const load = useCallback(async (next?: string | null) => {
    try {
      setError(null);
      const q = next ? `&cursor=${next}` : "";
      const d = await authedFetch(`/statuses/${statusId}/viewers?limit=30${q}`);
      setItems((p) => (next ? [...p, ...d.viewers] : d.viewers));
      if (d.total != null) setTotal(d.total);
      setCursor(d.next_cursor);
    } catch {
      setError("Unable to load viewers. Please try again.");
    }
  }, [statusId]);

  useEffect(() => { (async () => { await load(); setLoading(false); })(); }, [load]);

  return (
    <View style={st.root}>
      <View style={[st.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={st.title}>Status Views</Text>
      </View>
      {loading ? (
        <View style={st.center}><ActivityIndicator color={CLR.orange} size="large" /></View>
      ) : error && items.length === 0 ? (
        <View style={st.center}>
          <Text style={st.txt}>{error}</Text>
          <TouchableOpacity style={st.btn} onPress={async () => { setLoading(true); await load(); setLoading(false); }}>
            <Text style={st.btnTxt}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          ListHeaderComponent={<Text style={st.count}>{total ?? items.length} viewer{(total ?? items.length) === 1 ? "" : "s"}</Text>}
          ListEmptyComponent={<Text style={[st.txt, { textAlign: "center", marginTop: 40 }]}>No views yet.</Text>}
          onEndReachedThreshold={0.4}
          onEndReached={async () => {
            if (!cursor || more) return;
            setMore(true); await load(cursor); setMore(false);
          }}
          ListFooterComponent={more ? <ActivityIndicator color={CLR.orange} style={{ marginTop: 12 }} /> : null}
          renderItem={({ item }) => {
            const uri = mediaUrl(item.profile_photo);
            return (
              <View style={st.row}>
                {uri ? <Image source={{ uri }} style={st.avatar} /> :
                  <View style={[st.avatar, { alignItems: "center", justifyContent: "center" }]}>
                    <Ionicons name="person" size={20} color="#fff" />
                  </View>}
                <View>
                  <Text style={st.name}>{item.name}</Text>
                  <Text style={st.time}>Viewed {relativeTime(item.viewed_at)}</Text>
                </View>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: CLR.bg },
  header: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingBottom: 14 },
  title: { color: CLR.text, fontSize: 22, fontWeight: "900" },
  center: { alignItems: "center", paddingTop: 60, paddingHorizontal: 32, gap: 12 },
  txt: { color: CLR.grey1, fontSize: 14 },
  count: { color: CLR.grey2, fontSize: 13, fontWeight: "700", marginBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: CLR.surface2 },
  name: { color: CLR.text, fontSize: 15, fontWeight: "700" },
  time: { color: CLR.grey2, fontSize: 12, marginTop: 2 },
  btn: { backgroundColor: CLR.orange, borderRadius: 24, paddingVertical: 12, paddingHorizontal: 24 },
  btnTxt: { color: "#fff", fontWeight: "900" },
});