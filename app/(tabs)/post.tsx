import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Keyboard,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import WebView from "react-native-webview";

import { ConversationDetail, pushToChat } from "../../screens/GuestMessagesScreen";
import { iconEmoji, useZunoCatalog } from "../../screens/useZunoCatalog";

const API        = "https://zuno.ng/api";
const SOCKET_URL = "https://zuno.ng";
const TERMS_URL  = "https://zuno.ng/terms";
const SESSION_KEY = "zuno_guest_session";

// ─── Category matching helper ─────────────────────────────────────────────────
const normalizeCategory = (s: unknown) =>
  typeof s === "string" ? s.trim().replace(/\s+/g, " ").toLowerCase() : "";

// Helper for params that may arrive as string | string[] from expo-router.
const firstParam = (v: string | string[] | undefined): string =>
  Array.isArray(v) ? (v[0] ?? "") : (v ?? "");

export const SERVICES = [
  { emoji: "❄️", name: "AC Technician" },
  { emoji: "🔌", name: "Electrician" },
  { emoji: "🔧", name: "Plumber" },
  { emoji: "🧹", name: "Cleaner" },
  { emoji: "🪵", name: "Carpenter" },
  { emoji: "🎨", name: "Painter" },
  { emoji: "🚿", name: "Tiler" },
  { emoji: "🐛", name: "Fumigation" },
  { emoji: "🔒", name: "Locksmith" },
  { emoji: "📺", name: "Electronics" },
  { emoji: "🌿", name: "Gardener" },
  { emoji: "🚗", name: "Auto Mechanic" },
  { emoji: "⚙️",  name: "Welder" },
  { emoji: "⚡",  name: "Generator" },
  { emoji: "🫧",  name: "Washing Machine Repair" },
  { emoji: "🧊",  name: "Refrigerator Repair" },
  { emoji: "📡",  name: "TV Mounting" },
  { emoji: "📦",  name: "Microwave" },
  { emoji: "💧",  name: "Borehole / Water" },
  { emoji: "📷",  name: "CCTV / Security" },
  { emoji: "🏠",  name: "Roof Repair" },
  { emoji: "🔋",  name: "Inverter / Solar" },
  { emoji: "🏗️", name: "POP Ceiling" },
  { emoji: "🧱",  name: "Masonry" },
  { emoji: "🪟",  name: "Aluminium & Glass" },
  { emoji: "🛋️", name: "Interior Decor" },
  { emoji: "📦",  name: "Moving & Relocation" },
  { emoji: "📶",  name: "Networking / Wi-Fi" },
  { emoji: "🪑",  name: "Upholstery" },
  { emoji: "🧵",  name: "Tailoring" },
  { emoji: "💄",  name: "Makeup Artist" },
  { emoji: "💇",  name: "Hair / Barber" },
  { emoji: "🎉",  name: "Event Decorator" },
  { emoji: "📸",  name: "Photography" },
  { emoji: "🎥",  name: "Videography" },
  { emoji: "🍽️", name: "Catering" },
  { emoji: "📚",  name: "Tutoring" },
  { emoji: "💻",  name: "Computer & Phone" },
  { emoji: "🏢",  name: "Office Cleaning" },
  { emoji: "🔌",  name: "Appliance Install" },
  { emoji: "🛠️", name: "Other" },
];

const CANCEL_REASONS = [
  "Found someone already",
  "Changed my mind",
  "Price was too high",
  "Taking too long",
  "Posted by mistake",
  "Other reason",
];

// ─── Scheduling options ───────────────────────────────────────────────────────
const FREQUENCIES: { value: string; label: string }[] = [
  { value: "one_time",   label: "One Time" },
  { value: "weekly",     label: "Weekly" },
  { value: "biweekly",   label: "Every 2 Weeks" },
  { value: "monthly",    label: "Every Month" },
  { value: "quarterly",  label: "Every 3 Months" },
  { value: "semiannual", label: "Every 6 Months" },
  { value: "yearly",     label: "Yearly" },
  { value: "custom",     label: "Custom Schedule" },
];

const FREQ_LABEL: Record<string, string> = Object.fromEntries(
  FREQUENCIES.map(f => [f.value, f.label])
);

const TIME_SLOTS = ["Morning", "Afternoon", "Evening"];

const REMINDER_OPTIONS: { value: string; label: string }[] = [
  { value: "same_day", label: "Same Day" },
  { value: "1_day",    label: "1 Day Before" },
  { value: "3_days",   label: "3 Days Before" },
  { value: "1_week",   label: "1 Week Before" },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmtTime = (secs: number) => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
};

