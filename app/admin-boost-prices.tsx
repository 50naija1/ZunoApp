// app/admin-boost-prices.tsx
// Admin: control Boost prices (base prices, durations, states, city prices) with a live price check.
// Changing a price never changes a promotion that already exists; it applies to new boosts only.

import { Ionicons } from "@expo/vector-icons";
import { Stack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Modal,
    Platform,
    RefreshControl,
    ScrollView,
    StatusBar,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";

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

type Settings = { id: number; base_price: number; min_price: number; nigeria_price: number; updated_at: string | null };
type Duration = { days: number; multiplier: number; is_active: boolean };
type StateRow = {
  state_id: number;
  name: string;
  has_pricing: boolean;
  multiplier: number | null;
  whole_state_cap: number | null;
  is_active: boolean;
};
type CityOverride = { city_id: number; city: string; state_id: number | null; state: string | null; price_override: number };
type CityOpt = { id: number; name: string; price_override: number | null };
type PricingData = { settings: Settings | null; durations: Duration[]; states: StateRow[]; city_overrides: CityOverride[] };

type SheetState =
  | { k: "duration"; days: string; multiplier: string; active: boolean; isNew: boolean }
  | { k: "state"; stateId: number; name: string; multiplier: string; cap: string; active: boolean; isNew: boolean }
  | { k: "pickState" }
  | { k: "pickCity"; stateId: number; stateName: string }
  | { k: "city"; cityId: number; cityName: string; stateName: string; price: string; existing: boolean };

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
const times = (n: number | null) => (n === null ? "–" : "×" + Number(n).toFixed(2));
function parseNum(v: string): number {
  const t = v.replace(/,/g, "").trim();
  return t === "" ? NaN : Number(t);
}

export default function AdminBoostPricesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { adminToken } = useAuth();

  const [data, setData] = useState<PricingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  // base price form
  const [baseStr, setBaseStr] = useState("");
  const [minStr, setMinStr] = useState("");
  const [ngStr, setNgStr] = useState("");

  // one sheet at a time (duration / state / pick state / pick city / city price)
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [cities, setCities] = useState<CityOpt[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(false);
  const [citiesError, setCitiesError] = useState<string | null>(null);
  const [citySearch, setCitySearch] = useState("");

  // price check
  const [pvScope, setPvScope] = useState<"nigeria" | "state" | "city">("nigeria");
  const [pvStateId, setPvStateId] = useState<number | null>(null);
  const [pvCityId, setPvCityId] = useState<number | null>(null);
  const [pvDays, setPvDays] = useState<number | null>(null);
  const [pvCities, setPvCities] = useState<CityOpt[]>([]);
  const [quote, setQuote] = useState<any>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);

  const load = useCallback(
    async (mode: "full" | "refresh" | "silent") => {
      if (mode === "full") setLoading(true);
      if (mode === "refresh") setRefreshing(true);
      try {
        setError(null);
        const r = await adminCall("/admin/boosts/pricing", adminToken);
        setData({
          settings: r.settings ?? null,
          durations: r.durations || [],
          states: r.states || [],
          city_overrides: r.city_overrides || [],
        });
      } catch (e: any) {
        setError(e?.message || "Could not load prices");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [adminToken]
  );

  useEffect(() => {
    load("full");
  }, [load]);

  const st = data?.settings ?? null;
  useEffect(() => {
    if (!st) return;
    setBaseStr(String(st.base_price));
    setMinStr(String(st.min_price));
    setNgStr(String(st.nigeria_price));
  }, [st?.base_price, st?.min_price, st?.nigeria_price]);

  const pricedStates = (data?.states || []).filter((x) => x.has_pricing && x.is_active);
  const activeDays = (data?.durations || []).filter((d) => d.is_active).map((d) => d.days);

  // Pick sensible defaults for the price check once the data is here.
  useEffect(() => {
    if (!data) return;
    if (pvDays === null || !activeDays.includes(pvDays)) {
      setPvDays(activeDays.includes(7) ? 7 : activeDays[0] ?? null);
    }
    if (pvStateId === null || !pricedStates.some((x) => x.state_id === pvStateId)) {
      setPvStateId(pricedStates[0] ? pricedStates[0].state_id : null);
      setPvCityId(null);
    }
  }, [data]);

  const getCities = useCallback(
    async (stateId: number): Promise<CityOpt[]> => {
      const r = await adminCall(`/admin/boosts/pricing/cities?state_id=${stateId}`, adminToken);
      return r.cities || [];
    },
    [adminToken]
  );

  // Cities for the price check (only when "One city" is chosen).
  useEffect(() => {
    if (pvScope !== "city" || !pvStateId) {
      setPvCities([]);
      return;
    }
    let cancelled = false;
    getCities(pvStateId)
      .then((list) => {
        if (!cancelled) {
          setPvCities(list);
          setPvCityId((cur) => (cur && list.some((c) => c.id === cur) ? cur : null));
        }
      })
      .catch(() => {
        if (!cancelled) setPvCities([]);
      });
    return () => {
      cancelled = true;
    };
  }, [pvScope, pvStateId, getCities]);

  // The price check uses the SAME calculation as the real Boost form.
  useEffect(() => {
    if (!data || !pvDays || (pvScope !== "nigeria" && !pvStateId) || (pvScope === "city" && !pvCityId)) {
      setQuote(null);
      setQuoteErr(null);
      setQuoting(false);
      return;
    }
    let cancelled = false;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const r = await adminCall("/admin/boosts/pricing/preview", adminToken, {
          method: "POST",
          body: JSON.stringify({
            scope: pvScope,
            state_id: pvStateId || 0,
            city_ids: pvScope === "city" && pvCityId ? [pvCityId] : [],
            days: pvDays,
          }),
        });
        if (!cancelled) {
          setQuote(r.quote);
          setQuoteErr(null);
        }
      } catch (e: any) {
        if (!cancelled) {
          setQuote(null);
          setQuoteErr(e?.message || "No price available");
        }
      } finally {
        if (!cancelled) setQuoting(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [data, pvScope, pvStateId, pvCityId, pvDays, adminToken]);

  // One change at a time, so a double tap can never save twice.
  const run = async (fn: () => Promise<unknown>, failTitle: string): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
      await load("silent");
      return true;
    } catch (e: any) {
      Alert.alert(failTitle, e?.message || "Please try again.");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const dirty =
    !st ||
    parseNum(baseStr) !== st.base_price ||
    parseNum(minStr) !== st.min_price ||
    parseNum(ngStr) !== st.nigeria_price;

  const saveSettings = async () => {
    const base = parseNum(baseStr);
    const min = parseNum(minStr);
    const ng = parseNum(ngStr);
    if (!(base > 0) || !(ng > 0) || !(min >= 0)) {
      Alert.alert("Check the prices", "Base price and All Nigeria price must be more than 0. Minimum price can be 0.");
      return;
    }
    const ok = await run(
      () =>
        adminCall("/admin/boosts/pricing/settings", adminToken, {
          method: "PUT",
          body: JSON.stringify({ base_price: base, min_price: min, nigeria_price: ng }),
        }),
      "Couldn't save prices"
    );
    if (ok) Alert.alert("Saved", "New boosts use these prices from now on.");
  };

  const patch = (p: Record<string, unknown>) => setSheet((prev) => (prev ? ({ ...prev, ...p } as SheetState) : prev));

  const openState = (row: StateRow) =>
    setSheet({
      k: "state",
      stateId: row.state_id,
      name: row.name,
      multiplier: row.multiplier !== null ? row.multiplier.toFixed(2) : "1.00",
      cap: row.whole_state_cap !== null ? String(row.whole_state_cap) : "",
      active: row.has_pricing ? row.is_active : true,
      isNew: !row.has_pricing,
    });

  const openPickCity = async (stateId: number, stateName: string) => {
    setSheet({ k: "pickCity", stateId, stateName });
    setCitySearch("");
    setCities([]);
    setCitiesError(null);
    setCitiesLoading(true);
    try {
      setCities(await getCities(stateId));
    } catch (e: any) {
      setCitiesError(e?.message || "Could not load cities");
    } finally {
      setCitiesLoading(false);
    }
  };

  const saveDuration = async () => {
    if (!sheet || sheet.k !== "duration") return;
    const days = parseNum(sheet.days);
    const m = parseNum(sheet.multiplier);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      Alert.alert("Check the days", "Enter a whole number of days between 1 and 365.");
      return;
    }
    if (!(m >= 0.1) || m > 50) {
      Alert.alert("Check the multiplier", "Enter a number between 0.1 and 50. 1.00 means the normal price.");
      return;
    }
    if (sheet.isNew && data?.durations.some((d) => d.days === days)) {
      Alert.alert("Already there", `${days} days already exists. Tap it in the list to change it.`);
      return;
    }
    const ok = await run(
      () =>
        adminCall(`/admin/boosts/pricing/durations/${days}`, adminToken, {
          method: "PUT",
          body: JSON.stringify({ multiplier: m, is_active: sheet.active ? 1 : 0 }),
        }),
      "Couldn't save duration"
    );
    if (ok) setSheet(null);
  };

  const saveState = async () => {
    if (!sheet || sheet.k !== "state") return;
    const m = parseNum(sheet.multiplier);
    const capBlank = sheet.cap.trim() === "";
    const cap = parseNum(sheet.cap);
    if (!(m >= 0.1) || m > 20) {
      Alert.alert("Check the multiplier", "Enter a number between 0.1 and 20. 1.00 means the normal price.");
      return;
    }
    if (!capBlank && !(cap > 0)) {
      Alert.alert("Check the whole-state price", "Enter an amount more than 0, or leave it empty.");
      return;
    }
    const ok = await run(
      () =>
        adminCall(`/admin/boosts/pricing/states/${sheet.stateId}`, adminToken, {
          method: "PUT",
          body: JSON.stringify({ multiplier: m, whole_state_cap: capBlank ? null : cap, is_active: sheet.active ? 1 : 0 }),
        }),
      "Couldn't save state"
    );
    if (ok) setSheet(null);
  };

  const saveCity = async () => {
    if (!sheet || sheet.k !== "city") return;
    const price = parseNum(sheet.price);
    if (!(price > 0)) {
      Alert.alert("Check the price", "Enter a price more than 0.");
      return;
    }
    const ok = await run(
      () =>
        adminCall(`/admin/boosts/pricing/cities/${sheet.cityId}`, adminToken, {
          method: "PUT",
          body: JSON.stringify({ price_override: price }),
        }),
      "Couldn't save city price"
    );
    if (ok) setSheet(null);
  };

  const removeCity = (cityId: number, name: string) =>
    Alert.alert("Remove this special price?", `${name} goes back to the normal state price.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          const ok = await run(
            () => adminCall(`/admin/boosts/pricing/cities/${cityId}`, adminToken, { method: "DELETE" }),
            "Couldn't remove"
          );
          if (ok) setSheet(null);
        },
      },
    ]);

  const sheetTitle =
    sheet?.k === "duration"
      ? sheet.isNew
        ? "Add a duration"
        : `${sheet.days} days`
      : sheet?.k === "state"
      ? sheet.name
      : sheet?.k === "pickState"
      ? "Choose a state"
      : sheet?.k === "pickCity"
      ? `Cities in ${sheet.stateName}`
      : sheet?.k === "city"
      ? sheet.cityName
      : "";

  const shownCities = cities.filter((c) => c.name.toLowerCase().includes(citySearch.trim().toLowerCase()));

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <View style={[s.header, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="arrow-back" size={22} color={C.white} />
          </TouchableOpacity>
          <Text style={s.headerTitle}>Boost prices</Text>
          <View style={{ width: 22 }} />
        </View>

        {loading ? (
          <View style={s.center}>
            <ActivityIndicator color={C.primary} size="large" />
          </View>
        ) : error && !data ? (
          <View style={s.center}>
            <Text style={s.emptyTitle}>{error}</Text>
            <TouchableOpacity style={s.retry} onPress={() => load("full")}>
              <Text style={s.retryTxt}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, gap: 16 }}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.primary} onRefresh={() => load("refresh")} />}
          >
            {!!error && <Text style={s.banner}>Couldn't refresh. Pull down to try again.</Text>}

            <View style={s.note}>
              <Ionicons name="information-circle-outline" size={18} color={C.primary} />
              <Text style={s.noteTxt}>
                A change applies to new boosts only. A boost that already exists keeps the price it was created with.
              </Text>
            </View>

            {/* ── Price check ───────────────────────────────────────── */}
            <Card title="Price check" sub="This is the exact price a user would be charged. It updates after every save.">
              <ChipRow>
                <Chip label="All Nigeria" on={pvScope === "nigeria"} onPress={() => setPvScope("nigeria")} />
                <Chip label="Whole state" on={pvScope === "state"} onPress={() => setPvScope("state")} />
                <Chip label="One city" on={pvScope === "city"} onPress={() => setPvScope("city")} />
              </ChipRow>
              {pvScope !== "nigeria" && (
                <>
                  <Text style={s.miniLbl}>State</Text>
                  <ChipRow>
                    {pricedStates.map((x) => (
                      <Chip
                        key={x.state_id}
                        label={x.name}
                        on={pvStateId === x.state_id}
                        onPress={() => {
                          setPvStateId(x.state_id);
                          setPvCityId(null);
                        }}
                      />
                    ))}
                  </ChipRow>
                </>
              )}
              {pvScope === "city" && (
                <>
                  <Text style={s.miniLbl}>City</Text>
                  {pvCities.length === 0 ? (
                    <Text style={s.help}>Loading cities…</Text>
                  ) : (
                    <ChipRow>
                      {pvCities.map((c) => (
                        <Chip key={c.id} label={c.name} on={pvCityId === c.id} onPress={() => setPvCityId(c.id)} />
                      ))}
                    </ChipRow>
                  )}
                </>
              )}
              <Text style={s.miniLbl}>Days</Text>
              <ChipRow>
                {activeDays.map((d) => (
                  <Chip key={d} label={`${d} days`} on={pvDays === d} onPress={() => setPvDays(d)} />
                ))}
              </ChipRow>
              <View style={s.quoteBox}>
                {quoting ? (
                  <ActivityIndicator color={C.primary} />
                ) : quote ? (
                  <>
                    {(quote.lines || []).map((l: any) => (
                      <View key={String(l.city_id ?? l.city)} style={s.quoteRow}>
                        <Text style={s.quoteTxt}>{l.city}</Text>
                        <Text style={s.quoteTxt}>{naira(l.price)}</Text>
                      </View>
                    ))}
                    {quote.whole_state_cap_applied && (
                      <Text style={s.quoteNote}>Whole-state price applied (saves {naira(quote.subtotal - quote.total)}).</Text>
                    )}
                    {quote.minimum_applied && <Text style={s.quoteNote}>Minimum price applied.</Text>}
                    <View style={[s.quoteRow, { marginTop: 8 }]}>
                      <Text style={s.quoteTotalLbl}>Total ({quote.days} days)</Text>
                      <Text style={s.quoteTotal}>{naira(quote.total)}</Text>
                    </View>
                  </>
                ) : quoteErr ? (
                  <Text style={[s.quoteTxt, { color: C.danger }]}>{quoteErr}</Text>
                ) : (
                  <Text style={s.quoteTxt}>
                    {pvScope === "city" ? "Pick a city to see its price." : "Pick the options above to see a price."}
                  </Text>
                )}
              </View>
            </Card>

            {/* ── Base prices ───────────────────────────────────────── */}
            <Card
              title="Base prices"
              sub="Prices are for the normal duration (×1.00). Other durations multiply these."
            >
              <PriceField label="Base price per city" value={baseStr} onChange={setBaseStr} hint="Used for a city in a state with ×1.00." />
              <PriceField label="Minimum price" value={minStr} onChange={setMinStr} hint="No boost costs less than this." />
              <PriceField label="All Nigeria price" value={ngStr} onChange={setNgStr} hint="Price when the boost is shown everywhere." />
              {!!st?.updated_at && <Text style={s.help}>Last changed {new Date(st.updated_at).toLocaleString()}</Text>}
              <TouchableOpacity
                style={[s.saveBtn, (!dirty || busy) && { opacity: 0.5 }]}
                disabled={!dirty || busy}
                onPress={saveSettings}
              >
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.saveTxt}>Save base prices</Text>}
              </TouchableOpacity>
            </Card>

            {/* ── Durations ─────────────────────────────────────────── */}
            <Card title="Durations" sub="The multiplier scales every price. Switched-off durations disappear from the Boost form.">
              {(data?.durations || []).map((d) => (
                <TouchableOpacity
                  key={d.days}
                  style={s.row}
                  activeOpacity={0.8}
                  onPress={() =>
                    setSheet({ k: "duration", days: String(d.days), multiplier: d.multiplier.toFixed(2), active: d.is_active, isNew: false })
                  }
                >
                  <Text style={s.rowMain}>{d.days} days</Text>
                  <Text style={s.rowSub}>{times(d.multiplier)}</Text>
                  <Pill label={d.is_active ? "On" : "Off"} color={d.is_active ? C.success : C.grey3} />
                  <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={s.addBtn}
                onPress={() => setSheet({ k: "duration", days: "", multiplier: "1.00", active: true, isNew: true })}
              >
                <Ionicons name="add" size={18} color={C.primary} />
                <Text style={s.addTxt}>Add a duration</Text>
              </TouchableOpacity>
            </Card>

            {/* ── States ────────────────────────────────────────────── */}
            <Card
              title="States"
              sub="A state with no price can't be boosted. Tap a state to price it or change its price."
            >
              {(data?.states || []).map((x) => (
                <TouchableOpacity key={x.state_id} style={s.row} activeOpacity={0.8} onPress={() => openState(x)}>
                  <Text style={[s.rowMain, !x.has_pricing && { color: C.grey2 }]} numberOfLines={1}>
                    {x.name}
                  </Text>
                  <Text style={s.rowSub} numberOfLines={1}>
                    {x.has_pricing
                      ? `${times(x.multiplier)} · whole state ${x.whole_state_cap !== null ? naira(x.whole_state_cap) : "not offered"}`
                      : "not open"}
                  </Text>
                  <Pill
                    label={!x.has_pricing ? "Open" : x.is_active ? "On" : "Off"}
                    color={!x.has_pricing ? C.primary : x.is_active ? C.success : C.grey3}
                  />
                  <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                </TouchableOpacity>
              ))}
            </Card>

            {/* ── City prices ───────────────────────────────────────── */}
            <Card
              title="City prices"
              sub="A special price for one city, for the normal duration. It replaces the base price for that city."
            >
              {(data?.city_overrides || []).length === 0 && <Text style={s.help}>No special city prices yet.</Text>}
              {(data?.city_overrides || []).map((o) => (
                <TouchableOpacity
                  key={o.city_id}
                  style={s.row}
                  activeOpacity={0.8}
                  onPress={() =>
                    setSheet({
                      k: "city",
                      cityId: o.city_id,
                      cityName: o.city,
                      stateName: o.state || "",
                      price: String(o.price_override),
                      existing: true,
                    })
                  }
                >
                  <Text style={s.rowMain} numberOfLines={1}>
                    {o.city}
                    {o.state ? `, ${o.state}` : ""}
                  </Text>
                  <Text style={[s.rowSub, { color: C.success, fontWeight: "800" }]}>{naira(o.price_override)}</Text>
                  <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                </TouchableOpacity>
              ))}
              <TouchableOpacity style={s.addBtn} onPress={() => setSheet({ k: "pickState" })}>
                <Ionicons name="add" size={18} color={C.primary} />
                <Text style={s.addTxt}>Add a city price</Text>
              </TouchableOpacity>
            </Card>

            <View style={s.note}>
              <Ionicons name="calculator-outline" size={18} color={C.primary} />
              <Text style={s.noteTxt}>
                How a price is worked out: a city costs the city price (or base price × the state multiplier) × the duration
                multiplier. Several cities are added together, but never above the whole-state price. The minimum price applies to
                the total. All Nigeria uses its own price × the duration multiplier.
              </Text>
            </View>
          </ScrollView>
        )}

        {/* One sheet for every edit */}
        <Modal visible={!!sheet} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
          <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
              <View style={s.sheetHead}>
                <Text style={s.sheetTitle} numberOfLines={1}>
                  {sheetTitle}
                </Text>
                <TouchableOpacity onPress={() => setSheet(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name="close" size={22} color={C.grey2} />
                </TouchableOpacity>
              </View>

              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 460 }}>
                {sheet?.k === "duration" && (
                  <>
                    {sheet.isNew && (
                      <PriceField
                        label="Number of days"
                        value={sheet.days}
                        onChange={(v) => patch({ days: v })}
                        hint="A whole number, for example 21."
                        integer
                      />
                    )}
                    <PriceField
                      label="Multiplier"
                      value={sheet.multiplier}
                      onChange={(v) => patch({ multiplier: v })}
                      hint="1.00 = normal price. 2.00 = double. 0.50 = half."
                      plain
                    />
                    <SwitchRow label="Show in the Boost form" value={sheet.active} onChange={(v) => patch({ active: v })} />
                    <Text style={s.help}>You must keep at least one duration switched on.</Text>
                    <SaveButton busy={busy} label={sheet.isNew ? "Add duration" : "Save"} onPress={saveDuration} />
                  </>
                )}

                {sheet?.k === "state" && (
                  <>
                    {sheet.isNew && (
                      <Text style={s.help}>This state is not open yet. Saving opens it, so its cities can be boosted.</Text>
                    )}
                    <PriceField
                      label="Multiplier"
                      value={sheet.multiplier}
                      onChange={(v) => patch({ multiplier: v })}
                      hint="1.00 = base price. 0.50 = half the base price."
                      plain
                    />
                    <PriceField
                      label="Whole-state price (optional)"
                      value={sheet.cap}
                      onChange={(v) => patch({ cap: v })}
                      hint="Price for the whole state. Also the most that a mix of cities can cost. Leave empty to not offer whole-state boosts."
                    />
                    <SwitchRow label="State is open for boosting" value={sheet.active} onChange={(v) => patch({ active: v })} />
                    <SaveButton busy={busy} label={sheet.isNew ? "Open this state" : "Save"} onPress={saveState} />
                  </>
                )}

                {sheet?.k === "pickState" && (
                  <>
                    <Text style={s.help}>Choose the state the city is in. Only open states are listed.</Text>
                    {pricedStates.map((x) => (
                      <TouchableOpacity key={x.state_id} style={s.row} activeOpacity={0.8} onPress={() => openPickCity(x.state_id, x.name)}>
                        <Text style={s.rowMain}>{x.name}</Text>
                        <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                      </TouchableOpacity>
                    ))}
                    {pricedStates.length === 0 && <Text style={s.help}>No open states yet. Open a state first.</Text>}
                  </>
                )}

                {sheet?.k === "pickCity" && (
                  <>
                    <TextInput
                      style={s.input}
                      placeholder="Search cities"
                      placeholderTextColor={C.grey3}
                      value={citySearch}
                      onChangeText={setCitySearch}
                    />
                    {citiesLoading ? (
                      <ActivityIndicator color={C.primary} style={{ marginVertical: 20 }} />
                    ) : citiesError ? (
                      <Text style={[s.help, { color: C.danger }]}>{citiesError}</Text>
                    ) : shownCities.length === 0 ? (
                      <Text style={s.help}>No cities found.</Text>
                    ) : (
                      shownCities.map((c) => (
                        <TouchableOpacity
                          key={c.id}
                          style={s.row}
                          activeOpacity={0.8}
                          onPress={() =>
                            setSheet({
                              k: "city",
                              cityId: c.id,
                              cityName: c.name,
                              stateName: sheet.stateName,
                              price: c.price_override !== null ? String(c.price_override) : "",
                              existing: c.price_override !== null,
                            })
                          }
                        >
                          <Text style={s.rowMain}>{c.name}</Text>
                          {c.price_override !== null && <Text style={[s.rowSub, { color: C.success }]}>{naira(c.price_override)}</Text>}
                          <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                        </TouchableOpacity>
                      ))
                    )}
                  </>
                )}

                {sheet?.k === "city" && (
                  <>
                    <Text style={s.help}>
                      {sheet.stateName ? `${sheet.cityName}, ${sheet.stateName}` : sheet.cityName}. This replaces the base price for this
                      city (normal duration).
                    </Text>
                    <PriceField label="City price" value={sheet.price} onChange={(v) => patch({ price: v })} hint="" />
                    <SaveButton busy={busy} label={sheet.existing ? "Save" : "Add city price"} onPress={saveCity} />
                    {sheet.existing && (
                      <TouchableOpacity
                        style={[s.addBtn, { borderColor: C.danger }]}
                        disabled={busy}
                        onPress={() => removeCity(sheet.cityId, sheet.cityName)}
                      >
                        <Ionicons name="trash-outline" size={16} color={C.danger} />
                        <Text style={[s.addTxt, { color: C.danger }]}>Remove special price</Text>
                      </TouchableOpacity>
                    )}
                  </>
                )}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </View>
    </>
  );
}

function Card({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <View style={s.card}>
      <Text style={s.cardTitle}>{title}</Text>
      {!!sub && <Text style={s.cardSub}>{sub}</Text>}
      <View style={{ gap: 10, marginTop: 12 }}>{children}</View>
    </View>
  );
}

function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {children}
    </ScrollView>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.chip, on && s.chipOn]} onPress={onPress} activeOpacity={0.8}>
      <Text style={[s.chipTxt, on && { color: "#fff" }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Pill({ label, color }: { label: string; color: string }) {
  return (
    <View style={[s.pill, { backgroundColor: color + "22" }]}>
      <Text style={[s.pillTxt, { color }]}>{label}</Text>
    </View>
  );
}

function PriceField({
  label,
  value,
  onChange,
  hint,
  plain,
  integer,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  plain?: boolean;
  integer?: boolean;
}) {
  return (
    <View>
      <Text style={s.fieldLbl}>{label}</Text>
      <View style={s.fieldBox}>
        {!plain && !integer && <Text style={s.fieldPrefix}>₦</Text>}
        <TextInput
          style={s.fieldInput}
          value={value}
          onChangeText={onChange}
          keyboardType={integer ? "number-pad" : "decimal-pad"}
          placeholderTextColor={C.grey3}
        />
      </View>
      {!!hint && <Text style={s.help}>{hint}</Text>}
    </View>
  );
}

function SwitchRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[s.row, { marginTop: 4 }]}>
      <Text style={s.rowMain}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: C.primary, false: C.border }} thumbColor="#fff" />
    </View>
  );
}

function SaveButton({ busy, label, onPress }: { busy: boolean; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={[s.saveBtn, busy && { opacity: 0.5 }]} disabled={busy} onPress={onPress}>
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.saveTxt}>{label}</Text>}
    </TouchableOpacity>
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
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 },
  emptyTitle: { color: C.white, fontSize: 15, fontWeight: "800", textAlign: "center" },
  retry: { backgroundColor: C.primary, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 24 },
  retryTxt: { color: "#fff", fontWeight: "800" },
  banner: { color: C.danger, fontSize: 12.5 },
  note: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 12,
  },
  noteTxt: { flex: 1, color: C.grey2, fontSize: 12, lineHeight: 17 },
  card: { backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14 },
  cardTitle: { color: C.white, fontSize: 15.5, fontWeight: "900" },
  cardSub: { color: C.grey3, fontSize: 12, lineHeight: 17, marginTop: 3 },
  miniLbl: { color: C.grey2, fontSize: 12, fontWeight: "700", marginTop: 4 },
  help: { color: C.grey3, fontSize: 11.5, lineHeight: 16, marginTop: 4 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: C.surface2,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipTxt: { color: C.grey1, fontSize: 12.5, fontWeight: "700" },
  quoteBox: { backgroundColor: C.surface2, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 12, marginTop: 4 },
  quoteRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  quoteTxt: { color: C.grey1, fontSize: 13 },
  quoteNote: { color: C.success, fontSize: 12, marginTop: 6 },
  quoteTotalLbl: { color: C.white, fontSize: 14, fontWeight: "800" },
  quoteTotal: { color: C.success, fontSize: 20, fontWeight: "900" },
  fieldLbl: { color: C.grey1, fontSize: 12.5, fontWeight: "700", marginBottom: 6 },
  fieldBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: C.surface2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 12,
  },
  fieldPrefix: { color: C.grey2, fontSize: 15, fontWeight: "800", marginRight: 6 },
  fieldInput: { flex: 1, color: C.white, fontSize: 15, fontWeight: "700", paddingVertical: 12 },
  saveBtn: { backgroundColor: C.primary, borderRadius: 14, paddingVertical: 14, alignItems: "center", marginTop: 8 },
  saveTxt: { color: "#fff", fontWeight: "900", fontSize: 14.5 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 46,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    paddingVertical: 8,
  },
  rowMain: { flex: 1, color: C.white, fontSize: 14, fontWeight: "700" },
  rowSub: { color: C.grey2, fontSize: 12, flexShrink: 1 },
  pill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  pillTxt: { fontSize: 11, fontWeight: "800" },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: C.primary,
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 4,
  },
  addTxt: { color: C.primary, fontWeight: "800", fontSize: 13.5 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    padding: 18,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  sheetTitle: { flex: 1, color: C.white, fontSize: 16.5, fontWeight: "900" },
  input: {
    backgroundColor: C.surface2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.border,
    color: C.white,
    fontSize: 14.5,
    padding: 12,
    marginBottom: 6,
  },
});