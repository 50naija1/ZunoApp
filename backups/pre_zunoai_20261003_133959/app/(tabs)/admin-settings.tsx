import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../../services/context";

const API = "https://zuno.ng/api";

const C = {
  bg: "#0a0a0c", surface: "#131316", border: "#232327",
  purple: "#a78bfa", purpleDim: "rgba(167,139,250,0.12)",
  green: "#22c55e", red: "#ef4444", amber: "#f59e0b",
  white: "#ffffff", grey1: "#c4c4cc", grey2: "#84848c", grey3: "#4a4a52",
};

type Settings = {
  new_job_alerts: number;
  accepted_alerts: number;
  rejected_alerts: number;
  viewed_alerts: number;
  no_response_alerts: number;
  completed_alerts: number;
  loud_sound: number;
  vibration: number;
  no_response_minutes: number;
  quiet_hours_enabled: number;
  quiet_hours_start: string;
  quiet_hours_end: string;
};

const NO_RESPONSE_OPTIONS = [5, 10, 15, 30];

function ToggleRow({ icon, iconColor, label, sub, value, onChange }: {
  icon: any; iconColor: string; label: string; sub?: string;
  value: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <View style={s.row}>
      <View style={[s.rowIcon, { backgroundColor: iconColor + "22" }]}>
        <Ionicons name={icon} size={17} color={iconColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowLabel}>{label}</Text>
        {!!sub && <Text style={s.rowSub}>{sub}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: C.border, true: C.purpleDim }}
        thumbColor={value ? C.purple : C.grey3}
      />
    </View>
  );
}

