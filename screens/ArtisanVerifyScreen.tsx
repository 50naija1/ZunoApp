import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  ActivityIndicator,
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

const API = "https://zuno.ng/api";

const C = {
  bg: "#080808",
  surface: "#0d1f0d",
  border: "rgba(34,197,94,0.2)",
  green: "#22c55e",
  greenDim: "rgba(34,197,94,0.13)",
  white: "#ffffff",
  grey2: "#888888",
};

interface ArtisanVerifyScreenProps {
  visible: boolean;
  onClose: () => void;
  // exists === true  -> this phone already belongs to an artisan -> caller should open Login
  // exists === false -> new phone -> caller should open Registration, pre-filled with this phone
  onVerified: (phone: string, exists: boolean) => void;
}

// ─── Artisan phone verification — image-3 style, green theme ────────────────
// Does NOT register or log in anyone itself. It only answers the question
// "does this phone belong to an existing artisan?" via /api/artisan/phone-check,
// then hands control back to the caller (index.tsx) to route into
// app/artisan.tsx on the correct tab. Nothing in artisan.tsx's own
// register/login logic is touched by this screen.
export default function ArtisanVerifyScreen({ visible, onClose, onVerified }: ArtisanVerifyScreenProps) {
  const insets = useSafeAreaInsets();

  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const checkAndContinue = async () => {
    if (!phone.trim()) {
      setError("Please enter your phone number.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API}/artisan/phone-check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        onVerified(phone.trim(), !!data.exists);
      } else {
        setError(data.message || "Could not verify this number. Please try again.");
      }
    } catch {
      setError("Could not connect. Please check your internet and try again.");
    }
    setLoading(false);
  };

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 16 }}>
          <TouchableOpacity style={s.backBtn} onPress={onClose} activeOpacity={0.7}>
            <Ionicons name="chevron-back" size={22} color={C.white} />
          </TouchableOpacity>
        </View>

        <View style={s.body}>
          <View style={s.iconRing}>
            <Ionicons name="construct" size={28} color={C.green} />
          </View>
          <Text style={s.title}>Join Zuno as an Artisan</Text>
          <Text style={s.sub}>
            Enter your phone number to continue. We'll use it to create or access your artisan account.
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

          <TouchableOpacity style={s.continueBtn} onPress={checkAndContinue} disabled={loading} activeOpacity={0.85}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.continueBtnTxt}>Continue →</Text>}
          </TouchableOpacity>

          <View style={s.privacyRow}>
            <Ionicons name="shield-checkmark-outline" size={13} color="#555" />
            <Text style={s.privacyTxt}>  Your number is safe with us.</Text>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#111111", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#242424" },
  body: { flex: 1, paddingHorizontal: 24, paddingTop: 30 },
  iconRing: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.greenDim, borderWidth: 2, borderColor: "rgba(34,197,94,0.3)", alignItems: "center", justifyContent: "center", marginBottom: 22 },
  title: { color: C.white, fontSize: 24, fontWeight: "900", lineHeight: 30, marginBottom: 10 },
  sub: { color: C.grey2, fontSize: 14, lineHeight: 21, marginBottom: 28 },
  phoneRow: { flexDirection: "row", alignItems: "center", backgroundColor: "#111111", borderRadius: 14, borderWidth: 1.5, borderColor: "#242424", overflow: "hidden", marginBottom: 8 },
  flagBox: { paddingHorizontal: 14, paddingVertical: 16, borderRightWidth: 1, borderRightColor: "#242424" },
  flagTxt: { color: C.white, fontSize: 15, fontWeight: "700" },
  phoneInput: { flex: 1, paddingHorizontal: 14, paddingVertical: 16, color: C.white, fontSize: 16, fontWeight: "700" },
  errorTxt: { color: "#ef4444", fontSize: 13, marginTop: 6, marginBottom: 6 },
  continueBtn: { backgroundColor: C.green, borderRadius: 16, paddingVertical: 17, alignItems: "center", marginTop: 18 },
  continueBtnTxt: { color: C.white, fontWeight: "900", fontSize: 16 },
  privacyRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 16 },
  privacyTxt: { color: "#555", fontSize: 12 },
});