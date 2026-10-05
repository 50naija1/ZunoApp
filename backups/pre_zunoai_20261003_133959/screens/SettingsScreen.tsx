import { Ionicons } from "@expo/vector-icons";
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
import { useAuth } from "../services/context";

const API = "https://zuno.ng/api";

interface SettingsScreenProps {
  visible: boolean;
  onClose: () => void;
  onLogout: () => void;
}

export default function SettingsScreen({ visible, onClose, onLogout }: SettingsScreenProps) {
  const insets = useSafeAreaInsets();
  const { artisanData, artisanToken, refreshArtisanData } = useAuth();

  // ── Account fields ──────────────────────────────────────────────────────
  const [fullName, setFullName] = useState(artisanData?.full_name || "");
  const [phone,    setPhone]    = useState(artisanData?.phone || "");
  const [address,  setAddress]  = useState(artisanData?.address || "");
  const [savingAccount, setSavingAccount] = useState(false);

  // ── Notification prefs ──────────────────────────────────────────────────
  const [pushEnabled,  setPushEnabled]  = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  // ── Payout details ───────────────────────────────────────────────────────
  const [bankName,      setBankName]      = useState(artisanData?.bank_name || "");
  const [accountNumber, setAccountNumber] = useState(artisanData?.account_number || "");
  const [accountName,   setAccountName]   = useState(artisanData?.account_name || "");
  const [savingPayout, setSavingPayout]   = useState(false);

  // ── Change password ──────────────────────────────────────────────────────
  const [currentPw, setCurrentPw] = useState("");
  const [newPw,     setNewPw]     = useState("");
  const [changingPw, setChangingPw] = useState(false);

  const saveAccount = async () => {
    setSavingAccount(true);
    try {
      // TODO: confirm this endpoint with the backend
      const res = await fetch(`${API}/artisan/profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ full_name: fullName, phone, address }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        Alert.alert("Saved", "Your account details have been updated.");
        refreshArtisanData?.();
      } else {
        Alert.alert("Error", data.message || "Could not save changes.");
      }
    } catch {
      Alert.alert("Error", "Could not connect. Check your internet.");
    }
    setSavingAccount(false);
  };

  const savePayout = async () => {
    setSavingPayout(true);
    try {
      // TODO: confirm this endpoint with the backend
      const res = await fetch(`${API}/artisan/payout-details`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ bank_name: bankName, account_number: accountNumber, account_name: accountName }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        Alert.alert("Saved", "Your payout details have been updated.");
      } else {
        Alert.alert("Error", data.message || "Could not save payout details.");
      }
    } catch {
      Alert.alert("Error", "Could not connect. Check your internet.");
    }
    setSavingPayout(false);
  };

  const changePassword = async () => {
    if (!currentPw || !newPw) {
      Alert.alert("Missing info", "Please fill in both password fields.");
      return;
    }
    if (newPw.length < 6) {
      Alert.alert("Too short", "New password must be at least 6 characters.");
      return;
    }
    setChangingPw(true);
    try {
      // TODO: confirm this endpoint with the backend
      const res = await fetch(`${API}/artisan/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${artisanToken}` },
        body: JSON.stringify({ current_password: currentPw, new_password: newPw }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        Alert.alert("Password updated", "Your password has been changed.");
        setCurrentPw(""); setNewPw("");
      } else {
        Alert.alert("Error", data.message || "Could not change password.");
      }
    } catch {
      Alert.alert("Error", "Could not connect. Check your internet.");
    }
    setChangingPw(false);
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      "Delete Account",
      "This will permanently delete your Zuno artisan account and all your data. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => {
          // TODO: wire to a real delete-account endpoint, then log out
          Alert.alert("Not yet available", "Account deletion isn't wired up yet — contact support to close your account for now.");
        }},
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

          {/* ── Account Info ── */}
          <Text style={s.sectionTitle}>ACCOUNT INFO</Text>
          <View style={s.card}>
            <Text style={s.fieldLabel}>FULL NAME</Text>
            <TextInput style={s.input} value={fullName} onChangeText={setFullName} placeholderTextColor="#666" placeholder="Your full name" />
            <Text style={s.fieldLabel}>PHONE</Text>
            <TextInput style={s.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholderTextColor="#666" placeholder="08012345678" />
            <Text style={s.fieldLabel}>HOUSE ADDRESS</Text>
            <TextInput style={s.input} value={address} onChangeText={setAddress} placeholderTextColor="#666" placeholder="Your house or shop address" />
            <TouchableOpacity style={s.saveBtn} onPress={saveAccount} disabled={savingAccount} activeOpacity={0.85}>
              {savingAccount ? <ActivityIndicator color="#fff" /> : <Text style={s.saveBtnTxt}>Save Changes</Text>}
            </TouchableOpacity>
          </View>

          {/* ── Notifications ── */}
          <Text style={s.sectionTitle}>NOTIFICATIONS</Text>
          <View style={s.card}>
            <View style={s.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.toggleLabel}>Push Notifications</Text>
                <Text style={s.toggleSub}>Get notified about new job alerts and messages</Text>
              </View>
              <Switch value={pushEnabled} onValueChange={setPushEnabled} trackColor={{ false: "#333", true: "#22c55e" }} thumbColor="#fff" />
            </View>
            <View style={[s.toggleRow, { borderTopWidth: 1, borderTopColor: "#1e1e1e", paddingTop: 14, marginTop: 4 }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.toggleLabel}>Alert Sound</Text>
                <Text style={s.toggleSub}>Play a sound when a new job alert comes in</Text>
              </View>
              <Switch value={soundEnabled} onValueChange={setSoundEnabled} trackColor={{ false: "#333", true: "#22c55e" }} thumbColor="#fff" />
            </View>
          </View>

          {/* ── Payout Details ── */}
          <Text style={s.sectionTitle}>PAYOUT DETAILS</Text>
          <View style={s.card}>
            <Text style={s.fieldLabel}>BANK NAME</Text>
            <TextInput style={s.input} value={bankName} onChangeText={setBankName} placeholderTextColor="#666" placeholder="e.g. GTBank" />
            <Text style={s.fieldLabel}>ACCOUNT NUMBER</Text>
            <TextInput style={s.input} value={accountNumber} onChangeText={setAccountNumber} keyboardType="number-pad" placeholderTextColor="#666" placeholder="0123456789" />
            <Text style={s.fieldLabel}>ACCOUNT NAME</Text>
            <TextInput style={s.input} value={accountName} onChangeText={setAccountName} placeholderTextColor="#666" placeholder="Name on the account" />
            <TouchableOpacity style={s.saveBtn} onPress={savePayout} disabled={savingPayout} activeOpacity={0.85}>
              {savingPayout ? <ActivityIndicator color="#fff" /> : <Text style={s.saveBtnTxt}>Save Payout Details</Text>}
            </TouchableOpacity>
          </View>

          {/* ── Security ── */}
          <Text style={s.sectionTitle}>SECURITY</Text>
          <View style={s.card}>
            <Text style={s.fieldLabel}>CURRENT PASSWORD</Text>
            <TextInput style={s.input} value={currentPw} onChangeText={setCurrentPw} secureTextEntry placeholderTextColor="#666" placeholder="••••••••" />
            <Text style={s.fieldLabel}>NEW PASSWORD</Text>
            <TextInput style={s.input} value={newPw} onChangeText={setNewPw} secureTextEntry placeholderTextColor="#666" placeholder="Min 6 characters" />
            <TouchableOpacity style={s.saveBtn} onPress={changePassword} disabled={changingPw} activeOpacity={0.85}>
              {changingPw ? <ActivityIndicator color="#fff" /> : <Text style={s.saveBtnTxt}>Change Password</Text>}
            </TouchableOpacity>
          </View>

          {/* ── About ── */}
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

          {/* ── Danger Zone ── */}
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
  root:           { flex: 1, backgroundColor: "#0a0a0a" },
  header:         { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  headerTitle:    { color: "#fff", fontSize: 20, fontWeight: "800" },
  closeBtn:       { width: 40, height: 40, borderRadius: 10, backgroundColor: "#161616", alignItems: "center", justifyContent: "center" },
  sectionTitle:   { color: "#666", fontSize: 11, fontWeight: "800", letterSpacing: 1.2, marginTop: 22, marginBottom: 10, marginHorizontal: 16 },
  card:           { backgroundColor: "#161616", borderRadius: 14, padding: 16, marginHorizontal: 16, borderWidth: 1, borderColor: "#222" },
  fieldLabel:     { color: "#666", fontSize: 11, fontWeight: "700", letterSpacing: 0.6, marginBottom: 6, marginTop: 4 },
  input:          { backgroundColor: "#0d0d0d", borderRadius: 10, padding: 12, color: "#fff", fontSize: 14, marginBottom: 12, borderWidth: 1, borderColor: "#252525" },
  saveBtn:        { backgroundColor: "#f97316", borderRadius: 12, paddingVertical: 14, alignItems: "center", marginTop: 4 },
  saveBtnTxt:     { color: "#fff", fontWeight: "800", fontSize: 14 },
  toggleRow:      { flexDirection: "row", alignItems: "center", gap: 12 },
  toggleLabel:    { color: "#fff", fontSize: 14, fontWeight: "700" },
  toggleSub:      { color: "#666", fontSize: 12, marginTop: 2 },
  linkRow:        { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 13 },
  linkRowTouchable: { borderTopWidth: 1, borderTopColor: "#1e1e1e" },
  linkLabel:      { color: "#ccc", fontSize: 14 },
  linkValue:      { color: "#555", fontSize: 13 },
  dangerBtn:      { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#0d0d0d", borderRadius: 12, padding: 14, borderWidth: 1, borderColor: "#252525" },
  dangerBtnTxt:   { color: "#ef4444", fontWeight: "700", fontSize: 14 },
  dangerBtnTxtOrange: { color: "#f97316", fontWeight: "700", fontSize: 14 },
});