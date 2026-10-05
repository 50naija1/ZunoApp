import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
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

const API = "https://zuno.ng/api";
const SESSION_KEY = "zuno_guest_session";

interface GuestSettingsScreenProps {
  visible: boolean;
  onClose: () => void;
  sessionToken: string | null;
  displayName: string;
  onUpdated: (patch: { display_name?: string }) => void;
  onLogout: () => void;
  onSupport: () => void;
}

export default function GuestSettingsScreen({
  visible, onClose, sessionToken, displayName, onUpdated, onLogout, onSupport,
}: GuestSettingsScreenProps) {
  const insets = useSafeAreaInsets();

  const [fullName, setFullName] = useState(displayName || "");
  const [savingAccount, setSavingAccount] = useState(false);

  const [pushEnabled,  setPushEnabled]  = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // ─── Change PIN ──────────────────────────────────────────────────────────
  const [showChangePin, setShowChangePin] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmNewPin, setConfirmNewPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);

  const resetPinForm = () => {
    setCurrentPin("");
    setNewPin("");
    setConfirmNewPin("");
    setShowChangePin(false);
  };

  const submitChangePin = async () => {
    if (!/^\d{6}$/.test(currentPin)) {
      Alert.alert("Check your PIN", "Enter your current 6-digit PIN.");
      return;
    }
    if (!/^\d{6}$/.test(newPin)) {
      Alert.alert("Check your PIN", "New PIN must be exactly 6 digits.");
      return;
    }
    if (newPin !== confirmNewPin) {
      Alert.alert("PINs don't match", "Please re-enter your new PIN.");
      return;
    }
    setSavingPin(true);
    try {
      const res = await fetch(`${API}/guest/change-pin`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({
          current_pin: currentPin,
          new_pin: newPin,
          confirm_new_pin: confirmNewPin,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        resetPinForm();
        Alert.alert("PIN updated", "Your Zuno PIN has been changed successfully.");
      } else {
        Alert.alert("Couldn't change PIN", data.message || "Please try again.");
      }
    } catch {
      Alert.alert("Error", "Could not connect. Check your internet.");
    }
    setSavingPin(false);
  };

  const saveAccount = async () => {
    if (!fullName.trim()) {
      Alert.alert("Missing info", "Please enter your name.");
      return;
    }
    setSavingAccount(true);
    try {
      const res = await fetch(`${API}/guest/profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ display_name: fullName }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data.success ?? true)) {
        try {
          const stored = await AsyncStorage.getItem(SESSION_KEY);
          const parsed = stored ? JSON.parse(stored) : {};
          await AsyncStorage.setItem(
            SESSION_KEY,
            JSON.stringify({ ...parsed, display_name: fullName })
          );
        } catch {}
        onUpdated({ display_name: fullName });
        Alert.alert("Saved", "Your account details have been updated.");
      } else {
        Alert.alert("Error", data.message || "Could not save changes.");
      }
    } catch {
      Alert.alert("Error", "Could not connect. Check your internet.");
    }
    setSavingAccount(false);
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      "Delete Account",
      "This will permanently delete your Zuno account and all your data. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete", style: "destructive", onPress: () => {
            Alert.alert("Not yet available", "Account deletion isn't wired up yet — contact support to close your account for now.");
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor="#0a0a0a" />
        <View style={[s.header, { paddingTop: insets.top + 10 }]}>
          <Text style={s.headerTitle}>Settings</Text>
          <TouchableOpacity style={s.closeBtn} onPress={onClose} activeOpacity={0.8}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ paddingBottom: 60 }} showsVerticalScrollIndicator={false}>

          {/* ── ACCOUNT INFO ─────────────────────────────────────────── */}
          <Text style={s.sectionTitle}>ACCOUNT INFO</Text>
          <View style={s.card}>
            <Text style={s.fieldLabel}>FULL NAME</Text>
            <TextInput
              style={s.input}
              value={fullName}
              onChangeText={setFullName}
              placeholderTextColor="#666"
              placeholder="Your full name"
            />
            <TouchableOpacity style={s.saveBtn} onPress={saveAccount} disabled={savingAccount} activeOpacity={0.85}>
              {savingAccount ? <ActivityIndicator color="#fff" /> : <Text style={s.saveBtnTxt}>Save Changes</Text>}
            </TouchableOpacity>
          </View>

          {/* ── SECURITY ─────────────────────────────────────────────── */}
          <Text style={s.sectionTitle}>SECURITY</Text>
          <View style={s.card}>
            {!showChangePin ? (
              <TouchableOpacity style={s.pinRowCollapsed} onPress={() => setShowChangePin(true)} activeOpacity={0.7}>
                <View style={s.pinIconWrap}>
                  <Ionicons name="lock-closed-outline" size={17} color="#f97316" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.toggleLabel}>Change PIN</Text>
                  <Text style={s.toggleSub}>Update the PIN used to sign into your account</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#555" />
              </TouchableOpacity>
            ) : (
              <View>
                <Text style={s.fieldLabel}>CURRENT PIN</Text>
                <TextInput
                  style={s.input}
                  value={currentPin}
                  onChangeText={v => setCurrentPin(v.replace(/[^0-9]/g, "").slice(0, 6))}
                  placeholderTextColor="#666"
                  placeholder="••••••"
                  keyboardType="number-pad"
                  maxLength={6}
                  secureTextEntry
                />
                <Text style={s.fieldLabel}>NEW PIN</Text>
                <TextInput
                  style={s.input}
                  value={newPin}
                  onChangeText={v => setNewPin(v.replace(/[^0-9]/g, "").slice(0, 6))}
                  placeholderTextColor="#666"
                  placeholder="••••••"
                  keyboardType="number-pad"
                  maxLength={6}
                  secureTextEntry
                />
                <Text style={s.fieldLabel}>CONFIRM NEW PIN</Text>
                <TextInput
                  style={s.input}
                  value={confirmNewPin}
                  onChangeText={v => setConfirmNewPin(v.replace(/[^0-9]/g, "").slice(0, 6))}
                  placeholderTextColor="#666"
                  placeholder="••••••"
                  keyboardType="number-pad"
                  maxLength={6}
                  secureTextEntry
                />
                <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                  <TouchableOpacity style={s.pinCancelBtn} onPress={resetPinForm} disabled={savingPin} activeOpacity={0.8}>
                    <Text style={s.pinCancelBtnTxt}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.saveBtn, { flex: 1, marginTop: 0 }]} onPress={submitChangePin} disabled={savingPin} activeOpacity={0.85}>
                    {savingPin ? <ActivityIndicator color="#fff" /> : <Text style={s.saveBtnTxt}>Update PIN</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>

          {/* ── NOTIFICATIONS ────────────────────────────────────────── */}
          <Text style={s.sectionTitle}>NOTIFICATIONS</Text>
          <View style={s.card}>
            <View style={s.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.toggleLabel}>Push Notifications</Text>
                <Text style={s.toggleSub}>Get notified about job updates and messages</Text>
              </View>
              <Switch value={pushEnabled} onValueChange={setPushEnabled} trackColor={{ false: "#333", true: "#22c55e" }} thumbColor="#fff" />
            </View>
            <View style={[s.toggleRow, { borderTopWidth: 1, borderTopColor: "#1e1e1e", paddingTop: 14, marginTop: 4 }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.toggleLabel}>Alert Sound</Text>
                <Text style={s.toggleSub}>Play a sound for new messages and updates</Text>
              </View>
              <Switch value={soundEnabled} onValueChange={setSoundEnabled} trackColor={{ false: "#333", true: "#22c55e" }} thumbColor="#fff" />
            </View>
          </View>

          {/* ── SUPPORT ──────────────────────────────────────────────── */}
          <Text style={s.sectionTitle}>SUPPORT</Text>
          <View style={s.card}>
            <TouchableOpacity style={s.pinRowCollapsed} onPress={onSupport} activeOpacity={0.7}>
              <View style={[s.pinIconWrap, { backgroundColor: "rgba(34,197,94,0.13)" }]}>
                <Ionicons name="headset-outline" size={17} color="#22c55e" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.toggleLabel}>Help & Support</Text>
                <Text style={s.toggleSub}>Chat with a real Zuno team member</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#555" />
            </TouchableOpacity>
          </View>

          {/* ── ABOUT ────────────────────────────────────────────────── */}
          <Text style={s.sectionTitle}>ABOUT</Text>
          <View style={s.card}>
            <View style={s.linkRow}>
              <Text style={s.linkLabel}>App Version</Text>
              <Text style={s.linkValue}>1.0.0</Text>
            </View>
            <TouchableOpacity style={[s.linkRow, s.linkRowTouchable]} activeOpacity={0.7}>
              <Text style={s.linkLabel}>Terms & Conditions</Text>
              <Ionicons name="chevron-forward" size={16} color="#555" />
            </TouchableOpacity>
            <TouchableOpacity style={[s.linkRow, s.linkRowTouchable]} activeOpacity={0.7}>
              <Text style={s.linkLabel}>Privacy Policy</Text>
              <Ionicons name="chevron-forward" size={16} color="#555" />
            </TouchableOpacity>
          </View>

          {/* ── DANGER ZONE ──────────────────────────────────────────── */}
          <Text style={[s.sectionTitle, { color: "#ef4444" }]}>DANGER ZONE</Text>
          <View style={s.card}>
            <TouchableOpacity style={s.dangerBtn} onPress={onLogout} activeOpacity={0.85}>
              <Ionicons name="log-out-outline" size={18} color="#f97316" />
              <Text style={s.dangerBtnTxtOrange}>Logout</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.dangerBtn, { marginTop: 10 }]} onPress={confirmDeleteAccount} activeOpacity={0.85}>
              <Ionicons name="trash-outline" size={18} color="#ef4444" />
              <Text style={s.dangerBtnTxt}>Delete Account</Text>
            </TouchableOpacity>
          </View>

        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root:             { flex: 1, backgroundColor: "#0a0a0a" },
  header:           { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  headerTitle:      { color: "#fff", fontSize: 20, fontWeight: "800" },
  closeBtn:         { width: 40, height: 40, borderRadius: 10, backgroundColor: "#161616", alignItems: "center", justifyContent: "center" },
  sectionTitle:     { color: "#666", fontSize: 11, fontWeight: "800", letterSpacing: 1.2, marginTop: 22, marginBottom: 10, marginHorizontal: 16 },
  card:             { backgroundColor: "#161616", borderRadius: 14, padding: 16, marginHorizontal: 16, borderWidth: 1, borderColor: "#222" },
  fieldLabel:       { color: "#666", fontSize: 11, fontWeight: "700", letterSpacing: 0.6, marginBottom: 6, marginTop: 4 },
  input:            { backgroundColor: "#0d0d0d", borderRadius: 10, padding: 12, color: "#fff", fontSize: 14, marginBottom: 12, borderWidth: 1, borderColor: "#252525" },
  saveBtn:          { backgroundColor: "#f97316", borderRadius: 12, paddingVertical: 14, alignItems: "center", marginTop: 4 },
  saveBtnTxt:       { color: "#fff", fontWeight: "800", fontSize: 14 },
  toggleRow:        { flexDirection: "row", alignItems: "center", gap: 12 },
  toggleLabel:      { color: "#fff", fontSize: 14, fontWeight: "700" },
  toggleSub:        { color: "#666", fontSize: 12, marginTop: 2 },
  linkRow:          { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 13 },
  linkRowTouchable: { borderTopWidth: 1, borderTopColor: "#1e1e1e" },
  linkLabel:        { color: "#ccc", fontSize: 14 },
  linkValue:        { color: "#555", fontSize: 13 },
  dangerBtn:        { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#0d0d0d", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "#252525" },
  dangerBtnTxt:     { color: "#ef4444", fontWeight: "700", fontSize: 14 },
  dangerBtnTxtOrange: { color: "#f97316", fontWeight: "700", fontSize: 14 },
  pinRowCollapsed:  { flexDirection: "row", alignItems: "center", gap: 12 },
  pinIconWrap:      { width: 34, height: 34, borderRadius: 10, backgroundColor: "rgba(249,115,22,0.13)", alignItems: "center", justifyContent: "center" },
  pinCancelBtn:     { paddingVertical: 14, paddingHorizontal: 20, borderRadius: 12, borderWidth: 1, borderColor: "#252525", alignItems: "center", justifyContent: "center" },
  pinCancelBtnTxt:  { color: "#999", fontWeight: "700", fontSize: 14 },
});