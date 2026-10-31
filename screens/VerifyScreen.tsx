import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { socketService } from "../services/socketService";

const API = "https://zuno.ng/api";
const SESSION_KEY = "zuno_guest_session"; // must match screens/GuestMessagesScreen.tsx exactly

const C = {
  bg: "#080808",
  surface: "#111111",
  border: "#242424",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.13)",
  white: "#ffffff",
  grey2: "#888888",
  red: "#ef4444",
};

// ─── Customer phone verification -> PIN -> dashboard ────────────────────────
// This is the only screen responsible for turning a phone number into a
// guest session and landing the user on /dashboard. It does not touch
// GuestMessagesScreen.tsx or post.tsx — those keep their own independent
// phone flows exactly as they are today.
//
// Flow:
//   PHONE -> /guest/access -> needs_pin_setup   -> CREATE_PIN -> CONFIRM_PIN -> session
//                           -> needs_pin_verification -> VERIFY_PIN -> session
//
// Forgot PIN (live admin approval):
//   VERIFY_PIN -> RESET_WAIT (spinner, 15 min, cancel) -> admin approves
//              -> RESET_NEWPIN -> RESET_CONFIRM -> session (straight in)
//              -> or RESET_DENIED (declined / expired)
interface VerifyScreenProps {
  visible: boolean;
  onClose: () => void;
  onVerified: () => void;
}

type Step =
  | "PHONE"
  | "CREATE_PIN"
  | "CONFIRM_PIN"
  | "VERIFY_PIN"
  | "RESET_WAIT"
  | "RESET_NEWPIN"
  | "RESET_CONFIRM"
  | "RESET_DENIED";

