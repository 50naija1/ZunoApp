// screens/BoostScreen.tsx
// Boost a status: details -> live price -> pay (manual OPay transfer) -> waiting for approval.
// The server copies the status media itself, so the user does not upload again.

import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  BoostCtaType,
  BoostQuote,
  BoostScope,
  createBoost,
  fetchLocations,
  getPaymentInfo,
  getQuote,
  LocState,
  markPaid,
  PaymentDetails,
  setBoostToken,
} from "../services/boostApi";

const C = {
  bg: "#0a0a0a",
  surface: "#141414",
  surface2: "#1c1c1c",
  border: "#242424",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.13)",
  green: "#22c55e",
  red: "#ef4444",
  text: "#ffffff",
  grey1: "#cfcfcf",
  grey2: "#8a8a8a",
  grey3: "#5a5a5a",
};

const DURATIONS = [3, 7, 14, 30];
const CTAS: { value: BoostCtaType; label: string }[] = [
  { value: "learn_more", label: "Learn more" },
  { value: "buy", label: "Buy now" },
  { value: "book", label: "Book now" },
  { value: "call", label: "Call now" },
  { value: "chat", label: "Chat now" },
];
const naira = (n: number) => "₦" + Number(n).toLocaleString();

export default function BoostScreen({
  statusId,
  thumbUrl,
  token,
  onClose,
  onDone,
}: {
  statusId: number;
  thumbUrl?: string | null;
  token?: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<"form" | "pay" | "done">("form");

  useEffect(() => {
    if (token) setBoostToken(token);
  }, [token]);

  // ── form state ──
  const [states, setStates] = useState<LocState[]>([]);
  const [loadingLoc, setLoadingLoc] = useState(true);
  const [scope, setScope] = useState<BoostScope>("city");
  const [stateId, setStateId] = useState<number | null>(null);
  const [cityIds, setCityIds] = useState<number[]>([]);
  const [areaIds, setAreaIds] = useState<number[]>([]);
  const [days, setDays] = useState(7);
  const [headline, setHeadline] = useState("");
  const [description, setDescription] = useState("");
  const [ctaType, setCtaType] = useState<BoostCtaType>("learn_more");
  const [url, setUrl] = useState("");
  const [phone, setPhone] = useState("");

  const [quote, setQuote] = useState<BoostQuote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // ── payment state ──
  const [reference, setReference] = useState<string | null>(null);
  const [amount, setAmount] = useState(0);
  const [pay, setPay] = useState<PaymentDetails>(null);
  const [payerName, setPayerName] = useState("");
  const [paying, setPaying] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setStates(await fetchLocations());
      } catch (e: any) {
        Alert.alert("Couldn't load locations", e?.message || "Check your internet and try again.");
      } finally {
        setLoadingLoc(false);
      }
    })();
  }, []);

  const state = useMemo(() => states.find((s) => s.id === stateId) || null, [states, stateId]);
  const chosenCities = useMemo(() => (state ? state.cities.filter((c) => cityIds.includes(c.id)) : []), [state, cityIds]);

  // ── dropdown sheets (state / cities / areas) ──
  const [sheet, setSheet] = useState<"state" | "city" | "area" | null>(null);
  const [search, setSearch] = useState("");
  const openSheet = (k: "state" | "city" | "area") => {
    setSearch("");
    setSheet(k);
  };
  type Opt = { id: number; label: string; group?: string };
  const allOptions: Opt[] = useMemo(() => {
    if (sheet === "state") return states.map((x) => ({ id: x.id, label: x.name }));
    if (sheet === "city") return (state?.cities || []).map((c) => ({ id: c.id, label: c.name }));
    if (sheet === "area") return chosenCities.flatMap((c) => c.areas.map((a) => ({ id: a.id, label: a.name, group: c.name })));
    return [];
  }, [sheet, states, state, chosenCities]);
  const options = allOptions.filter((o) => o.label.toLowerCase().includes(search.trim().toLowerCase()));
  const selected = sheet === "state" ? (stateId ? [stateId] : []) : sheet === "city" ? cityIds : areaIds;
  const onPickOption = (id: number) => {
    if (sheet === "state") {
      pickState(id);
      setSheet(null);
    } else if (sheet === "city") toggleCity(id);
    else if (sheet === "area") toggleArea(id);
  };
  const selectAll = () => {
    const ids = options.map((o) => o.id);
    if (sheet === "city") setCityIds((p) => Array.from(new Set([...p, ...ids])));
    if (sheet === "area") setAreaIds((p) => Array.from(new Set([...p, ...ids])));
  };
  const clearAll = () => {
    if (sheet === "city") {
      setCityIds([]);
      setAreaIds([]);
    }
    if (sheet === "area") setAreaIds([]);
  };
  const summary = (names: string[], none: string) =>
    names.length === 0 ? none : names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;

  // Live price: re-ask the server whenever the choices change.
  useEffect(() => {
    const ready = scope === "nigeria" || (scope === "state" && !!stateId) || (scope === "city" && !!stateId && cityIds.length > 0);
    if (!ready) {
      setQuote(null);
      setQuoteErr(null);
      return;
    }
    let cancelled = false;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const q = await getQuote({ scope, state_id: stateId || 0, city_ids: scope === "city" ? cityIds : [], days });
        if (!cancelled) {
          setQuote(q);
          setQuoteErr(null);
        }
      } catch (e: any) {
        if (!cancelled) {
          setQuote(null);
          setQuoteErr(e?.message || "Could not get a price");
        }
      } finally {
        if (!cancelled) setQuoting(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [scope, stateId, cityIds, days]);

  const pickState = (id: number) => {
    setStateId(id);
    setCityIds([]);
    setAreaIds([]);
  };
  const toggleCity = (id: number) => {
    setCityIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      // drop areas that belong to a city that was just unselected
      const allowed = new Set((state?.cities || []).filter((c) => next.includes(c.id)).flatMap((c) => c.areas.map((a) => a.id)));
      setAreaIds((a) => a.filter((x) => allowed.has(x)));
      return next;
    });
  };
  const toggleArea = (id: number) => setAreaIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const needsLink = ctaType === "buy" || ctaType === "book" || ctaType === "learn_more";
  const canSubmit =
    headline.trim().length >= 3 &&
    !!quote &&
    !quoting &&
    !submitting &&
    (ctaType !== "call" || phone.trim().length >= 7);

  const submit = async () => {
    if (!canSubmit || (scope !== "nigeria" && !stateId)) return;
    setSubmitting(true);
    try {
      const label = CTAS.find((c) => c.value === ctaType)?.label;
      const boost = await createBoost({
        status_id: statusId,
        headline: headline.trim(),
        description: description.trim() || undefined,
        cta_type: ctaType,
        cta_label: label,
        destination_url: needsLink && url.trim() ? url.trim() : undefined,
        destination_phone: ctaType === "call" ? phone.trim() : undefined,
        scope,
        state_id: stateId || 0,
        city_ids: scope === "city" ? cityIds : [],
        area_ids: scope === "city" ? areaIds : [],
        days,
      });
      setReference(boost.reference);
      setAmount(boost.quote.total);
      try {
        const info = await getPaymentInfo(boost.reference);
        setPay(info.payment_details);
      } catch {
        /* payment details are retried on the payment step */
      }
      setStep("pay");
    } catch (e: any) {
      Alert.alert("Couldn't create your boost", e?.message || "Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const copy = async (value: string, key: string) => {
    await Clipboard.setStringAsync(value);
    setCopied(key);
    setTimeout(() => setCopied(null), 1800);
  };

  const iHavePaid = async () => {
    if (!reference || paying) return;
    setPaying(true);
    try {
      await markPaid(reference, payerName.trim());
      setStep("done");
    } catch (e: any) {
      Alert.alert("Couldn't submit", e?.message || "Please try again.");
    } finally {
      setPaying(false);
    }
  };

  const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <TouchableOpacity style={[st.chip, active && st.chipActive]} onPress={onPress} activeOpacity={0.8}>
      <Text style={[st.chipTxt, active && st.chipTxtActive]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={st.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View style={[st.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={() => (step === "pay" ? Alert.alert("Leave payment?", "Your boost is saved. You can pay later from My Status.", [{ text: "Stay" }, { text: "Leave", onPress: onClose }]) : onClose())}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name={step === "form" ? "close" : "arrow-back"} size={24} color={C.text} />
        </TouchableOpacity>
        <Text style={st.title}>{step === "form" ? "Boost this status" : step === "pay" ? "Payment" : "Submitted"}</Text>
        <View style={{ width: 24 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {step === "form" && (
            <>
              <View style={st.previewRow}>
                {thumbUrl ? <Image source={{ uri: thumbUrl }} style={st.previewImg} /> : <View style={[st.previewImg, { backgroundColor: C.surface2 }]} />}
                <Text style={st.previewTxt}>Your status picture or video is used automatically. People in the places you choose will see it in "Promoted on Zuno".</Text>
              </View>

              <Text style={st.label}>HEADLINE</Text>
              <TextInput style={st.input} placeholder="e.g. Fast AC repair in Lekki" placeholderTextColor={C.grey3} value={headline} onChangeText={setHeadline} maxLength={140} />

              <Text style={st.label}>DESCRIPTION (OPTIONAL)</Text>
              <TextInput style={[st.input, { height: 80, textAlignVertical: "top" }]} placeholder="What are you offering?" placeholderTextColor={C.grey3} value={description} onChangeText={setDescription} multiline maxLength={1000} />

              <Text style={st.label}>BUTTON</Text>
              <View style={st.wrap}>
                {CTAS.map((c) => (
                  <Chip key={c.value} label={c.label} active={ctaType === c.value} onPress={() => setCtaType(c.value)} />
                ))}
              </View>
              {needsLink && (
                <>
                  <TextInput style={[st.input, { marginTop: 10 }]} placeholder="https://your-website.com (optional)" placeholderTextColor={C.grey3} value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" />
                  <Text style={st.help}>Leave empty to send people to your Zuno profile instead.</Text>
                </>
              )}
              {ctaType === "call" && <TextInput style={[st.input, { marginTop: 10 }]} placeholder="Phone number" placeholderTextColor={C.grey3} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />}
              {ctaType === "chat" && <Text style={st.help}>People will chat with you inside Zuno.</Text>}

              <Text style={st.label}>WHERE SHOULD PEOPLE SEE IT?</Text>
              <View style={[st.wrap, { marginBottom: 12 }]}>
                <Chip label="All Nigeria" active={scope === "nigeria"} onPress={() => setScope("nigeria")} />
                <Chip label="Whole state" active={scope === "state"} onPress={() => setScope("state")} />
                <Chip label="Specific cities" active={scope === "city"} onPress={() => setScope("city")} />
              </View>
              {scope === "nigeria" ? (
                <Text style={st.help}>Everyone on Zuno in Nigeria can see your promotion.</Text>
              ) : loadingLoc ? (
                <ActivityIndicator color={C.orange} style={{ marginVertical: 16 }} />
              ) : (
                <>
                  <DropRow label="State" value={state?.name} placeholder="Select state" onPress={() => openSheet("state")} />
                  {scope === "state" && <Text style={st.help}>Everyone in {state ? state.name : "the state you choose"} can see your promotion, in any area.</Text>}
                  {scope === "city" && (
                    <>
                  <DropRow
                    label="Cities"
                    value={cityIds.length ? summary(chosenCities.map((c) => c.name), "") : undefined}
                    placeholder={state ? "Select cities" : "Choose a state first"}
                    disabled={!state}
                    onPress={() => openSheet("city")}
                  />
                  <DropRow
                    label="Areas (optional)"
                    value={areaIds.length ? `${areaIds.length} selected` : undefined}
                    placeholder={chosenCities.length ? "Whole city (tap to narrow down)" : "Choose cities first"}
                    disabled={chosenCities.length === 0}
                    onPress={() => openSheet("area")}
                  />
                    </>
                  )}
                </>
              )}

              <Text style={st.label}>HOW LONG?</Text>
              <View style={st.wrap}>
                {DURATIONS.map((d) => (
                  <Chip key={d} label={`${d} days`} active={days === d} onPress={() => setDays(d)} />
                ))}
              </View>

              <View style={st.quoteBox}>
                {quoting ? (
                  <ActivityIndicator color={C.orange} />
                ) : quote ? (
                  <>
                    {quote.lines.map((l) => (
                      <View key={String(l.city_id ?? l.city)} style={st.quoteRow}>
                        <Text style={st.quoteTxt}>{l.city}</Text>
                        <Text style={st.quoteTxt}>{naira(l.price)}</Text>
                      </View>
                    ))}
                    {quote.whole_state_cap_applied && <Text style={st.quoteNote}>Whole-state price applied: you save {naira(quote.subtotal - quote.total)}.</Text>}
                    {quote.minimum_applied && <Text style={st.quoteNote}>Minimum price applied.</Text>}
                    <View style={[st.quoteRow, { marginTop: 8 }]}>
                      <Text style={st.quoteTotalLbl}>Total ({quote.days} days)</Text>
                      <Text style={st.quoteTotal}>{naira(quote.total)}</Text>
                    </View>
                  </>
                ) : quoteErr ? (
                  <Text style={[st.quoteTxt, { color: C.red }]}>{quoteErr}</Text>
                ) : (
                  <Text style={st.quoteTxt}>Pick a state and at least one city to see your price.</Text>
                )}
              </View>

              <TouchableOpacity style={[st.btn, !canSubmit && { opacity: 0.5 }]} disabled={!canSubmit} onPress={submit} activeOpacity={0.85}>
                {submitting ? <ActivityIndicator color="#fff" /> : <Text style={st.btnTxt}>Continue to payment</Text>}
              </TouchableOpacity>
            </>
          )}

          {step === "pay" && (
            <>
              <View style={st.exactBox}>
                <Text style={st.exactLbl}>PAY EXACTLY</Text>
                <Text style={st.exactAmt}>{naira(amount)}</Text>
              </View>

              {pay ? (
                <View style={st.payCard}>
                  <Text style={st.payHead}>Transfer to this account</Text>
                  <Text style={st.acct}>{pay.account_number}</Text>
                  <Text style={st.acctName}>{pay.account_name}</Text>
                  <TouchableOpacity style={st.copyBtn} onPress={() => copy(pay.account_number, "acct")}>
                    <Ionicons name={copied === "acct" ? "checkmark" : "copy-outline"} size={15} color={C.orange} />
                    <Text style={st.copyTxt}>{copied === "acct" ? "Copied" : "Copy account number"}</Text>
                  </TouchableOpacity>
                  {!!pay.instructions && <Text style={st.help}>{pay.instructions}</Text>}
                </View>
              ) : (
                <ActivityIndicator color={C.orange} style={{ marginVertical: 24 }} />
              )}

              <View style={st.payCard}>
                <Text style={st.payHead}>Your payment reference</Text>
                <Text style={st.ref}>{reference}</Text>
                <TouchableOpacity style={st.copyBtn} onPress={() => reference && copy(reference, "ref")}>
                  <Ionicons name={copied === "ref" ? "checkmark" : "copy-outline"} size={15} color={C.orange} />
                  <Text style={st.copyTxt}>{copied === "ref" ? "Copied" : "Copy reference"}</Text>
                </TouchableOpacity>
              </View>

              <Text style={st.label}>NAME ON THE TRANSFER (OPTIONAL)</Text>
              <TextInput style={st.input} placeholder="Helps us find your payment faster" placeholderTextColor={C.grey3} value={payerName} onChangeText={setPayerName} />

              <TouchableOpacity style={[st.btn, paying && { opacity: 0.6 }]} onPress={iHavePaid} disabled={paying} activeOpacity={0.85}>
                {paying ? <ActivityIndicator color="#fff" /> : <Text style={st.btnTxt}>I have paid</Text>}
              </TouchableOpacity>
              <Text style={st.help}>We check your payment, then your boost goes live. You will get a notification.</Text>
            </>
          )}

          {step === "done" && (
            <View style={{ alignItems: "center", paddingTop: 40 }}>
              <Ionicons name="checkmark-circle" size={64} color={C.green} />
              <Text style={st.doneTitle}>Payment submitted</Text>
              <Text style={st.doneSub}>We are verifying your payment. When it is approved, your boost goes live and you will get a notification.</Text>
              <Text style={st.ref}>{reference}</Text>
              <TouchableOpacity
                style={[st.btn, { alignSelf: "stretch", marginTop: 24 }]}
                onPress={() => {
                  onDone?.();
                  onClose();
                }}
              >
                <Text style={st.btnTxt}>Done</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={!!sheet} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
        <View style={st.overlay}>
          <View style={st.sheet}>
            <View style={st.sheetHead}>
              <Text style={st.sheetTitle}>{sheet === "state" ? "Select state" : sheet === "city" ? "Select cities" : "Select areas"}</Text>
              <TouchableOpacity onPress={() => setSheet(null)}>
                <Text style={st.sheetDone}>Done</Text>
              </TouchableOpacity>
            </View>
            <TextInput style={[st.input, { marginHorizontal: 16, marginBottom: 8 }]} placeholder="Search" placeholderTextColor={C.grey3} value={search} onChangeText={setSearch} />
            {sheet !== "state" && (
              <View style={st.allRow}>
                <TouchableOpacity onPress={selectAll}>
                  <Text style={st.allTxt}>{sheet === "city" ? "Select all (whole state)" : "Select all"}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={clearAll}>
                  <Text style={[st.allTxt, { color: C.grey2 }]}>Clear</Text>
                </TouchableOpacity>
              </View>
            )}
            <FlatList
              data={options}
              keyExtractor={(o) => String(o.id)}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item, index }) => {
                const on = selected.includes(item.id);
                const showGroup = !!item.group && (index === 0 || options[index - 1].group !== item.group);
                return (
                  <>
                    {showGroup && <Text style={st.groupTxt}>{item.group}</Text>}
                    <TouchableOpacity style={st.optRow} onPress={() => onPickOption(item.id)} activeOpacity={0.7}>
                      <Text style={[st.optTxt, on && { color: C.orange }]}>{item.label}</Text>
                      {sheet === "state" ? (
                        on && <Ionicons name="checkmark" size={18} color={C.orange} />
                      ) : (
                        <View style={[st.box, on && st.boxOn]}>{on && <Ionicons name="checkmark" size={14} color="#fff" />}</View>
                      )}
                    </TouchableOpacity>
                  </>
                );
              }}
              ListEmptyComponent={<Text style={[st.help, { textAlign: "center", marginTop: 20 }]}>Nothing found</Text>}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

function DropRow({ label, value, placeholder, onPress, disabled }: { label: string; value?: string; placeholder: string; onPress: () => void; disabled?: boolean }) {
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={st.sub}>{label}</Text>
      <TouchableOpacity style={[st.drop, disabled && { opacity: 0.45 }]} onPress={onPress} disabled={disabled} activeOpacity={0.8}>
        <Text style={value ? st.dropVal : st.dropPh} numberOfLines={1}>
          {value || placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={C.grey2} />
      </TouchableOpacity>
    </View>
  );
}

const st = StyleSheet.create({
  drop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14 },
  dropVal: { color: C.text, fontSize: 14.5, flex: 1 },
  dropPh: { color: C.grey3, fontSize: 14.5, flex: 1 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.78)", justifyContent: "flex-end" },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "80%", paddingBottom: 24 },
  sheetHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 18 },
  sheetTitle: { color: C.text, fontSize: 16, fontWeight: "800" },
  sheetDone: { color: C.orange, fontWeight: "800", fontSize: 14 },
  allRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 10 },
  allTxt: { color: C.orange, fontWeight: "700", fontSize: 13 },
  groupTxt: { color: C.grey2, fontSize: 11.5, fontWeight: "800", paddingHorizontal: 18, paddingTop: 12, paddingBottom: 4 },
  optRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.surface2 },
  optTxt: { color: C.text, fontSize: 15 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.orange, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: C.orange },
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  title: { color: C.text, fontSize: 17, fontWeight: "800" },
  previewRow: { flexDirection: "row", gap: 12, alignItems: "center", backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 10 },
  previewImg: { width: 64, height: 64, borderRadius: 10 },
  previewTxt: { flex: 1, color: C.grey2, fontSize: 12, lineHeight: 17 },
  label: { color: C.grey2, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginTop: 20, marginBottom: 8 },
  sub: { color: C.grey1, fontSize: 12.5, fontWeight: "700", marginBottom: 8 },
  areaCity: { color: C.grey2, fontSize: 11.5, marginBottom: 6 },
  input: { backgroundColor: C.surface, borderRadius: 12, padding: 14, color: C.text, fontSize: 14.5, borderWidth: 1, borderColor: C.border },
  help: { color: C.grey2, fontSize: 11.5, marginTop: 8, lineHeight: 16 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
  chipActive: { backgroundColor: C.orangeDim, borderColor: C.orange },
  chipTxt: { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
  chipTxtActive: { color: C.orange },
  quoteBox: { backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, marginTop: 22 },
  quoteRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  quoteTxt: { color: C.grey1, fontSize: 13 },
  quoteNote: { color: C.green, fontSize: 12, marginTop: 6 },
  quoteTotalLbl: { color: C.text, fontSize: 14, fontWeight: "800" },
  quoteTotal: { color: C.orange, fontSize: 20, fontWeight: "900" },
  btn: { backgroundColor: C.orange, borderRadius: 26, paddingVertical: 15, alignItems: "center", marginTop: 22 },
  btnTxt: { color: "#fff", fontWeight: "900", fontSize: 15 },
  exactBox: { backgroundColor: C.orangeDim, borderColor: C.orange, borderWidth: 1, borderRadius: 14, padding: 16, alignItems: "center", marginBottom: 14 },
  exactLbl: { color: C.orange, fontWeight: "800", fontSize: 12, letterSpacing: 1 },
  exactAmt: { color: C.text, fontWeight: "900", fontSize: 28, marginTop: 4 },
  payCard: { backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 16, alignItems: "center", marginBottom: 14 },
  payHead: { color: C.grey2, fontSize: 12, marginBottom: 8 },
  acct: { color: C.text, fontSize: 24, fontWeight: "900", letterSpacing: 1 },
  acctName: { color: C.grey1, fontSize: 13, marginTop: 4, marginBottom: 12 },
  ref: { color: C.text, fontSize: 16, fontWeight: "800", marginVertical: 8 },
  copyBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: C.orange, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14 },
  copyTxt: { color: C.orange, fontWeight: "700", fontSize: 12 },
  doneTitle: { color: C.text, fontSize: 20, fontWeight: "900", marginTop: 14 },
  doneSub: { color: C.grey2, fontSize: 13, textAlign: "center", lineHeight: 20, marginTop: 8, paddingHorizontal: 12 },
});