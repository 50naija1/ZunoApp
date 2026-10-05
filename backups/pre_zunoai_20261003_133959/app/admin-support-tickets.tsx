import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";

// Same theme tokens as app/(tabs)/admin-dashboard.tsx, kept in sync so this
// screen doesn't visually stand apart from the rest of the admin app.
const DARK = {
  mode: "dark" as const,
  bg: "#0a0a0c",
  surface: "#131316",
  surface2: "#1a1a1e",
  border: "#232327",
  purple: "#a78bfa",
  purpleDim: "rgba(167,139,250,0.12)",
  green: "#22c55e",
  greenDim: "rgba(34,197,94,0.12)",
  amber: "#f59e0b",
  amberDim: "rgba(245,158,11,0.12)",
  red: "#ef4444",
  redDim: "rgba(239,68,68,0.12)",
  blue: "#60a5fa",
  blueDim: "rgba(96,165,250,0.12)",
  white: "#ffffff",
  grey1: "#c4c4cc",
  grey2: "#84848c",
  grey3: "#4a4a52",
  statusBarStyle: "light-content" as const,
};

const LIGHT = {
  mode: "light" as const,
  bg: "#f5f5f7",
  surface: "#ffffff",
  surface2: "#eeeef1",
  border: "#e2e2e6",
  purple: "#7c3aed",
  purpleDim: "rgba(124,58,237,0.08)",
  green: "#16a34a",
  greenDim: "rgba(22,163,74,0.08)",
  amber: "#d97706",
  amberDim: "rgba(217,119,6,0.08)",
  red: "#dc2626",
  redDim: "rgba(220,38,38,0.08)",
  blue: "#2563eb",
  blueDim: "rgba(37,99,235,0.08)",
  white: "#0a0a0c",
  grey1: "#3f3f46",
  grey2: "#6b6b74",
  grey3: "#9b9ba3",
  statusBarStyle: "dark-content" as const,
};

type Theme = typeof DARK;

type Ticket = {
  id: number;
  name: string;
  phone: string;
  email: string;
  message: string;
  status: "open" | "in_progress" | "resolved";
  ticket_type: "contact_form" | "pin_reset";
  guest_user_id: number | null;
  created_at: string;
};

const TYPE_FILTERS = [
  { key: "all", label: "All" },
  { key: "pin_reset", label: "PIN Resets" },
  { key: "contact_form", label: "Contact Form" },
];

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