export default function VerifyScreen({ visible, onClose, onVerified }: VerifyScreenProps) {
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<Step>("PHONE");
  const [phone, setPhone] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [verifyPin, setVerifyPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [forgotPinLoading, setForgotPinLoading] = useState(false);

  // PIN reset state
  const [resetRequestId, setResetRequestId] = useState("");
  const [resetSeconds, setResetSeconds] = useState(0);
  const [resetPin, setResetPin] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [deniedReason, setDeniedReason] = useState<"rejected" | "expired">("rejected");

  const spin = useRef(new Animated.Value(0)).current;

  const resetAll = () => {
    setStep("PHONE");
    setPhone("");
    setNewPin("");
    setConfirmPin("");
    setVerifyPin("");
    setError("");
    setLoading(false);
    setForgotPinLoading(false);
    setResetRequestId("");
    setResetSeconds(0);
    setResetPin("");
    setResetConfirm("");
  };

  const handleClose = () => {
    if (step === "RESET_WAIT") cancelPinReset(false);
    resetAll();
    onClose();
  };

  // ─── Spinning ring while waiting for the admin ─────────────────────────
  useEffect(() => {
    if (step !== "RESET_WAIT") return;
    spin.setValue(0);
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [step]);

  // ─── Live approval (socket) + backup check every 4s + countdown ────────
  useEffect(() => {
    if (step !== "RESET_WAIT" || !resetRequestId) return;

    socketService.waitForReset(resetRequestId);
    const offApproved = socketService.onResetApproved(() => {
      setResetPin("");
      setResetConfirm("");
      setError("");
      setStep("RESET_NEWPIN");
    });
    const offRejected = socketService.onResetRejected(() => {
      setDeniedReason("rejected");
      setStep("RESET_DENIED");
    });

    const poll = setInterval(async () => {
      try {
        const res = await fetch(`${API}/password-reset/status/${resetRequestId}`);
        const data = await res.json();
        if (!data.success) return;
        if (data.status === "approved") {
          setResetPin("");
          setResetConfirm("");
          setError("");
          setStep("RESET_NEWPIN");
        } else if (data.status === "rejected") {
          setDeniedReason("rejected");
          setStep("RESET_DENIED");
        } else if (data.status === "expired") {
          setDeniedReason("expired");
          setStep("RESET_DENIED");
        }
      } catch {}
    }, 4000);

    const tick = setInterval(() => {
      setResetSeconds(s => {
        if (s <= 1) {
          setDeniedReason("expired");
          setStep("RESET_DENIED");
          return 0;
        }
        return s - 1;
      });
    }, 1000);

    return () => {
      offApproved();
      offRejected();
      clearInterval(poll);
      clearInterval(tick);
      socketService.stopWaitingForReset();
    };
  }, [step, resetRequestId]);

  const storeSessionAndFinish = async (data: any) => {
    try {
      await AsyncStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          token: data.session_token,
          expires_at: data.expires_at,
          display_name: data.guest_user?.display_name || null,
        })
      );
    } catch (storageErr) {
      console.log("⚠️ AsyncStorage.setItem failed:", storageErr);
    }
    resetAll();
    onVerified();
  };

  // ─── Step 1: phone -> check account ────────────────────────────────────
  const checkPhone = async () => {
    if (!phone.trim()) {
      setError("Please enter your phone number.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/guest/access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data = await res.json();
      console.log("📞 guest/access response:", data);

      if (data.success && data.needs_pin_setup) {
        setStep("CREATE_PIN");
      } else if (data.success && data.needs_pin_verification) {
        setStep("VERIFY_PIN");
      } else {
        setError(data.message || "Could not verify this number. Please try again.");
      }
    } catch (err) {
      console.log("❌ guest/access request failed:", err);
      setError("Could not connect. Please check your internet and try again.");
    }
    setLoading(false);
  };

  // ─── Step 2a: create PIN -> confirm PIN ────────────────────────────────
  const goToConfirmPin = () => {
    if (!/^\d{6}$/.test(newPin)) {
      setError("PIN must be exactly 6 digits.");
      return;
    }
    setError("");
    setStep("CONFIRM_PIN");
  };

  const submitNewPin = async () => {
    if (!/^\d{6}$/.test(confirmPin)) {
      setError("PIN must be exactly 6 digits.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/guest/set-pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim(), pin: newPin, confirm_pin: confirmPin }),
      });
      const data = await res.json();
      console.log("🔐 guest/set-pin response:", data);

      if (data.success) {
        await storeSessionAndFinish(data);
      } else {
        setError(data.message || "PINs do not match. Please try again.");
        // Send them back to re-enter from scratch rather than trusting a stale first PIN.
        setStep("CREATE_PIN");
        setNewPin("");
        setConfirmPin("");
      }
    } catch (err) {
      console.log("❌ guest/set-pin request failed:", err);
      setError("Could not connect. Please check your internet and try again.");
    }
    setLoading(false);
  };

  // ─── Step 2b: verify existing PIN ──────────────────────────────────────
  const submitVerifyPin = async () => {
    if (!/^\d{6}$/.test(verifyPin)) {
      setError("Please enter your 6-digit PIN.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/guest/verify-pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim(), pin: verifyPin }),
      });
      const data = await res.json();
      console.log("🔐 guest/verify-pin response:", data);

      if (data.success) {
        await storeSessionAndFinish(data);
      } else {
        setError(data.message || "Incorrect PIN. Please try again.");
        setVerifyPin("");
      }
    } catch (err) {
      console.log("❌ guest/verify-pin request failed:", err);
      setError("Could not connect. Please check your internet and try again.");
    }
    setLoading(false);
  };

  // ─── Forgot PIN: ask the admin to approve a reset ──────────────────────
  const requestPinReset = async () => {
    setForgotPinLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/guest/pin-reset/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data = await res.json();
      console.log("🆘 guest/pin-reset/request response:", data);
      if (data.success) {
        setResetRequestId(data.requestId);
        setResetSeconds((data.expiresInMinutes || 15) * 60);
        setStep("RESET_WAIT");
      } else {
        setError(data.message || "Could not send your request. Please try again.");
      }
    } catch (err) {
      console.log("❌ guest/pin-reset/request failed:", err);
      setError("Could not connect. Please check your internet and try again.");
    }
    setForgotPinLoading(false);
  };

  // Cancel the request (customer remembered the PIN) and go back to normal
  const cancelPinReset = (goBack: boolean = true) => {
    if (resetRequestId) {
      fetch(`${API}/password-reset/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: resetRequestId }),
      }).catch(() => {});
    }
    setResetRequestId("");
    setResetSeconds(0);
    if (goBack) {
      setVerifyPin("");
      setError("");
      setStep("VERIFY_PIN");
    }
  };

  // ─── After approval: new PIN -> confirm -> straight into the app ───────
  const goToResetConfirm = () => {
    if (!/^\d{6}$/.test(resetPin)) {
      setError("PIN must be exactly 6 digits.");
      return;
    }
    setError("");
    setStep("RESET_CONFIRM");
  };

  const submitResetPin = async () => {
    if (!/^\d{6}$/.test(resetConfirm)) {
      setError("PIN must be exactly 6 digits.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/guest/pin-reset/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: resetRequestId, pin: resetPin, confirm_pin: resetConfirm }),
      });
      const data = await res.json();
      console.log("🔐 guest/pin-reset/complete response:", data);

      if (data.success) {
        await storeSessionAndFinish(data);
      } else if (/match/i.test(data.message || "")) {
        setError(data.message);
        setResetPin("");
        setResetConfirm("");
        setStep("RESET_NEWPIN");
      } else {
        setDeniedReason("expired");
        setError(data.message || "This reset is no longer valid. Please request again.");
        setStep("RESET_DENIED");
      }
    } catch (err) {
      console.log("❌ guest/pin-reset/complete failed:", err);
      setError("Could not connect. Please check your internet and try again.");
    }
    setLoading(false);
  };

  const backButtonAction = () => {
    if (step === "PHONE") {
      handleClose();
    } else if (step === "RESET_WAIT") {
      cancelPinReset(true);
    } else if (step === "RESET_CONFIRM") {
      setError("");
      setResetConfirm("");
      setStep("RESET_NEWPIN");
    } else if (step === "RESET_NEWPIN" || step === "RESET_DENIED") {
      setError("");
      setVerifyPin("");
      setStep("VERIFY_PIN");
    } else if (step === "CONFIRM_PIN") {
      setError("");
      setConfirmPin("");
      setStep("CREATE_PIN");
    } else {
      // CREATE_PIN or VERIFY_PIN -> back to phone entry
      setError("");
      setNewPin("");
      setConfirmPin("");
      setVerifyPin("");
      setStep("PHONE");
    }
  };

  const mm = String(Math.floor(resetSeconds / 60));
  const ss = String(resetSeconds % 60).padStart(2, "0");
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={backButtonAction}
    >
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 16 }}>
          <TouchableOpacity style={s.backBtn} onPress={backButtonAction} activeOpacity={0.7}>
            <Ionicons name="chevron-back" size={22} color={C.white} />
          </TouchableOpacity>
        </View>

        {step === "PHONE" && (
          <View style={s.body}>
            <View style={s.iconRing}>
              <Ionicons name="phone-portrait" size={28} color={C.orange} />
            </View>
            <Text style={s.title}>Enter your phone number{"\n"}to continue</Text>
            <Text style={s.sub}>
              We'll use this number to connect you to your Zuno account, jobs, and chats.
            </Text>

            <View style={s.phoneRow}>
              <View style={s.flagBox}>
                <Text style={s.flagTxt}>🇳🇬 +234</Text>
              </View>
              <TextInput
                style={s.phoneInput}
                placeholder="801 234 5678"
                placeholderTextColor="#8a8a8a"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={v => { setPhone(v); setError(""); }}
              />
            </View>

            {!!error && <Text style={s.errorTxt}>{error}</Text>}

            <TouchableOpacity style={s.continueBtn} onPress={checkPhone} disabled={loading} activeOpacity={0.85}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.continueBtnTxt}>Continue →</Text>}
            </TouchableOpacity>

            <View style={s.privacyRow}>
              <Ionicons name="shield-checkmark-outline" size={13} color="#555" />
              <Text style={s.privacyTxt}>  Your number is safe with us.</Text>
            </View>
          </View>
        )}

        {step === "CREATE_PIN" && (
          <PinStep
            icon="lock-closed"
            title="Create your Zuno PIN"
            sub="Create a private 6-digit PIN to protect your Zuno account."
            pin={newPin}
            setPin={(v) => { setNewPin(v); setError(""); }}
            error={error}
            loading={loading}
            buttonLabel="Continue →"
            onSubmit={goToConfirmPin}
            footer="🔒 Keep your PIN private. Zuno will never ask you to share it."
          />
        )}

        {step === "CONFIRM_PIN" && (
          <PinStep
            icon="lock-closed"
            title="Confirm your Zuno PIN"
            sub="Enter your PIN again to make sure it is correct."
            pin={confirmPin}
            setPin={(v) => { setConfirmPin(v); setError(""); }}
            error={error}
            loading={loading}
            buttonLabel="Create Account →"
            onSubmit={submitNewPin}
          />
        )}

        {step === "VERIFY_PIN" && (
          <PinStep
            icon="shield-checkmark"
            title="Verify account owner"
            sub="This number is connected to a Zuno account. Enter your private PIN to continue."
            pin={verifyPin}
            setPin={(v) => { setVerifyPin(v); setError(""); }}
            error={error}
            loading={loading}
            buttonLabel="Verify & Continue →"
            onSubmit={submitVerifyPin}
            footer="Never share your Zuno PIN with anyone."
            showForgotPin
            onForgotPin={requestPinReset}
            forgotPinLoading={forgotPinLoading}
          />
        )}

        {step === "RESET_WAIT" && (
          <View style={s.center}>
            <View style={s.ringBox}>
              <View style={s.ringBase} />
              <Animated.View style={[s.ringArc, { transform: [{ rotate }] }]} />
              <Ionicons name="lock-closed" size={34} color={C.orange} />
            </View>
            <Text style={s.bigTitle}>Please wait for approval</Text>
            <Text style={s.sub2}>Zuno has been notified. This screen updates by itself.</Text>
            <View style={s.statusCard}>
              <Text style={s.rowDone}>✓  Request sent</Text>
              <Text style={s.rowDone}>✓  Zuno notified</Text>
              <Text style={s.rowNow}>●  Waiting for approval</Text>
            </View>
            <Text style={s.timer}>Request expires in {mm}:{ss}</Text>
            <TouchableOpacity style={s.ghost} onPress={() => cancelPinReset(true)} activeOpacity={0.8}>
              <Text style={s.ghostTxt}>Cancel request</Text>
            </TouchableOpacity>
          </View>
        )}

        {step === "RESET_NEWPIN" && (
          <PinStep
            icon="key"
            title="Create your new PIN"
            sub="Zuno approved your request. Choose a new private 6-digit PIN."
            pin={resetPin}
            setPin={(v) => { setResetPin(v); setError(""); }}
            error={error}
            loading={loading}
            buttonLabel="Continue →"
            onSubmit={goToResetConfirm}
            footer="Keep your PIN private. Zuno will never ask you to share it."
          />
        )}

        {step === "RESET_CONFIRM" && (
          <PinStep
            icon="key"
            title="Confirm your new PIN"
            sub="Enter your new PIN again to make sure it is correct."
            pin={resetConfirm}
            setPin={(v) => { setResetConfirm(v); setError(""); }}
            error={error}
            loading={loading}
            buttonLabel="Save PIN & Continue →"
            onSubmit={submitResetPin}
          />
        )}

        {step === "RESET_DENIED" && (
          <View style={s.center}>
            <View style={s.ringBox}>
              <Ionicons
                name={deniedReason === "rejected" ? "close-circle" : "time"}
                size={84}
                color={C.red}
              />
            </View>
            <Text style={s.bigTitle}>
              {deniedReason === "rejected" ? "Request declined" : "Request expired"}
            </Text>
            <Text style={s.sub2}>
              {error ||
                (deniedReason === "rejected"
                  ? "Zuno did not approve this request. Contact Zuno Support if you need help."
                  : "Zuno did not respond in time. You can send a new request.")}
            </Text>
            <TouchableOpacity
              style={[s.continueBtn, { alignSelf: "stretch" }]}
              onPress={() => { setError(""); setVerifyPin(""); setStep("VERIFY_PIN"); }}
              activeOpacity={0.85}
            >
              <Text style={s.continueBtnTxt}>Back to PIN</Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Shared PIN entry UI for create / confirm / verify / reset steps ─────
function PinStep({
  icon,
  title,
  sub,
  pin,
  setPin,
  error,
  loading,
  buttonLabel,
  onSubmit,
  footer,
  showForgotPin,
  onForgotPin,
  forgotPinLoading,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  sub: string;
  pin: string;
  setPin: (v: string) => void;
  error: string;
  loading: boolean;
  buttonLabel: string;
  onSubmit: () => void;
  footer?: string;
  showForgotPin?: boolean;
  onForgotPin?: () => void;
  forgotPinLoading?: boolean;
}) {
  const inputRef = useRef<TextInput>(null);
  const [showPin, setShowPin] = useState(false);

  // Some Android keyboards won't re-open on .focus() calls to a zero-size
  // input once the keyboard has been manually dismissed. Fixing this by
  // overlaying a real, full-size (but invisible) TextInput directly on
  // top of the dot row, instead of a hidden 0x0 input behind it — this
  // way every tap on the row IS a tap on the input itself, every time.
  return (
    <View style={s.body}>
      <View style={s.iconRing}>
        <Ionicons name={icon} size={28} color={C.orange} />
      </View>
      <Text style={s.title}>{title}</Text>
      <Text style={s.sub}>{sub}</Text>

      <View style={s.pinWrap}>
        <View style={s.pinRow} pointerEvents="none">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <View key={i} style={[s.pinDot, pin.length > i && s.pinDotFilled]}>
              <Text style={s.pinDotTxt}>{pin[i] ? (showPin ? pin[i] : "•") : ""}</Text>
            </View>
          ))}
        </View>
        <TextInput
          ref={inputRef}
          style={s.pinOverlayInput}
          value={pin}
          onChangeText={v => setPin(v.replace(/[^0-9]/g, "").slice(0, 6))}
          keyboardType="number-pad"
          maxLength={6}
          secureTextEntry={!showPin}
          caretHidden
          autoFocus
          showSoftInputOnFocus
        />
      </View>

      <TouchableOpacity
        style={s.pinToggleRow}
        onPress={() => setShowPin(v => !v)}
        activeOpacity={0.7}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name={showPin ? "eye-off-outline" : "eye-outline"} size={16} color={C.grey2} />
        <Text style={s.pinToggleTxt}>  {showPin ? "Hide PIN" : "Show PIN"}</Text>
      </TouchableOpacity>

      {!!error && <Text style={s.errorTxt}>{error}</Text>}

      <TouchableOpacity style={s.continueBtn} onPress={onSubmit} disabled={loading} activeOpacity={0.85}>
        {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.continueBtnTxt}>{buttonLabel}</Text>}
      </TouchableOpacity>

      {showForgotPin && (
        <TouchableOpacity
          style={{ marginTop: 18, alignItems: "center" }}
          activeOpacity={0.7}
          onPress={onForgotPin}
          disabled={forgotPinLoading}
        >
          {forgotPinLoading ? (
            <ActivityIndicator color={C.grey2} size="small" />
          ) : (
            <>
              <Text style={s.forgotTxt}>Forgot your PIN?</Text>
              <Text style={s.forgotSubTxt}>Ask Zuno to approve a reset</Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {!!footer && (
        <View style={s.privacyRow}>
          <Ionicons name="shield-checkmark-outline" size={13} color="#555" />
          <Text style={s.privacyTxt}>  {footer}</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border },
  body: { flex: 1, paddingHorizontal: 24, paddingTop: 30 },
  iconRing: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.orangeDim, borderWidth: 2, borderColor: "rgba(249,115,22,0.3)", alignItems: "center", justifyContent: "center", marginBottom: 22 },
  title: { color: C.white, fontSize: 24, fontWeight: "900", lineHeight: 30, marginBottom: 10 },
  sub: { color: C.grey2, fontSize: 14, lineHeight: 21, marginBottom: 28 },
  phoneRow: { flexDirection: "row", alignItems: "center", backgroundColor: C.surface, borderRadius: 14, borderWidth: 1.5, borderColor: C.border, overflow: "hidden", marginBottom: 8 },
  flagBox: { paddingHorizontal: 14, paddingVertical: 16, borderRightWidth: 1, borderRightColor: C.border },
  flagTxt: { color: C.white, fontSize: 15, fontWeight: "700" },
  phoneInput: { flex: 1, paddingHorizontal: 14, paddingVertical: 16, color: C.white, fontSize: 16, fontWeight: "700" },
  errorTxt: { color: C.red, fontSize: 13, marginTop: 6, marginBottom: 6 },
  continueBtn: { backgroundColor: C.orange, borderRadius: 16, paddingVertical: 17, alignItems: "center", marginTop: 18 },
  continueBtnTxt: { color: C.white, fontWeight: "900", fontSize: 16 },
  privacyRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 16 },
  privacyTxt: { color: "#555", fontSize: 12 },
  pinWrap: { position: "relative", marginBottom: 8 },
  pinRow: { flexDirection: "row", justifyContent: "space-between" },
  pinDot: { width: 46, height: 56, borderRadius: 12, backgroundColor: C.surface, borderWidth: 1.5, borderColor: C.border, alignItems: "center", justifyContent: "center" },
  pinDotFilled: { borderColor: C.orange, backgroundColor: C.orangeDim },
  pinDotTxt: { color: C.white, fontSize: 22, fontWeight: "900" },
  // Covers the entire dot row exactly, fully transparent, so any tap on
  // the row is a real tap on a real input — not a proxy .focus() call.
  pinOverlayInput: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0, fontSize: 1, color: "transparent" },
  // "Show PIN" row — these two styles were missing before, which is why
  // the label rendered as dark text on the dark background.
  pinToggleRow: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", marginTop: 10, marginBottom: 4, paddingVertical: 4 },
  pinToggleTxt: { color: C.grey2, fontSize: 13, fontWeight: "600" },
  forgotTxt: { color: C.orange, fontSize: 14, fontWeight: "700" },
  forgotSubTxt: { color: "#777", fontSize: 12, marginTop: 2 },

  // PIN reset: waiting / denied screens
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingBottom: 40 },
  ringBox: { width: 120, height: 120, alignItems: "center", justifyContent: "center", marginBottom: 28 },
  ringBase: { position: "absolute", width: 120, height: 120, borderRadius: 60, borderWidth: 6, borderColor: "#262626" },
  ringArc: { position: "absolute", width: 120, height: 120, borderRadius: 60, borderWidth: 6, borderColor: "transparent", borderTopColor: C.orange },
  bigTitle: { color: C.white, fontSize: 24, fontWeight: "900", textAlign: "center", marginBottom: 8 },
  sub2: { color: C.grey2, fontSize: 14, lineHeight: 21, textAlign: "center", marginBottom: 24, maxWidth: 300 },
  statusCard: { alignSelf: "stretch", backgroundColor: "#151515", borderRadius: 14, borderWidth: 1, borderColor: "#262626", padding: 16, gap: 8 },
  rowDone: { color: C.white, fontSize: 14 },
  rowNow: { color: C.orange, fontSize: 14, fontWeight: "700" },
  timer: { color: C.grey2, fontSize: 13, marginTop: 16 },
  ghost: { paddingVertical: 14, paddingHorizontal: 28, borderRadius: 14, borderWidth: 1, borderColor: "#333", marginTop: 18, alignItems: "center" },
  ghostTxt: { color: C.white, fontSize: 15 },
});