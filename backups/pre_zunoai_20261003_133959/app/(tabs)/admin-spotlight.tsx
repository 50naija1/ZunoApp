// app/(tabs)/admin-spotlight.tsx
//
// Zuno Spotlight campaign list. Shows every campaign with its live
// status, lets you pause/resume/archive/delete, and links to the create
// screen. Reuses the already-tested GET/PATCH/DELETE endpoints from
// Stage 1 as-is.
//
// FIX (this pass): every fetch() here now goes through safeJson(), which
// checks the response's content-type before trying to parse it as JSON.
// Previously a non-JSON response (e.g. Express's default HTML 404 page,
// which is exactly what you get if the DELETE /campaigns/:id/permanent
// or DELETE /media backend routes haven't been deployed yet) crashed
// with a raw, unreadable "Unexpected token < in JSON" error. Now it
// throws a clear "Server error 404" instead, and logs the actual raw
// response body to the console for debugging — same defensive pattern
// already used in admin-spotlight-create.tsx and screens/status.tsx's
// authedFetch().
//
// Real, permanent Delete button added on every card, separate from
// Archive. Archive only sets status='archived' — the row and every
// uploaded file stayed on the server forever, which is why old test
// campaigns kept piling up with no way to actually remove them. Delete
// calls DELETE /admin/spotlight/campaigns/:id/permanent (see
// apply_spotlight_permanent_delete.py), which deletes the database row
// AND every media file it referenced. Archive is left untouched for
// anything that still wants a reversible "hide" action.

import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { useAuth } from "../../services/context";

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";

const C = {
  bg: "#0f0f12",
  surface: "#161619",
  surface2: "#1f1f26",
  border: "#2a2a32",
  primary: "#8b5cf6",
  primaryDim: "rgba(139,92,246,0.1)",
  success: "#10b981",
  successDim: "rgba(16,185,129,0.1)",
  warning: "#f59e0b",
  warningDim: "rgba(245,158,11,0.1)",
  danger: "#ef4444",
  dangerDim: "rgba(239,68,68,0.1)",
  grey2: "#9ca3af",
  grey3: "#6b7280",
  white: "#ffffff",
};

type Campaign = {
  id: number;
  name: string;
  status: string;
  priority: string;
  media_url: string | null;
  thumbnail_url: string | null;
  media_type: "image" | "video";
  campaign_type: string;
  impressions: number;
  clicks: number;
  start_at: string;
  end_at: string;
};

function statusMeta(status: string): { color: string; bg: string; label: string } {
  switch (status) {
    case "live": return { color: C.success, bg: C.successDim, label: "LIVE" };
    case "scheduled": return { color: C.warning, bg: C.warningDim, label: "Scheduled" };
    case "paused": return { color: C.grey2, bg: C.surface2, label: "Paused" };
    case "expired": return { color: C.grey3, bg: C.surface2, label: "Expired" };
    case "rejected": return { color: C.danger, bg: C.dangerDim, label: "Rejected" };
    case "archived": return { color: C.grey3, bg: C.surface2, label: "Archived" };
    default: return { color: C.grey2, bg: C.surface2, label: status };
  }
}

function mediaUrl(p?: string | null) {
  if (!p) return null;
  return p.startsWith("http") ? p : `${ORIGIN}${p}`;
}

// Parses a fetch Response as JSON only if it actually says it's JSON.
// Otherwise reads it as text, logs the raw body (so the real cause — a
// 404 HTML page, a 500 error page, a proxy timeout page — is visible in
// the console instead of hidden behind a cryptic parse error), and
// throws a clear, short message instead.
async function safeJson(res: Response, label: string): Promise<any> {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    const raw = await res.text();
    console.warn(`[${label}] non-JSON response (${res.status}):`, raw.slice(0, 300));
    throw new Error(
      res.status === 404
        ? "This action isn't available on the server yet — it may need to be deployed."
        : `Server error (${res.status}).`
    );
  }
  return res.json();
}