export default function AdminSupportTicketsScreen() {
  const router = useRouter();
  const { adminToken } = useAuth();

  const [isDark] = useState(true);
  const C = isDark ? DARK : LIGHT;
  const s = useMemo(() => makeStyles(C), [C]);

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [typeFilter, setTypeFilter] = useState("all");
  const [clearingId, setClearingId] = useState<number | null>(null);

  const fetchTickets = async () => {
    try {
      const res = await fetch(`${API}/admin/support-tickets?status=open`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (data.success) setTickets(data.tickets || []);
    } catch {}
  };

  useEffect(() => {
    if (!adminToken) return;
    fetchTickets().finally(() => setLoading(false));
  }, [adminToken]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchTickets();
    setRefreshing(false);
  }, [adminToken]);

  const filteredTickets = useMemo(() => {
    if (typeFilter === "all") return tickets;
    return tickets.filter(t => t.ticket_type === typeFilter);
  }, [tickets, typeFilter]);

  const confirmClearPin = (ticket: Ticket) => {
    const doClear = async () => {
      setClearingId(ticket.id);
      try {
        const res = await fetch(`${API}/admin/support-tickets/${ticket.id}/clear-pin`, {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        const data = await res.json();
        if (data.success) {
          setTickets(prev => prev.filter(t => t.id !== ticket.id));
        } else {
          if (Platform.OS === "web") window.alert(data.message || "Could not clear PIN");
          else Alert.alert("Error", data.message || "Could not clear PIN");
        }
      } catch {
        if (Platform.OS === "web") window.alert("Network error — please try again.");
        else Alert.alert("Error", "Network error — please try again.");
      }
      setClearingId(null);
    };

    if (Platform.OS === "web") {
      if (window.confirm(`Clear PIN for ${ticket.phone}? They'll set a new PIN on next login.`)) doClear();
      return;
    }
    Alert.alert(
      "Clear PIN?",
      `${ticket.phone} will be asked to set a new PIN the next time they open the app.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Clear PIN", style: "destructive", onPress: doClear },
      ]
    );
  };

  if (loading) {
    return (
      <View style={[s.root, { alignItems: "center", justifyContent: "center" }]}>
        <StatusBar barStyle={C.statusBarStyle} backgroundColor={C.bg} />
        <ActivityIndicator color={C.purple} size="large" />
        <Text style={{ color: C.grey2, marginTop: 12 }}>Loading tickets...</Text>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle={C.statusBarStyle} backgroundColor={C.bg} />

      <View style={s.header}>
        <View style={s.headerTopRow}>
          <TouchableOpacity style={s.iconBtn} onPress={() => router.back()} activeOpacity={0.7}>
            <Ionicons name="chevron-back" size={20} color={C.white} />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Support Tickets</Text>
          <View style={{ width: 40 }} />
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, paddingLeft: 16 }}
        contentContainerStyle={{ paddingRight: 16, gap: 8 }}
      >
        {TYPE_FILTERS.map(f => (
          <TouchableOpacity
            key={f.key}
            style={[s.filterChip, typeFilter === f.key && s.filterChipActive]}
            onPress={() => setTypeFilter(f.key)}
            activeOpacity={0.7}
          >
            <Text style={[s.filterChipTxt, typeFilter === f.key && s.filterChipTxtActive]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.purple} />}
      >
        {filteredTickets.length === 0 ? (
          <View style={s.emptyBox}>
            <Ionicons name="checkmark-done-circle-outline" size={30} color={C.grey3} />
            <Text style={s.emptyTxt}>No open tickets</Text>
          </View>
        ) : (
          filteredTickets.map(ticket => {
            const isPinReset = ticket.ticket_type === "pin_reset";
            return (
              <View key={ticket.id} style={s.ticketRow}>
                <View style={s.ticketTopRow}>
                  <View style={[s.typePill, { backgroundColor: isPinReset ? s.pinDim.backgroundColor : C.blueDim }]}>
                    <Ionicons
                      name={isPinReset ? "lock-open-outline" : "chatbubble-outline"}
                      size={11}
                      color={isPinReset ? C.amber : C.blue}
                    />
                    <Text style={[s.typePillTxt, { color: isPinReset ? C.amber : C.blue }]}>
                      {isPinReset ? "PIN Reset" : "Contact Form"}
                    </Text>
                  </View>
                  <Text style={s.ticketTime}>{timeAgo(ticket.created_at)}</Text>
                </View>

                <Text style={s.ticketName}>{ticket.name || "Zuno Customer"}</Text>
                <Text style={s.ticketPhone}>{ticket.phone}</Text>
                <Text style={s.ticketMessage} numberOfLines={3}>{ticket.message}</Text>

                {isPinReset && ticket.guest_user_id && (
                  <TouchableOpacity
                    style={s.clearPinBtn}
                    onPress={() => confirmClearPin(ticket)}
                    disabled={clearingId === ticket.id}
                    activeOpacity={0.85}
                  >
                    {clearingId === ticket.id ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <>
                        <Ionicons name="key-outline" size={16} color="#fff" />
                        <Text style={s.clearPinBtnTxt}>  Clear PIN</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

function makeStyles(C: Theme) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg },
    header: { paddingTop: 56, paddingHorizontal: 16, paddingBottom: 14 },
    headerTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    headerTitle: { color: C.white, fontSize: 18, fontWeight: "900" },
    iconBtn: {
      width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface,
      alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border,
    },

    filterChip: {
      paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20,
      backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    },
    filterChipActive: { backgroundColor: C.purpleDim, borderColor: C.purple },
    filterChipTxt: { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
    filterChipTxtActive: { color: C.purple },

    emptyBox: {
      backgroundColor: C.surface, borderRadius: 16, padding: 36, alignItems: "center", gap: 10,
      borderWidth: 1, borderColor: C.border, marginTop: 12,
    },
    emptyTxt: { color: C.grey2, fontSize: 13 },

    ticketRow: {
      backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border,
      padding: 14, marginBottom: 10,
    },
    ticketTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
    typePill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 9, paddingVertical: 3.5, borderRadius: 8 },
    typePillTxt: { fontSize: 10.5, fontWeight: "800" },
    ticketTime: { color: C.grey3, fontSize: 10.5 },
    ticketName: { color: C.white, fontSize: 15, fontWeight: "800" },
    ticketPhone: { color: C.grey1, fontSize: 13, fontWeight: "600", marginTop: 2 },
    ticketMessage: { color: C.grey2, fontSize: 12.5, marginTop: 6, lineHeight: 18 },

    clearPinBtn: {
      flexDirection: "row", alignItems: "center", justifyContent: "center",
      backgroundColor: C.amber, borderRadius: 12, paddingVertical: 11, marginTop: 12,
    },
    clearPinBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 13.5 },
    pinDim: { backgroundColor: C.amberDim },
  });
}