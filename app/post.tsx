import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Linking,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import WebView from "react-native-webview";
import { io as socketIO } from "socket.io-client";

const API        = "https://zuno.ng/api";
const SOCKET_URL = "https://zuno.ng";
const SUPPORT_WA = "2349164096900";
const TERMS_URL  = "https://zuno.ng/terms";

// ─── Category matching helper ──────────────────────────────────────────────
// Normalizes whitespace/casing so a category passed in from Home's search
// bar or Popular Services (e.g. "plumber", "Washing Machine  Repair" with a
// stray double space) still matches the canonical SERVICES list below,
// instead of silently failing to pre-select anything.
const normalizeCategory = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

// ─── Chat Modal (Customer) — now backed by the new job-scoped conversation system ──
function ChatModal({ visible, onClose, jobId, clientPhone, socket, otherName, otherPhoto }: {
  visible: boolean; onClose: () => void; jobId: string | number; clientPhone: string;
  socket: any; otherName: string; otherPhoto?: string | null;
}) {
  const [messages,      setMessages]      = useState<any[]>([]);
  const [input,         setInput]         = useState("");
  const [sending,       setSending]       = useState(false);
  const [loading,       setLoading]       = useState(true);
  const [sessionToken,  setSessionToken]  = useState<string | null>(null);
  const [convPublicId,  setConvPublicId]  = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  // On open: silently get a guest session (client already gave us their phone
  // when posting the job) and find this job's conversation.
  useEffect(() => {
    if (!visible || !jobId || !clientPhone) return;
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const accessRes = await fetch(`${API}/guest/access`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: clientPhone }),
        });
        const accessData = await accessRes.json();
        if (!accessData.success || cancelled) { setLoading(false); return; }
        const token = accessData.session_token;
        setSessionToken(token);

        const convRes = await fetch(`${API}/guest/conversations`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const convData = await convRes.json();
        if (cancelled) return;
        const match = (convData.conversations || []).find((c: any) => String(c.job_id) === String(jobId));
        if (!match) { setLoading(false); return; }
        setConvPublicId(match.public_id);

        const msgRes = await fetch(`${API}/guest/conversations/${match.public_id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const msgData = await msgRes.json();
        if (!cancelled && msgData.success) setMessages(msgData.messages || []);

        // Mark as read
        fetch(`${API}/guest/conversations/${match.public_id}/read`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
      } catch (e) {
        console.log("[ChatModal] init failed:", e);
      }
      if (!cancelled) setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [visible, jobId, clientPhone]);

  // Live incoming messages via the existing job_' + job_id socket room
  useEffect(() => {
    if (!visible || !socket) return;
    const handler = (msg: any) => {
      if (String(msg.conversation_public_id) !== String(convPublicId)) return;
      if (msg.sender_type === "guest") return; // skip echo of our own optimistic message
      setMessages(prev => [...prev, msg]);
    };
    socket.on("new_conversation_message", handler);
    return () => socket.off("new_conversation_message", handler);
  }, [visible, socket, convPublicId]);

  useEffect(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  }, [messages]);

  const send = async () => {
    if (!input.trim() || sending || !sessionToken || !convPublicId) return;
    setSending(true);
    const text = input.trim();
    setInput("");

    const tempMsg = {
      public_id: `temp_${Date.now()}`,
      sender_type: "guest",
      message_body: text,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, tempMsg]);

    try {
      await fetch(`${API}/guest/conversations/${convPublicId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ message: text }),
      });
    } catch (err) {
      console.log("[ChatModal] send failed:", err);
    }
    setSending(false);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={cm.overlay}>
        <View style={cm.sheet}>
          <View style={cm.header}>
            <View style={cm.headerLeft}>
              {otherPhoto
                ? <Image source={{ uri: otherPhoto }} style={cm.headerAvatar} />
                : <View style={cm.headerAvatarFallback}><Text style={cm.headerAvatarInitial}>{otherName?.[0] || "?"}</Text></View>
              }
              <Text style={cm.headerTitle}>{otherName}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={cm.closeBtn}>
              <Ionicons name="close" size={20} color="#888" />
            </TouchableOpacity>
          </View>
          {loading ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="#f97316" />
            </View>
          ) : (
            <ScrollView ref={scrollRef} style={cm.messagesArea} contentContainerStyle={{ padding: 14 }}>
              {messages.length === 0 && (
                <Text style={cm.emptyTxt}>No messages yet. Say hello 👋</Text>
              )}
              {messages.map((m: any, i: number) => {
                const isMe = m.sender_type === "guest";
                return (
                  <View key={m.public_id ?? i} style={[cm.bubbleRow, isMe && cm.bubbleRowMe]}>
                    <View style={[cm.bubble, isMe ? cm.bubbleMe : cm.bubbleThem]}>
                      <Text style={cm.bubbleTxt}>{m.message_body}</Text>
                      <Text style={cm.bubbleTime}>{fmtMsgTime(m.created_at)}</Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}
          <View style={cm.inputRow}>
            <TextInput
              style={cm.input}
              placeholder="Type a message..."
              placeholderTextColor="#666"
              value={input}
              onChangeText={setInput}
              multiline
            />
            <TouchableOpacity style={cm.sendBtn} onPress={send} disabled={sending || !input.trim() || !convPublicId}>
              <Ionicons name="send" size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const SERVICES = [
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

const LGAS = [
  "Lekki", "Victoria Island",
  "Ikeja", "Surulere",
  "Yaba", "Ajah",
  "Ikoyi", "Gbagada",
  "Magodo", "Ojodu",
  "Ikorodu", "Mushin",
  "Oshodi", "Agege",
  "Apapa", "Badagry",
  "Epe", "Other",
];

const CANCEL_REASONS = [
  "Found someone already",
  "Changed my mind",
  "Price was too high",
  "Taking too long",
  "Posted by mistake",
  "Other reason",
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmtTime = (secs: number) => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
};

const fmtMsgTime = (dateStr?: string) => {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", hour12: true });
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
            {/* Hero photo */}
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

            {/* Stats row */}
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

            {/* Phone */}
            <View style={vp.infoRow}>
              <Ionicons name="call-outline" size={16} color="#22c55e" />
              <Text style={vp.infoTxt}>{artisan.phone || "—"}</Text>
            </View>

            {/* Verified badge */}
            <View style={vp.verifiedRow}>
              <Ionicons name="checkmark-circle" size={16} color="#22c55e" />
              <Text style={vp.verifiedTxt}>Verified Zuno Artisan</Text>
            </View>

            {/* Payment reminder */}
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

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function PostJobScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string | string[] }>();

  // Form state
  const [step,    setStep]    = useState(1);
  const [job,     setJob]     = useState({
    service: "", location: "", lga: "",
    title: "", description: "", budget: "", name: "", phone: "",
  });
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState("");

  // ── Category deep-link from Home's search bar / Popular Services ────────
  // Reads ?category=... off the navigation params, fuzzy-matches it against
  // the real SERVICES list (case/whitespace-insensitive so naming drift
  // between screens never silently breaks the pre-select), highlights the
  // matching card, and scrolls it into view — mirrors the website's
  // /post-job?category=Plumber behavior.
  const svcScrollRef       = useRef<ScrollView>(null);
  const svcCardYRef        = useRef<Record<string, number>>({});
  const highlightPulseAnim = useRef(new Animated.Value(1)).current;
  const [autoSelected, setAutoSelected] = useState<string | null>(null);

  useEffect(() => {
    const raw = Array.isArray(params.category) ? params.category[0] : params.category;
    if (!raw) return;
    const match = SERVICES.find(svc => normalizeCategory(svc.name) === normalizeCategory(raw));
    if (!match) return;

    setJob(prev => ({ ...prev, service: match.name }));
    setError("");
    setAutoSelected(match.name);

    // Scroll the matched card into view once layout has settled, then pulse it.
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
  }, [params.category]);

  // Job lifecycle
  const [posted,                setPosted]                = useState(false);
  const [notified,              setNotified]              = useState(0);
  const [countdown,             setCountdown]             = useState(600);
  const [acceptedArtisan,       setAcceptedArtisan]       = useState<any>(null);
  const [jobExpired,            setJobExpired]            = useState(false);
  const [jobCancelledByArtisan, setJobCancelledByArtisan] = useState(false);
  const [cancelledReason,       setCancelledReason]       = useState("");

  // ── Online artisan counter (Feature 4) ───────────────────────────────────
  const [onlineArtisans, setOnlineArtisans] = useState(0);

  // ── Nearby artisan cards (with photo/rating/distance) ────────────────────
  const [nearbyArtisans, setNearbyArtisans] = useState<any[]>([]);
  const nearbyPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchNearbyArtisans = async (jid: string) => {
    try {
      const r = await fetch(`${API}/jobs/${jid}/nearby-artisans`);
      const d = await r.json();
      if (d.success && Array.isArray(d.artisans)) setNearbyArtisans(d.artisans);
    } catch {}
  };

  // Rating
  const [showRating,   setShowRating]   = useState(false);
  const [ratingJobId,  setRatingJobId]  = useState(0);
  const [ratingArtisan, setRatingArtisan] = useState<any>(null);

  // Modals
  const [showPaymentSafety,    setShowPaymentSafety]    = useState(false);
  const [showTerms,            setShowTerms]            = useState(false);
  const [showProfile,          setShowProfile]          = useState(false);
  const [showCancelFindAnother, setShowCancelFindAnother] = useState(false);
  const [showCancelConfirm,    setShowCancelConfirm]    = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [clientId, setClientId] = useState<number>(0);

  // Session flag — show payment safety once per session
  const paymentSafetyShownRef = useRef(false);

  // Refs
  const socketRef    = useRef<any>(null);
  const counterRef   = useRef<ReturnType<typeof setInterval> | null>(null);
  const expiryRef    = useRef<ReturnType<typeof setTimeout>  | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const jobIdRef     = useRef<string | null>(null);

  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return; // falls back silently to LGA picker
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

 const clearAllTimers = () => {
    if (counterRef.current)   { clearInterval(counterRef.current);   counterRef.current   = null; }
    if (expiryRef.current)    { clearTimeout(expiryRef.current);     expiryRef.current    = null; }
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
    if (nearbyPollRef.current) { clearInterval(nearbyPollRef.current); nearbyPollRef.current = null; }
  };

  const validateStep1 = () => {
    if (!job.service)  { setError("Please select a service.");    return false; }
    if (!job.location) { setError("Please enter your location."); return false; }
    if (!job.lga)      { setError("Please select your LGA.");     return false; }
    setError(""); return true;
  };

  const validateStep2 = () => {
    if (!job.title) { setError("Please enter a job title.");       return false; }
    if (!job.name)  { setError("Please enter your name.");         return false; }
    if (!job.phone) { setError("Please enter your phone number."); return false; }
    setError(""); return true;
  };

  // Show payment safety modal on Step 3, once per session
  const goToStep3 = () => {
    if (!validateStep2()) return;
    setStep(3);
    if (!paymentSafetyShownRef.current) {
      paymentSafetyShownRef.current = true;
      setTimeout(() => setShowPaymentSafety(true), 400);
    }
  };

  const postJob = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/jobs/post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service: job.service, category: job.service,
          location: job.location, lga: job.lga,
          title: job.title || job.service,
          description: job.description,
          budget: job.budget || "0",
          name: job.name, phone: job.phone,
          client_name: job.name, client_phone: job.phone,
          lat: gpsCoords?.lat ?? null,
          lng: gpsCoords?.lng ?? null,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || `Server error (${res.status}). Please try again.`);
        setLoading(false);
        return;
      }

      const jobId = data.job_id || data.jobId || data.job?.id || data.id;
      const cid   = data.client_id || data.clientId || 0;
      setClientId(cid);
      jobIdRef.current = String(jobId);

      // Socket
      const socket = socketIO(SOCKET_URL, {
        transports: ["websocket"],
        reconnectionAttempts: 10,
        reconnectionDelay: 2000,
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        if (cid)   socket.emit("client_join", String(cid));
        if (jobId) socket.emit("job_room",    String(jobId));
        // Request count immediately after joining — filtered by skill + LGA
        socket.emit("get_artisan_count", {
          skill: job.service,
          lga:   job.lga,
        });
      });

      // ── Online artisan count from backend (Feature 4) ─────────────────────
      socket.on("online_artisan_count", (payload: any) => {
        setOnlineArtisans(payload.count || 0);
      });

      socket.on("job_accepted", (payload: any) => {
        clearAllTimers();
        setOnlineArtisans(0); // clear counter once job is taken
        const artisan = payload.artisan || payload;
        setAcceptedArtisan({ ...artisan, job_id: jobId });
      });

      socket.on("job_completed", (payload: any) => {
        setRatingJobId(payload.job_id || jobId);
        setRatingArtisan({
          id:        payload.artisan_id || acceptedArtisan?.id,
          full_name: acceptedArtisan?.full_name || "Your Artisan",
        });
        setShowRating(true);
        socket.disconnect();
      });

      socket.on("job_cancelled_by_artisan", (payload: any) => {
        clearAllTimers();
        setCancelledReason(payload.reason || "");
        setJobCancelledByArtisan(true);
        setAcceptedArtisan(null);
        socket.disconnect();
      });

      socket.on("job_expired", () => {
        clearAllTimers();
        setJobExpired(true);
        socket.disconnect();
      });

      setLoading(false);
      setPosted(true);

      fetchNearbyArtisans(String(jobId));
      nearbyPollRef.current = setInterval(() => fetchNearbyArtisans(String(jobId)), 10000);

      // Poll notified count
      counterRef.current = setInterval(async () => {
        try {
          const r = await fetch(`${API}/jobs/status/${jobId}`);
          const d = await r.json();
          if (d.success && d.job?.notified_count !== undefined) setNotified(d.job.notified_count);
          if (d.success && (d.job?.status === "cancelled" || d.job?.status === "expired")) {
            clearAllTimers(); setJobExpired(true);
          }
        } catch {}
      }, 5000);

      // Countdown
      let remaining = 600;
      setCountdown(600);
      countdownRef.current = setInterval(() => {
        remaining--;
        setCountdown(Math.max(0, remaining));
        if (remaining <= 0) {
          if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
        }
      }, 1000);

      expiryRef.current = setTimeout(() => { clearAllTimers(); setJobExpired(true); }, 600000);

    } catch {
      setError("Could not connect. Please check your internet and try again.");
      setLoading(false);
    }
  };

  // Cancel & find another — called from the accepted screen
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
    setStep(3); // jump straight back to review & re-post
  };

  // Cancel during scanning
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
        onClose={() => { setShowRating(false); router.replace("/"); }}
      />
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
          setStep(3); setNotified(0); setOnlineArtisans(0); setCountdown(600); setError("");
        }} activeOpacity={0.85}>
        <Text style={s.btnOrangeTxt}>Request Another Artisan →</Text>
      </TouchableOpacity>
      <TouchableOpacity style={s.backLink} onPress={() => router.replace("/")}>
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
    const waNum  = (acceptedArtisan.phone || "").replace(/\D/g, "").replace(/^0/, "");
    const waMsg  = encodeURIComponent(`Hello ${acceptedArtisan.full_name?.split(" ")[0]}, I posted a job on Zuno for ${job.service || "a service"}. Are you on your way?`);
    const waLink = `https://wa.me/234${waNum}?text=${waMsg}`;
    const firstName = acceptedArtisan.full_name?.split(" ")[0] || "Artisan";

    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />

        {/* Modals */}
        <TermsModal visible={showTerms} onClose={() => setShowTerms(false)} />
        <ViewProfileModal visible={showProfile} artisan={acceptedArtisan} onClose={() => setShowProfile(false)} />
        <CancelFindAnotherModal
          visible={showCancelFindAnother}
          onCancel={handleCancelFindAnother}
          onKeepWaiting={() => setShowCancelFindAnother(false)}
        />

        <ChatModal
  visible={showChat}
  onClose={() => setShowChat(false)}
  jobId={acceptedArtisan.job_id}
  clientPhone={job.phone}
  socket={socketRef.current}
  otherName={acceptedArtisan.full_name || "Artisan"}
  otherPhoto={photoUri}