export default function AdminSpotlightScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { adminToken } = useAuth();

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}/admin/spotlight/campaigns`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await safeJson(res, "Spotlight list");
      if (data.success) setCampaigns(data.campaigns || []);
    } catch (e: any) {
      console.warn("[Spotlight] load failed:", e?.message || e);
      // Silent to the user here — pull-to-refresh lets them retry, and
      // the empty/loading state already communicates something's off.
    }
  }, [adminToken]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await load();
      setLoading(false);
    })();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const setStatus = async (id: number, status: string) => {
    try {
      const res = await fetch(`${API}/admin/spotlight/campaigns/${id}/status`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status }),
      });
      const data = await safeJson(res, "Spotlight status update");
      if (!data.success) throw new Error(data.message || "Couldn't update status.");
      await load();
    } catch (e: any) {
      Alert.alert("Couldn't update", e?.message || "Please try again.");
    }
  };

  const archiveCampaign = (id: number) => {
    Alert.alert("Archive this Spotlight?", "It will stop showing and can't easily be brought back.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Archive",
        style: "destructive",
        onPress: async () => {
          try {
            const res = await fetch(`${API}/admin/spotlight/campaigns/${id}`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${adminToken}` },
            });
            const data = await safeJson(res, "Spotlight archive");
            if (!data.success) throw new Error(data.message || "Couldn't archive.");
            await load();
          } catch (e: any) {
            Alert.alert("Couldn't archive", e?.message || "Please try again.");
          }
        },
      },
    ]);
  };

  // Real, permanent removal — deletes the database row AND every media
  // file it referenced. Available on every card regardless of status, so
  // old test campaigns (live, archived, expired — any of them) can
  // actually be cleaned up instead of piling up forever.
  const deleteCampaign = (id: number, name: string) => {
    Alert.alert(
      "Permanently delete this Spotlight?",
      `"${name}" and all of its images/videos will be removed completely. This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setDeletingId(id);
            try {
              const res = await fetch(`${API}/admin/spotlight/campaigns/${id}/permanent`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${adminToken}` },
              });
              const data = await safeJson(res, "Spotlight delete");
              if (!data.success) throw new Error(data.message || "Couldn't delete.");
              // Remove it from the list immediately rather than waiting on
              // a full reload — feels instant, and load() still runs after
              // to stay in sync with the server either way.
              setCampaigns((prev) => prev.filter((c) => c.id !== id));
              await load();
            } catch (e: any) {
              Alert.alert("Couldn't delete", e?.message || "Please try again.");
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Zuno Spotlight</Text>
        <TouchableOpacity
          onPress={() => router.push("/admin-spotlight-create")}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="add-circle" size={26} color={C.primary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={s.centerFill}>
          <ActivityIndicator color={C.primary} size="large" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
          showsVerticalScrollIndicator={false}
        >
          {campaigns.length === 0 ? (
            <View style={s.emptyBox}>
              <Ionicons name="megaphone-outline" size={36} color={C.grey3} />
              <Text style={s.emptyTitle}>No Spotlight campaigns yet</Text>
              <Text style={s.emptySub}>Tap + above to post your first one.</Text>
            </View>
          ) : (
            campaigns.map((c) => {
              const meta = statusMeta(c.status);
              const uri = mediaUrl(c.thumbnail_url || c.media_url);
              const isDeleting = deletingId === c.id;
              return (
                <View key={c.id} style={[s.card, isDeleting && { opacity: 0.5 }]}>
                  {/* Per-card delete handle — always available, top-right
                      corner of the card, independent of status. */}
                  <TouchableOpacity
                    style={s.deleteHandle}
                    onPress={() => deleteCampaign(c.id, c.name)}
                    disabled={isDeleting}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    activeOpacity={0.7}
                  >
                    {isDeleting ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Ionicons name="trash" size={14} color="#ffffff" />
                    )}
                  </TouchableOpacity>

                  <View style={s.cardTop}>
                    {uri ? (
                      <Image source={{ uri }} style={s.cardThumb} />
                    ) : (
                      <View style={[s.cardThumb, s.cardThumbFallback]}>
                        <Ionicons name="image-outline" size={20} color={C.grey3} />
                      </View>
                    )}
                    <View style={{ flex: 1, paddingRight: 26 }}>
                      <View style={[s.statusPill, { backgroundColor: meta.bg }]}>
                        <Text style={[s.statusPillTxt, { color: meta.color }]}>{meta.label}</Text>
                      </View>
                      <Text style={s.cardName} numberOfLines={1}>{c.name}</Text>
                      <Text style={s.cardMeta} numberOfLines={1}>
                        {c.campaign_type.replace(/_/g, " ")} · {c.priority} priority
                      </Text>
                    </View>
                  </View>

                  <View style={s.statsRow}>
                    <View style={s.statItem}>
                      <Text style={s.statNum}>{c.impressions ?? 0}</Text>
                      <Text style={s.statLabel}>Impressions</Text>
                    </View>
                    <View style={s.statItem}>
                      <Text style={s.statNum}>{c.clicks ?? 0}</Text>
                      <Text style={s.statLabel}>Clicks</Text>
                    </View>
                  </View>

                  <View style={s.actionsRow}>
                    {c.status === "live" && (
                      <TouchableOpacity style={s.actionBtn} onPress={() => setStatus(c.id, "paused")}>
                        <Ionicons name="pause" size={14} color={C.grey2} />
                        <Text style={s.actionTxt}>Pause</Text>
                      </TouchableOpacity>
                    )}
                    {c.status === "paused" && (
                      <TouchableOpacity style={s.actionBtn} onPress={() => setStatus(c.id, "scheduled")}>
                        <Ionicons name="play" size={14} color={C.success} />
                        <Text style={[s.actionTxt, { color: C.success }]}>Resume</Text>
                      </TouchableOpacity>
                    )}
                    {c.status !== "archived" && (
                      <TouchableOpacity style={s.actionBtn} onPress={() => archiveCampaign(c.id)}>
                        <Ionicons name="archive-outline" size={14} color={C.grey2} />
                        <Text style={s.actionTxt}>Archive</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[s.actionBtn, s.deleteBtn]}
                      onPress={() => deleteCampaign(c.id, c.name)}
                      disabled={isDeleting}
                    >
                      <Ionicons name="trash-outline" size={14} color={C.danger} />
                      <Text style={[s.actionTxt, { color: C.danger }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {campaigns.length > 0 && (
        <TouchableOpacity
          style={s.fab}
          onPress={() => router.push("/admin-spotlight-create")}
          activeOpacity={0.85}
        >
          <LinearGradient
            colors={[C.primary, "#6d28d9"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.fabGradient}
          >
            <Ionicons name="add" size={28} color="#ffffff" />
          </LinearGradient>
        </TouchableOpacity>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  headerTitle: { color: C.white, fontSize: 17, fontWeight: "800" },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyBox: { alignItems: "center", paddingTop: 80, gap: 10 },
  emptyTitle: { color: C.white, fontSize: 15, fontWeight: "800" },
  emptySub: { color: C.grey3, fontSize: 13 },
  card: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    marginBottom: 12,
    position: "relative",
  },
  deleteHandle: {
    position: "absolute",
    top: -8,
    right: -8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: C.danger,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: C.bg,
    zIndex: 10,
    elevation: 6,
  },
  cardTop: { flexDirection: "row", gap: 12, marginBottom: 12 },
  cardThumb: { width: 56, height: 56, borderRadius: 12 },
  cardThumbFallback: { backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" },
  statusPill: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, marginBottom: 5 },
  statusPillTxt: { fontSize: 10, fontWeight: "900", letterSpacing: 0.5 },
  cardName: { color: C.white, fontSize: 14.5, fontWeight: "800", marginBottom: 2 },
  cardMeta: { color: C.grey2, fontSize: 11.5, textTransform: "capitalize" },
  statsRow: { flexDirection: "row", gap: 24, marginBottom: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.surface2 },
  statItem: {},
  statNum: { color: C.white, fontSize: 17, fontWeight: "900" },
  statLabel: { color: C.grey3, fontSize: 10.5, marginTop: 1 },
  actionsRow: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.surface2,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  deleteBtn: {
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.35)",
  },
  actionTxt: { color: C.grey2, fontSize: 12, fontWeight: "700" },
  fab: { position: "absolute", right: 20, bottom: 30, borderRadius: 30, overflow: "hidden" },
  fabGradient: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
});