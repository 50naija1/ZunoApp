import { Ionicons } from "@expo/vector-icons";
import { memo } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

const FREQ_LABEL: Record<string, string> = {
  one_time: "One Time",
  weekly: "Weekly",
  biweekly: "Every 2 Weeks",
  monthly: "Every Month",
  quarterly: "Every 3 Months",
  semiannual: "Every 6 Months",
  yearly: "Yearly",
  custom: "Custom Schedule",
};

const SHOW_STATUSES = ["upcoming", "today", "active"];

// A job stays valid through the end of its day (same rule as the Scheduled Jobs screen).
function isStillValid(dateStr?: string | null) {
  if (!dateStr) return false;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return false;
  d.setHours(23, 59, 59, 999);
  return d.getTime() >= Date.now();
}

// Picks the ONE job to show: active, not past, and the nearest date.
export function pickActiveScheduledJob(jobs: any[]) {
  const valid = (jobs || []).filter(
    j => j && SHOW_STATUSES.includes(j.status) && isStillValid(j.next_date)
  );
  valid.sort((a, b) => new Date(a.next_date).getTime() - new Date(b.next_date).getTime());
  return valid[0] ?? null;
}

type Props = { C: any; job: any; onPress: () => void };

const ScheduledJobDashboardCard = memo(function ScheduledJobDashboardCard({ C, job, onPress }: Props) {
  const dark = C.mode === "dark";
  const isToday = job.status === "today";
  const badgeColor = isToday ? C.orange : C.green;

  const title = job.category || "Scheduled service";
  const frequency = FREQ_LABEL[job.frequency] || job.frequency || "";
  const dateLabel = new Date(job.next_date).toLocaleDateString("en-NG", {
    day: "numeric", month: "long", year: "numeric",
  });

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={[
        s.card,
        {
          backgroundColor: dark ? "#1a120a" : C.surface,
          borderColor: "rgba(249,115,22,0.55)",
        },
      ]}
    >
      <View style={s.topRow}>
        <View style={[s.iconBox, { backgroundColor: C.orange }]}>
          <Ionicons name="calendar" size={24} color="#ffffff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[s.heading, { color: C.text }]}>Scheduled Job</Text>
          <Text style={[s.title, { color: C.grey1 }]} numberOfLines={1}>{title}</Text>
          {!!frequency && <Text style={[s.freq, { color: C.grey2 }]} numberOfLines={1}>{frequency}</Text>}
        </View>
        <Ionicons name="chevron-forward" size={20} color={C.text} />
      </View>

      <View style={s.bottomRow}>
        <View style={s.dateRow}>
          <Ionicons name="calendar-outline" size={18} color={C.grey2} />
          <Text style={[s.dateTxt, { color: C.grey1 }]} numberOfLines={1}>
            {dateLabel}
            {job.preferred_time ? `  •  ${job.preferred_time}` : ""}
          </Text>
        </View>
        <View style={[s.badge, { backgroundColor: badgeColor + "22", borderColor: badgeColor }]}>
          <Text style={[s.badgeTxt, { color: badgeColor }]}>{isToday ? "Today" : "Upcoming"}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
});

export default ScheduledJobDashboardCard;

const s = StyleSheet.create({
  card:      { marginHorizontal: 16, marginTop: 14, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  topRow:    { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBox:   { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  heading:   { fontSize: 16, fontWeight: "800" },
  title:     { fontSize: 14, marginTop: 1 },
  freq:      { fontSize: 12.5, marginTop: 1 },
  bottomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10, gap: 8 },
  dateRow:   { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  dateTxt:   { fontSize: 14, fontWeight: "600", flexShrink: 1 },
  badge:     { borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 5 },
  badgeTxt:  { fontSize: 12, fontWeight: "800" },
});