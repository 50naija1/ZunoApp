// app/admin-boosts.tsx
// Admin: Boost control room. Pending approvals, live promotions and history.
// Actions: approve, reject, pause, resume, stop, mark refunded, delete (keep in history or permanently).

import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";
const abs = (p?: string | null) => (!p ? null : p.startsWith("http") ? p : ORIGIN + p);

const C = {
  bg: "#0f0f12",
  surface: "#161619",
  surface2: "#1f1f26",
  border: "#2a2a32",
  primary: "#8b5cf6",
  success: "#10b981",
  danger: "#ef4444",
  warning: "#f59e0b",
  white: "#ffffff",
  grey1: "#d1d5db",
  grey2: "#9ca3af",
  grey3: "#6b7280",
};

type Tab = "pending" | "live" | "history";
type HistoryFilter = "all" | "approved" | "rejected" | "ended" | "archived";

type Item = {
  id: number;
  reference: string;
  headline: string;
  status: string;
  payment_status: string;
  amount: number;
  duration_days: number;
  location: string;
  cover: { type: "image" | "video"; url: string } | null;
  owner: { type: "artisan" | "guest"; id: number; name: string };
  payer_name: string | null;
  rejection_reason: string | null;
  reviewed_by: number | null;
  reviewed_at: string | null;
  starts_at: string | null;
  expires_at: string | null;
  created_at: string;
  seconds_left: number | null;
  waiting_minutes: number | null;
  archived: boolean;
  impressions: number;
  views: number;
  clicks: number;
  ctr: number | null;
};

type Summary = {
  pending: number;
  active: number;
  paused: number;
  impressions: number;
  views: number;
  clicks: number;
  received: number;
  refunded: number;
};

