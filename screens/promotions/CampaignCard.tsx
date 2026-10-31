// screens/promotions/CampaignCard.tsx
// One campaign card in the My Promotions list.

import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { memo } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { MyPromotion } from "../../services/promotionsApi";
import { abs, C, naira } from "./theme";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function formatLeft(sec: number): string {
  if (sec <= 0) return "Ending";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${Math.max(m, 1)}m left`;
}

const STATUS_META: Record<string, { label: string; color: string }> = {
  active: { label: "Active", color: C.green },
  paused: { label: "Paused", color: C.amber },
  completed: { label: "Completed", color: C.grey2 },
  expired: { label: "Completed", color: C.grey2 },
  draft: { label: "Unpaid", color: C.orange },
  pending_payment: { label: "Unpaid", color: C.orange },
  pending_verification: { label: "Awaiting approval", color: C.blue },
  pending: { label: "Pending", color: C.blue },
  rejected: { label: "Rejected", color: C.red },
  cancelled: { label: "Cancelled", color: C.grey2 },
};

const STARTED = ["active", "paused", "completed", "expired"];

function CampaignCard({
  item,
  onDelete,
  deleting,
}: {
  item: MyPromotion;
  onDelete?: (item: MyPromotion) => void;
  deleting?: boolean;
}) {
  const meta = STATUS_META[item.status] || { label: item.status, color: C.grey2 };
  const cover = item.cover && item.cover.type === "image" ? abs(item.cover.url) : null;
  const started = STARTED.includes(item.status);
  const canDelete = !!onDelete && item.status !== "pending_verification";

  const dates =
    item.starts_at && item.expires_at
      ? `${fmtDate(item.starts_at)} – ${fmtDate(item.expires_at)}`
      : `${item.duration_days} days`;
  const where = item.location ? `${item.location} · ${dates}` : dates;

  let note: string | null = null;
  if (item.status === "pending_payment" || item.status === "draft") note = "Waiting for your payment.";
  else if (item.status === "pending_verification") note = "Payment submitted. We are checking it.";
  else if (item.status === "rejected")
    note = item.rejection_reason ? `Not approved: ${item.rejection_reason}` : "Not approved.";

  return (
    <View style={[s.card, deleting && { opacity: 0.5 }]}>
      {cover ? (
        <Image source={{ uri: cover }} style={s.thumb} contentFit="cover" />
      ) : (
        <View style={[s.thumb, s.thumbEmpty]}>
          <Ionicons name={item.cover?.type === "video" ? "videocam" : "image-outline"} size={24} color={C.grey3} />
        </View>
      )}

      <View style={{ flex: 1 }}>
        <View style={[s.pill, { backgroundColor: meta.color + "22" }]}>
          <Text style={[s.pillTxt, { color: meta.color }]}>{meta.label}</Text>
        </View>
        <Text style={s.headline} numberOfLines={2}>
          {item.headline}
        </Text>
        <Text style={s.where} numberOfLines={1}>
          {where}
        </Text>
        {item.status === "active" && item.seconds_left !== null && (
          <Text style={s.left}>{formatLeft(item.seconds_left)}</Text>
        )}
        {started && (
          <Text style={s.stats}>
            {item.views} views · {item.clicks} clicks
          </Text>
        )}
        <Text style={s.money}>
          {started ? "Paid" : "Amount"} {naira(item.amount)}
        </Text>
        {!!note && <Text style={s.note}>{note}</Text>}
        {!!note && <Text style={s.ref}>Ref: {item.reference}</Text>}

        {canDelete && (
          <TouchableOpacity
            style={s.deleteBtn}
            onPress={() => onDelete!(item)}
            disabled={!!deleting}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Delete promotion ${item.headline}`}
          >
            {deleting ? (
              <ActivityIndicator size="small" color={C.red} />
            ) : (
              <>
                <Ionicons name="trash-outline" size={14} color={C.red} />
                <Text style={s.deleteTxt}>Delete</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

export default memo(CampaignCard);

const s = StyleSheet.create({
  card: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    padding: 12,
  },
  thumb: { width: 84, height: 100, borderRadius: 12, backgroundColor: C.surface2 },
  thumbEmpty: { alignItems: "center", justifyContent: "center" },
  pill: { alignSelf: "flex-start", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 6 },
  pillTxt: { fontSize: 11, fontWeight: "800" },
  headline: { color: C.text, fontSize: 15, fontWeight: "800" },
  where: { color: C.grey2, fontSize: 12, marginTop: 3 },
  left: { color: C.green, fontSize: 12, fontWeight: "700", marginTop: 3 },
  stats: { color: C.grey1, fontSize: 12.5, fontWeight: "700", marginTop: 6 },
  money: { color: C.grey2, fontSize: 12, marginTop: 3 },
  note: { color: C.grey1, fontSize: 12, marginTop: 6, lineHeight: 17 },
  ref: { color: C.grey3, fontSize: 11, marginTop: 2 },
  deleteBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 34,
    marginTop: 10,
    borderWidth: 1,
    borderColor: C.red,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  deleteTxt: { color: C.red, fontWeight: "800", fontSize: 12 },
});