export default function AdminSettingsScreen() {
  const router = useRouter();
  const { adminToken } = useAuth();

  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading,  setLoading]  = useState(true);
  const [saving,   setSaving]   = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);
  const [showTimerPicker, setShowTimerPicker] = useState(false);

  useEffect(() => {
    if (!adminToken) return;
    (async () => {
      try {
        const res  = await fetch(`${API}/admin/settings`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        const data = await res.json();
        if (data.success) setSettings(data.settings);
      } catch {}
      setLoading(false);
    })();
  }, [adminToken]);

  const update = (patch: Partial<Settings>) => {
    setSettings(prev => prev ? { ...prev, ...patch } : prev);
  };

  const save = async (overrides?: Partial<Settings>) => {
    if (!settings) return;
    const payload = { ...settings, ...(overrides || {}) };
    setSaving(true);
    try {
      const res  = await fetch(`${API}/admin/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        setSettings(data.settings);
        setSavedMsg(true);
        setTimeout(() => setSavedMsg(false), 2000);
      }
    } catch {}
    setSaving(false);
  };

  const toggleAndSave = (key: keyof Settings, value: boolean) => {
    const numeric = value ? 1 : 0;
    update({ [key]: numeric } as Partial<Settings>);
    save({ [key]: numeric } as Partial<Settings>);
  };

  if (loading || !settings) {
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
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Alert Settings</Text>
        <View style={{ width: 40 }}>
          {saving && <ActivityIndicator size="small" color={C.purple} />}
        </View>
      </View>

      {savedMsg && (
        <View style={s.savedBanner}>
          <Ionicons name="checkmark-circle" size={16} color={C.green} />
          <Text style={s.savedTxt}>Settings saved</Text>
        </View>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>

        {/* ── Alert types ─────────────────────────────────────────────── */}
        <Text style={s.sectionTitle}>Alert Types</Text>
        <View style={s.card}>
          <ToggleRow
            icon="alert-circle" iconColor={C.red}
            label="New Job Alerts" sub="When a customer posts a job"
            value={!!settings.new_job_alerts}
            onChange={(v) => toggleAndSave("new_job_alerts", v)}
          />
          <View style={s.divider} />
          <ToggleRow
            icon="checkmark-circle" iconColor={C.green}
            label="Artisan Accepted" sub="When an artisan accepts a job"
            value={!!settings.accepted_alerts}
            onChange={(v) => toggleAndSave("accepted_alerts", v)}
          />
          <View style={s.divider} />
          <ToggleRow
            icon="close-circle" iconColor={C.red}
            label="Artisan Rejected" sub="When an artisan declines a job"
            value={!!settings.rejected_alerts}
            onChange={(v) => toggleAndSave("rejected_alerts", v)}
          />
          <View style={s.divider} />
          <ToggleRow
            icon="eye" iconColor={C.grey1}
            label="Artisan Viewed Job" sub="When an artisan views a job alert"
            value={!!settings.viewed_alerts}
            onChange={(v) => toggleAndSave("viewed_alerts", v)}
          />
          <View style={s.divider} />
          <ToggleRow
            icon="warning" iconColor={C.amber}
            label="No Response Alerts" sub="When no artisan accepts in time"
            value={!!settings.no_response_alerts}
            onChange={(v) => toggleAndSave("no_response_alerts", v)}
          />
          <View style={s.divider} />
          <ToggleRow
            icon="checkmark-done-circle" iconColor={C.grey1}
            label="Job Completed" sub="When a job is marked completed"
            value={!!settings.completed_alerts}
            onChange={(v) => toggleAndSave("completed_alerts", v)}
          />
        </View>

        {/* ── Sound & vibration ───────────────────────────────────────── */}
        <Text style={s.sectionTitle}>Sound & Vibration</Text>
        <View style={s.card}>
          <ToggleRow
            icon="volume-high" iconColor={C.purple}
            label="Loud Alert Sound" sub="Strong sound for high-priority alerts"
            value={!!settings.loud_sound}
            onChange={(v) => toggleAndSave("loud_sound", v)}
          />
          <View style={s.divider} />
          <ToggleRow
            icon="phone-portrait" iconColor={C.purple}
            label="Vibration" sub="Vibrate on new alerts"
            value={!!settings.vibration}
            onChange={(v) => toggleAndSave("vibration", v)}
          />
        </View>

        {/* ── No-response timer ───────────────────────────────────────── */}
        <Text style={s.sectionTitle}>No-Response Timer</Text>
        <TouchableOpacity style={s.card} onPress={() => setShowTimerPicker(true)} activeOpacity={0.8}>
          <View style={s.row}>
            <View style={[s.rowIcon, { backgroundColor: C.amber + "22" }]}>
              <Ionicons name="time" size={17} color={C.amber} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.rowLabel}>Alert Threshold</Text>
              <Text style={s.rowSub}>Warn if no artisan accepts within this time</Text>
            </View>
            <Text style={s.timerValue}>{settings.no_response_minutes} min</Text>
            <Ionicons name="chevron-forward" size={16} color={C.grey2} />
          </View>
        </TouchableOpacity>

        {/* ── Quiet hours ─────────────────────────────────────────────── */}
        <Text style={s.sectionTitle}>Quiet Hours</Text>
        <View style={s.card}>
          <ToggleRow
            icon="moon" iconColor={C.purple}
            label="Enable Quiet Hours"
            sub={`${settings.quiet_hours_start} – ${settings.quiet_hours_end} (high-priority alerts still push)`}
            value={!!settings.quiet_hours_enabled}
            onChange={(v) => toggleAndSave("quiet_hours_enabled", v)}
          />
        </View>

        <Text style={s.footnote}>
          Quiet hours suppress push notifications for normal-priority alerts only.
          New job alerts and no-response warnings (high priority) will still push through,
          and everything always appears in your Alert Inbox regardless of these settings.
        </Text>
      </ScrollView>

      {/* ── No-response timer picker modal ──────────────────────────── */}
      <Modal visible={showTimerPicker} transparent animationType="fade" onRequestClose={() => setShowTimerPicker(false)}>
        <TouchableOpacity style={s.modalOverlay} activeOpacity={1} onPress={() => setShowTimerPicker(false)}>
          <View style={s.modalSheet}>
            <Text style={s.modalTitle}>No-Response Threshold</Text>
            {NO_RESPONSE_OPTIONS.map((min) => (
              <TouchableOpacity
                key={min}
                style={s.modalOption}
                onPress={() => {
                  update({ no_response_minutes: min });
                  save({ no_response_minutes: min });
                  setShowTimerPicker(false);
                }}
              >
                <Text style={[s.modalOptionTxt, settings.no_response_minutes === min && { color: C.purple, fontWeight: "800" }]}>
                  {min} minutes
                </Text>
                {settings.no_response_minutes === min && (
                  <Ionicons name="checkmark" size={18} color={C.purple} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingTop: 56, paddingHorizontal: 16, paddingBottom: 12,
  },
  backBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border,
  },
  headerTitle: { color: C.white, fontSize: 18, fontWeight: "800" },

  savedBanner: {
    flexDirection: "row", alignItems: "center", gap: 6, justifyContent: "center",
    paddingVertical: 8, backgroundColor: "rgba(34,197,94,0.1)",
  },
  savedTxt: { color: C.green, fontSize: 12, fontWeight: "700" },

  sectionTitle: { color: C.grey2, fontSize: 12, fontWeight: "800", letterSpacing: 0.5, marginBottom: 8, marginTop: 20, textTransform: "uppercase" },
  card: { backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  rowIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowLabel: { color: C.white, fontSize: 14, fontWeight: "700" },
  rowSub:   { color: C.grey2, fontSize: 11.5, marginTop: 2 },
  divider:  { height: 1, backgroundColor: C.border, marginLeft: 60 },

  timerValue: { color: C.purple, fontSize: 14, fontWeight: "800", marginRight: 6 },

  footnote: { color: C.grey3, fontSize: 11.5, lineHeight: 17, marginTop: 20, paddingHorizontal: 4 },

  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "flex-end" },
  modalSheet: { backgroundColor: C.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 36 },
  modalTitle: { color: C.white, fontSize: 16, fontWeight: "800", marginBottom: 12 },
  modalOption: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.border },
  modalOptionTxt: { color: C.grey1, fontSize: 15 },
});