/>

        {/* Top bar */}
        <View style={jl.topBar}>
          <TouchableOpacity onPress={() => router.replace("/")} style={s.backBtn}>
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
            <TouchableOpacity style={jl.callBtn}
              onPress={() => Linking.openURL(`tel:${acceptedArtisan.phone}`)} activeOpacity={0.85}>
              <Ionicons name="call" size={20} color="#fff" />
              <Text style={jl.callBtnTxt}>Call Artisan</Text>
            </TouchableOpacity>

            <TouchableOpacity style={jl.waBtn}
              onPress={() => Linking.openURL(waLink)} activeOpacity={0.85}>
              <Text style={{ fontSize: 18 }}>💬</Text>
              <Text style={jl.waBtnTxt}>WhatsApp Artisan</Text>
            </TouchableOpacity>

            <TouchableOpacity style={jl.profileBtn}
              onPress={() => setShowChat(true)} activeOpacity={0.85}>
              <Text style={jl.profileBtnTxt}>💬 Chat with Artisan</Text>
            </TouchableOpacity>

            <TouchableOpacity style={jl.profileBtn}
              onPress={() => setShowProfile(true)} activeOpacity={0.85}>
              <Text style={jl.profileBtnTxt}>View Full Profile →</Text>
            </TouchableOpacity>


            <TouchableOpacity style={jl.cancelFindBtn}
              onPress={() => setShowCancelFindAnother(true)} activeOpacity={0.85}>
              <Text style={jl.cancelFindBtnTxt}>Cancel & Find Another Artisan</Text>
            </TouchableOpacity>

            <TouchableOpacity style={jl.homeBtn} onPress={() => router.replace("/")} activeOpacity={0.8}>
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
    const supportMsg = encodeURIComponent(
      `Hi Zuno, I need help finding a ${job.service || "artisan"} in ${job.lga || "my area"}. No artisan accepted my request.`
    );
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
              onPress={() => { socketRef.current?.disconnect(); clearAllTimers(); setJobExpired(false); setPosted(false); setNotified(0); setOnlineArtisans(0); setCountdown(600); setError(""); setStep(3); }}>
              <Text style={exp.retryBtnTxt}>🔁  Post Request Again</Text>
            </TouchableOpacity>
            <TouchableOpacity style={exp.nearbyBtn} activeOpacity={0.85}
              onPress={() => { socketRef.current?.disconnect(); clearAllTimers(); setJobExpired(false); setPosted(false); setNotified(0); setOnlineArtisans(0); setCountdown(600); setJob({ ...job, lga: "" }); setError(""); setStep(1); }}>
              <Text style={exp.nearbyBtnTxt}>📍  Try a Nearby Area Instead</Text>
            </TouchableOpacity>
            <TouchableOpacity style={exp.waBtn} activeOpacity={0.85}
              onPress={() => Linking.openURL(`https://wa.me/${SUPPORT_WA}?text=${supportMsg}`)}>
              <Text style={{ fontSize: 18 }}>💬</Text>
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
          <TouchableOpacity style={{ paddingVertical: 16, alignItems: "center" }} onPress={() => router.replace("/")}>
            <Text style={{ color: "rgba(255,255,255,0.25)", fontSize: 13 }}>Back to Home</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  }

  // ── SCANNING ──────────────────────────────────────────────────────────────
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

        {/* ── Online artisan counter (Feature 4) ─────────────────────────── */}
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
                      <Text style={s.nearbyMetaTxt}>
                        {rating ? `★ ${rating}` : "New"}
                      </Text>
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
  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />

      {/* Modals available on step 3 */}
      <PaymentSafetyModal
        visible={showPaymentSafety}
        onClose={() => setShowPaymentSafety(false)}
        onTerms={() => { setShowPaymentSafety(false); setTimeout(() => setShowTerms(true), 300); }}
      />
      <TermsModal visible={showTerms} onClose={() => setShowTerms(false)} />

      <View style={s.topBar}>
        <TouchableOpacity onPress={() => step > 1 ? setStep(step - 1) : router.back()} style={s.backBtn}>
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <Text style={s.topBarTitle}>Post a Job</Text>
        <Text style={s.topBarLogo}>Zuno</Text>
      </View>

      <View style={s.stepBar}>
        {[{ n: 1, l: "Service" }, { n: 2, l: "Details" }, { n: 3, l: "Review" }].map((item, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ alignItems: "center" }}>
              <View style={[s.stepCircle, step >= item.n && s.stepCircleActive]}>
                <Text style={s.stepNum}>{item.n}</Text>
              </View>
              <Text style={[s.stepLbl, step === item.n && { color: "#f97316" }]}>{item.l}</Text>
            </View>
            {i < 2 && <View style={[s.stepLine, step > item.n && s.stepLineActive]} />}
          </View>
        ))}
      </View>

      <ScrollView ref={svcScrollRef} showsVerticalScrollIndicator={false} contentContainerStyle={s.content}>

        {/* ── STEP 1 ── */}
        {step === 1 && (
          <>
            <Text style={s.stepTitle}>What do you need?</Text>
            <Text style={s.stepSub}>
              {autoSelected ? `We've pre-selected ${autoSelected} for you — tap another if that's not right.` : "Select the type of service you require."}
            </Text>
            <View style={s.svcGrid}>
              {SERVICES.map((svc, i) => {
                const isActive = job.service === svc.name;
                const isAutoSelected = isActive && autoSelected === svc.name;
                return (
                  <View
                    key={i}
                    onLayout={(e) => { svcCardYRef.current[svc.name] = e.nativeEvent.layout.y; }}
                    style={{ width: "31%" }}>
                    <Animated.View style={isAutoSelected ? { transform: [{ scale: highlightPulseAnim }] } : undefined}>
                      <TouchableOpacity
                        style={[s.svcCard, { width: "100%" }, isActive && s.svcCardActive]}
                        onPress={() => { setJob({ ...job, service: svc.name }); setError(""); setAutoSelected(null); }}>
                        <Text style={s.svcEmoji}>{svc.emoji}</Text>
                        <Text style={[s.svcName, isActive && { color: "#f97316" }]}>{svc.name}</Text>
                      </TouchableOpacity>
                    </Animated.View>
                  </View>
                );
              })}
            </View>
            <Text style={s.fieldLabel}>YOUR LOCATION (STREET / AREA)</Text>
            <TextInput style={s.whiteInput} placeholder="e.g. 15 Admiralty Way, Lekki Phase 1"
              placeholderTextColor="#aaa" value={job.location}
              onChangeText={v => { setJob({ ...job, location: v }); setError(""); }} />
            <Text style={s.fieldLabel}>YOUR LGA</Text>
            <View style={s.lgaGrid}>
              {LGAS.map((l, i) => (
                <TouchableOpacity key={i}
                  style={[s.lgaBtn, job.lga === l && s.lgaBtnActive]}
                  onPress={() => { setJob({ ...job, lga: l }); setError(""); }}>
                  <Text style={[s.lgaBtnTxt, job.lga === l && { color: "#fff", fontWeight: "700" }]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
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
            <TouchableOpacity style={[s.btnOrange, { marginTop: 16 }]} onPress={goToStep3}>
              <Text style={s.btnOrangeTxt}>Review My Job →</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.backLink} onPress={() => { setStep(1); setError(""); }}>
              <Text style={s.backLinkTxt}>← Back</Text>
            </TouchableOpacity>
          </>
        )}

        {/* ── STEP 3 ── */}
        {step === 3 && (
          <>
            <Text style={s.stepTitle}>Review & Post</Text>
            <Text style={s.stepSub}>Confirm your job details before posting.</Text>
            {[
              ["Service",   job.service  || "—"],
              ["Location",  job.location || "—"],
              ["LGA",       job.lga      || "—"],
              ["Job Title", job.title    || "—"],
              ["Budget",    job.budget ? `₦${job.budget}` : "Open to offers"],
              ["Your Name", job.name     || "—"],
            ].map(([label, value], i) => (
              <View key={i} style={s.reviewRow}>
                <Text style={s.reviewLabel}>{label}</Text>
                <Text style={s.reviewValue}>{value}</Text>
              </View>
            ))}

            {/* Alert note */}
            <View style={s.alertNote}>
              <Text style={s.alertNoteTxt}>
                🔔 Once you post, verified artisans near you in{" "}
                <Text style={{ color: "#fff", fontWeight: "700" }}>{job.lga || "your area"}</Text> will receive an instant live alert. The alert repeats every 5 minutes until an artisan accepts.
              </Text>
            </View>

            {/* Payment Safety inline caution */}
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
            <TouchableOpacity style={s.btnOrange} onPress={postJob} disabled={loading} activeOpacity={0.85}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnOrangeTxt}>Post Job — It's Free 🚀</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={s.backLink} onPress={() => { setStep(2); setError(""); }}>
              <Text style={s.backLinkTxt}>← Edit Details</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ─── Payment Safety Styles ────────────────────────────────────────────────────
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
  overlay:       { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.8)" },
  sheet:         { backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 44, maxHeight: "90%" },
  handle:        { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 16 },
  closeBtn:      { position: "absolute", top: 20, right: 20, width: 34, height: 34, borderRadius: 17, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center", zIndex: 10 },
  photoWrap:     { borderRadius: 18, overflow: "hidden", marginBottom: 16, position: "relative" },
  photo:         { width: "100%", height: 240, backgroundColor: "#1a1a1a" },
  photoFallback: { alignItems: "center", justifyContent: "center" },
  onWayBadge:    { position: "absolute", bottom: 12, right: 12, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(34,197,94,0.9)", borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5 },
  onWayDot:      { width: 7, height: 7, borderRadius: 3.5, backgroundColor: "#fff" },
  onWayTxt:      { color: "#fff", fontSize: 12, fontWeight: "800" },
  name:          { color: "#fff", fontSize: 22, fontWeight: "900", marginBottom: 4 },
  category:      { color: "#f97316", fontSize: 14, fontWeight: "700", marginBottom: 4 },
  lga:           { color: "#888", fontSize: 13, marginBottom: 16 },
  statsRow:      { flexDirection: "row", backgroundColor: "#161616", borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: "#222" },
  statBox:       { flex: 1, alignItems: "center" },
  statDivider:   { width: 1, backgroundColor: "#2a2a2a" },
  statNum:       { fontSize: 22, fontWeight: "900", marginBottom: 3 },
  statLbl:       { color: "#555", fontSize: 11, fontWeight: "600" },
  infoRow:       { flexDirection: "row", alignItems: "center", backgroundColor: "#0d2e1a", borderRadius: 12, padding: 14, marginBottom: 10, gap: 8 },
  infoTxt:       { color: "#22c55e", fontWeight: "800", fontSize: 15 },
  verifiedRow:   { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 14 },
  verifiedTxt:   { color: "#22c55e", fontSize: 13, fontWeight: "700" },
  payReminder:   { flexDirection: "row", alignItems: "flex-start", backgroundColor: "rgba(245,158,11,0.07)", borderRadius: 12, padding: 14, marginBottom: 20, borderWidth: 1, borderColor: "rgba(245,158,11,0.2)" },
  payReminderTxt:{ color: "#aaa", fontSize: 13, lineHeight: 20, flex: 1 },
  closeSheetBtn: { borderRadius: 14, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: "#2a2a2a" },
  closeSheetBtnTxt: { color: "#666", fontWeight: "700", fontSize: 15 },
});

// ─── Cancel & Find Another Styles ─────────────────────────────────────────────
const cfa = StyleSheet.create({
  overlay:          { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.8)" },
  sheet:            { backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 44 },
  handle:           { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  title:            { color: "#fff", fontSize: 20, fontWeight: "900", marginBottom: 6 },
  sub:              { color: "#666", fontSize: 13, lineHeight: 20, marginBottom: 20 },
  reasonBtn:        { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#161616", borderRadius: 14, padding: 14, marginBottom: 8, borderWidth: 1, borderColor: "#232323" },
  reasonBtnActive:  { borderColor: "#f97316", backgroundColor: "#1e0d00" },
  reasonRadio:      { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#333", alignItems: "center", justifyContent: "center" },
  reasonRadioActive:{ borderColor: "#f97316" },
  reasonRadioDot:   { width: 10, height: 10, borderRadius: 5, backgroundColor: "#f97316" },
  reasonTxt:        { color: "#888", fontSize: 14 },
  confirmBtn:       { backgroundColor: "#ef4444", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginTop: 12, marginBottom: 8 },
  confirmBtnOff:    { backgroundColor: "#2a2a2a" },
  confirmBtnTxt:    { color: "#fff", fontWeight: "800", fontSize: 15 },
  keepBtn:          { paddingVertical: 14, alignItems: "center" },
  keepBtnTxt:       { color: "#555", fontSize: 14 },
});

// ─── Job Live Styles ──────────────────────────────────────────────────────────
const jl = StyleSheet.create({
  topBar:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 50, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: "#1a1a1a" },
  topTitle:     { color: "#fff", fontSize: 16, fontWeight: "800" },
  liveBadge:    { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(239,68,68,0.12)", borderRadius: 100, paddingHorizontal: 10, paddingVertical: 4, borderWidth: 1, borderColor: "rgba(239,68,68,0.3)" },
  liveDot:      { width: 7, height: 7, borderRadius: 3.5, backgroundColor: "#ef4444" },
  liveTxt:      { color: "#ef4444", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  heroBanner:   { alignItems: "center", paddingVertical: 24, paddingHorizontal: 16 },
  heroLabel:    { color: "#22c55e", fontSize: 12, fontWeight: "800", letterSpacing: 1.5, marginBottom: 6 },
  heroTitle:    { color: "#fff", fontSize: 28, fontWeight: "900", letterSpacing: -0.5, marginBottom: 6, textAlign: "center" },
  heroSub:      { color: "#666", fontSize: 14 },
  photoCard:    { marginHorizontal: 16, borderRadius: 20, overflow: "hidden", marginBottom: 14, position: "relative" },
  heroPhoto:    { width: "100%", height: 220, backgroundColor: "#1a1a1a" },
  heroPhotoFallback: { alignItems: "center", justifyContent: "center", backgroundColor: "#1e1e1e" },
  photoOverlay: { position: "absolute", bottom: 0, left: 0, right: 0, flexDirection: "row", alignItems: "flex-end", padding: 14, backgroundColor: "rgba(0,0,0,0.55)" },
  photoName:    { color: "#fff", fontSize: 20, fontWeight: "900" },
  photoCategory:{ color: "rgba(255,255,255,0.7)", fontSize: 13 },
  onWayChip:    { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#22c55e", borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5 },
  onWayDot:     { width: 6, height: 6, borderRadius: 3, backgroundColor: "#fff" },
  onWayTxt:     { color: "#fff", fontSize: 12, fontWeight: "800" },
  statsRow:     { flexDirection: "row", marginHorizontal: 16, backgroundColor: "#141414", borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: "#1e1e1e" },
  statBox:      { flex: 1, alignItems: "center" },
  statDivider:  { width: 1, backgroundColor: "#252525" },
  statNum:      { fontSize: 22, fontWeight: "900", marginBottom: 3 },
  statLbl:      { color: "#444", fontSize: 11, fontWeight: "600" },
  payReminder:  { flexDirection: "row", alignItems: "flex-start", marginHorizontal: 16, backgroundColor: "rgba(245,158,11,0.06)", borderRadius: 14, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: "rgba(245,158,11,0.18)" },
  payReminderTxt: { color: "#aaa", fontSize: 13, lineHeight: 21, flex: 1 },
  actionsWrap:  { paddingHorizontal: 16, gap: 10 },
  callBtn:      { backgroundColor: "#22c55e", borderRadius: 14, paddingVertical: 17, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, shadowColor: "#22c55e", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 5 },
  callBtnTxt:   { color: "#fff", fontWeight: "900", fontSize: 16 },
  waBtn:        { backgroundColor: "#0a2a14", borderRadius: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: "#25D366" },
  waBtnTxt:     { color: "#25D366", fontWeight: "800", fontSize: 15 },
  profileBtn:   { backgroundColor: "#161616", borderRadius: 14, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: "#f97316" },
  profileBtnTxt:{ color: "#f97316", fontWeight: "800", fontSize: 15 },
  cancelFindBtn:{ backgroundColor: "rgba(239,68,68,0.06)", borderRadius: 14, paddingVertical: 15, alignItems: "center", borderWidth: 1, borderColor: "rgba(239,68,68,0.25)" },
  cancelFindBtnTxt: { color: "#ef4444", fontWeight: "700", fontSize: 14 },
  homeBtn:      { borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: "#1e1e1e" },
  homeBtnTxt:   { color: "#444", fontWeight: "600", fontSize: 14 },
  ratingNote:   { flexDirection: "row", alignItems: "flex-start", marginHorizontal: 16, marginTop: 16, backgroundColor: "rgba(249,115,22,0.06)", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "rgba(249,115,22,0.15)" },
  ratingNoteTxt:{ color: "#f97316", fontSize: 13, lineHeight: 20, flex: 1 },
  keepOpenNote: { color: "#333", fontSize: 12, textAlign: "center", marginTop: 10, marginBottom: 4 },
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
  overlay:         { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.75)" },
  sheet:           { backgroundColor: "#111", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 28, paddingBottom: 44 },
  handle:          { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  title:           { color: "#fff", fontSize: 22, fontWeight: "900", textAlign: "center", marginBottom: 6 },
  sub:             { color: "#888", fontSize: 15, textAlign: "center", lineHeight: 22, marginBottom: 4 },
  artisanHighlight:{ color: "#f97316", fontWeight: "800" },
  ratingLabel:     { color: "#f59e0b", fontSize: 16, fontWeight: "700", textAlign: "center", marginBottom: 8 },
  commentInput:    { backgroundColor: "#1a1a1a", borderRadius: 12, padding: 14, color: "#fff", fontSize: 15, borderWidth: 1, borderColor: "#252525", marginBottom: 16, minHeight: 80, textAlignVertical: "top" },
  submitBtn:       { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10 },
  submitBtnOff:    { backgroundColor: "#252525" },
  submitBtnTxt:    { color: "#fff", fontWeight: "800", fontSize: 16 },
  skipBtn:         { paddingVertical: 12, alignItems: "center" },
  skipBtnTxt:      { color: "#444", fontSize: 14 },
  successBox:      { alignItems: "center", gap: 12, paddingVertical: 20 },
  successIcon:     { width: 88, height: 88, borderRadius: 44, backgroundColor: "rgba(245,158,11,0.12)", alignItems: "center", justifyContent: "center" },
  successTitle:    { color: "#fff", fontSize: 24, fontWeight: "900" },
  successSub:      { color: "#888", fontSize: 14, lineHeight: 22, textAlign: "center" },
  doneBtn:         { backgroundColor: "#f97316", borderRadius: 14, paddingVertical: 14, paddingHorizontal: 48, marginTop: 8 },
  doneBtnTxt:      { color: "#fff", fontWeight: "800", fontSize: 16 },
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
  stepLine:             { width: 50, height: 2, backgroundColor: "#1e1e1e", marginHorizontal: 6, marginBottom: 14 },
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
  // ── Online artisan counter badge ──────────────────────────────────────────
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
 // ── Nearby artisan cards ─────────────────────────────────────────────────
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
});

// ─── Chat Modal Styles ────────────────────────────────────────────────────────
const cm = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.8)", justifyContent: "flex-end" },
  sheet:        { backgroundColor: "#111", borderTopLeftRadius: 24, borderTopRightRadius: 24, height: "80%" },
  header:       { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 18, borderBottomWidth: 1, borderBottomColor: "#222" },
  headerTitle:  { color: "#fff", fontSize: 17, fontWeight: "900" },
  closeBtn:     { width: 32, height: 32, borderRadius: 16, backgroundColor: "#1e1e1e", alignItems: "center", justifyContent: "center" },
  messagesArea: { flex: 1 },
  emptyTxt:     { color: "#555", fontSize: 14, textAlign: "center", marginTop: 40 },
  bubbleRow:    { flexDirection: "row", marginBottom: 10 },
  bubbleRowMe:  { justifyContent: "flex-end" },
  bubble:       { maxWidth: "78%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMe:     { backgroundColor: "#f97316", borderBottomRightRadius: 4 },
  bubbleThem:   { backgroundColor: "#1e1e1e", borderBottomLeftRadius: 4 },
  bubbleTxt:    { color: "#fff", fontSize: 15, lineHeight: 20 },
  inputRow:     { flexDirection: "row", alignItems: "flex-end", padding: 12, gap: 10, borderTopWidth: 1, borderTopColor: "#222" },
  input:        { flex: 1, backgroundColor: "#1a1a1a", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, color: "#fff", fontSize: 15, maxHeight: 100 },
  sendBtn:      { width: 44, height: 44, borderRadius: 22, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  headerLeft:   { flexDirection: "row", alignItems: "center", gap: 10 },
headerAvatar:    { width: 34, height: 34, borderRadius: 17 },
headerAvatarFallback: { width: 34, height: 34, borderRadius: 17, backgroundColor: "#333", alignItems: "center", justifyContent: "center" },
headerAvatarInitial:  { color: "#fff", fontWeight: "800", fontSize: 14 },
bubbleTime: { color: "#ffffff", fontSize: 12, fontWeight: "700", textAlign: "right", marginTop: 4 },
});