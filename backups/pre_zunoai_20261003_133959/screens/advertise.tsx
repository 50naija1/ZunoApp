import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const API = "https://zuno.ng/api";
const PURPLE = "#8B5CF6";

type Plan = { id: number; name: string; duration_days: number; price: number };
type Scope = "lga" | "state" | "nigeria";

// ─── Featured Artisan / Promotion Modal ───────────────────────────────────────
// Matches the visible+onClose pattern used by MessagesScreen / SettingsScreen
// elsewhere in this app, so it renders directly inside ArtisanDashboard
// alongside those, rather than as a pushed router screen.
export default function AdvertiseScreen({
  visible,
  onClose,
  artisan,
  token,
  onActivated,
}: {
  visible: boolean;
  onClose: () => void;
  artisan: any;
  token: string;
  onActivated?: () => void;
}) {
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<"plan" | "payment" | "status">("plan");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [scope, setScope] = useState<Scope>("lga");
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [order, setOrder] = useState<any>(null);
  const [paymentDetails, setPaymentDetails] = useState<any>(null);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [statusInfo, setStatusInfo] = useState<any>(null);
  const [polling, setPolling] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  // Reset to step 1 and reload plans every time the modal opens
  useEffect(() => {
    if (visible) {
      setStep("plan");
      setOrder(null);
      setPaymentDetails(null);
      setStatusInfo(null);
      setOrderError(null);
      fetchPlans();
    }
  }, [visible]);

  const fetchPlans = async () => {
    setLoadingPlans(true);
    try {
      const res = await fetch(`${API}/featured/plans`);
      const data = await res.json();
      if (data.success) {
        setPlans(data.plans);
        if (data.plans.length) setSelectedPlan(data.plans[0]);
      }
    } catch {} finally {
      setLoadingPlans(false);
    }
  };

  const copyToClipboard = async (value: string, field: string) => {
    await Clipboard.setStringAsync(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const createOrder = async () => {
    if (!selectedPlan) return;
    setOrderError(null);
    setCreatingOrder(true);
    try {
      const res = await fetch(`${API}/featured/order`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ plan_id: selectedPlan.id, targeting_scope: scope }),
      });
      const data = await res.json();
      if (data.success) {
        setOrder(data.order);
        await fetchPaymentDetails(data.order.reference);
        setStep("payment");
      } else {
        setOrderError(data.message || "Could not create order. Please try again.");
      }
    } catch {
      setOrderError("Could not connect. Check your internet.");
    }
    setCreatingOrder(false);
  };

  const fetchPaymentDetails = async (reference: string) => {
    try {
      const res = await fetch(`${API}/featured/payment/${reference}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setPaymentDetails(data.payment_details);
    } catch {}
  };

  const markAsPaid = async () => {
    if (!order || markingPaid) return;
    setMarkingPaid(true);
    try {
      const res = await fetch(`${API}/featured/payment/${order.reference}/paid`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setStep("status");
        pollStatus(order.reference);
      } else {
        setOrderError(data.message || "Something went wrong.");
        setMarkingPaid(false);
      }
    } catch {
      setOrderError("Could not connect. Check your internet.");
      setMarkingPaid(false);
    }
  };

  const pollStatus = async (reference: string) => {
    setPolling(true);
    try {
      const res = await fetch(`${API}/featured/status/${reference}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setStatusInfo(data.order);
    } catch {}
    setPolling(false);
    setMarkingPaid(false);
  };

  const scopeLabel = (s: Scope) =>
    s === "lga" ? artisan?.lga || "My LGA" : s === "state" ? "Lagos State" : "Nigeria";

  const handleClose = () => {
    // If a promotion order just went to pending verification, tell the
    // dashboard so it can refresh the Featured Artisan card on close.
    if (step === "status" && onActivated) onActivated();
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose} statusBarTranslucent>
      <View style={st.root}>
        <StatusBar barStyle="light-content" />
        <View style={[st.topBar, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity
            onPress={() => (step === "plan" ? handleClose() : setStep("plan"))}
            style={st.backBtn}
            activeOpacity={0.8}
          >
            <Ionicons name={step === "plan" ? "close" : "arrow-back"} size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={st.topBarTitle}>
            {step === "plan" ? "Promote Your Profile" : step === "payment" ? "Payment" : "Payment Status"}
          </Text>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {step === "plan" && (
            <>
              <View style={st.heroCard}>
                <View style={st.heroIcon}>
                  <Text style={{ fontSize: 26 }}>👑</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.heroTitle}>Get Featured on Zuno</Text>
                  <Text style={st.heroSub}>Boost your visibility and get more customers for your services.</Text>
                </View>
              </View>

              <Text style={st.sectionLabel}>Choose your plan</Text>
              {loadingPlans ? (
                <ActivityIndicator color={PURPLE} style={{ marginVertical: 20 }} />
              ) : (
                plans.map((plan) => {
                  const active = selectedPlan?.id === plan.id;
                  return (
                    <TouchableOpacity
                      key={plan.id}
                      style={[st.planRow, active && st.planRowActive]}
                      onPress={() => setSelectedPlan(plan)}
                      activeOpacity={0.85}
                    >
                      <View style={[st.radio, active && st.radioActive]}>
                        {active && <View style={st.radioDot} />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={st.planName}>{plan.name}</Text>
                        <Text style={st.planSub}>
                          Featured for {plan.duration_days} day{plan.duration_days > 1 ? "s" : ""}
                        </Text>
                      </View>
                      <Text style={st.planPrice}>₦{Number(plan.price).toLocaleString()}</Text>
                    </TouchableOpacity>
                  );
                })
              )}

              <Text style={st.sectionLabel}>Choose your reach</Text>
              <View style={st.scopeRow}>
                {(["lga", "state", "nigeria"] as Scope[]).map((s) => {
                  const active = scope === s;
                  return (
                    <TouchableOpacity
                      key={s}
                      style={[st.scopeChip, active && st.scopeChipActive]}
                      onPress={() => setScope(s)}
                      activeOpacity={0.85}
                    >
                      <Text style={[st.scopeChipTxt, active && st.scopeChipTxtActive]}>{scopeLabel(s)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={st.sectionLabel}>Promotion Details</Text>
              <View style={st.detailsBox}>
                <View style={st.detailRow}>
                  <Text style={st.detailLabel}>Service</Text>
                  <Text style={st.detailValue}>{artisan?.category || "—"}</Text>
                </View>
                <View style={[st.detailRow, { borderBottomWidth: 0 }]}>
                  <Text style={st.detailLabel}>Reach</Text>
                  <Text style={st.detailValue}>{scopeLabel(scope)}</Text>
                </View>
              </View>
              <Text style={st.noGuaranteeTxt}>
                Featured placement increases your visibility to relevant customers but does not guarantee job
                requests or bookings.
              </Text>

              {!!orderError && <Text style={st.errorTxt}>{orderError}</Text>}

              <TouchableOpacity
                style={[st.primaryBtn, (!selectedPlan || creatingOrder) && { opacity: 0.6 }]}
                onPress={createOrder}
                disabled={!selectedPlan || creatingOrder}
                activeOpacity={0.85}
              >
                {creatingOrder ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={st.primaryBtnTxt}>Continue to Payment</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {step === "payment" && order && (
            <>
              <View style={st.summaryBox}>
                <View style={st.detailRow}>
                  <Text style={st.detailLabel}>Plan</Text>
                  <Text style={st.detailValue}>
                    {order.plan} ({order.duration_days} Days)
                  </Text>
                </View>
                <View style={st.detailRow}>
                  <Text style={st.detailLabel}>Service</Text>
                  <Text style={st.detailValue}>{order.service}</Text>
                </View>
                <View style={st.detailRow}>
                  <Text style={st.detailLabel}>Reach</Text>
                  <Text style={st.detailValue}>{scopeLabel(order.targeting_scope)}</Text>
                </View>
                <View style={[st.detailRow, { borderBottomWidth: 0 }]}>
                  <Text style={st.detailLabelBig}>Total Amount</Text>
                  <Text style={st.detailValueBig}>₦{Number(order.amount).toLocaleString()}</Text>
                </View>
              </View>

              {paymentDetails ? (
                <>
                  <View style={st.opayCard}>
                    <Text style={st.opayLabel}>🟢 PAY WITH OPay</Text>
                    <Text style={st.opaySub}>Transfer the exact amount to the Zuno OPay account below.</Text>
                    <View style={st.acctBox}>
                      <Text style={st.acctNumber}>{paymentDetails.account_number}</Text>
                      <Text style={st.acctName}>{paymentDetails.account_name}</Text>
                      <TouchableOpacity
                        style={st.copyBtn}
                        onPress={() => copyToClipboard(paymentDetails.account_number, "account")}
                        activeOpacity={0.85}
                      >
                        <Ionicons
                          name={copiedField === "account" ? "checkmark" : "copy-outline"}
                          size={16}
                          color={PURPLE}
                        />
                        <Text style={st.copyBtnTxt}>
                          {copiedField === "account" ? "Copied!" : "Copy Account Number"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    {!!paymentDetails.qr_code_url && (
                      <View style={{ alignItems: "center", marginTop: 14 }}>
                        <Image
                          source={{ uri: paymentDetails.qr_code_url }}
                          style={{ width: 140, height: 140, borderRadius: 12 }}
                        />
                        <Text style={st.opaySub}>Scan to Pay with OPay</Text>
                      </View>
                    )}
                  </View>

                  <View style={st.exactBox}>
                    <Text style={st.exactLabel}>PAY EXACTLY</Text>
                    <Text style={st.exactAmount}>₦{Number(order.amount).toLocaleString()}</Text>
                    <Text style={st.exactNote}>
                      Please transfer exactly this amount, then tap "I Have Paid" below.
                    </Text>
                  </View>

                  <View style={st.howToBox}>
                    <Text style={st.howToTitle}>HOW TO PAY</Text>
                    {[
                      "Open your OPay app",
                      "Select Transfer",
                      `Enter account number ${paymentDetails.account_number}`,
                      `Confirm recipient: ${paymentDetails.account_name}`,
                      `Enter exact amount: ₦${Number(order.amount).toLocaleString()}`,
                      "Complete the transfer",
                      "Return here and tap I Have Paid",
                    ].map((line, i) => (
                      <Text key={i} style={st.howToStep}>
                        {i + 1}. {line}
                      </Text>
                    ))}
                  </View>

                  <View style={st.refBox}>
                    <Text style={st.detailLabel}>Payment Reference</Text>
                    <Text style={st.refValue}>{order.reference}</Text>
                    <TouchableOpacity
                      style={st.copyBtnSm}
                      onPress={() => copyToClipboard(order.reference, "reference")}
                      activeOpacity={0.85}
                    >
                      <Ionicons
                        name={copiedField === "reference" ? "checkmark" : "copy-outline"}
                        size={14}
                        color={PURPLE}
                      />
                      <Text style={st.copyBtnSmTxt}>
                        {copiedField === "reference" ? "Copied!" : "Copy Reference"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {!!orderError && <Text style={st.errorTxt}>{orderError}</Text>}

                  <TouchableOpacity
                    style={[st.primaryBtn, markingPaid && { opacity: 0.6 }]}
                    onPress={markAsPaid}
                    disabled={markingPaid}
                    activeOpacity={0.85}
                  >
                    {markingPaid ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={st.primaryBtnTxt}>✓ I Have Paid</Text>
                    )}
                  </TouchableOpacity>
                  <Text style={st.verifyNote}>
                    Your payment will be verified before your promotion is activated.
                  </Text>
                </>
              ) : (
                <ActivityIndicator color={PURPLE} style={{ marginVertical: 30 }} />
              )}
            </>
          )}

          {step === "status" && (
            <View style={st.statusWrap}>
              {polling ? (
                <ActivityIndicator color={PURPLE} size="large" />
              ) : (
                <>
                  <Text style={{ fontSize: 52, marginBottom: 12 }}>🟡</Text>
                  <Text style={st.statusTitle}>Payment Verification Pending</Text>
                  <Text style={st.statusSub}>
                    We've received your payment submission. Your Featured promotion will be activated once your
                    payment is verified.
                  </Text>
                  {statusInfo && (
                    <View style={st.statusDetailsBox}>
                      <View style={st.detailRow}>
                        <Text style={st.detailLabel}>Reference</Text>
                        <Text style={st.detailValue}>{statusInfo.payment_reference}</Text>
                      </View>
                      <View style={st.detailRow}>
                        <Text style={st.detailLabel}>Amount</Text>
                        <Text style={st.detailValue}>₦{Number(statusInfo.amount).toLocaleString()}</Text>
                      </View>
                      <View style={[st.detailRow, { borderBottomWidth: 0 }]}>
                        <Text style={st.detailLabel}>Status</Text>
                        <Text style={[st.detailValue, { color: "#eab308" }]}>Pending Verification</Text>
                      </View>
                    </View>
                  )}
                  <TouchableOpacity style={st.ghostBtnLg} onPress={handleClose} activeOpacity={0.85}>
                    <Text style={st.ghostBtnLgTxt}>Back to Dashboard</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0a0a0a" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 14,
    backgroundColor: "#0a0a0a",
    borderBottomWidth: 1,
    borderBottomColor: "#1a1a1a",
  },
  backBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: "#161616", alignItems: "center", justifyContent: "center" },
  topBarTitle: { color: "#fff", fontSize: 17, fontWeight: "800" },
  heroCard: {
    flexDirection: "row",
    gap: 14,
    backgroundColor: "#1a0f2e",
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: "#8B5CF6",
    marginBottom: 22,
  },
  heroIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(139,92,246,0.18)", alignItems: "center", justifyContent: "center" },
  heroTitle: { color: "#A78BFA", fontWeight: "900", fontSize: 16 },
  heroSub: { color: "#888", fontSize: 12, marginTop: 4, lineHeight: 18 },
  sectionLabel: { color: "#888", fontSize: 12, fontWeight: "800", letterSpacing: 0.5, marginBottom: 10, marginTop: 4, textTransform: "uppercase" },
  planRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#161616",
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: "#222",
  },
  planRowActive: { borderColor: "#8B5CF6", backgroundColor: "#1a0f2e" },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#444", alignItems: "center", justifyContent: "center" },
  radioActive: { borderColor: "#8B5CF6" },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#8B5CF6" },
  planName: { color: "#fff", fontWeight: "800", fontSize: 15 },
  planSub: { color: "#777", fontSize: 12, marginTop: 2 },
  planPrice: { color: "#fff", fontWeight: "900", fontSize: 16 },
  scopeRow: { flexDirection: "row", gap: 8, marginBottom: 22 },
  scopeChip: { flex: 1, backgroundColor: "#161616", borderRadius: 12, paddingVertical: 12, alignItems: "center", borderWidth: 1.5, borderColor: "#222" },
  scopeChipActive: { borderColor: "#8B5CF6", backgroundColor: "#1a0f2e" },
  scopeChipTxt: { color: "#888", fontSize: 12, fontWeight: "700", textAlign: "center" },
  scopeChipTxtActive: { color: "#A78BFA" },
  detailsBox: { backgroundColor: "#161616", borderRadius: 14, borderWidth: 1, borderColor: "#222", marginBottom: 14 },
  detailRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#222" },
  detailLabel: { color: "#777", fontSize: 13 },
  detailValue: { color: "#fff", fontSize: 13, fontWeight: "700" },
  detailLabelBig: { color: "#A78BFA", fontSize: 14, fontWeight: "800" },
  detailValueBig: { color: "#A78BFA", fontSize: 18, fontWeight: "900" },
  noGuaranteeTxt: { color: "#666", fontSize: 11, lineHeight: 17, marginBottom: 20 },
  errorTxt: { color: "#ef4444", fontSize: 13, textAlign: "center", marginBottom: 12 },
  primaryBtn: { backgroundColor: "#8B5CF6", borderRadius: 14, paddingVertical: 16, alignItems: "center" },
  primaryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 15 },
  summaryBox: { backgroundColor: "#161616", borderRadius: 14, borderWidth: 1, borderColor: "#222", marginBottom: 18 },
  opayCard: { backgroundColor: "#0d1f0d", borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#22c55e", marginBottom: 16 },
  opayLabel: { color: "#22c55e", fontWeight: "800", fontSize: 14, marginBottom: 4 },
  opaySub: { color: "#888", fontSize: 12, textAlign: "center", marginTop: 6 },
  acctBox: { backgroundColor: "#0a0a0a", borderRadius: 12, padding: 16, marginTop: 12, alignItems: "center" },
  acctNumber: { color: "#fff", fontSize: 24, fontWeight: "900", letterSpacing: 1 },
  acctName: { color: "#888", fontSize: 13, marginTop: 4, marginBottom: 12 },
  copyBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: "#8B5CF6", borderRadius: 10, paddingVertical: 9, paddingHorizontal: 14 },
  copyBtnTxt: { color: "#A78BFA", fontWeight: "700", fontSize: 12 },
  exactBox: { backgroundColor: "#1a0800", borderRadius: 14, padding: 16, alignItems: "center", borderWidth: 1, borderColor: "#FF6B00", marginBottom: 16 },
  exactLabel: { color: "#FF6B00", fontWeight: "800", fontSize: 12, letterSpacing: 1 },
  exactAmount: { color: "#fff", fontWeight: "900", fontSize: 26, marginTop: 4 },
  exactNote: { color: "#888", fontSize: 11, textAlign: "center", marginTop: 8, lineHeight: 16 },
  howToBox: { backgroundColor: "#161616", borderRadius: 14, padding: 16, borderWidth: 1, borderColor: "#222", marginBottom: 16 },
  howToTitle: { color: "#888", fontSize: 11, fontWeight: "800", letterSpacing: 0.8, marginBottom: 10 },
  howToStep: { color: "#ccc", fontSize: 13, lineHeight: 24 },
  refBox: { backgroundColor: "#161616", borderRadius: 14, padding: 16, borderWidth: 1, borderColor: "#222", marginBottom: 18, alignItems: "center" },
  refValue: { color: "#fff", fontSize: 15, fontWeight: "800", marginTop: 4, marginBottom: 10 },
  copyBtnSm: { flexDirection: "row", alignItems: "center", gap: 5 },
  copyBtnSmTxt: { color: "#A78BFA", fontSize: 12, fontWeight: "700" },
  verifyNote: { color: "#666", fontSize: 11, textAlign: "center", marginTop: 10, lineHeight: 16 },
  statusWrap: { alignItems: "center", paddingTop: 30 },
  statusTitle: { color: "#fff", fontSize: 19, fontWeight: "900", textAlign: "center", marginBottom: 10 },
  statusSub: { color: "#888", fontSize: 13, textAlign: "center", lineHeight: 20, marginBottom: 22, paddingHorizontal: 8 },
  statusDetailsBox: { width: "100%", backgroundColor: "#161616", borderRadius: 14, borderWidth: 1, borderColor: "#222", marginBottom: 20 },
  ghostBtnLg: { borderWidth: 1, borderColor: "#333", borderRadius: 14, paddingVertical: 14, paddingHorizontal: 30 },
  ghostBtnLgTxt: { color: "#888", fontWeight: "700", fontSize: 14 },
});