// ─── Star Rating ──────────────────────────────────────────────────────────────
function StarRating({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 8, justifyContent: "center", marginVertical: 16 }}>
      {[1, 2, 3, 4, 5].map(i => (
        <TouchableOpacity key={i} onPress={() => onChange(i)} activeOpacity={0.7}>
          <Ionicons name={i <= value ? "star" : "star-outline"} size={40} color={i <= value ? "#f59e0b" : "#333"} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

// ─── Rating Modal ─────────────────────────────────────────────────────────────
function RatingModal({
  visible, artisanName, jobId, artisanId, onClose,
}: { visible: boolean; artisanName: string; jobId: number; artisanId: number; onClose: () => void }) {
  const [stars,     setStars]     = useState(0);
  const [comment,   setComment]   = useState("");
  const [sending,   setSending]   = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async () => {
    if (stars === 0) { Alert.alert("Rating Required", "Please tap a star to rate."); return; }
    setSending(true);
    try {
      const res  = await fetch(`${API}/jobs/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_id: jobId, client_id: 0, artisan_id: artisanId, rating: stars, comment: comment.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.success) setSubmitted(true);
      else Alert.alert("Error", data.message || "Could not submit review.");
    } catch { Alert.alert("Error", "No internet connection."); }
    setSending(false);
  };

  const labels = ["", "Poor", "Fair", "Good", "Very Good", "Excellent!"];

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={rm.overlay}>
        <View style={rm.sheet}>
          <View style={rm.handle} />
          {submitted ? (
            <View style={rm.successBox}>
              <View style={rm.successIcon}><Ionicons name="star" size={48} color="#f59e0b" /></View>
              <Text style={rm.successTitle}>Thank You! 🎉</Text>
              <Text style={rm.successSub}>Your review helps other customers find great artisans on Zuno.</Text>
              <TouchableOpacity style={rm.doneBtn} onPress={onClose} activeOpacity={0.85}>
                <Text style={rm.doneBtnTxt}>Done</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <Text style={rm.title}>Rate Your Experience</Text>
              <Text style={rm.sub}>How was your job with{"\n"}<Text style={rm.artisanHighlight}>{artisanName}</Text>?</Text>
              <StarRating value={stars} onChange={setStars} />
              {stars > 0 && <Text style={rm.ratingLabel}>{labels[stars]}</Text>}
              <TextInput
                style={rm.commentInput}
                placeholder="Leave a comment (optional)..."
                placeholderTextColor="#444"
                value={comment}
                onChangeText={setComment}
                multiline numberOfLines={3} maxLength={300}
              />
              <TouchableOpacity
                style={[rm.submitBtn, (stars === 0 || sending) && rm.submitBtnOff]}
                onPress={handleSubmit} disabled={stars === 0 || sending} activeOpacity={0.85}>
                {sending ? <ActivityIndicator color="#fff" /> : <Text style={rm.submitBtnTxt}>Submit Review →</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={rm.skipBtn} onPress={onClose}>
                <Text style={rm.skipBtnTxt}>Skip for now</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

// ─── Payment Safety Modal ─────────────────────────────────────────────────────
function PaymentSafetyModal({
  visible, onClose, onTerms,
}: { visible: boolean; onClose: () => void; onTerms: () => void }) {
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={ps.overlay}>
        <View style={ps.sheet}>
          <View style={ps.handle} />
          <TouchableOpacity style={ps.closeBtn} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="close" size={20} color="#888" />
          </TouchableOpacity>

          <View style={ps.headerRow}>
            <View style={ps.shieldIcon}>
              <Ionicons name="shield-checkmark" size={22} color="#f97316" />
            </View>
            <Text style={ps.headerTitle}>Payment Safety</Text>
          </View>
          <Text style={ps.headerSub}>Please read carefully before posting your job request.</Text>

          <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 360 }}>
            <View style={ps.ruleCard}>
              <Text style={ps.ruleIcon}>⚠️</Text>
              <View style={{ flex: 1 }}>
                <Text style={ps.ruleTitle}>50% Payment Rule</Text>
                <Text style={ps.ruleTxt}>
                  Only pay <Text style={ps.ruleBold}>50% upfront</Text> before the artisan starts work. Hold the remaining 50% until the job is fully completed to your satisfaction.
                </Text>
              </View>
            </View>

            <View style={ps.growCard}>
              <Text style={ps.ruleIcon}>🧡</Text>
              <View style={{ flex: 1 }}>
                <Text style={ps.growTitle}>Help Zuno Grow</Text>
                <Text style={ps.ruleTxt}>
                  Zuno takes time, money, technology and skilled developers to build and maintain.{"\n\n"}
                  When you find an artisan through Zuno, please do not move the entire job outside the app or zuno.ng. Keeping your job and important agreements on Zuno helps us continue improving the platform and supporting customers and artisans across Nigeria.
                </Text>
                <Text style={ps.growClosingLine}>
                  You found each other on Zuno. Help us keep building Zuno. 🇳🇬
                </Text>
              </View>
            </View>

            <View style={ps.ruleCard}>
              <Text style={ps.ruleIcon}>✅</Text>
              <View style={{ flex: 1 }}>
                <Text style={[ps.ruleTitle, { color: "#22c55e" }]}>Confirm Before Paying Balance</Text>
                <Text style={ps.ruleTxt}>
                  Always inspect the completed work carefully before making any final payment. Do not pay the remaining balance until you are fully satisfied.
                </Text>
              </View>
            </View>

            <View style={ps.ruleCard}>
              <Text style={ps.ruleIcon}>🔒</Text>
              <View style={{ flex: 1 }}>
                <Text style={[ps.ruleTitle, { color: "#f59e0b" }]}>Zuno Secure Payments — Coming Soon</Text>
                <Text style={ps.ruleTxt}>
                  We are building a protected escrow payment system where Zuno holds your funds safely and only releases them once your job is confirmed complete.
                </Text>
              </View>
            </View>

            <Text style={ps.disclaimerTxt}>
              Zuno is a matching platform only. We connect customers with independent artisans — we do not employ artisans directly and are not liable for any payment disputes between customers and artisans.
            </Text>

            <TouchableOpacity onPress={onTerms} style={{ alignItems: "center", paddingVertical: 12 }}>
              <Text style={ps.termsLink}>Read our full Terms & Conditions →</Text>
            </TouchableOpacity>
          </ScrollView>

          <TouchableOpacity style={ps.gotItBtn} onPress={onClose} activeOpacity={0.85}>
            <Text style={ps.gotItTxt}>Got it, I'll be careful →</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Terms WebView Modal ──────────────────────────────────────────────────────
function TermsModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [loading, setLoading] = useState(true);
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.85)" }}>
        <View style={tw.sheet}>
          <View style={tw.topRow}>
            <View style={tw.handle} />
            <TouchableOpacity style={tw.closeBtn} onPress={onClose} activeOpacity={0.7}>
              <Ionicons name="close" size={20} color="#fff" />
            </TouchableOpacity>
          </View>
          <Text style={tw.title}>Terms & Conditions</Text>
          {loading && (
            <View style={tw.loadingBox}>
              <ActivityIndicator size="large" color="#f97316" />
              <Text style={tw.loadingTxt}>Loading terms...</Text>
            </View>
          )}
          <WebView
            source={{ uri: TERMS_URL }}
            style={{ flex: 1, backgroundColor: "#111" }}
            onLoadEnd={() => setLoading(false)}
          />
        </View>
      </View>
    </Modal>
  );
}

// ─── View Full Profile Modal ──────────────────────────────────────────────────
function ViewProfileModal({
  visible, artisan, onClose,
}: { visible: boolean; artisan: any; onClose: () => void }) {
  if (!artisan) return null;
  const photoUri = artisan.profile_photo
    ? (artisan.profile_photo.startsWith("http") ? artisan.profile_photo : `https://zuno.ng${artisan.profile_photo}`)
    : null;

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={vp.overlay}>
        <View style={vp.sheet}>
          <View style={vp.handle} />
          <TouchableOpacity style={vp.closeBtn} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="close" size={20} color="#888" />
          </TouchableOpacity>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={vp.photoWrap}>
              {photoUri
                ? <Image source={{ uri: photoUri }} style={vp.photo} resizeMode="cover" />
                : (
                  <View style={[vp.photo, vp.photoFallback]}>
                    <Ionicons name="person" size={52} color="#fff" />
                  </View>
                )
              }
              <View style={vp.onWayBadge}>
                <View style={vp.onWayDot} />
                <Text style={vp.onWayTxt}>On the way</Text>
              </View>
            </View>

            <Text style={vp.name}>{artisan.full_name || "Artisan"}</Text>
            <Text style={vp.category}>{artisan.category || "Service Professional"}</Text>
            <Text style={vp.lga}>📍 {artisan.lga || "Lagos"}</Text>

            <View style={vp.statsRow}>
              <View style={vp.statBox}>
                <Text style={[vp.statNum, { color: "#f59e0b" }]}>
                  {artisan.rating > 0 ? Number(artisan.rating).toFixed(1) : "—"}★
                </Text>
                <Text style={vp.statLbl}>Rating</Text>
              </View>
              <View style={vp.statDivider} />
              <View style={vp.statBox}>
                <Text style={[vp.statNum, { color: "#f97316" }]}>{artisan.jobs_completed ?? 0}</Text>
                <Text style={vp.statLbl}>Jobs Done</Text>
              </View>
              <View style={vp.statDivider} />
              <View style={vp.statBox}>
                <Text style={[vp.statNum, { color: "#a78bfa" }]}>{artisan.review_count ?? 0}</Text>
                <Text style={vp.statLbl}>Reviews</Text>
              </View>
            </View>

            <View style={vp.verifiedRow}>
              <Ionicons name="checkmark-circle" size={16} color="#22c55e" />
              <Text style={vp.verifiedTxt}>Verified Zuno Artisan</Text>
            </View>

            <View style={vp.payReminder}>
              <Ionicons name="warning-outline" size={15} color="#f59e0b" />
              <Text style={vp.payReminderTxt}>
                {"  "}Pay <Text style={{ fontWeight: "800", color: "#fff" }}>50% upfront only.</Text> Confirm job is fully complete before paying the balance.
              </Text>
            </View>

            <TouchableOpacity style={vp.closeSheetBtn} onPress={onClose} activeOpacity={0.85}>
              <Text style={vp.closeSheetBtnTxt}>Close</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Cancel & Find Another Modal ──────────────────────────────────────────────
function CancelFindAnotherModal({
  visible, onCancel, onKeepWaiting,
}: { visible: boolean; onCancel: (reason: string) => void; onKeepWaiting: () => void }) {
  const [selectedReason, setSelectedReason] = useState("");

  const handleCancel = () => {
    if (!selectedReason) { Alert.alert("Select a reason", "Please select a reason to continue."); return; }
    onCancel(selectedReason);
    setSelectedReason("");
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onKeepWaiting}>
      <View style={cfa.overlay}>
        <View style={cfa.sheet}>
          <View style={cfa.handle} />
          <Text style={cfa.title}>Cancel & Find Another?</Text>
          <Text style={cfa.sub}>This artisan will be removed. We'll search for a new one. Why are you cancelling?</Text>

          {CANCEL_REASONS.map((reason, i) => (
            <TouchableOpacity
              key={i}
              style={[cfa.reasonBtn, selectedReason === reason && cfa.reasonBtnActive]}
              onPress={() => setSelectedReason(reason)}
              activeOpacity={0.8}>
              <View style={[cfa.reasonRadio, selectedReason === reason && cfa.reasonRadioActive]}>
                {selectedReason === reason && <View style={cfa.reasonRadioDot} />}
              </View>
              <Text style={[cfa.reasonTxt, selectedReason === reason && { color: "#fff" }]}>{reason}</Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            style={[cfa.confirmBtn, !selectedReason && cfa.confirmBtnOff]}
            onPress={handleCancel}
            disabled={!selectedReason}
            activeOpacity={0.85}>
            <Text style={cfa.confirmBtnTxt}>Yes, Find Another Artisan →</Text>
          </TouchableOpacity>
          <TouchableOpacity style={cfa.keepBtn} onPress={onKeepWaiting}>
            <Text style={cfa.keepBtnTxt}>No, Keep Current Artisan</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Location picker (State / LGA / Neighborhood) ─────────────────────────────
type NgItem = { id: number; name: string };

function NgPickerModal({
  visible, title, placeholder, items, selectedId, busy, serverSearch,
  query, onQuery, topOption, emptyText, onClose, onSelect,
}: {
  visible: boolean; title: string; placeholder: string; items: NgItem[];
  selectedId?: number | null; busy: boolean; serverSearch: boolean;
  query: string; onQuery: (q: string) => void;
  topOption?: { label: string; onPress: () => void };
  emptyText: string; onClose: () => void; onSelect: (item: NgItem) => void;
}) {
  const q = query.trim().toLowerCase();
  const shown = serverSearch || !q ? items : items.filter(x => x.name.toLowerCase().includes(q));
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={lp.modalRoot}>
        <View style={lp.modalHeader}>
          <Text style={lp.modalTitle}>{title}</Text>
          <TouchableOpacity style={lp.modalClose} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="close" size={22} color="#0a0a0a" />
          </TouchableOpacity>
        </View>
        <View style={lp.searchWrap}>
          <Ionicons name="search" size={20} color="#0a0a0a" />
          <TextInput
            style={lp.searchInput}
            placeholder={placeholder}
            placeholderTextColor="#6b6b6b"
            value={query}
            onChangeText={onQuery}
            autoCorrect={false}
            autoCapitalize="none"
            autoFocus
          />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
          {!!topOption && (
            <TouchableOpacity style={lp.itemAll} activeOpacity={0.7} onPress={topOption.onPress}>
              <Text style={lp.itemAllTxt}>{topOption.label}</Text>
            </TouchableOpacity>
          )}
          {busy ? (
            <ActivityIndicator color="#f97316" style={{ marginTop: 30 }} />
          ) : shown.length === 0 ? (
            <Text style={lp.emptyTxt}>{emptyText}</Text>
          ) : (
            shown.map(it => (
              <TouchableOpacity
                key={it.id}
                style={[lp.item, it.id === selectedId && lp.itemSel]}
                activeOpacity={0.7}
                onPress={() => onSelect(it)}
              >
                <Text style={[lp.itemTxt, it.id === selectedId && lp.itemTxtSel]}>{it.name}</Text>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function PostJobScreen({ onClose, initialCategory }: { onClose?: () => void; initialCategory?: string; initialCategorySlug?: string } = {}) {
  const router = useRouter();
  const params = useLocalSearchParams<{
    category?: string | string[];
    location?: string | string[];
    lga?: string | string[];
    title?: string | string[];
    description?: string | string[];
    budget?: string | string[];
    name?: string | string[];
    phone?: string | string[];
    autoPost?: string | string[];
  }>();

  const goHome = () => (onClose ? onClose() : router.replace("/"));

  // Form state
  const [step,    setStep]    = useState(1);
  const [job,     setJob]     = useState({
    service: "", location: "", lga: "",
    title: "", description: "", budget: "", name: "", phone: "",
    frequency: "", scheduleDate: "", preferredTime: "", reminderTime: "",
  });
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState("");

  // ── Location: State > LGA > Neighborhood ──
  const [ngStates, setNgStates] = useState<NgItem[]>([]);
  const [ngLgas, setNgLgas] = useState<NgItem[]>([]);
  const [ngComms, setNgComms] = useState<NgItem[]>([]);
  const [ngBusy, setNgBusy] = useState(false);
  const [lgaLoading, setLgaLoading] = useState(false);
  const [stateObj, setStateObj] = useState<NgItem | null>(null);
  const [lgaObj, setLgaObj] = useState<NgItem | null>(null);
  const [commObj, setCommObj] = useState<NgItem | null>(null);
  const [areaLabel, setAreaLabel] = useState("");
  const [locStatus, setLocStatus] = useState<"idle" | "detecting" | "ok" | "fallback">("idle");
  const [locMsg, setLocMsg] = useState("");
  const [locDenied, setLocDenied] = useState(false);
  const [picker, setPicker] = useState<null | "state" | "lga" | "comm">(null);
  const [pickerQ, setPickerQ] = useState("");
  const detectSeq = useRef(0);
  const commSeq = useRef(0);
  const lgaSeq = useRef(0);
  const locAskedRef = useRef(false);

  const [kbH, setKbH] = useState(0);
  useEffect(() => {
    const showEv = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEv = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const a = Keyboard.addListener(showEv, e => setKbH(e.endCoordinates.height));
    const b = Keyboard.addListener(hideEv, () => setKbH(0));
    return () => { a.remove(); b.remove(); };
  }, []);

  const dateOptions = useMemo(() => {
    const arr: Date[] = [];
    const start = new Date();
    start.setDate(start.getDate() + 1);
    for (let i = 0; i < 30; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      arr.push(d);
    }
    return arr;
  }, []);

  const { categories: zunoCategories, flatServices } = useZunoCatalog();

  const svcScrollRef       = useRef<ScrollView>(null);
  const svcCardYRef        = useRef<Record<string, number>>({});
  const highlightPulseAnim = useRef(new Animated.Value(1)).current;
  const [autoSelected, setAutoSelected] = useState<string | null>(null);

  useEffect(() => {
    const raw = initialCategory || (Array.isArray(params.category) ? params.category[0] : params.category);
    if (!raw || typeof raw !== "string") return;
    const match = flatServices.find(svc => normalizeCategory(svc.name) === normalizeCategory(raw));
    if (!match) return;

    setActiveCategorySlug(match.categorySlug);
    setCategoryView("services");
    setJob(prev => ({ ...prev, service: match.name }));
    setError("");
    setAutoSelected(match.name);

    setTimeout(() => {
      const y = svcCardYRef.current[match.name];
      if (y != null) {
        svcScrollRef.current?.scrollTo({ y: Math.max(y - 140, 0), animated: true });
      }
      Animated.sequence([
        Animated.timing(highlightPulseAnim, { toValue: 1.08, duration: 220, useNativeDriver: true }),
        Animated.timing(highlightPulseAnim, { toValue: 1,    duration: 220, useNativeDriver: true }),
        Animated.timing(highlightPulseAnim, { toValue: 1.05, duration: 180, useNativeDriver: true }),
        Animated.timing(highlightPulseAnim, { toValue: 1,    duration: 180, useNativeDriver: true }),
      ]).start();
    }, 350);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.category, initialCategory, flatServices]);

  useEffect(() => {
    const locParam    = firstParam(params.location);
    const lgaParam    = firstParam(params.lga);
    const titleParam  = firstParam(params.title);
    const descParam   = firstParam(params.description);
    const budgetParam = firstParam(params.budget);
    const nameParam   = firstParam(params.name);
    const phoneParam  = firstParam(params.phone);
    if (!locParam && !lgaParam && !nameParam && !phoneParam) return;
    setJob(prev => ({
      ...prev,
      location:    locParam    || prev.location,
      lga:         lgaParam    || prev.lga,
      title:       titleParam  || prev.title,
      description: descParam   || prev.description,
      budget:      budgetParam || prev.budget,
      name:        nameParam   || prev.name,
      phone:       phoneParam  || prev.phone,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

    useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(SESSION_KEY);
        if (!stored) return;
        const parsed = JSON.parse(stored);
        console.log("[session keys]", Object.keys(parsed), "phone:", parsed.phone);
        if (parsed.phone) {
          setJob(prev => ({
            ...prev,
            phone: parsed.phone,
            name: prev.name || parsed.display_name || "",
          }));
        }
      } catch {}
    })();
  }, []);

  const autoPostFiredRef = useRef(false);
  useEffect(() => {
    const autoPostParam = firstParam(params.autoPost);
    if (autoPostParam !== "1") return;
    if (autoPostFiredRef.current) return;
    if (!job.service || !job.location || !job.lga || !job.name || !job.phone) return;
    autoPostFiredRef.current = true;
    setStep(4);
    postJob();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.service, job.location, job.lga, job.name, job.phone]);

  // Job lifecycle
  const [posted,                setPosted]                = useState(false);
  const [notified,              setNotified]              = useState(0);
  const [countdown,             setCountdown]             = useState(600);
  const [acceptedArtisan,       setAcceptedArtisan]       = useState<any>(null);
  const [jobExpired,            setJobExpired]            = useState(false);
  const [jobCancelledByArtisan, setJobCancelledByArtisan] = useState(false);
  const [cancelledReason,       setCancelledReason]       = useState("");
  const [scheduledSuccess,      setScheduledSuccess]      = useState(false);
  const [onlineArtisans,        setOnlineArtisans]        = useState(0);
  const [nearbyArtisans,        setNearbyArtisans]        = useState<any[]>([]);
  const nearbyPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const [disc, setDisc] = useState<{ phase: "off" | "scanning" | "empty" | "expanding" | "support" | "results" | "error"; artisans: any[]; areas: string[]; expanded: boolean; error: string }>({ phase: "off", artisans: [], areas: [], expanded: false, error: "" });
  const [discExpandedId, setDiscExpandedId] = useState<number | null>(null);
  const [discChatBusy, setDiscChatBusy] = useState<number | null>(null);
  const [discOffline, setDiscOffline] = useState<any[]>([]);
  const [discUpdated, setDiscUpdated] = useState("");
  const [discNote, setDiscNote] = useState("");
  const [cr, setCr] = useState<{ phase: "idle" | "waiting" | "rejected" | "cancelled" | "expired" | "offline"; requestId: string; artisan: any }>({ phase: "idle", requestId: "", artisan: null });
  const [crLeft, setCrLeft] = useState(0);
  const crEndRef = useRef(0);
  const discStartedRef = useRef<string | null>(null);
  const requestIdRef = useRef<string>(`m_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

  const fetchNearbyArtisans = async (jid: string) => {
    try {
      const r = await fetch(`${API}/jobs/${jid}/nearby-artisans`);
      const d = await r.json();
      if (d.success && Array.isArray(d.artisans)) setNearbyArtisans(d.artisans);
    } catch {}
  };

  // Rating
  const [showRating,    setShowRating]    = useState(false);
  const [ratingJobId,   setRatingJobId]   = useState(0);
  const [ratingArtisan, setRatingArtisan] = useState<any>(null);

  // Modals
  const [showPaymentSafety,     setShowPaymentSafety]     = useState(false);
  const [showTerms,             setShowTerms]             = useState(false);
  const [showProfile,           setShowProfile]           = useState(false);
  const [showCancelFindAnother, setShowCancelFindAnother] = useState(false);
  const [showCancelConfirm,     setShowCancelConfirm]     = useState(false);
  const [clientId,              setClientId]              = useState<number>(0);

  // ── REAL CHAT STATE (replaces old ChatModal) ─────────────────────────────
  const [showChat,         setShowChat]         = useState(false);
  const [chatSessionToken, setChatSessionToken] = useState<string | null>(null);
  const [chatConvPublicId, setChatConvPublicId] = useState<string | null>(null);
  const [chatLoading,      setChatLoading]      = useState(false);

  const paymentSafetyShownRef = useRef(false);

  // Refs
  const socketRef    = useRef<any>(null);
  const counterRef   = useRef<ReturnType<typeof setInterval> | null>(null);
  const expiryRef    = useRef<ReturnType<typeof setTimeout>  | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const jobIdRef     = useRef<string | null>(null);

  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [categoryView,       setCategoryView]       = useState<"categories" | "services">("categories");
  const [activeCategorySlug, setActiveCategorySlug] = useState<string | null>(null);
  const [searchQuery,        setSearchQuery]        = useState("");

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return flatServices.filter(svc => svc.name.toLowerCase().includes(q)).slice(0, 6);
  }, [searchQuery, flatServices]);

  const activeCategory = zunoCategories.find(c => c.slug === activeCategorySlug) || null;

  const openCategory = (slug: string) => {
    setActiveCategorySlug(slug);
    setCategoryView("services");
    setSearchQuery("");
  };
  const backToCategories = () => {
    setCategoryView("categories");
    setActiveCategorySlug(null);
    setSearchQuery("");
  };
  const pickService = (name: string) => {
    setSearchQuery("");
    setJob(prev => ({ ...prev, service: name }));
    setError("");
    setAutoSelected(null);
  };
  const submitSearch = () => {
    if (filteredServices.length > 0) pickService(filteredServices[0].name);
  };

  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setGpsCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      } catch (e) {
        console.warn("[Location] capture failed:", e);
      }
    })();
  }, []);

  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
      if (counterRef.current)   clearInterval(counterRef.current);
      if (expiryRef.current)    clearTimeout(expiryRef.current);
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, []);

  // ── Location: load the 37 states ──
  const loadStates = async () => {
    try {
      const r = await fetch(`${API}/ng-locations/states`);
      const d = await r.json();
      if (d?.success && Array.isArray(d.states)) {
        setNgStates(d.states.map((x: any) => ({ id: x.id, name: x.name })));
      }
    } catch {}
  };
  useEffect(() => { loadStates(); }, []);

  // ── Location: load the LGAs of one state ──
  const loadLgas = async (stateId: number) => {
    const seq = ++lgaSeq.current;
    setLgaLoading(true);
    try {
      const r = await fetch(`${API}/ng-locations/states/${stateId}/lgas`);
      const d = await r.json();
      if (seq !== lgaSeq.current) return;
      setNgLgas(d?.success && Array.isArray(d.lgas) ? d.lgas.map((x: any) => ({ id: x.id, name: x.name })) : []);
    } catch {
      if (seq === lgaSeq.current) setNgLgas([]);
    }
    if (seq === lgaSeq.current) setLgaLoading(false);
  };

  // ── Location: neighborhood search (runs while the neighborhood window is open) ──
  useEffect(() => {
    if (picker !== "comm" || !lgaObj) return;
    const seq = ++commSeq.current;
    setNgBusy(true);
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`${API}/ng-locations/community-search?lga_id=${lgaObj.id}&q=${encodeURIComponent(pickerQ.trim())}&limit=30`);
        const d = await r.json();
        if (seq !== commSeq.current) return;
        setNgComms(Array.isArray(d?.communities) ? d.communities.map((x: any) => ({ id: x.id, name: x.name })) : []);
      } catch {
        if (seq === commSeq.current) setNgComms([]);
      }
      if (seq === commSeq.current) setNgBusy(false);
    }, pickerQ.trim() ? 250 : 0);
    return () => clearTimeout(timer);
  }, [picker, pickerQ, lgaObj?.id]);

  // ── Location: get the phone's coordinates (asks permission at most once here) ──
  const getCoords = async (): Promise<{ ok: true; lat: number; lng: number } | { ok: false; denied: boolean }> => {
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted && perm.canAskAgain && !locAskedRef.current) {
        locAskedRef.current = true;
        perm = await Location.requestForegroundPermissionsAsync();
      }
      if (!perm.granted) return { ok: false, denied: true };
      if (gpsCoords) return { ok: true, lat: gpsCoords.lat, lng: gpsCoords.lng };
      let pos: Location.LocationObject | null = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>(res => setTimeout(() => res(null), 10000)),
      ]);
      if (!pos) pos = await Location.getLastKnownPositionAsync({ maxAge: 600000 });
      if (!pos) return { ok: false, denied: false };
      setGpsCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      return { ok: true, lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch {
      return { ok: false, denied: false };
    }
  };

  // ── Location: detect the exact area for the chosen state ──
  const detectLocationFor = async (st: NgItem) => {
    const seq = ++detectSeq.current;
    setLocStatus("detecting");
    setLocMsg("");
    setLocDenied(false);
    const fallback = (msg: string, denied = false) => {
      if (seq !== detectSeq.current) return;
      setLocDenied(denied);
      setLocMsg(msg);
      setLocStatus("fallback");
    };
    try {
      const c = await getCoords();
      if (seq !== detectSeq.current) return;
      if (!c.ok) {
        fallback(
          c.denied
            ? "Location is turned off, so Zuno can't detect your area. Choose it below, or turn location on."
            : "We couldn't detect your area. Please choose it below.",
          c.denied
        );
        return;
      }
      const d: any = await Promise.race([
        fetch(`${API}/ng-locations/resolve?lat=${c.lat}&lng=${c.lng}&state_id=${st.id}`).then(r => r.json()),
        new Promise<null>(res => setTimeout(() => res(null), 12000)),
      ]);
      if (seq !== detectSeq.current) return;
      if (d && d.success && d.matched && d.lga) {
        setLgaObj({ id: d.lga.id, name: d.lga.name });
        setCommObj(d.community ? { id: d.community.id, name: d.community.name } : null);
        setAreaLabel(d.area_label || "");
        setJob(prev => ({ ...prev, lga: d.lga.name }));
        setLocStatus("ok");
      } else if (d && d.reason === "state_mismatch") {
        fallback(`Your phone shows a different state from ${st.name}. Please choose the local government below.`);
      } else {
        fallback("We couldn't detect your area. Please choose it below.");
      }
    } catch {
      fallback("We couldn't detect your area. Please choose it below.");
    }
  };

  const openPicker = (which: "state" | "lga" | "comm") => {
    if (which === "lga" && !stateObj) return;
    if (which === "comm" && !lgaObj) return;
    setPickerQ("");
    setError("");
    if (which === "state" && ngStates.length === 0) loadStates();
    if (which === "lga" && ngLgas.length === 0 && stateObj) loadLgas(stateObj.id);
    if (which === "comm") setNgComms([]);
    Keyboard.dismiss();
    setPicker(which);
  };

  const pickState = (st: NgItem) => {
    setPicker(null);
    setPickerQ("");
    setStateObj(st);
    setLgaObj(null);
    setCommObj(null);
    setAreaLabel("");
    setNgLgas([]);
    setJob(prev => ({ ...prev, lga: "" }));
    setError("");
    loadLgas(st.id);
    detectLocationFor(st);
  };

  const pickLga = (l: NgItem) => {
    setPicker(null);
    setPickerQ("");
    setLgaObj(l);
    setCommObj(null);
    setAreaLabel("");
    setJob(prev => ({ ...prev, lga: l.name }));
    setError("");
  };

  const pickComm = (c: NgItem | null) => {
    setPicker(null);
    setPickerQ("");
    setCommObj(c);
    setAreaLabel("");
  };

  const changeLocation = () => {
    detectSeq.current++;
    setLocMsg("");
    setLocDenied(false);
    setLocStatus("fallback");
  };

  // The full address sent to the server: what the customer typed + area + LGA + state.
  const buildLocation = () => {
    const typed = (job.location || "").trim();
    if (!lgaObj) return typed;
    const parts = [typed, commObj?.name || areaLabel || "", lgaObj.name, stateObj?.name || ""];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of parts) {
      const t = p.trim();
      const k = t.toLowerCase();
      if (t && !seen.has(k)) { seen.add(k); out.push(t); }
    }
    return out.join(", ");
  };

  const clearAllTimers = () => {
    if (counterRef.current)    { clearInterval(counterRef.current);    counterRef.current    = null; }
    if (expiryRef.current)     { clearTimeout(expiryRef.current);      expiryRef.current     = null; }
    if (countdownRef.current)  { clearInterval(countdownRef.current);  countdownRef.current  = null; }
    if (nearbyPollRef.current) { clearInterval(nearbyPollRef.current); nearbyPollRef.current = null; }
  };

  // ── Open chat (same route the dashboard uses) ─────────────────────────────
  const openChat = async () => {
    if (!jobIdRef.current) return;
    setChatLoading(true);
    try {
     const stored = await AsyncStorage.getItem(SESSION_KEY);
      let token = stored ? JSON.parse(stored).token : null;

      if (!token && job.phone) {
        const ar = await fetch(`${API}/guest/access`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: job.phone }),
        });
        const ad = await ar.json();
        token = ad.session_token || null;
      }

           console.log("[openChat] token?", !!token, "jobId:", jobIdRef.current);
      try {
        const ar2 = await fetch(`${API}/guest/access`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: job.phone }),
        });
        const ad2 = await ar2.json();
        const r2 = await fetch(`${API}/guest/conversations`, {
          headers: { Authorization: `Bearer ${ad2.session_token}` },
        });
        const d2 = await r2.json();
        console.log("[openChat] PHONE-TOKEN convs:", JSON.stringify((d2.conversations || []).map((c: any) => ({ id: c.public_id, job: c.job_id, name: c.artisan_name }))), "phone:", job.phone);
      } catch (e) {
        console.log("[openChat] phone-token check failed", e);
      }
      if (!token) {
        console.log("[openChat] no token");
        Alert.alert("Please log in again");
        setChatLoading(false);
        return;
      }
      let match: any = null;
      for (let i = 0; i < 4 && !match; i++) {
        const r = await fetch(`${API}/guest/conversations`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const d = await r.json();
        const list = d.conversations || [];
        console.log("[openChat] convs:", JSON.stringify(list.map((c: any) => ({ id: c.public_id, job: c.job_id, name: c.artisan_name }))));

        match =
          list.find((c: any) => String(c.job_id) === String(jobIdRef.current)) ||
          list.find((c: any) => c.artisan_name && c.artisan_name === acceptedArtisan?.full_name);

        if (!match) await new Promise(res => setTimeout(res, 1200));
      }

      if (match) {
        console.log("[openChat] opening", match.public_id);
        pushToChat(router, match);
      } else {
        console.log("[openChat] no match found");
        Alert.alert("Chat not ready", "Please try again in a moment.");
      }
    } catch (e) {
      console.log("[openChat] error:", e);
      Alert.alert("Could not open chat", "Check your connection and try again.");
    }
    setChatLoading(false);
  };
  const validateStep1 = () => {
    if (!job.service)  { setError("Please select a service.");    return false; }
    if (locStatus === "detecting") { setError("Detecting your location... one moment."); return false; }
    if (!stateObj)     { setError("Please select your state.");   return false; }
    if (!lgaObj || !job.lga) { setError("Please select your local government."); return false; }
    setError(""); return true;
  };

  const validateStep2 = () => {
    if (!job.title) { setError("Please enter a job title.");       return false; }
    if (!job.name)  { setError("Please enter your name.");         return false; }
    if (!job.phone) { setError("Please enter your phone number."); return false; }
    setError(""); return true;
  };

  const validateStep3 = () => {
    if (job.frequency && job.frequency !== "one_time") {
      if (!job.scheduleDate)  { setError("Please choose a start date.");     return false; }
      if (!job.preferredTime) { setError("Please choose a preferred time."); return false; }
    }
    setError(""); return true;
  };

  const goToSchedule = () => {
    if (!validateStep2()) return;
    setStep(3);
  };

  const goToReview = () => {
    if (!validateStep3()) return;
    setStep(4);
    if (!paymentSafetyShownRef.current) {
      paymentSafetyShownRef.current = true;
      setTimeout(() => setShowPaymentSafety(true), 400);
    }
  };

  const postJob = async (serviceOverride?: string) => {
    const svc = serviceOverride || job.service;
    const failSearch = (msg: string) => {
      setLoading(false);
      if (serviceOverride) setDisc({ phase: "error", artisans: [], areas: [], expanded: false, error: msg });
      else setError(msg);
    };
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/jobs/post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service: svc, category: svc,
          location: buildLocation(), lga: job.lga,
          ng_state_id: stateObj?.id ?? null,
          ng_lga_id: lgaObj?.id ?? null,
          ng_community_id: commObj?.id ?? null,
          community: commObj?.name || "",
          title: serviceOverride ? svc : (job.title || job.service),
          description: serviceOverride ? "" : job.description,
          budget: serviceOverride ? "0" : (job.budget || "0"),
          name: job.name, phone: job.phone,
          client_name: job.name, client_phone: job.phone,
          lat: gpsCoords?.lat ?? null,
          lng: gpsCoords?.lng ?? null,
          request_id: requestIdRef.current,
          discovery: true,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        failSearch(data.message || `Server error (${res.status}). Please try again.`);
        return;
      }

      const jobId = data.job_id || data.jobId || data.job?.id || data.id;
      const cid   = data.client_id || data.clientId || 0;
      setClientId(cid);
      jobIdRef.current = String(jobId);
      startDiscovery(String(jobId));
      return;
    } catch {
      failSearch("Could not connect. Please check your internet and try again.");
    }
  };
  const scheduleJob = async () => {
    setLoading(true);
    setError("");
    try {
      const stored = await AsyncStorage.getItem(SESSION_KEY);
      if (!stored) {
        setError("Please log in from the dashboard first to schedule a recurring job.");
        setLoading(false);
        return;
      }
      const { token } = JSON.parse(stored);
      const res = await fetch(`${API}/guest/scheduled-jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          category:       job.service,
          location:       buildLocation(),
          lga:            job.lga,
          title:          job.title || job.service,
          description:    job.description,
          budget:         job.budget || "0",
          frequency:      job.frequency,
          start_date:     job.scheduleDate,
          preferred_time: job.preferredTime,
          reminder_time:  job.reminderTime || "1_day",
          name:           job.name,
          phone:          job.phone,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.message || `Server error (${res.status}). Please try again.`);
        setLoading(false);
        return;
      }
      setLoading(false);
      setScheduledSuccess(true);
    } catch {
      setError("Could not connect. Please check your internet and try again.");
      setLoading(false);
    }
  };

  const handleSubmit = () => {
    if (job.frequency && job.frequency !== "one_time") scheduleJob();
    else postJob();
  };

    const discScopeRef = useRef<boolean | "all">(false);

  const runDiscovery = async (scope: boolean | "all", isRefresh = false) => {
    const jid = jobIdRef.current;
    if (!jid) return;
    discScopeRef.current = scope;
    const before = new Set(disc.artisans.map((a: any) => a.id));
    setDisc(d => ({ ...d, phase: scope ? "expanding" : "scanning", error: "" }));
    try {
      const q = scope === "all" ? "?expand=2" : scope ? "?expand=1" : "";
      const r = await fetch(`${API}/jobs/${jid}/discover${q}`);
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error("search failed");
      const list = Array.isArray(d.artisans) ? d.artisans : [];
      setDiscOffline(Array.isArray(d.offline_artisans) ? d.offline_artisans : []);
      setDiscUpdated(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
      if (isRefresh) {
        const fresh = list.filter((a: any) => !before.has(a.id)).length;
        setDiscNote(fresh > 0 ? `${fresh} new ${fresh === 1 ? "professional" : "professionals"} online` : "No new professionals yet");
      } else {
        setDiscNote("");
      }
      if (list.length) setDisc({ phase: "results", artisans: list, areas: d.areas || [], expanded: !!scope, error: "" });
      else setDisc({ phase: scope ? "support" : "empty", artisans: [], areas: d.areas || [], expanded: !!scope, error: "" });
    } catch {
      setDisc(d => ({ ...d, phase: "error", expanded: !!scope, error: "Could not search right now. Check your connection and try again." }));
    }
  };

  const startDiscovery = (jid: string) => {
    if (discStartedRef.current === jid) return;
    discStartedRef.current = jid;
    setLoading(false);
    setDisc({ phase: "scanning", artisans: [], areas: [], expanded: false, error: "" });
    runDiscovery(false);
  };

  const discChat = async (a: any) => {
    if (discChatBusy) return;
    setDiscChatBusy(a.id);
    try {
      const stored = await AsyncStorage.getItem(SESSION_KEY);
      let token = stored ? JSON.parse(stored).token : null;
      if (!token && job.phone) {
        const ar = await fetch(`${API}/guest/access`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: job.phone }) });
        const ad = await ar.json();
        token = ad.session_token || null;
      }
      if (!token) { Alert.alert("Please log in again"); setDiscChatBusy(null); return; }
      const res = await fetch(`${API}/guest/conversations/direct`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ artisan_id: a.id }) });
      const data = await res.json();
      if (data.success && data.conversation) {
        pushToChat(router, { public_id: data.conversation.public_id, job_id: data.conversation.job_id, artisan_name: a.full_name, profile_photo: a.profile_photo });
      } else {
        Alert.alert("Could not start chat", "Please try again.");
      }
    } catch {
      Alert.alert("Could not start chat", "Check your connection and try again.");
    }
    setDiscChatBusy(null);
  };

    const resetDiscovery = () => {
    if (jobIdRef.current) fetch(`${API}/jobs/cancel/${jobIdRef.current}`, { method: "POST" }).catch(() => {});
    jobIdRef.current = null;
    discStartedRef.current = null;
    requestIdRef.current = `m_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    setDisc({ phase: "off", artisans: [], areas: [], expanded: false, error: "" });
    setDiscOffline([]);
    setDiscExpandedId(null);
    setDiscUpdated("");
    setDiscNote("");
  };

    const crToken = async () => {
    const stored = await AsyncStorage.getItem(SESSION_KEY);
    let token = stored ? JSON.parse(stored).token : null;
    if (!token && job.phone) {
      const ar = await fetch(`${API}/guest/access`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: job.phone }) });
      const ad = await ar.json();
      token = ad.session_token || null;
    }
    return token;
  };

  const startChatRequest = async (a: any) => {
   if (cr.phase === "waiting" || discChatBusy) return;
    setDiscChatBusy(a.id);
    try {
      const token = await crToken();
      if (!token) { setDiscChatBusy(null); Alert.alert("Please log in again"); return; }
      const res = await fetch(`${API}/chat-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ artisan_id: a.id, idem_key: `cr_${a.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, service: job.service, location: buildLocation(), lga: job.lga }),
      });
      const d = await res.json().catch(() => ({}));
      setDiscChatBusy(null);
      if (res.status === 409 && d.code === "offline") { setCr({ phase: "offline", requestId: "", artisan: a }); return; }
      if (!res.ok || !d.success) { Alert.alert("Could not send request", d.message || "Please try again."); return; }
      if (d.mode === "direct") { discChat(a); return; }
      crEndRef.current = Date.now() + Number(d.request.seconds_left) * 1000;
      setCrLeft(Number(d.request.seconds_left));
      setCr({ phase: "waiting", requestId: d.request.request_id, artisan: a });
    } catch {
      setDiscChatBusy(null);
      Alert.alert("Could not send request", "Check your connection and try again.");
    }
  };

  const cancelChatRequest = async () => {
    const id = cr.requestId;
    setCr({ phase: "idle", requestId: "", artisan: null });
    try {
      const token = await crToken();
      if (token && id) await fetch(`${API}/chat-requests/${id}/cancel`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    } catch {}
  };

  useEffect(() => {
    if (cr.phase !== "waiting" || !cr.requestId) return;
    let stopped = false;
    const tick = setInterval(() => {
      setCrLeft(Math.max(0, Math.ceil((crEndRef.current - Date.now()) / 1000)));
    }, 500);
    const poll = async () => {
      try {
        const token = await crToken();
        if (!token || stopped) return;
        const r = await fetch(`${API}/chat-requests/${cr.requestId}`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await r.json();
        if (stopped || !d.success) return;
        const st = d.request.status;
        if (st === "pending") {
          crEndRef.current = Date.now() + Number(d.request.seconds_left) * 1000;
        } else if (st === "accepted") {
          stopped = true;
          const a = cr.artisan;
          setCr({ phase: "idle", requestId: "", artisan: null });
          discChat(a);
        } else {
          stopped = true;
          setCr(p => ({ ...p, phase: st }));
        }
      } catch {}
    };
    const pollTimer = setInterval(poll, 2000);
    poll();
    return () => { stopped = true; clearInterval(tick); clearInterval(pollTimer); };
  }, [cr.phase, cr.requestId]);

  const goHomeFresh = () => {
    resetDiscovery();
    setStep(1);
    goHome();
  };

  const searchOtherService = (name: string) => {
    resetDiscovery();
    setJob(prev => ({ ...prev, service: name }));
    setDisc({ phase: "scanning", artisans: [], areas: [], expanded: false, error: "" });
    postJob(name);
  };

  const handleCancelFindAnother = async (reason: string) => {
    setShowCancelFindAnother(false);
    if (jobIdRef.current) {
      fetch(`${API}/jobs/cancel/${jobIdRef.current}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      }).catch(() => {});
    }
    socketRef.current?.disconnect();
    clearAllTimers();
    setAcceptedArtisan(null);
    setPosted(false);
    setNotified(0);
    setOnlineArtisans(0);
    setCountdown(600);
    setError("");
    setStep(4);
  };

  const handleCancelScanning = async () => {
    if (jobIdRef.current) {
      fetch(`${API}/jobs/cancel/${jobIdRef.current}`, { method: "POST" }).catch(() => {});
    }
    socketRef.current?.disconnect();
    clearAllTimers();
    setPosted(false);
    setStep(1);
    setNotified(0);
    setOnlineArtisans(0);
    setCountdown(600);
    setShowCancelConfirm(false);
    setError("");
    jobIdRef.current = null;
  };

  // ── RATING ────────────────────────────────────────────────────────────────
  if (showRating) return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />
      <RatingModal
        visible={showRating}
        artisanName={ratingArtisan?.full_name || "Your Artisan"}
        jobId={ratingJobId}
        artisanId={ratingArtisan?.id || 0}
        onClose={() => { setShowRating(false); goHome(); }}
      />
    </View>
  );

  // ── SCHEDULED SUCCESSFULLY ────────────────────────────────────────────────
  if (scheduledSuccess) return (
    <View style={[s.root, s.centeredScreen]}>
      <StatusBar barStyle="light-content" />
      <View style={[s.cancelledIconBox, { backgroundColor: "rgba(34,197,94,0.08)", borderColor: "rgba(34,197,94,0.25)" }]}>
        <Ionicons name="calendar" size={44} color="#22c55e" />
      </View>
      <Text style={s.cancelledTitle}>Job Scheduled! 🎉</Text>
      <Text style={s.cancelledSub}>
        Your {FREQ_LABEL[job.frequency] || job.frequency} {job.service} is set. We'll remind you before each service and generate the booking automatically.
      </Text>
      <TouchableOpacity style={s.btnOrange} onPress={goHome} activeOpacity={0.85}>
        <Text style={s.btnOrangeTxt}>Back to Home</Text>
      </TouchableOpacity>
    </View>
  );

  // ── ARTISAN CANCELLED ─────────────────────────────────────────────────────
  if (jobCancelledByArtisan) return (
    <View style={[s.root, s.centeredScreen]}>
      <StatusBar barStyle="light-content" />
      <View style={s.cancelledIconBox}><Text style={{ fontSize: 52 }}>😔</Text></View>
      <Text style={s.cancelledTitle}>Artisan Cancelled</Text>
      <Text style={s.cancelledSub}>The artisan was unable to take your job.</Text>
      {!!cancelledReason && (
        <View style={s.cancelledReasonBox}>
          <Text style={s.cancelledReasonLabel}>REASON</Text>
          <Text style={s.cancelledReasonTxt}>{cancelledReason}</Text>
        </View>
      )}
      <TouchableOpacity style={s.btnOrange}
        onPress={() => {
          setJobCancelledByArtisan(false); setCancelledReason(""); setPosted(false);
          setStep(4); setNotified(0); setOnlineArtisans(0); setCountdown(600); setError("");
        }} activeOpacity={0.85}>
        <Text style={s.btnOrangeTxt}>Request Another Artisan →</Text>
      </TouchableOpacity>
      <TouchableOpacity style={s.backLink} onPress={goHome}>
        <Text style={s.backLinkTxt}>Back to Home</Text>
      </TouchableOpacity>
    </View>
  );

  // ── JOB LIVE / ACCEPTED ───────────────────────────────────────────────────
  if (acceptedArtisan) {
    const photoUri = acceptedArtisan.profile_photo
      ? (acceptedArtisan.profile_photo.startsWith("http")
          ? acceptedArtisan.profile_photo
          : `https://zuno.ng${acceptedArtisan.profile_photo}`)
      : null;

    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />

        {/* ── FULL-SCREEN REAL CHAT (replaces old ChatModal) ── */}
        <Modal
          visible={showChat}
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setShowChat(false)}
        >
          <View style={{ flex: 1, backgroundColor: "#0a0a0a" }}>
            {chatLoading ? (
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                <ActivityIndicator color="#f97316" size="large" />
              </View>
            ) : (
              <ConversationDetail
                onClose={() => setShowChat(false)}
                sessionToken={chatSessionToken || ""}
                conversation={{
                  public_id:    chatConvPublicId || "",
                  job_id:       acceptedArtisan.job_id,
                  room:         String(acceptedArtisan.job_id),
                  artisan_name: acceptedArtisan.full_name || "Artisan",
                  profile_photo: acceptedArtisan.profile_photo || null,
                  category:     acceptedArtisan.category || job.service,
                  location:     job.location,
                }}
              />
            )}
          </View>
        </Modal>

        {/* Other modals */}
        <TermsModal visible={showTerms} onClose={() => setShowTerms(false)} />
        <ViewProfileModal visible={showProfile} artisan={acceptedArtisan} onClose={() => setShowProfile(false)} />
        <CancelFindAnotherModal
          visible={showCancelFindAnother}
          onCancel={handleCancelFindAnother}
          onKeepWaiting={() => setShowCancelFindAnother(false)}
        />

        {/* Top bar */}
        <View style={jl.topBar}>
          <TouchableOpacity onPress={goHome} style={s.backBtn}>
            <Ionicons name="arrow-back" size={20} color="#fff" />
          </TouchableOpacity>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={jl.topTitle}>Job Live</Text>
            <View style={jl.liveBadge}>
              <View style={jl.liveDot} />
              <Text style={jl.liveTxt}>LIVE</Text>
            </View>
          </View>
          <Text style={s.topBarLogo}>Zuno</Text>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 50 }}>

          {/* Hero banner */}
          <View style={jl.heroBanner}>
            <Text style={jl.heroLabel}>ARTISAN ACCEPTED</Text>
            <Text style={jl.heroTitle}>Someone is on the way!</Text>
            <Text style={jl.heroSub}>Review their profile before they arrive</Text>
          </View>

          {/* Artisan hero photo card */}
          <View style={jl.photoCard}>
            {photoUri
              ? <Image source={{ uri: photoUri }} style={jl.heroPhoto} resizeMode="cover" />
              : <View style={[jl.heroPhoto, jl.heroPhotoFallback]}><Ionicons name="person" size={64} color="#fff" /></View>
            }
            <View style={jl.photoOverlay}>
              <View style={{ flex: 1 }}>
                <Text style={jl.photoName}>{acceptedArtisan.full_name || "Artisan"}</Text>
                <Text style={jl.photoCategory}>
                  {acceptedArtisan.category || job.service} — {acceptedArtisan.lga || job.lga}
                  {gpsCoords && acceptedArtisan.lat != null && acceptedArtisan.lng != null && (() => {
                    const R = 6371;
                    const dLat = (acceptedArtisan.lat - gpsCoords.lat) * Math.PI / 180;
                    const dLng = (acceptedArtisan.lng - gpsCoords.lng) * Math.PI / 180;
                    const a = Math.sin(dLat / 2) ** 2 + Math.cos(gpsCoords.lat * Math.PI / 180) * Math.cos(acceptedArtisan.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
                    const dist = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                    return ` — ${dist.toFixed(1)} km away`;
                  })()}
                </Text>
              </View>
              <View style={jl.onWayChip}>
                <View style={jl.onWayDot} />
                <Text style={jl.onWayTxt}>On the way</Text>
              </View>
            </View>
          </View>

          {/* Stats row */}
          <View style={jl.statsRow}>
            <View style={jl.statBox}>
              <Text style={[jl.statNum, { color: "#f59e0b" }]}>
                {acceptedArtisan.rating > 0 ? `${Number(acceptedArtisan.rating).toFixed(1)}★` : "—"}
              </Text>
              <Text style={jl.statLbl}>Rating</Text>
            </View>
            <View style={jl.statDivider} />
            <View style={jl.statBox}>
              <Text style={[jl.statNum, { color: "#f97316" }]}>{acceptedArtisan.jobs_completed ?? 0}</Text>
              <Text style={jl.statLbl}>Jobs Done</Text>
            </View>
            <View style={jl.statDivider} />
            <View style={jl.statBox}>
              <Text style={[jl.statNum, { color: "#a78bfa" }]}>{acceptedArtisan.review_count ?? 0}</Text>
              <Text style={jl.statLbl}>Reviews</Text>
            </View>
          </View>

          {/* Payment reminder */}
          <View style={jl.payReminder}>
            <Ionicons name="warning-outline" size={16} color="#f59e0b" />
            <Text style={jl.payReminderTxt}>
              {"  "}<Text style={{ fontWeight: "800", color: "#fff" }}>Payment Reminder</Text>{"\n"}
              Pay <Text style={{ fontWeight: "800" }}>50% upfront only.</Text> Confirm job is fully complete before paying the balance.{"  "}
              <Text style={{ color: "#f97316", fontWeight: "700" }} onPress={() => setShowTerms(true)}>Terms →</Text>
            </Text>
          </View>

          {/* Action buttons */}
          <View style={jl.actionsWrap}>
            {/* Chat button now opens real full-screen ConversationDetail */}
            <TouchableOpacity
              style={[jl.chatPrimaryBtn, chatLoading && { opacity: 0.7 }]}
              onPress={openChat}
              disabled={chatLoading}
              activeOpacity={0.85}>
              {chatLoading
                ? <ActivityIndicator color="#fff" size="small" />
                : <Ionicons name="chatbubble-ellipses" size={20} color="#fff" />
              }
              <Text style={jl.chatPrimaryBtnTxt}>
                {chatLoading ? "Opening Chat..." : "Chat with Artisan"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={jl.profileBtn}
              onPress={() => setShowProfile(true)} activeOpacity={0.85}>
              <Text style={jl.profileBtnTxt}>View Full Profile →</Text>
            </TouchableOpacity>

            <TouchableOpacity style={jl.cancelFindBtn}
              onPress={() => setShowCancelFindAnother(true)} activeOpacity={0.85}>
              <Text style={jl.cancelFindBtnTxt}>Cancel & Find Another Artisan</Text>
            </TouchableOpacity>

            <TouchableOpacity style={jl.homeBtn} onPress={goHome} activeOpacity={0.8}>
              <Text style={jl.homeBtnTxt}>Back to Home</Text>
            </TouchableOpacity>
          </View>

          {/* Rating prompt note */}
          <View style={jl.ratingNote}>
            <Ionicons name="time-outline" size={15} color="#f97316" />
            <Text style={jl.ratingNoteTxt}>
              {"  "}When the artisan marks the job complete, you will be asked to rate them.
            </Text>
          </View>
          <Text style={jl.keepOpenNote}>ℹ️ Keep this screen open to receive the rating prompt</Text>
        </ScrollView>
      </View>
    );
  }

  // ── CANCEL CONFIRM (scanning) ─────────────────────────────────────────────
  if (showCancelConfirm) return (
    <View style={[s.root, s.centeredScreen]}>
      <Text style={{ fontSize: 40, marginBottom: 16 }}>⚠️</Text>
      <Text style={s.cancelConfirmTitle}>Cancel this request?</Text>
      <Text style={s.cancelConfirmSub}>
        Artisans are actively being alerted. If you cancel, the job stops and no artisan will be assigned.
      </Text>
      <TouchableOpacity style={s.btnOrange} onPress={handleCancelScanning} activeOpacity={0.85}>
        <Text style={s.btnOrangeTxt}>Yes, Cancel Request</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[s.btnOutline, { marginTop: 12 }]} onPress={() => setShowCancelConfirm(false)}>
        <Text style={s.btnOutlineTxt}>No, Keep Waiting</Text>
      </TouchableOpacity>
    </View>
  );

  // ── EXPIRED ───────────────────────────────────────────────────────────────
  if (jobExpired) {
    const noBudget = !job.budget || job.budget === "0" || job.budget === "";
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />
        <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 60, paddingBottom: 50 }}>
          <View style={{ alignItems: "center", marginBottom: 24 }}>
            <View style={exp.iconRing}><Text style={{ fontSize: 36 }}>😔</Text></View>
            <View style={exp.badge}><Text style={exp.badgeTxt}>ARTISANS BUSY</Text></View>
            <Text style={exp.title}>
              Artisans Are Busy Right Now chat us{"\n"}in <Text style={{ color: "#f97316" }}>{job.lga || "Your Area"}</Text>
            </Text>
            <Text style={exp.sub}>
              <Text style={{ color: "#fff", fontWeight: "700" }}>{notified}</Text> artisans were alerted — none were available right now.
            </Text>
          </View>
          {noBudget && (
            <View style={exp.nudgeBox}>
              <Text style={{ fontSize: 24 }}>💰</Text>
              <View style={{ flex: 1 }}>
                <Text style={exp.nudgeTitle}>Add a Budget — Get Faster Results</Text>
                <Text style={exp.nudgeTxt}>Jobs with a stated price get accepted up to 3× faster.</Text>
              </View>
            </View>
          )}
          <View style={exp.card}>
            <Text style={exp.cardLabel}>WHAT NEXT?</Text>
            <TouchableOpacity style={exp.retryBtn} activeOpacity={0.85}
              onPress={() => {
                socketRef.current?.disconnect(); clearAllTimers();
                setJobExpired(false); setPosted(false); setNotified(0);
                setOnlineArtisans(0); setCountdown(600); setError(""); setStep(4);
              }}>
              <Text style={exp.retryBtnTxt}>🔁  Post Request Again</Text>
            </TouchableOpacity>
            <TouchableOpacity style={exp.nearbyBtn} activeOpacity={0.85}
              onPress={() => {
                socketRef.current?.disconnect(); clearAllTimers();
                setJobExpired(false); setPosted(false); setNotified(0);
                setOnlineArtisans(0); setCountdown(600);
                setLgaObj(null); setCommObj(null); setAreaLabel(""); setLocStatus("fallback"); setLocMsg("");
                setJob({ ...job, lga: "" }); setError(""); setStep(1);
              }}>
              <Text style={exp.nearbyBtnTxt}>📍  Try a Nearby Area Instead</Text>
            </TouchableOpacity>
            <TouchableOpacity style={exp.waBtn} activeOpacity={0.85}
              onPress={() => router.push({
                pathname: "/support-chat",
                params: { phone: job.phone, location: job.lga ? `${job.location}, ${job.lga}` : job.location },
              })}>
              <Ionicons name="headset" size={18} color="#25D366" />
              <Text style={exp.waBtnTxt}>Chat with Zuno Support</Text>
            </TouchableOpacity>
          </View>
          <View style={exp.tipBox}>
            <View style={exp.tipIcon}><Ionicons name="bulb-outline" size={18} color="#f97316" /></View>
            <View style={{ flex: 1 }}>
              <Text style={exp.tipTitle}>Pro Tip</Text>
              <Text style={exp.tipTxt}>Artisans are most active between 8am–6pm. Repost in the morning for faster results.</Text>
            </View>
          </View>
          <TouchableOpacity style={{ paddingVertical: 16, alignItems: "center" }} onPress={goHome}>
            <Text style={{ color: "rgba(255,255,255,0.25)", fontSize: 13 }}>Back to Home</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  }

  // ── SCANNING ──────────────────────────────────────────────────────────────
  if (disc.phase !== "off") {
    const photoOf = (p?: string | null) => (!p ? null : p.startsWith("http") ? p : `https://zuno.ng${p}`);
    const openSupport = () => router.push({ pathname: "/support-chat", params: { phone: job.phone, location: job.lga ? `${job.location}, ${job.lga}` : job.location } });
    const editRequest = () => {
      resetDiscovery();
      setStep(4);
    };

    const otherServices = (() => {
      const hints = ["ac technician", "electrician", "plumber", "cleaner", "carpenter", "painter", "generator", "refrigerator", "mechanic", "tiler", "fumigation", "locksmith"];
      const out: any[] = [];
      for (const h of hints) {
        const m = flatServices.find((sv: any) => normalizeCategory(sv.name).includes(h));
        if (m && normalizeCategory(m.name) !== normalizeCategory(job.service) && !out.includes(m)) out.push(m);
      }
      return out.slice(0, 10);
    })();

    const topBar = (
      <>
        <View style={dz.top}>
          <TouchableOpacity onPress={editRequest} style={s.backBtn}><Ionicons name="arrow-back" size={20} color="#fff" /></TouchableOpacity>
          <Text style={s.topBarTitle}>Available Professionals</Text>
          <View style={{ width: 36 }} />
        </View>
        <View style={dz.subBar}>
          <TouchableOpacity style={dz.homePill} onPress={goHomeFresh} activeOpacity={0.85}>
            <Ionicons name="home" size={16} color="#fff" />
            <Text style={dz.homePillTxt}>Home</Text>
          </TouchableOpacity>
          <Text style={dz.updatedTxt} numberOfLines={1}>
            {discUpdated ? `${discNote ? discNote + " · " : ""}Updated ${discUpdated}` : ""}
          </Text>
        </View>
      </>
    );

    const refreshFab = (
      <TouchableOpacity style={dz.fab} onPress={() => runDiscovery(disc.expanded, true)} activeOpacity={0.85}>
        <Ionicons name="refresh" size={20} color="#fff" />
        <Text style={dz.fabTxt}>Refresh</Text>
      </TouchableOpacity>
    );

     const otherServicesBlock = otherServices.length > 0 ? (
      <View style={dz.otherWrap}>
        <Text style={dz.otherTitle}>Need another service in {job.lga || "your area"}?</Text>
        <Text style={dz.otherSub}>Tap one to search for available professionals at the same location.</Text>
        <View style={dz.chipRow}>
          {otherServices.map((sv: any) => (
            <TouchableOpacity key={sv.name} style={dz.chip} onPress={() => searchOtherService(sv.name)} activeOpacity={0.85}>
              <Text style={dz.chipTxt}>{sv.emoji ? `${sv.emoji} ` : ""}{sv.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    ) : null;

        const wideBlock = discScopeRef.current !== "all" ? (
      <View style={dz.wideWrap}>
        <Text style={dz.otherTitle}>Want to search further?</Text>
        <Text style={dz.otherSub}>
          See every available {job.service} across all of Lagos, nearest first. This includes artisans who have not set their area.
        </Text>
        <TouchableOpacity style={dz.btnOutline} onPress={() => runDiscovery("all")} activeOpacity={0.85}>
          <Text style={dz.btnOutlineTxt}>🌍 Search all of Lagos</Text>
        </TouchableOpacity>
      </View>
    ) : null;

    const otherBlock = (
      <View>
        {wideBlock}
        {otherServicesBlock}
      </View>
    );

        if (cr.phase !== "idle") {
      const fullName = cr.artisan?.full_name || "the artisan";
      const nm = fullName.split(" ")[0];
      const mm = String(Math.floor(crLeft / 60)).padStart(2, "0");
      const ss = String(crLeft % 60).padStart(2, "0");
      const backToList = () => setCr({ phase: "idle", requestId: "", artisan: null });

      if (cr.phase === "waiting") return (
        <View style={[s.root, dz.center]}>
          <StatusBar barStyle="light-content" />
          <View style={dz.ring}><Text style={{ color: "#fff", fontSize: 34, fontWeight: "900" }}>{mm}:{ss}</Text></View>
          <Text style={dz.title}>Connecting to {nm}</Text>
          <Text style={dz.sub}>Request sent to {fullName}. Waiting for them to accept your chat request.</Text>
          <View style={{ alignSelf: "stretch", height: 6, borderRadius: 3, backgroundColor: "#222", overflow: "hidden", marginBottom: 20 }}>
            <View style={{ height: 6, width: `${Math.min(100, (crLeft / 60) * 100)}%`, backgroundColor: "#f97316" }} />
          </View>
          <TouchableOpacity style={dz.btnOutline} onPress={cancelChatRequest} activeOpacity={0.85}>
            <Text style={dz.btnOutlineTxt}>Cancel Request</Text>
          </TouchableOpacity>
        </View>
      );

      const copy: Record<string, { t: string; m: string }> = {
        rejected:  { t: "Request declined", m: "This artisan is unavailable for your request right now. Please select another artisan or try again later." },
        expired:   { t: "Unable to connect", m: "This artisan did not accept your chat request in time. You can try again or choose another artisan." },
        cancelled: { t: "Request cancelled", m: "Your chat request was cancelled." },
        offline:   { t: "Artisan is offline", m: "This artisan went offline. Please choose another artisan." },
      };
      const c = copy[cr.phase] || copy.expired;
      return (
        <View style={[s.root, dz.center]}>
          <StatusBar barStyle="light-content" />
          <Ionicons name="chatbubble-ellipses-outline" size={52} color="#f97316" />
          <Text style={[dz.title, { marginTop: 14 }]}>{c.t}</Text>
          <Text style={dz.sub}>{c.m}</Text>
          {cr.phase !== "offline" && (
            <TouchableOpacity style={dz.btn} onPress={() => startChatRequest(cr.artisan)} activeOpacity={0.85}>
              <Text style={dz.btnTxt}>Try Again</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={dz.btnOutline} onPress={backToList} activeOpacity={0.85}>
            <Text style={dz.btnOutlineTxt}>Back to Artisans</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (disc.phase === "scanning" || disc.phase === "expanding") return (
      <View style={[s.root, dz.center]}>
        <StatusBar barStyle="light-content" />
        <View style={dz.ring}><ActivityIndicator size="large" color="#f97316" /></View>
         <Text style={dz.title}>{disc.phase === "expanding" ? (discScopeRef.current === "all" ? "Searching all of Lagos" : "Searching nearby areas") : "Finding available professionals"}</Text>
                <Text style={dz.sub}>{disc.phase === "expanding" ? (discScopeRef.current === "all" ? `Looking for ${job.service} everywhere in Lagos.` : `Looking beyond ${job.lga} for ${job.service}.`) : `Searching ${job.lga} for ${job.service}.`}</Text>
      </View>
    );

    if (disc.phase === "error") return (
      <View style={[s.root, dz.center]}>
        <StatusBar barStyle="light-content" />
        <Ionicons name="cloud-offline-outline" size={48} color="#f97316" />
        <Text style={[dz.title, { marginTop: 14 }]}>Search interrupted</Text>
        <Text style={dz.sub}>{disc.error}</Text>
        <TouchableOpacity style={dz.btn} onPress={() => (jobIdRef.current ? runDiscovery(disc.expanded) : searchOtherService(job.service))} activeOpacity={0.85}><Text style={dz.btnTxt}>Try Again</Text></TouchableOpacity>
        <TouchableOpacity style={dz.btnOutline} onPress={editRequest} activeOpacity={0.85}><Text style={dz.btnOutlineTxt}>Edit Request</Text></TouchableOpacity>
        <TouchableOpacity style={{ paddingVertical: 16 }} onPress={goHomeFresh}><Text style={{ color: "#777", fontSize: 14 }}>Home</Text></TouchableOpacity>
      </View>
    );

    if ((disc.phase === "empty" || disc.phase === "support") && discOffline.length > 0) return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />
        {topBar}
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }} showsVerticalScrollIndicator={false}>
          <Text style={[dz.title, { textAlign: "left", marginTop: 6 }]}>No one is online right now</Text>
          <Text style={[dz.sub, { textAlign: "left", marginBottom: 12 }]}>
            You can still message these artisans. They will reply when they are back online.
          </Text>
          {disc.phase === "empty" && (
            <TouchableOpacity style={dz.btn} onPress={() => runDiscovery(true)} activeOpacity={0.85}><Text style={dz.btnTxt}>Expand Search Area</Text></TouchableOpacity>
          )}
          <TouchableOpacity style={dz.btnOutline} onPress={openSupport} activeOpacity={0.85}><Text style={dz.btnOutlineTxt}>Chat with Zuno Support</Text></TouchableOpacity>

          <Text style={dz.offlineHead}>OFFLINE ARTISANS</Text>
          <Text style={dz.offlineSub}>These artisans are offline at the moment.</Text>

          {discOffline.map((a: any) => {
            const uri = photoOf(a.profile_photo);
            const rating = a.rating && parseFloat(a.rating) > 0 ? parseFloat(a.rating).toFixed(1) : null;
            return (
              <View key={a.id} style={dz.card}>
                <View style={dz.cardTop}>
                  {uri ? <Image source={{ uri }} style={[dz.avatar, { opacity: 0.6 }]} /> : <View style={[dz.avatar, dz.avatarFb]}><Ionicons name="person" size={20} color="#fff" /></View>}
                  <View style={{ flex: 1 }}>
                    <View style={dz.nameRow}>
                      <Text style={dz.name} numberOfLines={1}>{a.full_name}</Text>
                      <View style={dz.offDot} />
                    </View>
                    <Text style={dz.trade}>{a.category}</Text>
                    <Text style={dz.meta}>
                      {rating ? `⭐ ${rating}${a.total_reviews ? ` (${a.total_reviews})` : ""}   ` : ""}{a.lga ? `📍 ${a.lga}` : ""}
                    </Text>
                    <View style={dz.offlineBadge}><Text style={dz.offlineBadgeTxt}>OFFLINE</Text></View>
                  </View>
                </View>
                <View style={dz.btnRow}>
                  <TouchableOpacity style={[dz.btnPrimary, discChatBusy === a.id && { opacity: 0.6 }]}onPress={() => discChat(a)} disabled={!!discChatBusy} activeOpacity={0.85}>
                    {discChatBusy === a.id ? <ActivityIndicator color="#fff" size="small" /> : <Text style={dz.btnPrimaryTxt}>💬 Leave a Message</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
          {otherBlock}
          <TouchableOpacity style={{ paddingVertical: 16, alignItems: "center" }} onPress={editRequest}>
            <Text style={{ color: "#777", fontSize: 14 }}>Edit Request</Text>
          </TouchableOpacity>
        </ScrollView>
        {refreshFab}
      </View>
    );

    if (disc.phase === "empty" || disc.phase === "support") return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />
        {topBar}
        <ScrollView contentContainerStyle={[dz.center, { flexGrow: 1, paddingBottom: 110 }]} showsVerticalScrollIndicator={false}>
          <Ionicons name={disc.phase === "empty" ? "location-outline" : "headset-outline"} size={52} color="#f97316" />
          <Text style={[dz.title, { marginTop: 14 }]}>
            {disc.phase === "empty" ? "No available professionals found in your selected area yet." : "We couldn't find an available professional in nearby areas."}
          </Text>
          <Text style={dz.sub}>
            {disc.phase === "empty" ? "You can search nearby areas for the same service." : "Our support team can help you find another option."}
          </Text>
          {disc.phase === "empty" && (
            <TouchableOpacity style={dz.btn} onPress={() => runDiscovery(true)} activeOpacity={0.85}><Text style={dz.btnTxt}>Expand Search Area</Text></TouchableOpacity>
          )}
          <TouchableOpacity style={disc.phase === "support" ? dz.btn : dz.btnOutline} onPress={openSupport} activeOpacity={0.85}>
            <Text style={disc.phase === "support" ? dz.btnTxt : dz.btnOutlineTxt}>Chat with Zuno Support</Text>
          </TouchableOpacity>
          <TouchableOpacity style={{ paddingVertical: 16 }} onPress={editRequest}><Text style={{ color: "#777", fontSize: 14 }}>Edit Request</Text></TouchableOpacity>
          <View style={{ alignSelf: "stretch" }}>{otherBlock}</View>
        </ScrollView>
        {refreshFab}
      </View>
    );

    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />
        {topBar}
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }} showsVerticalScrollIndicator={false}>
          <Text style={dz.count}>{disc.artisans.length} available {disc.artisans.length === 1 ? "professional" : "professionals"}</Text>
          {disc.expanded && !!disc.areas.length && <Text style={dz.covered}>Areas covered: {disc.areas.join(", ")}</Text>}
          {disc.artisans.map((a: any) => {
            const uri = photoOf(a.profile_photo);
            const rating = a.rating && parseFloat(a.rating) > 0 ? parseFloat(a.rating).toFixed(1) : null;
            const open = discExpandedId === a.id;
            return (
              <View key={a.id} style={dz.card}>
                <View style={dz.cardTop}>
                  {uri ? <Image source={{ uri }} style={dz.avatar} /> : <View style={[dz.avatar, dz.avatarFb]}><Ionicons name="person" size={20} color="#fff" /></View>}
                  <View style={{ flex: 1 }}>
                    <View style={dz.nameRow}>
                      <Text style={dz.name} numberOfLines={1}>{a.full_name}</Text>
                      {a.is_available === 1 && <View style={dz.dot} />}
                    </View>
                    <Text style={dz.trade}>{a.category}</Text>
                    <Text style={dz.meta}>
                      {rating ? `⭐ ${rating}${a.total_reviews ? ` (${a.total_reviews})` : ""}   ` : ""}{a.lga ? `📍 ${a.lga}` : ""}{a.distance_km != null ? `   ${Number(a.distance_km).toFixed(1)} km away` : ""}
                    </Text>
                  </View>
                </View>
                {open && (
                  <Text style={dz.more}>
                    {a.is_verified ? "✅ Verified artisan\n" : ""}{a.jobs_completed ? `🔧 ${a.jobs_completed} jobs completed\n` : ""}{a.is_available === 1 ? "🟢 Online now" : "⚪ Currently offline"}
                  </Text>
                )}
                <View style={dz.btnRow}>
                  <TouchableOpacity style={dz.btnSecondary} onPress={() => setDiscExpandedId(open ? null : a.id)} activeOpacity={0.8}>
                    <Text style={dz.btnSecondaryTxt}>{open ? "Hide" : "View Profile"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[dz.btnPrimary, discChatBusy === a.id && { opacity: 0.6 }]} onPress={() => startChatRequest(a)} disabled={!!discChatBusy} activeOpacity={0.85}>
                    {discChatBusy === a.id ? <ActivityIndicator color="#fff" size="small" /> : <Text style={dz.btnPrimaryTxt}>💬 Chat Now</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
          <TouchableOpacity style={{ paddingVertical: 16, alignItems: "center" }} onPress={openSupport}>
            <Text style={{ color: "#f97316", fontSize: 14, fontWeight: "700" }}>Need help? Chat with Zuno Support</Text>
          </TouchableOpacity>
          {otherBlock}
        </ScrollView>
        {refreshFab}
      </View>
    );
  }

  if (posted) return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 60, alignItems: "center" }}>
        <View style={s.lgaBadge}>
          <Ionicons name="location" size={14} color="#f97316" />
          <Text style={s.lgaBadgeTxt}>Searching in {job.lga}</Text>
        </View>
        <View style={s.countdownRing}>
          <View style={s.countdownInner}>
            <Text style={s.countdownTime}>{fmtTime(countdown)}</Text>
            <Text style={s.countdownLbl}>Remaining</Text>
          </View>
        </View>
        <View style={s.notifyBox}>
          <Text style={s.notifyNum}>{notified}</Text>
          <Text style={s.notifyLbl}>Artisans Notified</Text>
        </View>

        {onlineArtisans > 0 && (
          <View style={s.onlineBox}>
            <View style={s.onlineDot} />
            <Text style={s.onlineTxt}>
              {onlineArtisans} {onlineArtisans === 1 ? "artisan" : "artisans"} online nearby
            </Text>
          </View>
        )}

        {nearbyArtisans.length > 0 && (
          <View style={s.nearbyWrap}>
            <Text style={s.nearbyTitle}>Artisans Near You</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 4 }}>
              {nearbyArtisans.map((a: any) => {
                const uri = a.profile_photo
                  ? (a.profile_photo.startsWith("http") ? a.profile_photo : `https://zuno.ng${a.profile_photo}`)
                  : null;
                const rating = a.rating && parseFloat(a.rating) > 0 ? parseFloat(a.rating).toFixed(1) : null;
                return (
                  <View key={a.id} style={s.nearbyCard}>
                    <View style={[s.nearbyRing, { borderColor: a.is_available === 1 ? "#22c55e" : "#444" }]}>
                      {uri
                        ? <Image source={{ uri }} style={s.nearbyImg} resizeMode="cover" />
                        : <View style={[s.nearbyImg, s.nearbyImgFallback]}><Ionicons name="person" size={24} color="#f97316" /></View>
                      }
                      <View style={[s.nearbyDot, { backgroundColor: a.is_available === 1 ? "#22c55e" : "#666" }]} />
                    </View>
                    <Text style={s.nearbyName} numberOfLines={1}>{(a.full_name || "—").split(" ")[0]}</Text>
                    <View style={s.nearbyMetaPill}>
                      <Text style={s.nearbyMetaTxt}>{rating ? `★ ${rating}` : "New"}</Text>
                      {a.distance_km != null && (
                        <Text style={s.nearbyDistTxt}>{Number(a.distance_km).toFixed(1)}km</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        <Text style={s.scanTitle}>Scanning Your Area...</Text>
        <Text style={s.scanSub}>Alerting verified artisans in {job.lga} right now.</Text>
        <TouchableOpacity style={[s.cancelBtn, { marginTop: 20 }]} onPress={() => setShowCancelConfirm(true)}>
          <Text style={s.cancelBtnTxt}>Cancel Request</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );

  // ── MAIN FORM ─────────────────────────────────────────────────────────────
  const reviewRows: [string, string][] = [
    ["Service",   job.service  || "—"],
    ["Location",  buildLocation() || "—"],
    ["LGA",       job.lga      || "—"],
    ["Job Title", job.title    || "—"],
    ["Budget",    job.budget ? `₦${job.budget}` : "Open to offers"],
    ["Your Name", job.name     || "—"],
  ];
  if (job.frequency && job.frequency !== "one_time") {
    reviewRows.push(["Frequency", FREQ_LABEL[job.frequency] || job.frequency]);
    reviewRows.push([
      "Start Date",
      job.scheduleDate
        ? new Date(job.scheduleDate).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })
        : "—",
    ]);
    reviewRows.push(["Preferred Time", job.preferredTime || "—"]);
  }
  const isRecurring = !!job.frequency && job.frequency !== "one_time";

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />

      <PaymentSafetyModal
        visible={showPaymentSafety}
        onClose={() => setShowPaymentSafety(false)}
        onTerms={() => { setShowPaymentSafety(false); setTimeout(() => setShowTerms(true), 300); }}
      />
      <TermsModal visible={showTerms} onClose={() => setShowTerms(false)} />
      <View style={s.topBar}>
        <TouchableOpacity
          onPress={() => {
            if (step > 1) { setStep(step - 1); return; }
            if (onClose) { onClose(); return; }
            if (router.canGoBack()) { router.back(); return; }
            // No screen behind this one (e.g. we got here via router.replace
            // from Ask Zuno's auto-post handoff) — send them back to Ask Zuno
            // instead of letting GO_BACK fail with no navigator to handle it.
            router.replace("/ask-zuno");
          }}
          style={s.backBtn}
        >
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <Text style={s.topBarTitle}>Post a Job</Text>
        <Text style={s.topBarLogo}>Zuno</Text>
      </View>

      <View style={s.stepBar}>
        {[{ n: 1, l: "Service" }, { n: 2, l: "Details" }, { n: 3, l: "Schedule" }, { n: 4, l: "Review" }].map((item, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ alignItems: "center" }}>
              <View style={[s.stepCircle, step >= item.n && s.stepCircleActive]}>
                <Text style={s.stepNum}>{item.n}</Text>
              </View>
              <Text style={[s.stepLbl, step === item.n && { color: "#f97316" }]}>{item.l}</Text>
            </View>
            {i < 3 && <View style={[s.stepLine, step > item.n && s.stepLineActive]} />}
          </View>
        ))}
      </View>

      <View style={{ flex: 1, paddingBottom: kbH }}>
      <ScrollView
        ref={svcScrollRef}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.content, { paddingBottom: 120 }]}
      >

        {/* ── STEP 1 ── */}
        {step === 1 && (
          <>
            <Text style={s.stepTitle}>What do you need?</Text>
            <Text style={s.stepSub}>
              {autoSelected ? `We've pre-selected ${autoSelected} for you — tap another if that's not right.` : "Select the type of service you require."}
            </Text>
            <View style={s.postSearchWrap}>
              {/* search bar code */}
            </View>

            {categoryView === "services" && (
              <TouchableOpacity onPress={backToCategories} style={{ marginBottom: 12 }}>
                <Text style={{ color: "#f97316", fontSize: 13, fontWeight: "700" }}>← All Categories</Text>
              </TouchableOpacity>
            )}

            <View style={s.svcGrid}>
              {categoryView === "categories" && zunoCategories.map((cat) => (
                <View key={cat.slug} style={{ width: "31%" }}>
                  <TouchableOpacity
                    style={[s.svcCard, { width: "100%" }]}
                    onPress={() => openCategory(cat.slug)}>
                    <Text style={s.svcEmoji}>{iconEmoji(cat.icon)}</Text>
                    <Text style={s.svcName}>{cat.label}</Text>
                    <Text style={{ color: "#555", fontSize: 10, marginTop: 3 }}>
                      {(cat.services || []).length} services
                    </Text>
                  </TouchableOpacity>
                </View>
              ))}

              {categoryView === "services" && activeCategory && (activeCategory.services || []).map((svc, i) => {
                const isActive = job.service === svc.label;
                const isAutoSelected = isActive && autoSelected === svc.label;
                return (
                  <View
                    key={svc.id ?? i}
                    onLayout={(e) => { svcCardYRef.current[svc.label] = e.nativeEvent.layout.y; }}
                    style={{ width: "31%" }}>
                    <Animated.View style={isAutoSelected ? { transform: [{ scale: highlightPulseAnim }] } : undefined}>
                      <TouchableOpacity
                        style={[s.svcCard, { width: "100%" }, isActive && s.svcCardActive]}
                        onPress={() => { setJob({ ...job, service: svc.label }); setError(""); setAutoSelected(null); }}>
                        <Text style={s.svcEmoji}>{svc.emoji}</Text>
                        <Text style={[s.svcName, isActive && { color: "#f97316" }]}>{svc.label}</Text>
                      </TouchableOpacity>
                    </Animated.View>
                  </View>
                );
              })}
            </View>

            <Text style={s.fieldLabel}>STATE</Text>
            <TouchableOpacity style={lp.box} activeOpacity={0.8} onPress={() => openPicker("state")}>
              <Text style={[lp.boxTxt, !stateObj && lp.boxPh]} numberOfLines={1}>{stateObj ? stateObj.name : "Select state"}</Text>
              <Ionicons name="chevron-down" size={20} color="#0a0a0a" />
            </TouchableOpacity>

            {!stateObj && (
              <View style={lp.noteBox}>
                <Ionicons name="location" size={20} color="#f97316" />
                <Text style={lp.noteTxt}>Select your state and Zuno will detect your exact area automatically.</Text>
              </View>
            )}

            {locStatus === "detecting" && (
              <View style={lp.card}>
                <ActivityIndicator color="#f97316" />
                <Text style={lp.cardLoad}>Detecting your location...</Text>
              </View>
            )}

            {locStatus === "ok" && !!lgaObj && (
              <>
                <View style={lp.card}>
                  <View style={lp.pin}><Ionicons name="location" size={28} color="#f97316" /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={lp.cardTitle}>Location detected</Text>
                    {!!(commObj?.name || areaLabel) && (
                      <Text style={lp.cardRow}>📍 {commObj?.name || areaLabel}, {stateObj?.name}</Text>
                    )}
                    <Text style={lp.cardRow}>🏢 {lgaObj.name} LGA</Text>
                  </View>
                </View>
                <TouchableOpacity onPress={changeLocation} activeOpacity={0.7}>
                  <Text style={lp.change}>Change location</Text>
                </TouchableOpacity>
              </>
            )}

            {locStatus === "fallback" && !!stateObj && (
              <>
                {!!locMsg && (
                  <View style={lp.msgBox}>
                    <Text style={lp.msgTxt}>{locMsg}</Text>
                    {locDenied && (
                      <TouchableOpacity onPress={() => Linking.openSettings().catch(() => {})} style={{ marginTop: 8 }}>
                        <Text style={lp.change}>Open settings</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                <Text style={s.fieldLabel}>LOCAL GOVERNMENT (LGA)</Text>
                <TouchableOpacity style={lp.box} activeOpacity={0.8} onPress={() => openPicker("lga")}>
                  <Text style={[lp.boxTxt, !lgaObj && lp.boxPh]} numberOfLines={1}>{lgaObj ? lgaObj.name : "Select local government"}</Text>
                  <Ionicons name="chevron-down" size={20} color="#0a0a0a" />
                </TouchableOpacity>
                <Text style={s.fieldLabel}>NEIGHBORHOOD (OPTIONAL)</Text>
                <TouchableOpacity style={[lp.box, !lgaObj && lp.boxLocked]} activeOpacity={0.8} onPress={() => openPicker("comm")}>
                  <Text style={[lp.boxTxt, !commObj && lp.boxPh]} numberOfLines={1}>
                    {commObj ? commObj.name : lgaObj ? `All areas in ${lgaObj.name}` : "Select local government first"}
                  </Text>
                  <Ionicons name="chevron-down" size={20} color="#0a0a0a" />
                </TouchableOpacity>
                <Text style={lp.hintTxt}>Pick only your LGA to reach every artisan in it, or add a neighborhood for a specific area (e.g. Lekki Phase I).</Text>
              </>
            )}

            <NgPickerModal
              visible={picker !== null}
              title={picker === "state" ? "Select state" : picker === "lga" ? "Select local government" : "Select neighborhood"}
              placeholder={picker === "state" ? "Search state" : picker === "lga" ? "Search local government" : "Search neighborhood"}
              items={picker === "state" ? ngStates : picker === "lga" ? ngLgas : ngComms}
              selectedId={picker === "state" ? stateObj?.id : picker === "lga" ? lgaObj?.id : commObj?.id}
              busy={picker === "state" ? ngStates.length === 0 : picker === "lga" ? lgaLoading : ngBusy}
              serverSearch={picker === "comm"}
              query={pickerQ}
              onQuery={setPickerQ}
              topOption={picker === "comm" && lgaObj ? { label: `All areas in ${lgaObj.name}`, onPress: () => pickComm(null) } : undefined}
              emptyText={picker === "comm" ? `No neighborhood found. You can skip this and artisans across ${lgaObj?.name || "your LGA"} will be alerted.` : "No match. Check the spelling."}
              onClose={() => { setPicker(null); setPickerQ(""); }}
              onSelect={(it) => { if (picker === "state") pickState(it); else if (picker === "lga") pickLga(it); else pickComm(it); }}
            />

            {!!error && <Text style={s.errorTxt}>{error}</Text>}
            <TouchableOpacity style={s.btnOrange} onPress={() => { if (validateStep1()) setStep(2); }}>
              <Text style={s.btnOrangeTxt}>Continue →</Text>
            </TouchableOpacity>
          </>
        )}

        {/* ── STEP 2 ── */}
        {step === 2 && (
          <>
            <Text style={s.stepTitle}>Job Details</Text>
            <Text style={s.stepSub}>Tell the artisan exactly what you need done.</Text>
            <Text style={s.fieldLabel}>JOB TITLE</Text>
            <TextInput style={s.whiteInput} placeholder="e.g. Fix bedroom AC unit" placeholderTextColor="#aaa"
              value={job.title} onChangeText={v => { setJob({ ...job, title: v }); setError(""); }} />
            <Text style={s.fieldLabel}>DESCRIPTION (OPTIONAL)</Text>
            <TextInput style={[s.whiteInput, { height: 100, textAlignVertical: "top" }]}
              placeholder="Any extra details for the artisan..." placeholderTextColor="#aaa" multiline
              value={job.description} onChangeText={v => setJob({ ...job, description: v })} />
            <Text style={s.fieldLabel}>HOUSE NUMBER OR LANDMARK (OPTIONAL)</Text>
            <TextInput style={s.whiteInput} placeholder="e.g. 15 Admiralty Way, near the gate" placeholderTextColor="#aaa"
              value={job.location} onChangeText={v => setJob({ ...job, location: v })} />
            <Text style={s.fieldLabel}>YOUR BUDGET</Text>
            <View style={s.budgetRow}>
              <Text style={s.nairaSign}>₦</Text>
              <TextInput style={[s.whiteInput, { flex: 1, marginBottom: 0 }]}
                placeholder="Enter 0 if you want artisans to suggest a price"
                placeholderTextColor="#aaa" keyboardType="numeric"
                value={job.budget} onChangeText={v => setJob({ ...job, budget: v })} />
            </View>
            <Text style={s.fieldLabel}>YOUR NAME</Text>
            <TextInput style={s.whiteInput} placeholder="Your full name" placeholderTextColor="#aaa"
              value={job.name} onChangeText={v => { setJob({ ...job, name: v }); setError(""); }} />
            <Text style={s.fieldLabel}>PHONE NUMBER</Text>
            <TextInput style={s.whiteInput} placeholder="e.g. 08012345678" placeholderTextColor="#aaa"
              keyboardType="phone-pad" value={job.phone}
              onChangeText={v => { setJob({ ...job, phone: v }); setError(""); }} />
            {!!error && <Text style={s.errorTxt}>{error}</Text>}
            <TouchableOpacity style={[s.btnOrange, { marginTop: 16 }]} onPress={goToSchedule}>
              <Text style={s.btnOrangeTxt}>Continue →</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.backLink} onPress={() => { setStep(1); setError(""); }}>
              <Text style={s.backLinkTxt}>← Back</Text>
            </TouchableOpacity>
          </>
        )}

        {/* ── STEP 3 — SCHEDULE ── */}
        {step === 3 && (
          <>
            <Text style={s.stepTitle}>Plan Your Service</Text>
            <Text style={s.stepSub}>Choose how often you need this done — or keep it one-time.</Text>

            <Text style={s.fieldLabel}>HOW OFTEN DO YOU NEED THIS SERVICE?</Text>
            <View style={{ gap: 10, marginBottom: 20 }}>
              {FREQUENCIES.map(f => {
                const isActive = job.frequency ? job.frequency === f.value : f.value === "one_time";
                return (
                  <TouchableOpacity
                    key={f.value}
                    style={[s.freqBtn, isActive && s.freqBtnActive]}
                    activeOpacity={0.8}
                    onPress={() => { setJob({ ...job, frequency: f.value }); setError(""); }}
                  >
                    <View style={[s.freqRadio, isActive && s.freqRadioActive]}>
                      {isActive && <View style={s.freqRadioDot} />}
                    </View>
                    <Text style={[s.freqTxt, isActive && { color: "#fff", fontWeight: "800" }]}>{f.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {isRecurring && (
              <>
                <Text style={s.fieldLabel}>START DATE</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 10, paddingBottom: 8, marginBottom: 20 }}
                >
                  {dateOptions.map((d) => {
                    const iso = d.toISOString().slice(0, 10);
                    const isActive = job.scheduleDate === iso;
                    return (
                      <TouchableOpacity
                        key={iso}
                        style={[s.dateChip, isActive && s.dateChipActive]}
                        activeOpacity={0.8}
                        onPress={() => { setJob({ ...job, scheduleDate: iso }); setError(""); }}
                      >
                        <Text style={[s.dateChipDow, isActive && { color: "#fff" }]}>
                          {d.toLocaleDateString("en-NG", { weekday: "short" })}
                        </Text>
                        <Text style={[s.dateChipNum, isActive && { color: "#fff" }]}>{d.getDate()}</Text>
                        <Text style={[s.dateChipMon, isActive && { color: "#fff" }]}>
                          {d.toLocaleDateString("en-NG", { month: "short" })}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <Text style={s.fieldLabel}>PREFERRED TIME</Text>
                <View style={{ flexDirection: "row", gap: 10, marginBottom: 20 }}>
                  {TIME_SLOTS.map(t => {
                    const isActive = job.preferredTime === t;
                    return (
                      <TouchableOpacity
                        key={t}
                        style={[s.timeBtn, isActive && s.timeBtnActive]}
                        activeOpacity={0.8}
                        onPress={() => { setJob({ ...job, preferredTime: t }); setError(""); }}
                      >
                        <Text style={[s.timeBtnTxt, isActive && { color: "#fff", fontWeight: "800" }]}>{t}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={s.fieldLabel}>REMIND ME</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 24 }}>
                  {REMINDER_OPTIONS.map(r => {
                    const isActive = job.reminderTime === r.value;
                    return (
                      <TouchableOpacity
                        key={r.value}
                        style={[s.reminderChip, isActive && s.reminderChipActive]}
                        activeOpacity={0.8}
                        onPress={() => { setJob({ ...job, reminderTime: r.value }); setError(""); }}
                      >
                        <Text style={[s.reminderChipTxt, isActive && { color: "#fff", fontWeight: "800" }]}>{r.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            {!!error && <Text style={s.errorTxt}>{error}</Text>}
            <TouchableOpacity style={s.btnOrange} onPress={goToReview}>
              <Text style={s.btnOrangeTxt}>Review My Job →</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.backLink} onPress={() => { setStep(2); setError(""); }}>
              <Text style={s.backLinkTxt}>← Back</Text>
            </TouchableOpacity>
          </>
        )}

        {/* ── STEP 4 — REVIEW ── */}
        {step === 4 && (
          <>
            <Text style={s.stepTitle}>Review & Post</Text>
            <Text style={s.stepSub}>Confirm your job details before posting.</Text>
            {reviewRows.map(([label, value], i) => (
              <View key={i} style={s.reviewRow}>
                <Text style={s.reviewLabel}>{label}</Text>
                <Text style={s.reviewValue}>{value}</Text>
              </View>
            ))}

            <View style={s.alertNote}>
              {isRecurring ? (
                <Text style={s.alertNoteTxt}>
                  🔔 We'll notify verified artisans in{" "}
                  <Text style={{ color: "#fff", fontWeight: "700" }}>{job.lga || "your area"}</Text> closer to your scheduled date, and remind you beforehand so you never miss a service.
                </Text>
              ) : (
                <Text style={s.alertNoteTxt}>
                  🔔 Once you post, verified artisans near you in{" "}
                  <Text style={{ color: "#fff", fontWeight: "700" }}>{job.lga || "your area"}</Text> will receive an instant live alert. The alert repeats every 5 minutes until an artisan accepts.
                </Text>
              )}
            </View>

            <TouchableOpacity style={s.paymentCautionCard} onPress={() => setShowPaymentSafety(true)} activeOpacity={0.85}>
              <View style={s.paymentCautionShield}>
                <Ionicons name="shield-checkmark" size={18} color="#f97316" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.paymentCautionTitle}>Payment Safety Caution</Text>
                <Text style={s.paymentCautionTxt}>
                  Only pay <Text style={{ fontWeight: "800", color: "#fff" }}>50% upfront.</Text> Confirm job is complete before paying the balance.{"  "}
                  <Text style={{ color: "#f97316" }}>Read more →</Text>
                </Text>
              </View>
            </TouchableOpacity>

            {!!error && <Text style={s.errorTxt}>{error}</Text>}
            <TouchableOpacity style={s.btnOrange} onPress={handleSubmit} disabled={loading} activeOpacity={0.85}>
              {loading ? <ActivityIndicator color="#fff" /> : (
                <Text style={s.btnOrangeTxt}>
                  {isRecurring ? "Schedule This Job 📅" : "Post Job — It's Free 🚀"}
                </Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={s.backLink} onPress={() => { setStep(3); setError(""); }}>
              <Text style={s.backLinkTxt}>← Edit Schedule</Text>
            </TouchableOpacity>
          </>
          )}
      </ScrollView>
      </View>
    </View>
  );
}

// ─── Location picker styles ───────────────────────────────────────────────────
const lp = StyleSheet.create({
  box:         { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fff", borderRadius: 12, paddingHorizontal: 15, paddingVertical: 16, marginBottom: 16, borderWidth: 2, borderColor: "rgba(249,115,22,0.45)" },
  boxLocked:   { opacity: 0.55 },
  boxTxt:      { flex: 1, color: "#0a0a0a", fontSize: 16, fontWeight: "800", marginRight: 8 },
  boxPh:       { color: "#6b6b6b", fontWeight: "700" },
  noteBox:     { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "rgba(249,115,22,0.10)", borderRadius: 12, padding: 14, marginBottom: 18, borderWidth: 1, borderColor: "rgba(249,115,22,0.35)" },
  noteTxt:     { flex: 1, color: "#fff", fontSize: 13.5, fontWeight: "700", lineHeight: 19 },
  card:        { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: "#141414", borderRadius: 16, padding: 16, marginBottom: 10, borderWidth: 1.5, borderColor: "rgba(249,115,22,0.6)" },
  pin:         { width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(249,115,22,0.12)", alignItems: "center", justifyContent: "center" },
  cardLoad:    { color: "#fff", fontSize: 15, fontWeight: "700", marginLeft: 12 },
  cardTitle:   { color: "#fff", fontSize: 17, fontWeight: "900", marginBottom: 6 },
  cardRow:     { color: "#fff", fontSize: 15, fontWeight: "600", marginTop: 3 },
  change:      { color: "#f97316", fontSize: 15, fontWeight: "800", textDecorationLine: "underline", marginBottom: 18, paddingVertical: 4, alignSelf: "flex-start" },
  msgBox:      { backgroundColor: "rgba(249,115,22,0.10)", borderRadius: 12, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: "rgba(249,115,22,0.35)" },
  msgTxt:      { color: "#fff", fontSize: 13.5, fontWeight: "600", lineHeight: 20 },
  hintTxt:     { color: "#aaa", fontSize: 12.5, lineHeight: 18, marginTop: -8, marginBottom: 18 },
  modalRoot:   { flex: 1, backgroundColor: "#fff", paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 10 : 54 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingBottom: 12 },
  modalTitle:  { color: "#0a0a0a", fontSize: 20, fontWeight: "900" },
  modalClose:  { width: 38, height: 38, borderRadius: 19, backgroundColor: "#f0f0f0", alignItems: "center", justifyContent: "center" },
  searchWrap:  { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 18, marginBottom: 8, paddingHorizontal: 14, borderRadius: 14, borderWidth: 2, borderColor: "#f97316", backgroundColor: "#fff" },
  searchInput: { flex: 1, color: "#0a0a0a", fontSize: 16, fontWeight: "700", paddingVertical: 13 },
  item:        { paddingHorizontal: 22, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#eee" },
  itemSel:     { backgroundColor: "#fff1ea" },
  itemTxt:     { color: "#0a0a0a", fontSize: 16, fontWeight: "700" },
  itemTxtSel:  { color: "#c93d00", fontWeight: "900" },
  itemAll:     { paddingHorizontal: 22, paddingVertical: 16, borderBottomWidth: 2, borderBottomColor: "#e2e2e2", backgroundColor: "#fafafa" },
  itemAllTxt:  { color: "#0a0a0a", fontSize: 16, fontWeight: "900" },
  emptyTxt:    { color: "#333", fontSize: 14, fontWeight: "600", lineHeight: 21, padding: 22 },
});

// ─── Payment Safety Styles

const dz = StyleSheet.create({
  center:          { alignItems: "center", justifyContent: "center", padding: 28 },
  ring:            { width: 120, height: 120, borderRadius: 60, borderWidth: 3, borderColor: "#f97316", alignItems: "center", justifyContent: "center", backgroundColor: "rgba(249,115,22,0.06)", marginBottom: 24 },
  title:           { color: "#fff", fontSize: 20, fontWeight: "900", textAlign: "center", marginBottom: 8 },
  sub:             { color: "#888", fontSize: 14, textAlign: "center", lineHeight: 21, marginBottom: 20 },
  btn:             { alignSelf: "stretch", backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 10 },
  btnTxt:          { color: "#fff", fontWeight: "900", fontSize: 16 },
  btnOutline:      { alignSelf: "stretch", borderWidth: 1.5, borderColor: "#f97316", borderRadius: 14, paddingVertical: 15, alignItems: "center", marginTop: 10 },
  btnOutlineTxt:   { color: "#f97316", fontWeight: "800", fontSize: 15 },
  top:             { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 50, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#1a1a1a" },
  count:           { color: "#fff", fontSize: 18, fontWeight: "900", marginBottom: 6 },
  covered:         { color: "#f97316", fontSize: 12, marginBottom: 10 },
  card:            { backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424", borderRadius: 16, padding: 14, marginTop: 10 },
  cardTop:         { flexDirection: "row", gap: 12 },
  avatar:          { width: 52, height: 52, borderRadius: 26 },
  avatarFb:        { backgroundColor: "#333", alignItems: "center", justifyContent: "center" },
  nameRow:         { flexDirection: "row", alignItems: "center", gap: 6 },
  name:            { color: "#fff", fontWeight: "800", fontSize: 15, flexShrink: 1 },
  dot:             { width: 9, height: 9, borderRadius: 5, backgroundColor: "#22c55e" },
  trade:           { color: "#f97316", fontSize: 12, fontWeight: "600", marginTop: 1 },
  meta:            { color: "#999", fontSize: 12, marginTop: 3 },
  more:            { color: "#aaa", fontSize: 12.5, lineHeight: 19, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#232323" },
  btnRow:          { flexDirection: "row", gap: 10, marginTop: 12 },
  btnSecondary:    { flex: 1, borderWidth: 1, borderColor: "#333", borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  btnSecondaryTxt: { color: "#ccc", fontWeight: "700", fontSize: 13 },
  btnPrimary:      { flex: 1, backgroundColor: "#f97316", borderRadius: 12, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  btnPrimaryTxt:   { color: "#fff", fontWeight: "800", fontSize: 13 },
  offDot:          { width: 9, height: 9, borderRadius: 5, backgroundColor: "#666" },
  offlineHead:     { color: "#fff", fontSize: 18, fontWeight: "900", textDecorationLine: "underline", letterSpacing: 1, marginTop: 22 },
  offlineSub:      { color: "#888", fontSize: 13, marginTop: 4, marginBottom: 4 },
  offlineBadge:    { alignSelf: "flex-start", backgroundColor: "rgba(120,120,120,0.2)", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, marginTop: 6, borderWidth: 1, borderColor: "#555" },
  offlineBadgeTxt: { color: "#bbb", fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  subBar:          { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#1a1a1a" },
  homePill:        { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#f97316", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  homePillTxt:     { color: "#fff", fontWeight: "800", fontSize: 14 },
  updatedTxt:      { color: "#888", fontSize: 12, flexShrink: 1, marginLeft: 12 },
  fab:             { position: "absolute", right: 16, bottom: 24, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#f97316", borderRadius: 30, paddingHorizontal: 20, paddingVertical: 15, elevation: 10, shadowColor: "#f97316", shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  fabTxt:          { color: "#fff", fontWeight: "900", fontSize: 15 },
  otherWrap:       { marginTop: 22, paddingTop: 18, borderTopWidth: 1, borderTopColor: "#222" },
    wideWrap:        { marginTop: 22, paddingTop: 18, borderTopWidth: 1, borderTopColor: "#222" },
  otherTitle:      { color: "#fff", fontSize: 16, fontWeight: "900" },
  otherSub:        { color: "#888", fontSize: 13, marginTop: 4, marginBottom: 12, lineHeight: 19 },
  chipRow:         { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip:            { backgroundColor: "#141414", borderWidth: 1, borderColor: "#333", borderRadius: 22, paddingHorizontal: 14, paddingVertical: 10 },
  chipTxt:         { color: "#fff", fontSize: 13.5, fontWeight: "700" },
});

const ps = StyleSheet.create({
  overlay:     { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.75)" },
  sheet:       { backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 40, maxHeight: "90%" },
  handle:      { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  closeBtn:    { position: "absolute", top: 20, right: 20, width: 34, height: 34, borderRadius: 17, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center", zIndex: 10 },
  headerRow:   { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  shieldIcon:  { width: 38, height: 38, borderRadius: 10, backgroundColor: "rgba(249,115,22,0.1)", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(249,115,22,0.25)" },
  headerTitle: { color: "#fff", fontSize: 20, fontWeight: "900" },
  headerSub:   { color: "#666", fontSize: 13, lineHeight: 20, marginBottom: 20 },
  ruleCard:    { flexDirection: "row", gap: 12, backgroundColor: "#161616", borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: "#232323" },
  ruleIcon:    { fontSize: 20, marginTop: 2 },
  ruleTitle:   { color: "#f97316", fontSize: 13, fontWeight: "800", marginBottom: 4 },
  ruleBold:    { fontWeight: "900", color: "#fff" },
  ruleTxt:     { color: "#888", fontSize: 13, lineHeight: 19 },
  disclaimerTxt: { color: "#444", fontSize: 12, lineHeight: 18, textAlign: "center", marginVertical: 16, paddingHorizontal: 4 },
  termsLink:   { color: "#f97316", fontSize: 14, fontWeight: "700" },
  gotItBtn:    { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 12, shadowColor: "#f97316", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 },
  gotItTxt:    { color: "#fff", fontWeight: "900", fontSize: 16 },
  growCard:        { flexDirection: "row", gap: 12, backgroundColor: "#140a00", borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: "rgba(249,115,22,0.3)" },
  growTitle:       { color: "#f97316", fontSize: 13, fontWeight: "800", marginBottom: 4 },
  growClosingLine: { color: "rgba(249,115,22,0.7)", fontSize: 12, fontStyle: "italic", lineHeight: 18, marginTop: 10 },
});

// ─── Terms WebView Styles ─────────────────────────────────────────────────────
const tw = StyleSheet.create({
  sheet:      { flex: 1, backgroundColor: "#111", marginTop: 60, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: "hidden" },
  topRow:     { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingTop: 12, paddingBottom: 8 },
  handle:     { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2 },
  closeBtn:   { position: "absolute", right: 16, top: 8, width: 34, height: 34, borderRadius: 17, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center" },
  title:      { color: "#fff", fontSize: 16, fontWeight: "800", textAlign: "center", paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#1a1a1a" },
  loadingBox: { position: "absolute", top: "50%", left: 0, right: 0, alignItems: "center", gap: 12, zIndex: 5 },
  loadingTxt: { color: "#555", fontSize: 14 },
});

// ─── View Profile Styles ──────────────────────────────────────────────────────
const vp = StyleSheet.create({
  overlay:        { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.8)" },
  sheet:          { backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 44, maxHeight: "90%" },
  handle:         { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  closeBtn:       { position: "absolute", top: 20, right: 20, width: 34, height: 34, borderRadius: 17, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center", zIndex: 10 },
  photoWrap:      { borderRadius: 18, overflow: "hidden", marginBottom: 16, position: "relative" },
  photo:          { width: "100%", height: 240, backgroundColor: "#1a1a1a" },
  photoFallback:  { alignItems: "center", justifyContent: "center" },
  onWayBadge:     { position: "absolute", bottom: 12, right: 12, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(34,197,94,0.9)", borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5 },
  onWayDot:       { width: 7, height: 7, borderRadius: 3.5, backgroundColor: "#fff" },
  onWayTxt:       { color: "#fff", fontSize: 12, fontWeight: "800" },
  name:           { color: "#fff", fontSize: 22, fontWeight: "900", marginBottom: 4 },
  category:       { color: "#f97316", fontSize: 14, fontWeight: "700", marginBottom: 4 },
  lga:            { color: "#888", fontSize: 13, marginBottom: 16 },
  statsRow:       { flexDirection: "row", backgroundColor: "#161616", borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: "#222" },
  statBox:        { flex: 1, alignItems: "center" },
  statDivider:    { width: 1, backgroundColor: "#2a2a2a" },
  statNum:        { fontSize: 22, fontWeight: "900", marginBottom: 3 },
  statLbl:        { color: "#555", fontSize: 11, fontWeight: "600" },
  verifiedRow:    { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 14 },
  verifiedTxt:    { color: "#22c55e", fontSize: 13, fontWeight: "700" },
  payReminder:    { flexDirection: "row", alignItems: "flex-start", backgroundColor: "rgba(245,158,11,0.07)", borderRadius: 12, padding: 14, marginBottom: 20, borderWidth: 1, borderColor: "rgba(245,158,11,0.2)" },
  payReminderTxt: { color: "#aaa", fontSize: 13, lineHeight: 20, flex: 1 },
  closeSheetBtn:    { borderRadius: 14, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: "#2a2a2a" },
  closeSheetBtnTxt: { color: "#666", fontWeight: "700", fontSize: 15 },
});

// ─── Cancel & Find Another Styles ─────────────────────────────────────────────
const cfa = StyleSheet.create({
  overlay:           { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.8)" },
  sheet:             { backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 44 },
  handle:            { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  title:             { color: "#fff", fontSize: 20, fontWeight: "900", marginBottom: 6 },
  sub:               { color: "#666", fontSize: 13, lineHeight: 20, marginBottom: 20 },
  reasonBtn:         { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#161616", borderRadius: 14, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: "#232323" },
  reasonBtnActive:   { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  reasonRadio:       { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#333", alignItems: "center", justifyContent: "center" },
  reasonRadioActive: { borderColor: "#f97316" },
  reasonRadioDot:    { width: 10, height: 10, borderRadius: 5, backgroundColor: "#f97316" },
  reasonTxt:         { color: "#888", fontSize: 14 },
  confirmBtn:        { backgroundColor: "#ef4444", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 12, marginBottom: 8 },
  confirmBtnOff:     { backgroundColor: "#2a2a2a" },
  confirmBtnTxt:     { color: "#fff", fontWeight: "800", fontSize: 15 },
  keepBtn:           { paddingVertical: 14, alignItems: "center" },
  keepBtnTxt:        { color: "#555", fontSize: 14 },
});

// ─── Job Live Styles ──────────────────────────────────────────────────────────
const jl = StyleSheet.create({
  topBar:            { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 50, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: "#1a1a1a" },
  topTitle:          { color: "#fff", fontSize: 16, fontWeight: "800" },
  liveBadge:         { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(239,68,68,0.12)", borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)" },
  liveDot:           { width: 7, height: 7, borderRadius: 3.5, backgroundColor: "#ef4444" },
  liveTxt:           { color: "#ef4444", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  heroBanner:        { alignItems: "center", paddingVertical: 24, paddingHorizontal: 16 },
  heroLabel:         { color: "#22c55e", fontSize: 12, fontWeight: "800", letterSpacing: 1.5, marginBottom: 6 },
  heroTitle:         { color: "#fff", fontSize: 28, fontWeight: "900", letterSpacing: -0.5, marginBottom: 6, textAlign: "center" },
  heroSub:           { color: "#666", fontSize: 14 },
  photoCard:         { marginHorizontal: 16, borderRadius: 20, overflow: "hidden", marginBottom: 14, position: "relative" },
  heroPhoto:         { width: "100%", height: 220, backgroundColor: "#1a1a1a" },
  heroPhotoFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#1e1e1e" },
  photoOverlay:      { position: "absolute", bottom: 0, left: 0, right: 0, flexDirection: "row", alignItems: "flex-end", padding: 14, backgroundColor: "rgba(0,0,0,0.55)" },
  photoName:         { color: "#fff", fontSize: 20, fontWeight: "900" },
  photoCategory:     { color: "rgba(255,255,255,0.7)", fontSize: 13 },
  onWayChip:         { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#22c55e", borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5 },
  onWayDot:          { width: 6, height: 6, borderRadius: 3, backgroundColor: "#fff" },
  onWayTxt:          { color: "#fff", fontSize: 12, fontWeight: "800" },
  statsRow:          { flexDirection: "row", marginHorizontal: 16, backgroundColor: "#141414", borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: "#1e1e1e" },
  statBox:           { flex: 1, alignItems: "center" },
  statDivider:       { width: 1, backgroundColor: "#252525" },
  statNum:           { fontSize: 22, fontWeight: "900", marginBottom: 3 },
  statLbl:           { color: "#444", fontSize: 11, fontWeight: "600" },
  payReminder:       { flexDirection: "row", alignItems: "flex-start", marginHorizontal: 16, backgroundColor: "rgba(245,158,11,0.06)", borderRadius: 14, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: "rgba(245,158,11,0.18)" },
  payReminderTxt:    { color: "#aaa", fontSize: 13, lineHeight: 21, flex: 1 },
  actionsWrap:       { paddingHorizontal: 16, gap: 10 },
  chatPrimaryBtn:    { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 17, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, shadowColor: "#f97316", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 },
  chatPrimaryBtnTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
  profileBtn:        { backgroundColor: "#161616", borderRadius: 14, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: "#f97316" },
  profileBtnTxt:     { color: "#f97316", fontWeight: "800", fontSize: 15 },
  cancelFindBtn:     { backgroundColor: "rgba(239,68,68,0.06)", borderRadius: 14, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: "rgba(239,68,68,0.25)" },
  cancelFindBtnTxt:  { color: "#ef4444", fontWeight: "700", fontSize: 14 },
  homeBtn:           { borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: "#1e1e1e" },
  homeBtnTxt:        { color: "#444", fontWeight: "600", fontSize: 14 },
  ratingNote:        { flexDirection: "row", alignItems: "flex-start", marginHorizontal: 16, marginTop: 16, backgroundColor: "rgba(249,115,22,0.06)", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "rgba(249,115,22,0.15)" },
  ratingNoteTxt:     { color: "#f97316", fontSize: 13, lineHeight: 20, flex: 1 },
  keepOpenNote:      { color: "#333", fontSize: 12, textAlign: "center", marginTop: 10, marginBottom: 4 },
});

// ─── Expired Styles ───────────────────────────────────────────────────────────
const exp = StyleSheet.create({
  iconRing:    { width: 90, height: 90, borderRadius: 45, backgroundColor: "rgba(239,68,68,0.08)", borderWidth: 2, borderColor: "rgba(239,68,68,0.2)", alignItems: "center", justifyContent: "center", marginBottom: 18 },
  badge:       { backgroundColor: "rgba(239,68,68,0.08)", borderRadius: 100, paddingHorizontal: 14, paddingVertical: 5, marginBottom: 14, borderWidth: 1, borderColor: "rgba(239,68,68,0.15)" },
  badgeTxt:    { color: "rgba(255,100,100,0.85)", fontSize: 10, fontWeight: "800", letterSpacing: 1.4 },
  title:       { color: "#fff", fontSize: 24, fontWeight: "900", letterSpacing: -0.5, textAlign: "center", lineHeight: 32, marginBottom: 10 },
  sub:         { color: "#888", fontSize: 13, lineHeight: 21, textAlign: "center", maxWidth: 290 },
  nudgeBox:    { flexDirection: "row", gap: 12, alignItems: "flex-start", backgroundColor: "rgba(249,115,22,0.06)", borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: "rgba(249,115,22,0.18)" },
  nudgeTitle:  { color: "#f97316", fontSize: 12, fontWeight: "700", marginBottom: 4 },
  nudgeTxt:    { color: "#888", fontSize: 12, lineHeight: 18 },
  card:        { backgroundColor: "#161616", borderRadius: 20, padding: 18, marginBottom: 12, borderWidth: 1, borderColor: "#222" },
  cardLabel:   { color: "rgba(255,255,255,0.3)", fontSize: 10, fontWeight: "800", letterSpacing: 1.4, marginBottom: 14 },
  retryBtn:    { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10, shadowColor: "#f97316", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 },
  retryBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 15 },
  nearbyBtn:   { backgroundColor: "rgba(255,255,255,0.04)", borderRadius: 14, paddingVertical: 15, alignItems: "center", marginBottom: 10, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)" },
  nearbyBtnTxt:{ color: "#fff", fontWeight: "700", fontSize: 14 },
  waBtn:       { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "rgba(37,211,102,0.07)", borderRadius: 14, paddingVertical: 15, borderWidth: 1, borderColor: "rgba(37,211,102,0.2)" },
  waBtnTxt:    { color: "#25D366", fontWeight: "700", fontSize: 14 },
  tipBox:      { flexDirection: "row", gap: 14, backgroundColor: "rgba(249,115,22,0.04)", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "rgba(249,115,22,0.1)", alignItems: "flex-start", marginBottom: 4 },
  tipIcon:     { width: 36, height: 36, borderRadius: 10, backgroundColor: "rgba(249,115,22,0.1)", borderWidth: 1, borderColor: "rgba(249,115,22,0.15)", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  tipTitle:    { color: "rgba(255,255,255,0.8)", fontWeight: "700", fontSize: 12, marginBottom: 5 },
  tipTxt:      { color: "#888", fontSize: 12, lineHeight: 18 },
});

// ─── Rating Modal Styles ──────────────────────────────────────────────────────
const rm = StyleSheet.create({
  overlay:          { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.75)" },
  sheet:            { backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 28, paddingBottom: 44 },
  handle:           { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  title:            { color: "#fff", fontSize: 22, fontWeight: "900", textAlign: "center", marginBottom: 6 },
  sub:              { color: "#888", fontSize: 15, textAlign: "center", lineHeight: 22, marginBottom: 4 },
  artisanHighlight: { color: "#f97316", fontWeight: "800" },
  ratingLabel:      { color: "#f59e0b", fontSize: 16, fontWeight: "700", textAlign: "center", marginBottom: 8 },
  commentInput:     { backgroundColor: "#1a1a1a", borderRadius: 12, padding: 14, color: "#fff", fontSize: 15, borderWidth: 1, borderColor: "#252525", marginBottom: 16, minHeight: 80, textAlignVertical: "top" },
  submitBtn:        { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10 },
  submitBtnOff:     { backgroundColor: "#252525" },
  submitBtnTxt:     { color: "#fff", fontWeight: "800", fontSize: 16 },
  skipBtn:          { paddingVertical: 12, alignItems: "center" },
  skipBtnTxt:       { color: "#444", fontSize: 14 },
  successBox:       { alignItems: "center", gap: 12, paddingVertical: 20 },
  successIcon:      { width: 88, height: 88, borderRadius: 44, backgroundColor: "rgba(245,158,11,0.12)", alignItems: "center", justifyContent: "center" },
  successTitle:     { color: "#fff", fontSize: 24, fontWeight: "900" },
  successSub:       { color: "#888", fontSize: 14, lineHeight: 22, textAlign: "center" },
  doneBtn:          { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 14, paddingHorizontal: 48, marginTop: 8 },
  doneBtnTxt:       { color: "#fff", fontWeight: "800", fontSize: 16 },
});

// ─── Main Styles ──────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:                 { flex: 1, backgroundColor: "#0a0a0a" },
  centeredScreen:       { flex: 1, backgroundColor: "#0a0a0a", justifyContent: "center", alignItems: "center", padding: 28 },
  topBar:               { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 50, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: "#1a1a1a" },
  backBtn:              { width: 36, height: 36, borderRadius: 18, backgroundColor: "#1a1a1a", alignItems: "center", justifyContent: "center" },
  topBarTitle:          { color: "#fff", fontSize: 17, fontWeight: "800" },
  topBarLogo:           { color: "#fff", fontSize: 20, fontWeight: "900" },
  stepBar:              { flexDirection: "row", justifyContent: "center", alignItems: "flex-start", padding: 16, backgroundColor: "#111", borderWidth: 1, borderColor: "#1e1e1e", borderRadius: 14, margin: 16, marginTop: 12, gap: 0 },
  stepCircle:           { width: 34, height: 34, borderRadius: 17, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#2a2a2a" },
  stepCircleActive:     { backgroundColor: "#f97316", borderColor: "#f97316" },
  stepNum:              { color: "#fff", fontWeight: "900", fontSize: 14 },
  stepLbl:              { color: "#444", fontSize: 11, marginTop: 4, textAlign: "center" },
  stepLine:             { width: 34, height: 2, backgroundColor: "#1e1e1e", marginHorizontal: 6, marginBottom: 14 },
  stepLineActive:       { backgroundColor: "#f97316" },
  content:              { paddingHorizontal: 16, paddingBottom: 40 },
  stepTitle:            { color: "#fff", fontSize: 22, fontWeight: "900", marginBottom: 4 },
  stepSub:              { color: "#555", fontSize: 14, marginBottom: 20 },
  svcGrid:              { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 24 },
  svcCard:              { backgroundColor: "#141414", borderRadius: 14, paddingVertical: 18, paddingHorizontal: 8, alignItems: "center", borderWidth: 1, borderColor: "#202020" },
  svcCardActive:        { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  svcEmoji:             { fontSize: 32, marginBottom: 10 },
  svcName:              { color: "#fff", fontSize: 13, textAlign: "center", fontWeight: "800" },
  fieldLabel:           { color: "#555", fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginBottom: 8, marginTop: 4 },
  whiteInput:           { backgroundColor: "#fff", borderRadius: 12, padding: 15, color: "#000", fontSize: 15, marginBottom: 16, borderWidth: 1, borderColor: "#e5e5e5" },
  budgetRow:            { flexDirection: "row", alignItems: "center", backgroundColor: "#fff", borderRadius: 12, paddingLeft: 14, marginBottom: 16, borderWidth: 1, borderColor: "#e5e5e5" },
  nairaSign:            { color: "#f97316", fontSize: 18, fontWeight: "800", marginRight: 4 },
  lgaGrid:              { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 24 },
  lgaBtn:               { backgroundColor: "#141414", borderRadius: 14, paddingVertical: 20, paddingHorizontal: 10, width: "48%", alignItems: "center", borderWidth: 1, borderColor: "#333" },
  lgaBtnActive:         { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  lgaBtnTxt:            { color: "#fff", fontSize: 16, fontWeight: "700" },
  btnOrange:            { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 17, alignItems: "center", marginBottom: 12, shadowColor: "#f97316", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 5 },
  btnOrangeTxt:         { color: "#fff", fontWeight: "900", fontSize: 16 },
  btnOutline:           { borderRadius: 14, paddingVertical: 16, alignItems: "center", borderWidth: 1.5, borderColor: "#f97316" },
  btnOutlineTxt:        { color: "#f97316", fontWeight: "700", fontSize: 15 },
  backLink:             { paddingVertical: 14, alignItems: "center" },
  backLinkTxt:          { color: "#555", fontSize: 15 },
  errorTxt:             { color: "#ef4444", fontSize: 13, textAlign: "center", marginBottom: 12, backgroundColor: "rgba(239,68,68,0.06)", borderRadius: 10, padding: 12, borderWidth: 1, borderColor: "rgba(239,68,68,0.18)" },
  reviewRow:            { flexDirection: "row", justifyContent: "space-between", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#141414" },
  reviewLabel:          { color: "#555", fontSize: 14 },
  reviewValue:          { color: "#fff", fontSize: 14, fontWeight: "700", maxWidth: "55%", textAlign: "right" },
  alertNote:            { backgroundColor: "#141414", borderRadius: 12, padding: 14, marginVertical: 16, borderWidth: 1, borderColor: "#f97316" },
  alertNoteTxt:         { color: "#888", fontSize: 13, lineHeight: 20 },
  paymentCautionCard:   { flexDirection: "row", alignItems: "flex-start", gap: 12, backgroundColor: "rgba(249,115,22,0.06)", borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: "rgba(249,115,22,0.2)" },
  paymentCautionShield: { width: 34, height: 34, borderRadius: 10, backgroundColor: "rgba(249,115,22,0.12)", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  paymentCautionTitle:  { color: "#f97316", fontSize: 13, fontWeight: "800", marginBottom: 3 },
  paymentCautionTxt:    { color: "#777", fontSize: 13, lineHeight: 19 },
  lgaBadge:             { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(249,115,22,0.08)", borderRadius: 100, paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1, borderColor: "rgba(249,115,22,0.2)", marginBottom: 24 },
  lgaBadgeTxt:          { color: "#f97316", fontSize: 13, fontWeight: "700" },
  countdownRing:        { width: 210, height: 210, borderRadius: 105, borderWidth: 5, borderColor: "#f97316", alignItems: "center", justifyContent: "center", marginBottom: 28, backgroundColor: "rgba(249,115,22,0.04)", shadowColor: "#f97316", shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.2, shadowRadius: 20, elevation: 8 },
  countdownInner:       { alignItems: "center" },
  countdownTime:        { color: "#fff", fontSize: 52, fontWeight: "900", letterSpacing: -1 },
  countdownLbl:         { color: "#555", fontSize: 11, letterSpacing: 1.2, marginTop: 4, textTransform: "uppercase" } as any,
  scanTitle:            { color: "#fff", fontSize: 20, fontWeight: "900", marginBottom: 6, textAlign: "center" },
  scanSub:              { color: "#666", textAlign: "center", marginBottom: 8, fontSize: 13 },
  notifyBox:            { backgroundColor: "#141414", borderRadius: 16, padding: 20, width: "100%", alignItems: "center", marginBottom: 12, borderWidth: 1, borderColor: "#1e1e1e" },
  notifyNum:            { color: "#f97316", fontSize: 48, fontWeight: "900" },
  notifyLbl:            { color: "#555", fontSize: 13, marginTop: 2 },
  onlineBox:            { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(34,197,94,0.08)", borderRadius: 100, paddingHorizontal: 16, paddingVertical: 8, borderWidth: 1, borderColor: "rgba(34,197,94,0.2)", marginBottom: 16 },
  onlineDot:            { width: 8, height: 8, borderRadius: 4, backgroundColor: "#22c55e" },
  onlineTxt:            { color: "#22c55e", fontSize: 13, fontWeight: "700" },
  cancelBtn:            { paddingVertical: 14, paddingHorizontal: 30, borderRadius: 12, borderWidth: 1, borderColor: "#252525" },
  cancelBtnTxt:         { color: "#555", fontSize: 15 },
  cancelConfirmTitle:   { color: "#fff", fontSize: 20, fontWeight: "900", textAlign: "center", marginBottom: 10 },
  cancelConfirmSub:     { color: "#555", fontSize: 14, textAlign: "center", lineHeight: 22, marginBottom: 28 },
  cancelledIconBox:     { width: 100, height: 100, borderRadius: 50, backgroundColor: "rgba(239,68,68,0.08)", alignItems: "center", justifyContent: "center", marginBottom: 20, borderWidth: 2, borderColor: "rgba(239,68,68,0.25)" },
  cancelledTitle:       { color: "#fff", fontSize: 24, fontWeight: "900", marginBottom: 8, textAlign: "center" },
  cancelledSub:         { color: "#555", fontSize: 14, textAlign: "center", lineHeight: 22, marginBottom: 20 },
  cancelledReasonBox:   { width: "100%", backgroundColor: "#141414", borderRadius: 14, padding: 16, marginBottom: 28, borderWidth: 1, borderColor: "#252525" },
  cancelledReasonLabel: { color: "#444", fontSize: 10, fontWeight: "800", letterSpacing: 1.2, marginBottom: 6 },
  cancelledReasonTxt:   { color: "#f97316", fontSize: 14, lineHeight: 22, fontStyle: "italic" },
  nearbyWrap:           { width: "100%", marginBottom: 16 },
  nearbyTitle:          { color: "#fff", fontSize: 15, fontWeight: "900", marginBottom: 12 },
  nearbyCard:           { width: 84, alignItems: "center", gap: 6 },
  nearbyRing:           { width: 68, height: 68, borderRadius: 34, borderWidth: 2.5, padding: 2, position: "relative" },
  nearbyImg:            { width: "100%", height: "100%", borderRadius: 32 },
  nearbyImgFallback:    { backgroundColor: "#1a1a1a", alignItems: "center", justifyContent: "center" },
  nearbyDot:            { position: "absolute", bottom: 1, right: 1, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: "#0a0a0a" },
  nearbyName:           { color: "#fff", fontSize: 13, fontWeight: "900", textAlign: "center", width: 82 },
  nearbyMetaPill:       { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(249,115,22,0.15)", borderRadius: 100, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: "rgba(249,115,22,0.4)" },
  nearbyMetaTxt:        { color: "#f97316", fontSize: 11, fontWeight: "900" },
  nearbyDistTxt:        { color: "#fff", fontSize: 11, fontWeight: "800" },
  postSearchWrap:       { marginBottom: 16 },
  postSearchBar:        { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#141414", borderRadius: 14, borderWidth: 1, borderColor: "#2a2a2a", paddingHorizontal: 12, paddingVertical: 12 },
  postSearchInput:      { flex: 1, color: "#fff", fontSize: 14 },
  postSearchDropdown:   { backgroundColor: "#141414", borderRadius: 14, borderWidth: 1, borderColor: "#2a2a2a", marginTop: 6, overflow: "hidden" },
  postSearchItem:       { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#1e1e1e" },
  postSearchItemTxt:    { flex: 1, color: "#fff", fontSize: 14, fontWeight: "600" },
  freqBtn:              { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#141414", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "#232323" },
  freqBtnActive:        { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  freqRadio:            { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#333", alignItems: "center", justifyContent: "center" },
  freqRadioActive:      { borderColor: "#f97316" },
  freqRadioDot:         { width: 10, height: 10, borderRadius: 5, backgroundColor: "#f97316" },
  freqTxt:              { color: "#888", fontSize: 14 },
  dateChip:             { width: 62, alignItems: "center", backgroundColor: "#141414", borderRadius: 14, paddingVertical: 12, borderWidth: 1, borderColor: "#232323" },
  dateChipActive:       { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  dateChipDow:          { color: "#555", fontSize: 11, fontWeight: "700", marginBottom: 4 },
  dateChipNum:          { color: "#fff", fontSize: 18, fontWeight: "900" },
  dateChipMon:          { color: "#555", fontSize: 11, fontWeight: "700", marginTop: 2 },
  timeBtn:              { flex: 1, alignItems: "center", backgroundColor: "#141414", borderRadius: 14, paddingVertical: 16, borderWidth: 1, borderColor: "#232323" },
  timeBtnActive:        { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  timeBtnTxt:           { color: "#888", fontSize: 14 },
  reminderChip:         { backgroundColor: "#141414", borderRadius: 100, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: "#232323" },
  reminderChipActive:   { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  reminderChipTxt:      { color: "#888", fontSize: 13 },
});