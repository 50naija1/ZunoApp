import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api/admin/location";
const POLL_MS = 10000;
const C = { bg: "#0a0a0c", surface: "#131316", border: "#232327", purple: "#a78bfa", green: "#22c55e",
  amber: "#f59e0b", orange: "#fb923c", red: "#ef4444", text: "#ffffff", grey: "#84848c" };

const STATE = {
  live: { color: C.green, text: "Live" },
  recent: { color: C.amber, text: "Recent" },
  stale: { color: C.orange, text: "Last known location (outdated)" },
  unavailable: { color: C.red, text: "Location unavailable" },
} as const;

function ageText(sec: number) {
  if (sec < 10) return "just now";
  if (sec < 60) return `${Math.floor(sec)} sec ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} hr ago`;
  return `${Math.floor(sec / 86400)} days ago`;
}

const MAP_HTML = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#map{height:100%;margin:0;background:#111}</style></head><body><div id="map"></div><script>
var map=L.map('map').setView([0,0],2);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
var m=null,first=true;
window.updateMap=function(p){
  if(!p){if(m){map.removeLayer(m);m=null;}return;}
  var c=[p.lat,p.lng];
  if(!m){m=L.circleMarker(c,{radius:11,color:'#fff',weight:3,fillColor:p.color,fillOpacity:1}).addTo(map);}
  else{m.setLatLng(c);m.setStyle({fillColor:p.color});}
  if(first){map.setView(c,15);first=false;}
};
</script></body></html>`;

export default function AdminLocationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { adminToken } = useAuth();
  const headers = { Authorization: `Bearer ${adminToken}` };

  const [q, setQ] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [overview, setOverview] = useState<any | null>(null);
  const [selId, setSelId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [error, setError] = useState("");
  const [online, setOnline] = useState<any[]>([]);
  const webRef = useRef<WebView>(null);
  const mapReady = useRef(false);

   // Loads the summary and the online list, and again each time you return from an artisan.
  useEffect(() => {
    if (!adminToken || selId) return;
    fetch(`${API}/overview`, { headers }).then(r => r.json()).then(j => j.success && setOverview(j)).catch(() => {});
    fetch(`${API}/online`, { headers }).then(r => r.json()).then(j => j.success && setOnline(j.artisans)).catch(() => {});
  }, [adminToken, selId]);

  const search = async () => {
    if (q.trim().length < 2) return;
    setSearching(true); setError("");
    try {
      const j = await (await fetch(`${API}/search?q=${encodeURIComponent(q.trim())}`, { headers })).json();
      setResults(j.success ? j.artisans : []);
      if (!j.success) setError(j.message || "Search failed");
    } catch { setError("Check your connection."); }
    setSearching(false);
  };

  const loadDetail = useCallback(async () => {
    if (!selId || !adminToken) return;
    try {
      const j = await (await fetch(`${API}/${selId}`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
      if (j.success) { setDetail(j); setError(""); } else setError(j.message || "Could not load");
    } catch { setError("Connection interrupted."); }
  }, [selId, adminToken]);

  // Poll only while one artisan is open. Stops when closed.
  useEffect(() => {
    if (!selId) return;
    loadDetail();
    const iv = setInterval(loadDetail, POLL_MS);
    return () => clearInterval(iv);
  }, [selId, loadDetail]);

  const a = detail?.artisan;
  const meta = a ? STATE[a.state as keyof typeof STATE] : null;

  useEffect(() => {
    if (!mapReady.current || !webRef.current || !a) return;
    const p = a.lat !== null ? { lat: a.lat, lng: a.lng, color: a.state === "live" ? "#22c55e" : "#888888" } : null;
    webRef.current.injectJavaScript(`window.updateMap(${JSON.stringify(p)});true;`);
  }, [a?.lat, a?.lng, a?.state]);

  const back = () => { if (selId) { setSelId(null); setDetail(null); mapReady.current = false; } else router.back(); };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity style={s.back} onPress={back}><Ionicons name="arrow-back" size={22} color={C.text} /></TouchableOpacity>
        <Text style={s.title}>Artisan Location</Text>
      </View>

      {!selId ? (
       <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {overview && (
            <Text style={s.sub}>
              Online: {overview.online}  ·  Active jobs: {overview.active_jobs}  ·  Active jobs with no recent location: {overview.active_jobs_no_recent_location}
            </Text>
          )}
          <View style={s.search}>
            <Ionicons name="search" size={16} color={C.grey} />
            <TextInput style={s.input} placeholder="Name, phone, artisan ID or job ID" placeholderTextColor={C.grey}
              value={q} onChangeText={setQ} onSubmitEditing={search} returnKeyType="search" />
          </View>
          {searching && <ActivityIndicator color={C.purple} style={{ marginTop: 16 }} />}
          {!!error && <Text style={[s.sub, { color: C.red }]}>{error}</Text>}
              {q.trim().length < 2 && (
            <Text style={[s.sub, { marginTop: 14, fontWeight: "800" }]}>
              {online.length > 0 ? `Online artisans (${online.length})` : "No artisans online right now"}
            </Text>
          )}
          {(q.trim().length >= 2 ? results : online).map(r => {
            const m = STATE[r.state as keyof typeof STATE];
            return (
              <TouchableOpacity key={r.id} style={s.row} onPress={() => setSelId(r.id)}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{r.name}</Text>
               <Text style={s.sub}>{r.category} · {r.online ? "Online" : "Offline"}{r.has_job ? " · Active job" : ""}</Text>
                </View>
                <View style={[s.dot, { backgroundColor: m.color }]} />
                <Text style={{ color: m.color, fontSize: 12, fontWeight: "800" }}>{m.text.split(" (")[0]}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : !detail ? (
        <View style={s.center}><ActivityIndicator color={C.purple} size="large" /></View>
      ) : (
        <>
          <View style={{ flex: 1 }}>
            {a.lat !== null ? (
              <WebView ref={webRef} originWhitelist={["*"]} source={{ html: MAP_HTML, baseUrl: "https://zuno.ng" }}
                javaScriptEnabled domStorageEnabled style={{ backgroundColor: "#111" }}
                onLoadEnd={() => {
                  mapReady.current = true;
                  webRef.current?.injectJavaScript(`window.updateMap(${JSON.stringify({ lat: a.lat, lng: a.lng, color: a.state === "live" ? "#22c55e" : "#888888" })});true;`);
                }} />
            ) : (
              <View style={s.center}><Ionicons name="location-outline" size={40} color={C.grey} />
                <Text style={s.name}>No location received yet</Text></View>
            )}
          </View>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 14 }]}>
            <Text style={s.name}>{a.name}</Text>
            <Text style={s.sub}>{a.category} · {a.online ? "Online" : "Offline"}</Text>
            <View style={s.statusRow}>
              <View style={[s.dot, { backgroundColor: meta!.color }]} />
              <Text style={{ color: meta!.color, fontWeight: "800" }}>{meta!.text}</Text>
            </View>
            {a.age_seconds !== null && (
              <Text style={s.sub}>Last update {ageText(a.age_seconds)}{a.accuracy !== null ? `  ·  Accuracy ${Math.round(a.accuracy)} m` : ""}</Text>
            )}
            {detail.job ? (
              <Text style={[s.sub, { marginTop: 8 }]}>
                Job #{detail.job.id} · {detail.job.title} · {detail.job.stage.replace(/_/g, " ")} · Customer: {detail.job.customer || "—"}
              </Text>
            ) : <Text style={[s.sub, { marginTop: 8 }]}>No active job</Text>}
            {!!error && <Text style={[s.sub, { color: C.red }]}>{error}</Text>}
            <Text style={[s.sub, { marginTop: 8 }]}>Viewing this location is recorded in the audit log.</Text>
          </View>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 10 },
  back: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", marginRight: 12 },
  title: { color: C.text, fontSize: 18, fontWeight: "900" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, height: 46, marginTop: 10 },
  input: { flex: 1, color: C.text, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, marginTop: 10 },
  name: { color: C.text, fontSize: 16, fontWeight: "900" },
  sub: { color: C.grey, fontSize: 12.5, marginTop: 2 },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 6 },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, borderTopWidth: 1, borderColor: C.border },
  statusRow: { flexDirection: "row", alignItems: "center", marginTop: 8 },
});