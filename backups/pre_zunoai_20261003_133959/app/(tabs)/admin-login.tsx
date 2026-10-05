import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../../services/context";

const API = "https://zuno.ng/api";

const C = {
  bg:      "#080808",
  surface: "#111111",
  border:  "#242424",
  purple:  "#a78bfa",
  white:   "#ffffff",
  grey1:   "#cccccc",
  grey2:   "#888888",
  red:     "#ef4444",
};

export default function AdminLoginScreen() {
  const router = useRouter();
  const { loginAdmin } = useAuth();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async () => {
    if (!username.trim() || !password) {
      setError("Please enter username and password");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API}/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json();
      if (data.success && data.token) {
        await loginAdmin(data.token, data.admin);
        router.replace("/admin-dashboard");
      } else {
        setError(data.message || "Invalid credentials");
      }
    } catch (e) {
      setError("Network error. Please try again.");
    }
    setLoading(false);
  };

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.header}>
        <View style={s.iconCircle}>
          <Ionicons name="shield-checkmark" size={32} color={C.purple} />
        </View>
        <Text style={s.title}>Zuno Admin</Text>
        <Text style={s.subtitle}>Restricted access — authorized personnel only</Text>
      </View>

      <View style={s.form}>
        <View style={s.inputWrap}>
          <Text style={s.label}>Username or Email</Text>
          <TextInput
            style={s.input}
            value={username}
            onChangeText={setUsername}
            placeholder="Enter admin username"
            placeholderTextColor={C.grey2}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={s.inputWrap}>
          <Text style={s.label}>Password</Text>
          <View style={s.passwordRow}>
            <TextInput
              style={s.passwordInput}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              placeholderTextColor={C.grey2}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
            />
            <TouchableOpacity onPress={() => setShowPassword(!showPassword)}>
              <Ionicons name={showPassword ? "eye-off" : "eye"} size={20} color={C.grey2} />
            </TouchableOpacity>
          </View>
        </View>

        {!!error && (
          <View style={s.errorBox}>
            <Ionicons name="alert-circle" size={16} color={C.red} />
            <Text style={s.errorTxt}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[s.loginBtn, loading && { opacity: 0.7 }]}
          onPress={handleLogin}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color={C.white} />
          ) : (
            <Text style={s.loginBtnTxt}>Login</Text>
          )}
        </TouchableOpacity>

        <View style={s.noticeBox}>
          <Ionicons name="lock-closed" size={14} color={C.grey2} />
          <Text style={s.noticeTxt}>
            {"  "}This area is monitored. All activity is logged.
          </Text>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root:    { flex: 1, backgroundColor: C.bg, justifyContent: "center", paddingHorizontal: 24 },
  header:  { alignItems: "center", marginBottom: 40 },
  iconCircle: {
    width: 64, height: 64, borderRadius: 32,
    backgroundColor: "rgba(167,139,250,0.12)",
    borderWidth: 1, borderColor: "rgba(167,139,250,0.3)",
    alignItems: "center", justifyContent: "center", marginBottom: 16,
  },
  title:    { color: C.white, fontSize: 24, fontWeight: "900" },
  subtitle: { color: C.grey2, fontSize: 13, marginTop: 6, textAlign: "center" },

  form: { gap: 16 },
  inputWrap: { gap: 8 },
  label: { color: C.grey1, fontSize: 13, fontWeight: "700" },
  input: {
    backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border,
    paddingHorizontal: 16, paddingVertical: 14, color: C.white, fontSize: 15,
  },
  passwordRow: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border,
    paddingHorizontal: 16,
  },
  passwordInput: { flex: 1, paddingVertical: 14, color: C.white, fontSize: 15 },

  errorBox: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: "rgba(239,68,68,0.1)", borderRadius: 10, padding: 12,
    borderWidth: 1, borderColor: "rgba(239,68,68,0.25)",
  },
  errorTxt: { color: C.red, fontSize: 13, flex: 1 },

  loginBtn: {
    backgroundColor: C.purple, borderRadius: 14, paddingVertical: 16,
    alignItems: "center", justifyContent: "center", marginTop: 8,
  },
  loginBtnTxt: { color: C.white, fontWeight: "900", fontSize: 16 },

  noticeBox: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 20 },
  noticeTxt: { color: C.grey2, fontSize: 11 },
});