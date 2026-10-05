import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const API = "https://zuno.ng/api";
const PURPLE = "#8B5CF6";

type Skill = { slug: string; display: string; emoji: string };
type Loc = { id: number; slug: string; display_name: string };
type Plan = { id: number; name: string; duration_days: number; price: number };

// ─── Promote Another Service Modal ─────────────────────────────────────────
// Same visible+onClose pattern as AdvertiseScreen, so it renders directly
// inside ArtisanDashboard alongside it. Hits /api/services/* — a separate,
// already-tested backend namespace from /api/featured/* (AdvertiseScreen's
// endpoints), so the two promotion types never collide.
export default function PromoteServiceScreen({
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

  const [step, setStep] = useState<"form" | "payment" | "status">("form");

  const [skills, setSkills] = useState<Skill[]>([]);
  const [lgas, setLgas] = useState<Loc[]>([]);
  const [areas, setAreas] = useState<Loc[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(true);

  const [selectedSkill, setSelectedSkill] = useState<Skill | null>(null);
  const [selectedLga, setSelectedLga] = useState<Loc | null>(null);
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<any[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);

  const [showSkillPicker, setShowSkillPicker] = useState(false);
  const [showLgaPicker, setShowLgaPicker] = useState(false);
  const [showAreaPicker, setShowAreaPicker] = useState(false);

  const [creatingOrder, setCreatingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [order, setOrder] = useState<any>(null);
  const [paymentDetails, setPaymentDetails] = useState<any>(null);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [statusInfo, setStatusInfo] = useState<any>(null);
  const [polling, setPolling] = useState(false);

  useEffect(() => {
    if (visible) {
      setStep("form");
      setSelectedSkill(null);
      setSelectedLga(null);
      setSelectedAreas([]);
      setPrice("");
      setDescription("");
      setPhotos([]);
      setOrder(null);
      setPaymentDetails(null);
      setStatusInfo(null);
      setOrderError(null);
      loadOptions();
    }
  }, [visible]);

  const loadOptions = async () => {
    setLoadingOptions(true);
    try {
      const [skillsRes, lgasRes, plansRes] = await Promise.all([
        fetch(`${API}/services/skills`).then((r) => r.json()),
        fetch(`${API}/services/locations`).then((r) => r.json()),
        fetch(`${API}/services/plans`).then((r) => r.json()),
      ]);
      if (skillsRes.success) setSkills(skillsRes.skills);
      if (lgasRes.success) setLgas(lgasRes.locations);
      if (plansRes.success) {
        setPlans(plansRes.plans);
        if (plansRes.plans.length) setSelectedPlan(plansRes.plans[0]);
      }
    } catch {
    } finally {
      setLoadingOptions(false);
    }
  };

  const pickLga = async (lga: Loc) => {
    setSelectedLga(lga);
    setSelectedAreas([]);
    setAreas([]);
    try {
      const res = await fetch(`${API}/services/locations/${lga.slug}/areas`);
      const data = await res.json();
      if (data.success) setAreas(data.areas);
    } catch {}
  };

  const toggleArea = (name: string) => {
    setSelectedAreas((prev) =>
      prev.includes(name) ? prev.filter((a) => a !== name) : [...prev, name]
    );
  };

  const pickPhotos = async () => {
    if (photos.length >= 5) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.6,
    });
    if (!result.canceled) {
      const remaining = 5 - photos.length;
      setPhotos((prev) => [...prev, ...result.assets.slice(0, remaining)]);
    }
  };

  const removePhoto = (i: number) => setPhotos((prev) => prev.filter((_, idx) => idx !== i));

  const copyToClipboard = async (value: string, field: string) => {
    await Clipboard.setStringAsync(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const canContinue = !!selectedSkill && !!selectedLga && !!price && !!selectedPlan && !creatingOrder;

  const createOrder = async () => {
    if (!selectedSkill || !selectedLga || !selectedPlan) return;
    setOrderError(null);
    setCreatingOrder(true);
    try {
      const fd = new FormData();
      fd.append("skill_slug", selectedSkill.slug);
      fd.append("lga_slug", selectedLga.slug);
      fd.append("areas", JSON.stringify(selectedAreas));
      fd.append("starting_price", price);
      fd.append("description", description);
      fd.append("plan_id", String(selectedPlan.id));
      fd.append("targeting_scope", "lga");
          for (let i = 0; i < photos.length; i++) {
        const p = photos[i];
        const ext = p.uri.split(".").pop()?.toLowerCase() || "jpg";
        const mimeType = `image/${ext === "jpg" ? "jpeg" : ext}`;
        const fileResponse = await fetch(p.uri);
        const rawBlob = await fileResponse.blob();
        const typedBlob = new Blob([rawBlob], { type: mimeType });
        fd.append("photos", typedBlob, `photo_${i}.${ext}`);
      }
      // No Content-Type header set on purpose — RN generates the correct
      // multipart boundary automatically when the body is a FormData
      // instance. Setting it manually breaks the upload.
      const res = await fetch(`${API}/services/order`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (data.success) {
        setOrder(data.order);
        await fetchPaymentDetails(data.order.reference);
        setStep("payment");
          } else {
        setOrderError(data.message || "Could not create your listing. Please try again.");
      }
    } catch (err) {
      console.error('[PromoteService] Upload failed:', err);
      setOrderError("Could not connect. Check your internet.");
    }
    setCreatingOrder(false);
  };
  const fetchPaymentDetails = async (reference: string) => {
    try {
      const res = await fetch(`${API}/services/payment/${reference}`, {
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
      const res = await fetch(`${API}/services/payment/${order.reference}/paid`, {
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
      const res = await fetch(`${API}/services/status/${reference}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setStatusInfo(data.order);
    } catch {}
    setPolling(false);
    setMarkingPaid(false);
  };

  const handleClose = () => {
    if (step === "status" && onActivated) onActivated();
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose} statusBarTranslucent>
      <View style={ps.root}>
        <StatusBar barStyle="light-content" />
        <View style={[ps.topBar, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity
            onPress={() => (step === "form" ? handleClose() : setStep("form"))}
            style={ps.backBtn}
            activeOpacity={0.8}
          >
            <Ionicons name={step === "form" ? "close" : "arrow-back"} size={22} color="#fff" />
          </TouchableOpacity>
          <Text style={ps.topBarTitle}>
            {step === "form" ? "Promote Another Service" : step === "payment" ? "Payment" : "Payment Status"}
          </Text>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {step === "form" && (
            <>
              <Text style={ps.introTxt}>Choose a service and tell customers what you offer.</Text>

              <Text style={ps.fieldLabel}>SELECT YOUR SKILL / SERVICE</Text>
              <TouchableOpacity style={ps.dropdown} onPress={() => setShowSkillPicker(true)} activeOpacity={0.85}>
                <Text style={selectedSkill ? ps.dropVal : ps.dropPh}>
                  {selectedSkill ? `${selectedSkill.emoji} ${selectedSkill.display}` : "Select skill"}
                </Text>
                <Ionicons name="chevron-down" size={18} color="#888" />
              </TouchableOpacity>

              <Text style={ps.fieldLabel}>WHERE DO YOU PROVIDE THIS SERVICE?</Text>
              <TouchableOpacity style={ps.dropdown} onPress={() => setShowLgaPicker(true)} activeOpacity={0.85}>
                <Text style={selectedLga ? ps.dropVal : ps.dropPh}>
                  {selectedLga ? selectedLga.display_name : "Select LGA"}
                </Text>
                <Ionicons name="chevron-down" size={18} color="#888" />
              </TouchableOpacity>

              <Text style={ps.fieldLabel}>AREAS YOU COVER</Text>
              <TouchableOpacity
                style={ps.dropdown}
                onPress={() => selectedLga && setShowAreaPicker(true)}
                activeOpacity={0.85}
                disabled={!selectedLga}
              >
                <Text style={selectedAreas.length ? ps.dropVal : ps.dropPh} numberOfLines={1}>
                  {selectedAreas.length
                    ? selectedAreas.join(", ")
                    : selectedLga
                    ? "Select areas"
                    : "Select an LGA first"}
                </Text>
                <Ionicons name="chevron-down" size={18} color="#888" />
              </TouchableOpacity>

              <Text style={ps.fieldLabel}>STARTING PRICE (₦)</Text>
              <TextInput
                style={ps.input}
                placeholder="15000"
                placeholderTextColor="#666"
                keyboardType="number-pad"
                value={price}
                onChangeText={(v) => setPrice(v.replace(/[^0-9]/g, ""))}
              />
              <Text style={ps.helperTxt}>
                This is the "From ₦X" price customers see first — what you'd charge for the simplest version of
                this job.
              </Text>

              <Text style={ps.fieldLabel}>DESCRIBE YOUR SERVICE</Text>
              <TextInput
                style={[ps.input, ps.textarea]}
                placeholder="I repair all types of washing machines (automatic, semi-automatic, front load, top load)..."
                placeholderTextColor="#666"
                multiline
                numberOfLines={4}
                value={description}
                onChangeText={setDescription}
              />

              <Text style={ps.fieldLabel}>ADD PHOTOS (UP TO 5)</Text>
              <View style={ps.photoRow}>
                {photos.map((p, i) => (
                  <View key={i} style={ps.photoThumbWrap}>
                    <Image source={{ uri: p.uri }} style={ps.photoThumb} />
                    <TouchableOpacity style={ps.photoRemoveBtn} onPress={() => removePhoto(i)}>
                      <Ionicons name="close" size={12} color="#fff" />
                    </TouchableOpacity>
                  </View>
                ))}
                {photos.length < 5 && (
                  <TouchableOpacity style={ps.photoAddBtn} onPress={pickPhotos} activeOpacity={0.8}>
                    <Ionicons name="add" size={26} color={PURPLE} />
                  </TouchableOpacity>
                )}
              </View>

              <Text style={ps.sectionLabel}>Choose your plan</Text>
              {loadingOptions ? (
                <ActivityIndicator color={PURPLE} style={{ marginVertical: 20 }} />
              ) : (
                plans.map((plan) => {
                  const active = selectedPlan?.id === plan.id;
                  return (
                    <TouchableOpacity
                      key={plan.id}
                      style={[ps.planRow, active && ps.planRowActive]}
                      onPress={() => setSelectedPlan(plan)}
                      activeOpacity={0.85}
                    >
                      <View style={[ps.radio, active && ps.radioActive]}>
                        {active && <View style={ps.radioDot} />}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={ps.planName}>{plan.name}</Text>
                        <Text style={ps.planSub}>
                          Promoted for {plan.duration_days} day{plan.duration_days > 1 ? "s" : ""}
                        </Text>
                      </View>
                      <Text style={ps.planPrice}>₦{Number(plan.price).toLocaleString()}</Text>
                    </TouchableOpacity>
                  );
                })
              )}

              {!!orderError && <Text style={ps.errorTxt}>{orderError}</Text>}

              <TouchableOpacity
                style={[ps.primaryBtn, !canContinue && { opacity: 0.5 }]}
                onPress={createOrder}
                disabled={!canContinue}
                activeOpacity={0.85}
              >
                {creatingOrder ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={ps.primaryBtnTxt}>Continue →</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {step === "payment" && order && (
            <>
              <View style={ps.summaryBox}>
                <View style={ps.detailRow}>
                  <Text style={ps.detailLabel}>Service</Text>
                  <Text style={ps.detailValue}>{order.service}</Text>
                </View>
                <View style={ps.detailRow}>
                  <Text style={ps.detailLabel}>Location</Text>
                  <Text style={ps.detailValue}>{order.location}</Text>
                </View>
                <View style={ps.detailRow}>
                  <Text style={ps.detailLabel}>Plan</Text>
                  <Text style={ps.detailValue}>
                    {order.plan} ({order.duration_days} Days)
                  </Text>
                </View>
                <View style={[ps.detailRow, { borderBottomWidth: 0 }]}>
                  <Text style={ps.detailLabelBig}>Total Amount</Text>
                  <Text style={ps.detailValueBig}>₦{Number(order.amount).toLocaleString()}</Text>
                </View>
              </View>

              {paymentDetails ? (
                <>
                  <View style={ps.opayCard}>
                    <Text style={ps.opayLabel}>🟢 PAY WITH OPay</Text>
                    <Text style={ps.opaySub}>Transfer the exact amount to the Zuno OPay account below.</Text>
                    <View style={ps.acctBox}>
                      <Text style={ps.acctNumber}>{paymentDetails.account_number}</Text>
                      <Text style={ps.acctName}>{paymentDetails.account_name}</Text>
                      <TouchableOpacity
                        style={ps.copyBtn}
                        onPress={() => copyToClipboard(paymentDetails.account_number, "account")}
                        activeOpacity={0.85}
                      >
                        <Ionicons
                          name={copiedField === "account" ? "checkmark" : "copy-outline"}
                          size={16}
                          color={PURPLE}
                        />
                        <Text style={ps.copyBtnTxt}>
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
                        <Text style={ps.opaySub}>Scan to Pay with OPay</Text>
                      </View>
                    )}
                  </View>

                  <View style={ps.exactBox}>
                    <Text style={ps.exactLabel}>PAY EXACTLY</Text>
                    <Text style={ps.exactAmount}>₦{Number(order.amount).toLocaleString()}</Text>
                    <Text style={ps.exactNote}>
                      Please transfer exactly this amount, then tap "I Have Paid" below.
                    </Text>
                  </View>

                  <View style={ps.refBox}>
                    <Text style={ps.detailLabel}>Payment Reference</Text>
                    <Text style={ps.refValue}>{order.reference}</Text>
                    <TouchableOpacity
                      style={ps.copyBtnSm}
                      onPress={() => copyToClipboard(order.reference, "reference")}
                      activeOpacity={0.85}
                    >
                      <Ionicons
                        name={copiedField === "reference" ? "checkmark" : "copy-outline"}
                        size={14}
                        color={PURPLE}
                      />
                      <Text style={ps.copyBtnSmTxt}>
                        {copiedField === "reference" ? "Copied!" : "Copy Reference"}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {!!orderError && <Text style={ps.errorTxt}>{orderError}</Text>}

                  <TouchableOpacity
                    style={[ps.primaryBtn, markingPaid && { opacity: 0.6 }]}
                    onPress={markAsPaid}
                    disabled={markingPaid}
                    activeOpacity={0.85}
                  >
                    {markingPaid ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={ps.primaryBtnTxt}>✓ I Have Paid</Text>
                    )}
                  </TouchableOpacity>
                  <Text style={ps.verifyNote}>
                    Your payment will be verified before your service listing goes live.
                  </Text>
                </>
              ) : (
                <ActivityIndicator color={PURPLE} style={{ marginVertical: 30 }} />
              )}
            </>
          )}

          {step === "status" && (
            <View style={ps.statusWrap}>
              {polling ? (
                <ActivityIndicator color={PURPLE} size="large" />
              ) : (
                <>
                  <Text style={{ fontSize: 52, marginBottom: 12 }}>🟡</Text>
                  <Text style={ps.statusTitle}>Payment Verification Pending</Text>
                  <Text style={ps.statusSub}>
                    We've received your payment submission. Your service listing will go live once your payment is
                    verified.
                  </Text>
                  {statusInfo && (
                    <View style={ps.statusDetailsBox}>
                      <View style={ps.detailRow}>
                        <Text style={ps.detailLabel}>Reference</Text>
                        <Text style={ps.detailValue}>{statusInfo.payment_reference}</Text>
                      </View>
                      <View style={ps.detailRow}>
                        <Text style={ps.detailLabel}>Amount</Text>
                        <Text style={ps.detailValue}>₦{Number(statusInfo.amount).toLocaleString()}</Text>
                      </View>
                      <View style={[ps.detailRow, { borderBottomWidth: 0 }]}>
                        <Text style={ps.detailLabel}>Status</Text>
                        <Text style={[ps.detailValue, { color: "#eab308" }]}>Pending Verification</Text>
                      </View>
                    </View>
                  )}
                  <TouchableOpacity style={ps.ghostBtnLg} onPress={handleClose} activeOpacity={0.85}>
                    <Text style={ps.ghostBtnLgTxt}>Back to Dashboard</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
        </ScrollView>

        {/* ── Skill picker ── */}
        <Modal visible={showSkillPicker} transparent animationType="slide" onRequestClose={() => setShowSkillPicker(false)}>
          <View style={ps.pickerOverlay}>
            <View style={ps.pickerSheet}>
              <View style={ps.pickerHdr}>
                <Text style={ps.pickerHdrTxt}>Select Skill</Text>
                <TouchableOpacity onPress={() => setShowSkillPicker(false)}>
                  <Ionicons name="close" size={22} color="#888" />
                </TouchableOpacity>
              </View>
              <ScrollView>
                {skills.map((sk) => (
                  <TouchableOpacity
                    key={sk.slug}
                    style={ps.pickerItem}
                    onPress={() => {
                      setSelectedSkill(sk);
                      setShowSkillPicker(false);
                    }}
                  >
                    <Text style={ps.pickerItemTxt}>
                      {sk.emoji} {sk.display}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* ── LGA picker ── */}
        <Modal visible={showLgaPicker} transparent animationType="slide" onRequestClose={() => setShowLgaPicker(false)}>
          <View style={ps.pickerOverlay}>
            <View style={ps.pickerSheet}>
              <View style={ps.pickerHdr}>
                <Text style={ps.pickerHdrTxt}>Select LGA</Text>
                <TouchableOpacity onPress={() => setShowLgaPicker(false)}>
                  <Ionicons name="close" size={22} color="#888" />
                </TouchableOpacity>
              </View>
              <ScrollView>
                {lgas.map((l) => (
                  <TouchableOpacity
                    key={l.slug}
                    style={ps.pickerItem}
                    onPress={() => {
                      pickLga(l);
                      setShowLgaPicker(false);
                    }}
                  >
                    <Text style={ps.pickerItemTxt}>{l.display_name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* ── Areas multi-picker ── */}
        <Modal visible={showAreaPicker} transparent animationType="slide" onRequestClose={() => setShowAreaPicker(false)}>
          <View style={ps.pickerOverlay}>
            <View style={ps.pickerSheet}>
              <View style={ps.pickerHdr}>
                <Text style={ps.pickerHdrTxt}>Areas You Cover</Text>
                <TouchableOpacity onPress={() => setShowAreaPicker(false)}>
                  <Text style={{ color: PURPLE, fontWeight: "700", fontSize: 14 }}>Done</Text>
                </TouchableOpacity>
              </View>
              <ScrollView>
                {areas.map((a) => {
                  const active = selectedAreas.includes(a.display_name);
                  return (
                    <TouchableOpacity key={a.slug} style={ps.pickerItem} onPress={() => toggleArea(a.display_name)}>
                      <View style={[ps.checkbox, active && ps.checkboxChecked]}>
                        {active && <Ionicons name="checkmark" size={14} color="#fff" />}
                      </View>
                      <Text style={ps.pickerItemTxt}>{a.display_name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const ps = StyleSheet.create({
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
  introTxt: { color: "#888", fontSize: 13, marginBottom: 20, lineHeight: 19 },
  fieldLabel: { color: "#888", fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginBottom: 6, marginTop: 14 },
  dropdown: {
    backgroundColor: "#161616",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1.5,
    borderColor: "#222",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dropVal: { color: "#fff", fontSize: 14.5, flex: 1 },
  dropPh: { color: "#666", fontSize: 14.5, flex: 1 },
  input: { backgroundColor: "#161616", borderRadius: 12, padding: 14, color: "#fff", fontSize: 14.5, borderWidth: 1.5, borderColor: "#222" },
  textarea: { minHeight: 90, textAlignVertical: "top" },
  helperTxt: { color: "#666", fontSize: 11, marginTop: 6, lineHeight: 16 },
  photoRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  photoThumbWrap: { width: 72, height: 72, borderRadius: 10, overflow: "hidden" },
  photoThumb: { width: 72, height: 72 },
  photoRemoveBtn: {
    position: "absolute",
    top: 3,
    right: 3,
    backgroundColor: "rgba(0,0,0,0.75)",
    borderRadius: 10,
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  photoAddBtn: {
    width: 72,
    height: 72,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: "rgba(139,92,246,0.4)",
    borderStyle: "dashed",
    backgroundColor: "rgba(139,92,246,0.05)",
    alignItems: "center",
    justifyContent: "center",
  },
  sectionLabel: { color: "#888", fontSize: 12, fontWeight: "800", letterSpacing: 0.5, marginBottom: 10, marginTop: 22, textTransform: "uppercase" },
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
  planRowActive: { borderColor: PURPLE, backgroundColor: "#1a0f2e" },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#444", alignItems: "center", justifyContent: "center" },
  radioActive: { borderColor: PURPLE },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: PURPLE },
  planName: { color: "#fff", fontWeight: "800", fontSize: 15 },
  planSub: { color: "#777", fontSize: 12, marginTop: 2 },
  planPrice: { color: "#fff", fontWeight: "900", fontSize: 16 },
  errorTxt: { color: "#ef4444", fontSize: 13, textAlign: "center", marginTop: 14 },
  primaryBtn: { backgroundColor: PURPLE, borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 22 },
  primaryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 15 },
  summaryBox: { backgroundColor: "#161616", borderRadius: 14, borderWidth: 1, borderColor: "#222", marginBottom: 18 },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: "#222",
  },
  detailLabel: { color: "#777", fontSize: 13 },
  detailValue: { color: "#fff", fontSize: 13, fontWeight: "700" },
  detailLabelBig: { color: "#A78BFA", fontSize: 14, fontWeight: "800" },
  detailValueBig: { color: "#A78BFA", fontSize: 18, fontWeight: "900" },
  opayCard: { backgroundColor: "#0d1f0d", borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#22c55e", marginBottom: 16 },
  opayLabel: { color: "#22c55e", fontWeight: "800", fontSize: 14, marginBottom: 4 },
  opaySub: { color: "#888", fontSize: 12, textAlign: "center", marginTop: 6 },
  acctBox: { backgroundColor: "#0a0a0a", borderRadius: 12, padding: 16, marginTop: 12, alignItems: "center" },
  acctNumber: { color: "#fff", fontSize: 24, fontWeight: "900", letterSpacing: 1 },
  acctName: { color: "#888", fontSize: 13, marginTop: 4, marginBottom: 12 },
  copyBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: PURPLE, borderRadius: 10, paddingVertical: 9, paddingHorizontal: 14 },
  copyBtnTxt: { color: "#A78BFA", fontWeight: "700", fontSize: 12 },
  exactBox: { backgroundColor: "#1a0800", borderRadius: 14, padding: 16, alignItems: "center", borderWidth: 1, borderColor: "#FF6B00", marginBottom: 16 },
  exactLabel: { color: "#FF6B00", fontWeight: "800", fontSize: 12, letterSpacing: 1 },
  exactAmount: { color: "#fff", fontWeight: "900", fontSize: 26, marginTop: 4 },
  exactNote: { color: "#888", fontSize: 11, textAlign: "center", marginTop: 8, lineHeight: 16 },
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
  pickerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.78)", justifyContent: "flex-end" },
  pickerSheet: { backgroundColor: "#161616", borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "70%", paddingBottom: 30 },
  pickerHdr: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 20, borderBottomWidth: 1, borderBottomColor: "#222" },
  pickerHdrTxt: { color: "#fff", fontSize: 16, fontWeight: "bold" },
  pickerItem: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: "#1e1e1e" },
  pickerItemTxt: { color: "#fff", fontSize: 15 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: PURPLE, alignItems: "center", justifyContent: "center" },
  checkboxChecked: { backgroundColor: PURPLE },
});