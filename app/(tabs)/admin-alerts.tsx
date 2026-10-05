import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../../services/context";
import { socketService } from "../../services/socketService";

const API = "https://zuno.ng/api";

const C = {
  bg: "#080808", surface: "#111111", border: "#242424",
  purple: "#a78bfa", green: "#22c55e", amber: "#f59e0b",
  red: "#ef4444", blue: "#60a5fa", white: "#ffffff",
  grey1: "#cccccc", grey2: "#888888",
};

type AlertItem = {
  id: number;
  type: string;
  priority: "high" | "normal" | "low";
  job_id: number | null;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
};

function iconFor(type: string) {
  switch (type) {
    case "new_job":     return { name: "alert-circle" as const, color: C.red };
    case "accepted":    return { name: "checkmark-circle" as const, color: C.green };
    case "rejected":    return { name: "close-circle" as const, color: C.red };
    case "viewed":      return { name: "eye" as const, color: C.blue };
    case "no_response": return { name: "warning" as const, color: C.amber };
    case "completed":   return { name: "checkmark-done-circle" as const, color: C.blue };
    default:            return { name: "notifications" as const, color: C.grey2 };
  }
}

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

export default function AdminAlertsScreen() {
  const router = useRouter();
  const { adminToken } = useAuth();

  const [alerts,     setAlerts]     = useState<AlertItem[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter,     setFilter]     = useState<"all" | "unread">("all");

  const fetchAlerts = async () => {
    try {
      const res  = await fetch(`${API}/admin/alerts`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) setAlerts(data.alerts || []);
    } catch {}
  };

  useEffect(() => {
    if (!adminToken) return;
    fetchAlerts().finally(() => setLoading(false));

    const unsub = socketService.onAdminAlert((newAlert: any) => {
      setAlerts(prev => [{ ...newAlert, is_read: 0 }, ...prev]);
    });
    return () => unsub();
  }, [adminToken]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchAlerts();
    setRefreshing(false);
  }, [adminToken]);

  const markRead = async (id: number) => {
    setAlerts(prev => prev.map(a => a.id === id ? { ...a, is_read: 1 } : a));
    try {
      await fetch(`${API}/admin/alerts/${id}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
    } catch {}
  };

  const markAllRead = async () => {
    setAlerts(prev => prev.map(a => ({ ...a, is_read: 1 })));
    try {
      await fetch(`${API}/admin/alerts/read-all`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
    } catch {}
  };

  const deleteAlert = (id: number) => {
    const doDelete = async () => {
      setAlerts(prev => prev.filter(a => a.id !== id));
      try {
        await fetch(`${API}/admin/alerts/${id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      } catch {}
    };
    if (Platform.OS === "web") { doDelete(); return; }
    Alert.alert("Delete Alert", "Remove this alert?", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: doDelete },
    ]);
  };

  const clearAll = () => {
    const doClear = async () => {
      setAlerts([]);
      try {
        await fetch(`${API}/admin/alerts/clear/all`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${adminToken}` },
        });
      } catch {}
    };
    if (Platform.OS === "web") {
      if (window.confirm("Clear all alerts permanently?")) doClear();
      return;
    }
    Alert.alert("Clear All", "Remove all alerts permanently?", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear All", style: "destructive", onPress: doClear },
    ]);
  };

  const openAlert = (alert: AlertItem) => {
    if (!alert.is_read) markRead(alert.id);
    if (alert.job_id) {
      router.push({ pathname: "/admin-job-details", params: { id: String(alert.job_id) } });
    }
  };

  const visibleAlerts = filter === "unread" ? alerts.filter(a => !a.is_read) : alerts;
  const unreadCount    = alerts.filter(a => !a.is_read).length;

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
        <Text style={s.headerTitle}>Alerts {unreadCount > 0 ? `(${unreadCount})` : ""}</Text>
        {alerts.length > 0 && (
          <TouchableOpacity onPress={markAllRead}>
            <Text style={s.markAllTxt}>Mark all as read</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.filterRow}>
        <TouchableOpacity
          style={[s.filterChip, filter === "all" && s.filterChipActive]}
          onPress={() => setFilter("all")}
        >
          <Text style={[s.filterTxt, filter === "all" && s.filterTxtActive]}>All ({alerts.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.filterChip, filter === "unread" && s.filterChipActive]}
          onPress={() => setFilter("unread")}
        >
          <Text style={[s.filterTxt, filter === "unread" && s.filterTxtActive]}>Unread ({unreadCount})</Text>
        </TouchableOpacity>
        {alerts.length > 0 && (
          <TouchableOpacity style={s.clearBtn} onPress={clearAll}>
            <Ionicons name="trash-outline" size={14} color={C.red} />
            <Text style={s.clearTxt}>Clear all</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.purple} />}
      >
        {visibleAlerts.length === 0 ? (
          <View style={s.emptyBox}>
            <Ionicons name="notifications-off-outline" size={36} color={C.grey2} />
            <Text style={s.emptyTxt}>No alerts</Text>
          </View>
        ) : (
          visibleAlerts.map((alert) => {
            const icon = iconFor(alert.type);
            return (
              <TouchableOpacity
                key={alert.id}
                style={[s.alertCard, !alert.is_read && s.alertCardUnread]}
                activeOpacity={0.8}
                onPress={() => openAlert(alert)}
              >
                <View style={[s.iconBox, { backgroundColor: icon.color + "22" }]}>
                  <Ionicons name={icon.name} size={20} color={icon.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={s.alertTopRow}>
                    <Text style={s.alertTitle} numberOfLines={1}>{alert.title}</Text>
                    {!alert.is_read && <View style={s.unreadDot} />}
                  </View>
                  <Text style={s.alertMsg} numberOfLines={2}>{alert.message}</Text>
                  <Text style={s.alertTime}>{timeAgo(alert.created_at)}</Text>
                </View>
                <TouchableOpacity style={s.deleteBtn} onPress={() => deleteAlert(alert.id)}>
                  <Ionicons name="close" size={16} color={C.grey2} />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingTop: 56, paddingHorizontal: 20, paddingBottom: 12,
  },
  headerTitle: { color: C.white, fontSize: 22, fontWeight: "900" },
  markAllTxt:  { color: C.purple, fontSize: 13, fontWeight: "700" },

  filterRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  filterChip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20,
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
  },
  filterChipActive: { backgroundColor: "rgba(167,139,250,0.15)", borderColor: C.purple },
  filterTxt:       { color: C.grey2, fontSize: 12, fontWeight: "700" },
  filterTxtActive: { color: C.purple },
  clearBtn: { flexDirection: "row", alignItems: "center", gap: 4, marginLeft: "auto" },
  clearTxt: { color: C.red, fontSize: 12, fontWeight: "700" },

  emptyBox: { alignItems: "center", paddingTop: 80, gap: 10 },
  emptyTxt: { color: C.grey2, fontSize: 14 },

  alertCard: {
    flexDirection: "row", alignItems: "flex-start", gap: 12,
    backgroundColor: C.surface, borderRadius: 14, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: C.border,
  },
  alertCardUnread: { borderLeftWidth: 3, borderLeftColor: C.purple },
  iconBox: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  alertTopRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  alertTitle: { color: C.white, fontSize: 14, fontWeight: "700", flex: 1 },
  unreadDot:  { width: 7, height: 7, borderRadius: 3.5, backgroundColor: C.purple },
  alertMsg:   { color: C.grey1, fontSize: 12.5, marginTop: 3, lineHeight: 18 },
  alertTime:  { color: C.grey2, fontSize: 11, marginTop: 6 },
  deleteBtn:  { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});