async function adminCall(path: string, token: string | null | undefined, options: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const type = res.headers.get("content-type") || "";
  if (!type.includes("application/json")) throw new Error(`Server error (${res.status})`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

const naira = (n: number | string) => "₦" + Number(n).toLocaleString();

function formatCount(n: number): string {
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtDateTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  let h = d.getHours();
  const m = d.getMinutes();
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${h}:${String(m).padStart(2, "0")} ${ap}`;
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

function formatWaiting(min: number): string {
  if (min < 60) return `${Math.max(min, 0)}m`;
  if (min < 1440) return `${Math.floor(min / 60)}h`;
  return `${Math.floor(min / 1440)}d`;
}

// "Lagos: Agege, Ajah, Alimosho, ... Yaba" becomes "Lagos: Agege, Ajah, Alimosho +16 more"
function shortLocation(loc: string): string {
  if (!loc || loc.length <= 70) return loc;
  const i = loc.indexOf(": ");
  if (i === -1) return loc.slice(0, 67) + "…";
  const head = loc.slice(0, i);
  const names = loc.slice(i + 2).split(", ");
  if (names.length <= 3) return loc;
  return `${head}: ${names.slice(0, 3).join(", ")} +${names.length - 3} more`;
}

function pillFor(b: Item): { label: string; color: string } {
  if (b.status === "pending_verification") return { label: "Awaiting approval", color: C.warning };
  if (b.payment_status === "refunded") return { label: "Refunded", color: C.grey2 };
  if (b.payment_status === "rejected" || b.status === "rejected") return { label: "Rejected", color: C.danger };
  if (b.status === "active") return { label: "Live", color: C.success };
  if (b.status === "paused") return { label: "Paused", color: C.warning };
  if (b.status === "cancelled") return { label: "Stopped", color: C.grey2 };
  if (b.status === "completed" || b.status === "expired") return { label: "Ended", color: C.grey2 };
  return { label: b.status, color: C.grey2 };
}

const TABS: { key: Tab; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "live", label: "Live" },
  { key: "history", label: "History" },
];

const HISTORY_FILTERS: { key: HistoryFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "ended", label: "Ended" },
  { key: "archived", label: "Archived" },
];

export default function AdminBoostsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { adminToken } = useAuth();

  const [tab, setTab] = useState<Tab>("pending");
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [reasonFor, setReasonFor] = useState<{ item: Item; kind: "reject" | "stop" } | null>(null);
  const [reason, setReason] = useState("");
  const [deleteFor, setDeleteFor] = useState<Item | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const reqId = useRef(0);
  const lock = useRef(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // Search waits a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => setQuery(searchText.trim()), 400);
    return () => clearTimeout(t);
  }, [searchText]);

  const listPath = (p: number) =>
    `/admin/boosts/list?tab=${tab}&filter=${filter}&q=${encodeURIComponent(query)}&page=${p}&limit=10`;

  const loadFirst = useCallback(
    async (mode: "full" | "refresh" | "silent") => {
      const id = ++reqId.current;
      if (mode === "full") {
        setLoading(true);
        setItems([]);
        setHasMore(false);
      }
      if (mode === "refresh") setRefreshing(true);
      try {
        setError(null);
        const path = `/admin/boosts/list?tab=${tab}&filter=${filter}&q=${encodeURIComponent(query)}&page=1&limit=10`;
        const listReq = adminCall(path, adminToken);
        const sumReq = adminCall("/admin/boosts/summary", adminToken).catch(() => null);
        const list = await listReq;
        const sum = await sumReq;
        if (id !== reqId.current) return; // a newer request replaced this one
        setItems(list.items || []);
        setHasMore(!!list.has_more);
        setPage(1);
        if (sum && sum.summary) setSummary(sum.summary);
      } catch (e: any) {
        if (id !== reqId.current) return;
        setError(e?.message || "Could not load boosts");
      } finally {
        if (id === reqId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [tab, filter, query, adminToken]
  );

  useEffect(() => {
    loadFirst("full");
  }, [loadFirst]);

  const loadMore = async () => {
    if (loadingMore || !hasMore || loading || refreshing) return;
    const id = reqId.current;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const list = await adminCall(listPath(next), adminToken);
      if (id !== reqId.current) return;
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...(list.items || []).filter((x: Item) => !seen.has(x.id))];
      });
      setPage(next);
      setHasMore(!!list.has_more);
    } catch {
      /* keep the list; scrolling again will retry */
    } finally {
      setLoadingMore(false);
    }
  };

  // One action at a time, so a double tap can never send the same action twice.
  const act = async (b: Item, failTitle: string, fn: () => Promise<unknown>): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true;
    setBusyId(b.id);
    let ok = false;
    try {
      await fn();
      ok = true;
      await loadFirst("silent");
    } catch (e: any) {
      Alert.alert(failTitle, e?.message || "Please try again.");
      loadFirst("silent");
    } finally {
      lock.current = false;
      setBusyId(null);
    }
    return ok;
  };

  const approve = (b: Item) =>
    Alert.alert(
      "Approve this boost?",
      `Confirm you received ${naira(b.amount)} with reference ${b.reference}. It goes live immediately.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Approve",
          onPress: async () => {
            const ok = await act(b, "Couldn't approve", () =>
              adminCall(`/admin/boosts/${b.id}/approve`, adminToken, { method: "POST" })
            );
            if (ok) showToast("Approved. The promotion is live.");
          },
        },
      ]
    );

  const pause = (b: Item) =>
    Alert.alert("Pause this promotion?", "It stops showing in Promoted on Zuno. The paused time is added back when you resume.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Pause",
        onPress: async () => {
          const ok = await act(b, "Couldn't pause", () => adminCall(`/admin/boosts/${b.id}/pause`, adminToken, { method: "POST" }));
          if (ok) showToast("Promotion paused.");
        },
      },
    ]);

  const resume = async (b: Item) => {
    const ok = await act(b, "Couldn't resume", () => adminCall(`/admin/boosts/${b.id}/resume`, adminToken, { method: "POST" }));
    if (ok) showToast("Promotion is live again.");
  };

  const refund = (b: Item) =>
    Alert.alert(
      "Mark as refunded?",
      `Only do this after you have sent ${naira(b.amount)} back to the user. The user gets a notification.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Mark refunded",
          onPress: async () => {
            const ok = await act(b, "Couldn't update", () => adminCall(`/admin/boosts/${b.id}/refund`, adminToken, { method: "POST" }));
            if (ok) showToast("Marked as refunded.");
          },
        },
      ]
    );

  // Delete and keep the record in History (picture/video are deleted, a live promotion stops).
  const deleteKeep = async (b: Item) => {
    setDeleteFor(null);
    const ok = await act(b, "Couldn't delete", () => adminCall(`/admin/boosts/${b.id}`, adminToken, { method: "DELETE" }));
    if (ok) showToast("Deleted. The record stays in History.");
  };

  // Delete everything, for good. Asks one more time because it cannot be undone.
  const deleteForever = (b: Item) =>
    Alert.alert(
      "Delete permanently?",
      `${b.reference} (${naira(b.amount)}) is erased from the database and cannot come back.` +
        (b.payment_status === "successful"
          ? " Its payment also leaves your Received total. A short record stays in the audit log."
          : ""),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete permanently",
          style: "destructive",
          onPress: async () => {
            setDeleteFor(null);
            const ok = await act(b, "Couldn't delete", () =>
              adminCall(`/admin/boosts/${b.id}/permanent`, adminToken, { method: "DELETE" })
            );
            if (ok) showToast("Deleted permanently.");
          },
        },
      ]
    );

  const sendReason = async () => {
    if (!reasonFor) return;
    if (reason.trim().length < 3) {
      Alert.alert("Reason needed", "Tell the user why (at least 3 letters).");
      return;
    }
    const { item, kind } = reasonFor;
    const ok = await act(item, kind === "reject" ? "Couldn't reject" : "Couldn't stop", () =>
      adminCall(`/admin/boosts/${item.id}/${kind}`, adminToken, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      })
    );
    if (ok) {
      setReasonFor(null);
      setReason("");
      showToast(kind === "reject" ? "Rejected. The user was told why." : "Promotion stopped. The user was told why.");
    }
  };

  const emptyTitle = query
    ? `No results for "${query}"`
    : tab === "pending"
    ? "Nothing waiting"
    : tab === "live"
    ? "No live promotions"
    : filter === "archived"
    ? "Nothing archived"
    : "No history yet";
  const emptySub = query
    ? "Try the reference or part of the headline."
    : tab === "pending"
    ? 'New boosts appear here after the user taps "I have paid".'
    : tab === "live"
    ? "Approved promotions that are running or paused show here."
    : filter === "archived"
    ? "Promotions you delete and keep in History show here."
    : "Approved and rejected promotions show here.";

  const refundOwed = !!deleteFor && deleteFor.payment_status === "rejected";

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Boost control</Text>
        <TouchableOpacity
          onPress={() => router.push("/admin-boost-prices")}
          style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Boost prices"
        >
          <Ionicons name="pricetags-outline" size={20} color={C.primary} />
          <Text style={{ color: C.primary, fontWeight: "800", fontSize: 13 }}>Prices</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={items}
        extraData={busyId}
        keyExtractor={(x) => String(x.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 90, gap: 12 }}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl refreshing={refreshing} tintColor={C.primary} onRefresh={() => loadFirst("refresh")} />
        }
        renderItem={({ item }) => (
          <BoostCard
            b={item}
            busy={busyId === item.id}
            onApprove={() => approve(item)}
            onReject={() => {
              setReason("");
              setReasonFor({ item, kind: "reject" });
            }}
            onPause={() => pause(item)}
            onResume={() => resume(item)}
            onStop={() => {
              setReason("");
              setReasonFor({ item, kind: "stop" });
            }}
            onRefund={() => refund(item)}
            onDelete={() => setDeleteFor(item)}
          />
        )}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Tile label="Waiting" value={summary ? String(summary.pending) : "–"} color={C.warning} />
              <Tile label="Live" value={summary ? String(summary.active) : "–"} color={C.success} />
              <Tile label="Paused" value={summary ? String(summary.paused) : "–"} color={C.warning} />
              <Tile label="Views" value={summary ? formatCount(summary.views) : "–"} color={C.primary} />
              <Tile label="Clicks" value={summary ? formatCount(summary.clicks) : "–"} color={C.primary} />
              <Tile label="Received" value={summary ? naira(summary.received) : "–"} color={C.success} />
            </ScrollView>
            <Text style={s.caption}>
              Views = people who opened a promotion. Clicks = taps on its button. Received = approved payments
              {summary && summary.refunded > 0 ? ` (${naira(summary.refunded)} already refunded)` : ""}.
            </Text>

            <View style={s.tabs}>
              {TABS.map((t) => (
                <TouchableOpacity
                  key={t.key}
                  style={[s.tab, tab === t.key && s.tabOn]}
                  onPress={() => {
                    if (t.key !== tab) setTab(t.key);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === t.key }}
                >
                  <Text style={[s.tabTxt, tab === t.key && s.tabTxtOn]}>{t.label}</Text>
                  {t.key === "pending" && !!summary && summary.pending > 0 && (
                    <View style={s.badge}>
                      <Text style={s.badgeTxt}>{summary.pending}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </View>

            {tab === "history" && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {HISTORY_FILTERS.map((f) => (
                  <TouchableOpacity
                    key={f.key}
                    style={[s.chip, filter === f.key && s.chipOn]}
                    onPress={() => {
                      if (f.key !== filter) setFilter(f.key);
                    }}
                  >
                    <Text style={[s.chipTxt, filter === f.key && { color: "#fff" }]}>{f.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            <View style={s.searchBox}>
              <Ionicons name="search-outline" size={18} color={C.grey3} />
              <TextInput
                style={s.searchInput}
                placeholder="Search reference or headline"
                placeholderTextColor={C.grey3}
                value={searchText}
                onChangeText={setSearchText}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
              />
              {!!searchText && (
                <TouchableOpacity onPress={() => setSearchText("")} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close-circle" size={18} color={C.grey3} />
                </TouchableOpacity>
              )}
            </View>

            {!!error && items.length > 0 && <Text style={s.banner}>Couldn't refresh. Pull down to try again.</Text>}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={s.empty}>
              <ActivityIndicator color={C.primary} size="large" />
            </View>
          ) : error ? (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>{error}</Text>
              <TouchableOpacity style={s.retry} onPress={() => loadFirst("full")}>
                <Text style={s.retryTxt}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={s.empty}>
              <Ionicons name="checkmark-done-outline" size={36} color={C.grey3} />
              <Text style={s.emptyTitle}>{emptyTitle}</Text>
              <Text style={s.emptySub}>{emptySub}</Text>
            </View>
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator color={C.primary} style={{ marginVertical: 12 }} /> : null}
      />

      {!!toast && (
        <View style={[s.toast, { bottom: insets.bottom + 24 }]} pointerEvents="none" accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={18} color={C.success} />
          <Text style={s.toastTxt}>{toast}</Text>
        </View>
      )}

      {/* Reject / Stop reason */}
      <Modal visible={!!reasonFor} transparent animationType="fade" onRequestClose={() => setReasonFor(null)}>
        <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={s.sheet}>
            <Text style={s.sheetTitle}>
              {reasonFor?.kind === "stop" ? "Stop" : "Reject"} {reasonFor?.item.reference}
            </Text>
            <Text style={s.emptySub}>
              {reasonFor?.kind === "stop"
                ? "The promotion stops right away. The user receives this reason as a notification."
                : "The user receives this reason as a notification. If they paid, they are told to contact support."}
            </Text>
            <TextInput
              style={s.input}
              placeholder={
                reasonFor?.kind === "stop" ? "e.g. Content breaks our rules" : "e.g. Payment not received / image not allowed"
              }
              placeholderTextColor={C.grey3}
              value={reason}
              onChangeText={setReason}
              maxLength={300}
              multiline
              autoFocus
            />
            <View style={s.actions}>
              <TouchableOpacity
                style={[s.btn, s.btnOutline]}
                onPress={() => setReasonFor(null)}
                disabled={!!reasonFor && busyId === reasonFor.item.id}
              >
                <Text style={[s.btnTxt, { color: C.grey2 }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.btn, { backgroundColor: C.danger }]}
                onPress={sendReason}
                disabled={!!reasonFor && busyId === reasonFor.item.id}
              >
                {!!reasonFor && busyId === reasonFor.item.id ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={s.btnTxt}>{reasonFor?.kind === "stop" ? "Stop promotion" : "Send rejection"}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete: keep in history, or delete permanently */}
      <Modal visible={!!deleteFor} transparent animationType="slide" onRequestClose={() => setDeleteFor(null)}>
        <View style={s.overlayBottom}>
          <View style={[s.sheetBottom, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>Delete this promotion?</Text>
              <TouchableOpacity onPress={() => setDeleteFor(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={22} color={C.grey2} />
              </TouchableOpacity>
            </View>
            {!!deleteFor && (
              <Text style={[s.emptySub, { textAlign: "left", marginBottom: 12 }]} numberOfLines={2}>
                {deleteFor.reference} · {deleteFor.headline} · {naira(deleteFor.amount)}
              </Text>
            )}

            {!!deleteFor && !deleteFor.archived && (
              <TouchableOpacity style={s.opt} activeOpacity={0.85} onPress={() => deleteFor && deleteKeep(deleteFor)}>
                <Ionicons name="archive-outline" size={22} color={C.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={s.optTitle}>Delete and keep in History</Text>
                  <Text style={s.optSub}>
                    The picture or video is deleted to free space
                    {deleteFor.status === "active" || deleteFor.status === "paused" ? ", and the promotion stops now" : ""}. The
                    record stays in History, marked Archived, so payments and refunds stay traceable.
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[s.opt, { borderColor: C.danger }, refundOwed && { opacity: 0.5 }]}
              activeOpacity={0.85}
              disabled={refundOwed}
              onPress={() => deleteFor && deleteForever(deleteFor)}
            >
              <Ionicons name="trash-outline" size={22} color={C.danger} />
              <View style={{ flex: 1 }}>
                <Text style={[s.optTitle, { color: C.danger }]}>Delete permanently</Text>
                <Text style={s.optSub}>
                  {refundOwed
                    ? "This payment was rejected and a refund may be owed. Tap Mark refunded first, then delete."
                    : "Removes everything from the database and frees the space. This cannot be undone."}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={[s.btn, s.btnOutline, { marginTop: 4 }]} onPress={() => setDeleteFor(null)}>
              <Text style={[s.btnTxt, { color: C.grey2 }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Tile({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={s.tile}>
      <Text style={[s.tileVal, { color }]}>{value}</Text>
      <Text style={s.tileLbl}>{label}</Text>
    </View>
  );
}

function ActionBtn({
  label,
  icon,
  color,
  filled,
  disabled,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  filled?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[
        s.abtn,
        filled ? { backgroundColor: color, borderColor: color } : { borderColor: color },
        disabled && { opacity: 0.5 },
      ]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={15} color={filled ? "#fff" : color} />
      <Text style={[s.abtnTxt, { color: filled ? "#fff" : color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function BoostCard({
  b,
  busy,
  onApprove,
  onReject,
  onPause,
  onResume,
  onStop,
  onRefund,
  onDelete,
}: {
  b: Item;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRefund: () => void;
  onDelete: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const pill = pillFor(b);
  const cover = b.cover && b.cover.type === "image" ? abs(b.cover.url) : null;
  const pending = b.status === "pending_verification";
  const wasLive = b.payment_status === "successful" && !!b.starts_at;
  const isLive = b.status === "active" || b.status === "paused";
  const waiting = b.waiting_minutes;

  const copyRef = async () => {
    await Clipboard.setStringAsync(b.reference);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  let reviewLine: string | null = null;
  if (b.reviewed_at) {
    const who = `Admin #${b.reviewed_by ?? "?"}`;
    reviewLine = `${b.payment_status === "successful" ? "Approved" : "Rejected"} by ${who} · ${fmtDateTime(b.reviewed_at)}`;
  }

  return (
    <View style={[s.card, busy && { opacity: 0.55 }]}>
      <View style={s.cardTop}>
        {cover ? (
          <Image source={{ uri: cover }} style={s.thumb} contentFit="cover" />
        ) : (
          <View style={[s.thumb, s.thumbEmpty]}>
            <Ionicons name={b.cover?.type === "video" ? "videocam" : "image-outline"} size={22} color={C.grey3} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={s.pillRow}>
            <View style={[s.pill, { backgroundColor: pill.color + "22" }]}>
              <Text style={[s.pillTxt, { color: pill.color }]}>{pill.label}</Text>
            </View>
            {b.archived && (
              <View style={[s.pill, { backgroundColor: C.surface2 }]}>
                <Text style={[s.pillTxt, { color: C.grey2 }]}>Archived</Text>
              </View>
            )}
          </View>
          <Text style={s.amount}>{naira(b.amount)}</Text>
          <TouchableOpacity onPress={copyRef} style={s.refRow} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
            <Text style={s.ref}>{b.reference}</Text>
            <Ionicons name={copied ? "checkmark" : "copy-outline"} size={13} color={copied ? C.success : C.warning} />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={s.headline} numberOfLines={2}>
        {b.headline}
      </Text>
      <Text style={s.meta}>
        {b.owner.type === "artisan" ? "Artisan" : "Customer"}: {b.owner.name} (#{b.owner.id}) · {b.duration_days} days
      </Text>
      <Text style={s.meta}>{shortLocation(b.location)}</Text>
      {pending && <Text style={s.meta}>Name on transfer: {b.payer_name || "not given"}</Text>}

      {pending && waiting !== null && (
        <Text style={[s.meta, { color: waiting >= 360 ? C.danger : C.grey2, fontWeight: "700" }]}>
          Waiting {formatWaiting(waiting)}
          {waiting >= 360 ? " · please check this payment" : ""}
        </Text>
      )}

      {isLive && b.seconds_left !== null && (
        <Text style={[s.meta, { color: b.status === "active" ? C.success : C.warning, fontWeight: "700" }]}>
          {b.status === "paused" ? `Paused · ${formatLeft(b.seconds_left)}` : formatLeft(b.seconds_left)}
        </Text>
      )}

      {wasLive && (
        <Text style={s.stats}>
          {formatCount(b.impressions)} impressions · {formatCount(b.views)} views · {formatCount(b.clicks)} clicks · CTR{" "}
          {b.ctr === null ? "–" : `${b.ctr}%`}
        </Text>
      )}

      {!!reviewLine && <Text style={s.meta}>{reviewLine}</Text>}
      {!!b.rejection_reason && (
        <Text style={s.meta}>
          {b.status === "cancelled" ? "Stopped: " : "Reason: "}
          {b.rejection_reason}
        </Text>
      )}
      {b.payment_status === "rejected" && (
        <Text style={[s.meta, { color: C.warning }]}>
          If this person paid, return the money, then tap Mark refunded.
        </Text>
      )}

      <View style={s.actionsRow}>
        {pending && (
          <>
            <ActionBtn label="Approve" icon="checkmark" color={C.success} filled disabled={busy} onPress={onApprove} />
            <ActionBtn label="Reject" icon="close" color={C.danger} disabled={busy} onPress={onReject} />
          </>
        )}
        {!pending && !b.archived && b.status === "active" && (
          <ActionBtn label="Pause" icon="pause" color={C.warning} disabled={busy} onPress={onPause} />
        )}
        {!pending && !b.archived && b.status === "paused" && (
          <ActionBtn label="Resume" icon="play" color={C.success} filled disabled={busy} onPress={onResume} />
        )}
        {!pending && !b.archived && isLive && (
          <ActionBtn label="Stop" icon="stop-circle-outline" color={C.danger} disabled={busy} onPress={onStop} />
        )}
        {!pending && b.payment_status === "rejected" && (
          <ActionBtn label="Mark refunded" icon="cash-outline" color={C.primary} filled disabled={busy} onPress={onRefund} />
        )}
        {!pending && (
          <ActionBtn
            label={b.archived ? "Delete permanently" : "Delete"}
            icon="trash-outline"
            color={b.archived ? C.danger : C.grey2}
            disabled={busy}
            onPress={onDelete}
          />
        )}
      </View>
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
  tile: {
    minWidth: 92,
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: "center",
  },
  tileVal: { fontSize: 19, fontWeight: "900" },
  tileLbl: { color: C.grey2, fontSize: 11, marginTop: 3 },
  caption: { color: C.grey3, fontSize: 11.5, lineHeight: 16 },
  tabs: {
    flexDirection: "row",
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 4,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 11,
  },
  tabOn: { backgroundColor: C.primary },
  tabTxt: { color: C.grey2, fontSize: 13.5, fontWeight: "800" },
  tabTxtOn: { color: "#fff" },
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  badgeTxt: { color: "#fff", fontSize: 10.5, fontWeight: "900" },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipTxt: { color: C.grey1, fontSize: 12.5, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: C.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, color: C.white, fontSize: 14, paddingVertical: 11 },
  banner: { color: C.danger, fontSize: 12.5 },
  empty: { alignItems: "center", paddingTop: 50, gap: 8, paddingHorizontal: 24 },
  emptyTitle: { color: C.white, fontSize: 15, fontWeight: "800", textAlign: "center" },
  emptySub: { color: C.grey3, fontSize: 12.5, textAlign: "center", lineHeight: 18 },
  retry: { backgroundColor: C.primary, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 24, marginTop: 6 },
  retryTxt: { color: "#fff", fontWeight: "800" },
  card: {
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
  },
  cardTop: { flexDirection: "row", gap: 12, marginBottom: 10 },
  thumb: { width: 72, height: 88, borderRadius: 12, backgroundColor: C.surface2 },
  thumbEmpty: { alignItems: "center", justifyContent: "center" },
  pillRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  pill: { alignSelf: "flex-start", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  pillTxt: { fontSize: 11, fontWeight: "800" },
  amount: { color: C.success, fontSize: 20, fontWeight: "900", marginTop: 6 },
  refRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, alignSelf: "flex-start" },
  ref: { color: C.warning, fontSize: 12.5, fontWeight: "800" },
  headline: { color: C.white, fontSize: 14.5, fontWeight: "800" },
  meta: { color: C.grey2, fontSize: 12, marginTop: 4, lineHeight: 17 },
  stats: { color: C.grey1, fontSize: 12.5, fontWeight: "700", marginTop: 8 },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  abtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  abtnTxt: { fontSize: 13, fontWeight: "800" },
  actions: { flexDirection: "row", gap: 10, marginTop: 14 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  btnOutline: { borderWidth: 1, borderColor: C.border, backgroundColor: C.surface2 },
  btnTxt: { color: "#fff", fontWeight: "800", fontSize: 13.5 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 20 },
  sheet: { backgroundColor: C.surface, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: C.border },
  sheetTitle: { flex: 1, color: C.white, fontSize: 16, fontWeight: "800", marginBottom: 6 },
  input: {
    backgroundColor: C.surface2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    color: C.white,
    padding: 12,
    minHeight: 80,
    textAlignVertical: "top",
    marginTop: 12,
  },
  overlayBottom: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "flex-end" },
  sheetBottom: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    padding: 18,
    gap: 10,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  opt: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.surface2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
  },
  optTitle: { color: C.white, fontSize: 14.5, fontWeight: "800" },
  optSub: { color: C.grey2, fontSize: 12, lineHeight: 17, marginTop: 3 },
  toast: {
    position: "absolute",
    left: 20,
    right: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 12,
    paddingHorizontal: 14,
    elevation: 8,
  },
  toastTxt: { flex: 1, color: C.white, fontSize: 13.5, fontWeight: "700" },
});