import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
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
import ArtisanDashboard from "../../screens/ArtisanDashboard";
import ForgotPasswordFlow from "../../screens/ForgotPasswordFlow";
import { iconEmoji, useZunoCatalog } from "../../screens/useZunoCatalog";
import { useAuth } from "../../services/context";

const API = "https://zuno.ng/api";

// ─── Skill Picker Modal — two-level: categories → services ───────────────────
function SkillPickerModal({ visible, categories, onSelect, onClose }: {
  visible: boolean; categories: any[]; onSelect: (v: string) => void; onClose: () => void;
}) {
  const [activeCat, setActiveCat] = useState<any>(null);

  useEffect(() => {
    if (!visible) setActiveCat(null);
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={s.sheet}>
          <View style={s.sheetHdr}>
            {activeCat ? (
              <TouchableOpacity onPress={() => setActiveCat(null)} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Ionicons name="chevron-back" size={18} color="#FF6B00" />
                <Text style={[s.sheetHdrTxt, { color: "#FF6B00" }]}>All Categories</Text>
              </TouchableOpacity>
            ) : (
              <Text style={s.sheetHdrTxt}>Select Your Skill</Text>
            )}
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color="#888" /></TouchableOpacity>
          </View>
          <ScrollView>
            {!activeCat ? (
              categories.map((cat: any) => (
                <TouchableOpacity key={cat.slug} style={s.sheetItem} onPress={() => setActiveCat(cat)}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <Text style={{ fontSize: 18 }}>{iconEmoji(cat.icon)}</Text>
                      <Text style={s.sheetItemTxt}>{cat.label}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#555" />
                  </View>
                </TouchableOpacity>
              ))
            ) : (
              (activeCat.services || []).map((svc: any) => (
                <TouchableOpacity key={svc.id ?? svc.slug} style={s.sheetItem} onPress={() => { onSelect(svc.label); onClose(); }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Text style={{ fontSize: 18 }}>{svc.emoji || "🔧"}</Text>
                    <Text style={s.sheetItemTxt}>{svc.label}</Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export default function ArtisanScreen() {
  const { loginArtisan, artisanToken, artisanData, loginAdmin } = useAuth();
  const { categories: zunoCategories, cities: zunoCities } = useZunoCatalog();
  const params = useLocalSearchParams<{ tab?: string; phone?: string; ref?: string }>();
  const initialTab: "register" | "login" = params.tab === "login" ? "login" : "register";
  const [tab,           setTab]           = useState<"register" | "login">(initialTab);
  const [regStep,       setRegStep]       = useState<1 | 2 | 3>(1);
  const [form,          setForm]          = useState({ name: "", phone: params.phone || "", email: "", skill: "", lga: "", address: "", experience: "", password: "", referralCode: (params.ref || "").toUpperCase() });
  const [loginForm,     setLoginForm]     = useState({ email: "", password: "" });
  const [loading,       setLoading]       = useState(false);
  const [message,       setMessage]       = useState(
    params.tab === "login"
      ? "Welcome back! Enter your email and password to log in."
      : params.phone
        ? "Phone verified — complete the form below to finish registering."
        : ""
  );
  const [msgOk,         setMsgOk]         = useState(true);
  const [showSkill,     setShowSkill]     = useState(false);
  const [showLga,       setShowLga]       = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [profilePhoto,  setProfilePhoto]  = useState<any>(null);
  const [workPhotos,    setWorkPhotos]    = useState<any[]>([]);
  const [showRegPassword,   setShowRegPassword]   = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
    // ── Nationwide location (State → LGA → Town) from the Zuno backend ──
  const OTHER_TOWN = "Other (type your area)";
  const [ngStates,   setNgStates]   = useState<any[]>([]);
  const [ngLgas,     setNgLgas]     = useState<any[]>([]);
  const [ngTowns,    setNgTowns]    = useState<any[]>([]);
  const [ngStateId,  setNgStateId]  = useState<number | null>(null);
  const [ngLgaId,    setNgLgaId]    = useState<number | null>(null);
  const [stateName,  setStateName]  = useState("");
  const [townName,   setTownName]   = useState("");
  const [townManual, setTownManual] = useState(false);
  const [showState,  setShowState]  = useState(false);
  const [showTown,   setShowTown]   = useState(false);
  const [locLoading, setLocLoading] = useState("");
  const [locError,   setLocError]   = useState("");

  const loadNgStates = async () => {
    setLocLoading("states"); setLocError("");
    try {
      const r = await fetch(`${API}/ng-locations/states`);
      const d = await r.json();
      if (!d.success) throw new Error("bad");
      setNgStates(d.states || []);
    } catch { setLocError("Could not load states. Check your internet, then tap State to retry."); }
    setLocLoading("");
  };
  useEffect(() => { loadNgStates(); }, []);

  const pickState = async (name: string) => {
    const st = ngStates.find((x: any) => x.name === name);
    if (!st) return;
    setNgStateId(st.id); setStateName(name);
    setNgLgaId(null); setNgLgas([]); setNgTowns([]);
    setTownName(""); setTownManual(false);
    setForm(f => ({ ...f, lga: "" }));
    setLocLoading("lgas"); setLocError("");
    try {
      const r = await fetch(`${API}/ng-locations/states/${st.id}/lgas`);
      const d = await r.json();
      if (!d.success) throw new Error("bad");
      setNgLgas(d.lgas || []);
    } catch { setLocError("Could not load LGAs. Please choose the state again."); }
    setLocLoading("");
  };

  const pickLga = async (name: string) => {
    const l = ngLgas.find((x: any) => x.name === name);
    if (!l) return;
    setNgLgaId(l.id);
    setForm(f => ({ ...f, lga: name }));
    setTownName(""); setTownManual(false); setNgTowns([]);
    try {
      const r = await fetch(`${API}/ng-locations/lgas/${l.id}/communities`);
      const d = await r.json();
      if (d.success) setNgTowns(d.communities || []);
    } catch {}
  };

  const pickTown = (name: string) => {
    if (name === OTHER_TOWN) { setTownName(""); setTownManual(true); return; }
    setTownName(name); setTownManual(false);
  };
  const [showForgot,        setShowForgot]        = useState(false);

  if (artisanToken) {
    return <ArtisanDashboard artisan={artisanData} token={artisanToken} />;
  }

  // ── Step 1 → Step 2 ──────────────────────────────────────────────────────
  const goToStep2 = () => {
if (!form.name || !form.phone || !form.email || !form.skill || !ngStateId || !ngLgaId || !form.lga || !form.address|| !form.experience || !form.password) {
      setMessage("Please fill all required fields."); setMsgOk(false); return;
    }
    if (form.password.length < 6) {
      setMessage("Password must be at least 6 characters."); setMsgOk(false); return;
    }
    if (!termsAccepted) {
      setMessage("Please agree to the Terms of Use and Privacy Policy."); setMsgOk(false); return;
    }
    setMessage(""); setRegStep(2);
  };

  // ── Step 2 → Step 3 ──────────────────────────────────────────────────────
  const goToStep3 = () => {
    if (!profilePhoto) {
      setMessage("Please upload your profile photo."); setMsgOk(false); return;
    }
    setMessage(""); setRegStep(3);
  };

  // ── Convert blob URI to base64 (needed for web) ──────────────────────────
  const blobUriToBase64 = async (uri: string): Promise<string> => {
    if (!uri.startsWith("blob:")) return "";
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.onload = () => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = reader.result as string;
          resolve(result.split(",")[1] || "");
        };
        reader.readAsDataURL(xhr.response);
      };
      xhr.open("GET", uri);
      xhr.responseType = "blob";
      xhr.send();
    });
  };

  // ── Pick profile photo ────────────────────────────────────────────────────
  const pickProfilePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") { setMessage("Camera permission is required to take your profile photo."); setMsgOk(false); return; }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true, aspect: [1, 1], quality: 0.6, base64: true, cameraType: ImagePicker.CameraType.front,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      // On web, base64 may be null — convert from blob URI
      if (!asset.base64 && asset.uri?.startsWith("blob:")) {
        const b64 = await blobUriToBase64(asset.uri);
        setProfilePhoto({ ...asset, base64: b64 });
      } else {
        setProfilePhoto(asset);
      }
      setMessage("");
    }
  };

  // ── Pick work photos ──────────────────────────────────────────────────────
  const pickWorkPhotos = async () => {
    if (workPhotos.length >= 10) return;
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { setMessage("Camera roll permission needed."); setMsgOk(false); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true, quality: 0.6, base64: true,
    });
    if (!result.canceled) {
      const remaining = 10 - workPhotos.length;
      const assets = result.assets.slice(0, remaining);
      const processed = await Promise.all(assets.map(async (asset) => {
        if (!asset.base64 && asset.uri?.startsWith("blob:")) {
          const b64 = await blobUriToBase64(asset.uri);
          return { ...asset, base64: b64 };
        }
        return asset;
      }));
      setWorkPhotos(prev => [...prev, ...processed]);
    }
  };

  // ── Submit registration ───────────────────────────────────────────────────
  const handleRegister = async () => {
    if (workPhotos.length === 0) {
      setMessage("Please upload at least 1 work photo."); setMsgOk(false); return;
    }
    setLoading(true); setMessage("");
    try {
      // Use base64 from ImagePicker directly (no extra package needed)
      const payload = {
        full_name:         form.name,
        phone:             form.phone,
        email:             form.email,
        password:          form.password,
        category:          form.skill,
        lga:               form.lga,
        ng_state_id:       ngStateId,
        ng_lga_id:         ngLgaId,
        community:         townName.trim() || null,
        community_manual:  !!townName.trim() && townManual,
        address:           form.address,
        years_experience:  parseInt(form.experience, 10) || 0,
        profile_photo_b64: profilePhoto?.base64 || null,
        profile_photo_ext: profilePhoto?.uri?.split(".").pop()?.toLowerCase() || "jpg",
        work_photos_b64:   workPhotos.map(p => ({
          data: p.base64 || "",
          ext:  p.uri?.split(".").pop()?.toLowerCase() || "jpg",
        })),
        referral_code:     form.referralCode?.trim() || null,
      };

      const res  = await fetch(`${API}/artisan/register-app`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (data.success) {
        setMessage(data.message || "Account created! Please login.");
        setMsgOk(true);
        setTab("login");
        setRegStep(1);
        setProfilePhoto(null);
        setWorkPhotos([]);
        setForm({ name: "", phone: "", email: "", skill: "", lga: "", address: "", experience: "", password: "", referralCode: "" });
        setNgStateId(null); setNgLgaId(null); setStateName("");
        setNgLgas([]); setNgTowns([]); setTownName(""); setTownManual(false);
        setTermsAccepted(false);
      } else {
        setMessage(data.message || "Registration failed. Please try again.");
        setMsgOk(false);
      }
    } catch {
      setMessage("Could not connect. Check your internet.");
      setMsgOk(false);
    }
    setLoading(false);
  };

  // ── Login ─────────────────────────────────────────────────────────────────
  // NOTE: This single form silently checks BOTH admin and artisan credentials.
  // There is no visible admin login anywhere — a device with admin credentials
  // simply lands on the admin dashboard, an artisan lands on theirs. Nothing
  // in the UI reveals that an admin path exists at all.
  const handleLogin = async () => {
    if (!loginForm.email || !loginForm.password) {
      setMessage("Please enter email and password."); setMsgOk(false); return;
    }
    setLoading(true); setMessage("");

    try {
      // Try admin login first — silent, no UI difference if it fails
      const adminRes = await fetch(`${API}/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginForm.email, password: loginForm.password }),
      });
      const adminData = await adminRes.json();
      if (adminData.success && adminData.token) {
        await loginAdmin(adminData.token, adminData.admin);
        setLoading(false);
        return; // _layout.tsx will route to admin dashboard automatically
      }
    } catch {
      // Admin check failing silently is expected for every non-admin login —
      // fall through to the normal artisan flow below.
    }

    try {
      const res  = await fetch(`${API}/artisan/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loginForm),
      });
      const data = await res.json();
      if (data.success && data.token) { loginArtisan(data.token, data.artisan); }
      else { setMessage(data.message || "Login failed."); setMsgOk(false); }
    } catch { setMessage("Could not connect. Check your internet."); setMsgOk(false); }
    setLoading(false);
  };

  // ── Picker modal (skill / LGA) ────────────────────────────────────────────
  const PickerModal = ({ visible, items, onSelect, onClose }: any) => (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay}>
        <View style={s.sheet}>
          <View style={s.sheetHdr}>
            <Text style={s.sheetHdrTxt}>Select</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={22} color="#888" /></TouchableOpacity>
          </View>
          <ScrollView>
            {items.map((item: string, i: number) => (
              <TouchableOpacity key={i} style={s.sheetItem} onPress={() => { onSelect(item); onClose(); }}>
                <Text style={s.sheetItemTxt}>{item}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  // ── Step indicator ────────────────────────────────────────────────────────
  const StepBar = () => (
    <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 24 }}>
      {([1, 2, 3] as const).map((n, idx) => (
        <View key={n} style={{ flexDirection: "row", alignItems: "center", flex: n < 3 ? 1 : undefined }}>
          <View style={{ alignItems: "center" }}>
            <View style={{
              width: 30, height: 30, borderRadius: 15,
              backgroundColor: regStep >= n ? "#FF6B00" : "#222",
              borderWidth: 2, borderColor: regStep >= n ? "#FF6B00" : "#444",
              alignItems: "center", justifyContent: "center",
            }}>
              <Text style={{ color: regStep > n ? "#fff" : regStep === n ? "#fff" : "#555", fontSize: 12, fontWeight: "800" }}>
                {regStep > n ? "✓" : String(n)}
              </Text>
            </View>
            <Text style={{ color: regStep >= n ? "#FF6B00" : "#555", fontSize: 10, fontWeight: "700", marginTop: 3 }}>
              {n === 1 ? "Info" : n === 2 ? "Photo" : "Work"}
            </Text>
          </View>
          {n < 3 && (
            <View style={{ flex: 1, height: 2, backgroundColor: regStep > n ? "#FF6B00" : "#333", marginHorizontal: 6, marginBottom: 14 }} />
          )}
        </View>
      ))}
    </View>
  );

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />
      <ForgotPasswordFlow visible={showForgot} onClose={() => setShowForgot(false)} />
      <SkillPickerModal visible={showSkill} categories={zunoCategories} onSelect={(v: string) => setForm({ ...form, skill: v })} onClose={() => setShowSkill(false)} />
     <PickerModal visible={showState} items={ngStates.map((x: any) => x.name)} onSelect={pickState} onClose={() => setShowState(false)} />
      <PickerModal visible={showLga}   items={ngLgas.map((x: any) => x.name)}   onSelect={pickLga}   onClose={() => setShowLga(false)} />
      <PickerModal visible={showTown}  items={[...ngTowns.map((x: any) => x.name), OTHER_TOWN]} onSelect={pickTown} onClose={() => setShowTown(false)} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
      >
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
          <View style={s.header}>
            <View style={s.headerIcon}><Ionicons name="construct" size={28} color="#fff" /></View>
            <Text style={s.headerTitle}>Artisan Portal</Text>
            <Text style={s.headerSub}>Register or login to your artisan account</Text>
          </View>

          <View style={s.tabRow}>
            {(["register", "login"] as const).map(t => (
              <TouchableOpacity key={t} style={[s.tab, tab === t && s.tabActive]} onPress={() => { setTab(t); setMessage(""); setRegStep(1); }}>
                <Text style={[s.tabTxt, tab === t && s.tabTxtActive]}>{t === "register" ? "Register" : "Login"}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={s.form}>

            {/* ══════════════ REGISTER TAB ══════════════ */}
            {tab === "register" && (
              <>
                <StepBar />

                {/* ── STEP 1: Basic Info ── */}
                {regStep === 1 && (
                  <>
                    <View style={s.row2}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.fieldLabel}>FULL NAME</Text>
                        <TextInput style={s.input} placeholder="Your full name" placeholderTextColor="#aaa" value={form.name} onChangeText={v => setForm({ ...form, name: v })} />
                      </View>
                      <View style={{ width: 12 }} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.fieldLabel}>PHONE</Text>
                        <TextInput style={s.input} placeholder="08012345678" placeholderTextColor="#aaa" keyboardType="phone-pad" value={form.phone} onChangeText={v => setForm({ ...form, phone: v })} />
                      </View>
                    </View>
                    <Text style={s.fieldLabel}>EMAIL</Text>
                    <TextInput style={s.input} placeholder="your@email.com" placeholderTextColor="#aaa" keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={v => setForm({ ...form, email: v })} />
                    <View style={s.row2}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.fieldLabel}>YOUR SKILL</Text>
                        <TouchableOpacity style={s.dropdown} onPress={() => setShowSkill(true)}>
                          <Text style={form.skill ? s.dropVal : s.dropPh}>{form.skill || "Select skill"}</Text>
                          <Ionicons name="chevron-down" size={18} color="#888" />
                        </TouchableOpacity>
                      </View>
                                           <View style={{ width: 12 }} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.fieldLabel}>SELECT STATE</Text>
                        <TouchableOpacity style={s.dropdown} onPress={() => { if (!ngStates.length) loadNgStates(); setShowState(true); }}>
                          <Text style={stateName ? s.dropVal : s.dropPh} numberOfLines={1}>{stateName || (locLoading === "states" ? "Loading..." : "Select state")}</Text>
                          <Ionicons name="chevron-down" size={18} color="#888" />
                        </TouchableOpacity>
                      </View>
                    </View>

                    <Text style={s.fieldLabel}>SELECT LGA / AREA COUNCIL</Text>
                    <TouchableOpacity style={[s.dropdown, !ngStateId && { opacity: 0.5 }]} disabled={!ngStateId || ngLgas.length === 0} onPress={() => setShowLga(true)}>
                      <Text style={form.lga ? s.dropVal : s.dropPh}>{form.lga || (!ngStateId ? "Select state first" : locLoading === "lgas" ? "Loading LGAs..." : "Select LGA")}</Text>
                      <Ionicons name="chevron-down" size={18} color="#888" />
                    </TouchableOpacity>

                    <Text style={s.fieldLabel}>SELECT TOWN / COMMUNITY (OPTIONAL)</Text>
                    {ngTowns.length > 0 && !townManual ? (
                      <TouchableOpacity style={s.dropdown} onPress={() => setShowTown(true)}>
                        <Text style={townName ? s.dropVal : s.dropPh}>{townName || "Select town / community"}</Text>
                        <Ionicons name="chevron-down" size={18} color="#888" />
                      </TouchableOpacity>
                    ) : (
                      <>
                        <TextInput
                          style={[s.input, !ngLgaId && { opacity: 0.5 }]}
                          editable={!!ngLgaId}
                          placeholder="e.g. Lekki Phase 1"
                          placeholderTextColor="#aaa"
                          value={townName}
                          onChangeText={v => { setTownName(v); setTownManual(true); }}
                        />
                        {ngTowns.length > 0 && (
                          <TouchableOpacity onPress={() => { setTownManual(false); setTownName(""); }} style={{ marginTop: -8, marginBottom: 12 }}>
                            <Text style={{ color: "#FF6B00", fontSize: 13, fontWeight: "700" }}>← Choose from list</Text>
                          </TouchableOpacity>
                        )}
                      </>
                    )}
                    {!!locError && <Text style={[s.msg, { color: "#ef4444" }]}>{locError}</Text>}

                    {/* ── House Address ── */}
                    <Text style={s.fieldLabel}>HOUSE ADDRESS</Text>
                    <TextInput
                      style={s.input}
                      placeholder="Your house or shop address"
                      placeholderTextColor="#aaa"
                      value={form.address}
                      onChangeText={v => setForm({ ...form, address: v })}
                    />

                    {/* ── Years of Experience ── */}
                    <Text style={s.fieldLabel}>YEARS OF EXPERIENCE</Text>
                    <TextInput
                      style={s.input}
                      placeholder="e.g. 3"
                      placeholderTextColor="#aaa"
                      keyboardType="number-pad"
                      value={form.experience}
                      onChangeText={v => setForm({ ...form, experience: v.replace(/[^0-9]/g, "") })}
                    />

                    <Text style={s.fieldLabel}>PASSWORD</Text>
                    <View style={s.passwordWrap}>
                      <TextInput
                        style={s.passwordInput}
                        placeholder="Password (min 6 characters)"
                        placeholderTextColor="#aaa"
                        secureTextEntry={!showRegPassword}
                        value={form.password}
                        onChangeText={v => setForm({ ...form, password: v })}
                      />
                      <TouchableOpacity style={s.eyeBtn} onPress={() => setShowRegPassword(!showRegPassword)}>
                        <Ionicons name={showRegPassword ? "eye-off" : "eye"} size={20} color="#888" />
                      </TouchableOpacity>
                    </View>

                    {/* ── Invite & Earn: optional referral code, pre-filled if the
                        artisan arrived via a referral link's ?ref= param ────── */}
                    <Text style={s.fieldLabel}>REFERRAL CODE (OPTIONAL)</Text>
                    <TextInput
                      style={s.input}
                      placeholder="e.g. 7AL68 — from a friend's invite"
                      placeholderTextColor="#aaa"
                      autoCapitalize="characters"
                      value={form.referralCode}
                      onChangeText={v => setForm({ ...form, referralCode: v.toUpperCase() })}
                    />

                    <TouchableOpacity style={s.termsRow} onPress={() => setTermsAccepted(!termsAccepted)} activeOpacity={0.8}>
                      <View style={[s.checkbox, termsAccepted && s.checkboxChecked]}>
                        {termsAccepted && <Text style={s.checkmark}>✓</Text>}
                      </View>
                      <Text style={s.termsTxt}>
                        I agree to Zuno's{" "}
                        <Text style={s.termsLink} onPress={() => Linking.openURL("https://zuno.ng/terms")}>Terms of Use</Text>
                        {" "}and{" "}
                        <Text style={s.termsLink} onPress={() => Linking.openURL("https://zuno.ng/privacy-policy")}>Privacy Policy</Text>
                      </Text>
                    </TouchableOpacity>
                    {!!message && <Text style={[s.msg, { color: msgOk ? "#22c55e" : "#ef4444" }]}>{message}</Text>}
                    <TouchableOpacity style={s.btnOrange} onPress={goToStep2} activeOpacity={0.85}>
                      <Text style={s.btnTxt}>Continue → Add Photo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => { setTab("login"); setMessage(""); }}>
                      <Text style={s.switchTxt}>Already have an account? <Text style={{ color: "#FF6B00" }}>Login here</Text></Text>
                    </TouchableOpacity>
                  </>
                )}

                {/* ── STEP 2: Profile Photo ── */}
                {regStep === 2 && (
                  <>
                    <Text style={{ color: "#fff", fontSize: 17, fontWeight: "800", textAlign: "center", marginBottom: 6 }}>
                      Profile Photo <Text style={{ color: "#FF6B00" }}>★ Required</Text>
                    </Text>
                    <Text style={{ color: "#888", fontSize: 13, textAlign: "center", marginBottom: 20, lineHeight: 20 }}>
                      Take a fresh selfie now — no gallery uploads allowed. This keeps your profile genuine.
                    </Text>
                    <TouchableOpacity
                      onPress={pickProfilePhoto}
                      activeOpacity={0.8}
                      style={{ borderWidth: 2, borderColor: "rgba(255,107,0,0.5)", borderStyle: "dashed", borderRadius: 16, padding: 28, alignItems: "center", backgroundColor: "rgba(255,107,0,0.03)", marginBottom: 16 }}>
                      {profilePhoto ? (
                        <>
                          <Image source={{ uri: profilePhoto.uri }} style={{ width: 100, height: 100, borderRadius: 50, borderWidth: 3, borderColor: "#FF6B00", marginBottom: 10 }} />
                          <Text style={{ color: "#22c55e", fontWeight: "700", fontSize: 14 }}>✅ Photo selected!</Text>
                          <Text style={{ color: "#888", fontSize: 12, marginTop: 4 }}>Tap to change</Text>
                        </>
                      ) : (
                        <>
                          <Text style={{ fontSize: 52, marginBottom: 10 }}>🤳</Text>
                          <Text style={{ color: "#FF6B00", fontWeight: "700", fontSize: 15 }}>Tap to take your photo</Text>
                          <Text style={{ color: "#888", fontSize: 12, marginTop: 6 }}>Camera only — no gallery uploads</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    {!!message && <Text style={[s.msg, { color: msgOk ? "#22c55e" : "#ef4444" }]}>{message}</Text>}
                    <TouchableOpacity style={s.btnOrange} onPress={goToStep3} activeOpacity={0.85}>
                      <Text style={s.btnTxt}>Continue → Add Work Photos</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={s.btnBack} onPress={() => { setRegStep(1); setMessage(""); }} activeOpacity={0.85}>
                      <Text style={s.btnBackTxt}>← Back</Text>
                    </TouchableOpacity>
                  </>
                )}

                {/* ── STEP 3: Work Photos ── */}
                {regStep === 3 && (
                  <>
                    <Text style={{ color: "#fff", fontSize: 17, fontWeight: "800", textAlign: "center", marginBottom: 6 }}>
                      Work Photos <Text style={{ color: "#FF6B00" }}>★ Required</Text>
                    </Text>
                    <Text style={{ color: "#888", fontSize: 13, textAlign: "center", marginBottom: 20, lineHeight: 20 }}>
                      Upload at least 1 photo of past work. More photos = more trust = more clients!
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                      {workPhotos.map((photo, i) => (
                        <View key={i} style={{ width: 90, height: 90, borderRadius: 10, overflow: "hidden" }}>
                          <Image source={{ uri: photo.uri }} style={{ width: 90, height: 90 }} />
                          <TouchableOpacity
                            onPress={() => setWorkPhotos(prev => prev.filter((_, idx) => idx !== i))}
                            style={{ position: "absolute", top: 3, right: 3, backgroundColor: "rgba(0,0,0,0.75)", borderRadius: 10, width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
                            <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      ))}
                      {workPhotos.length < 10 && (
                        <TouchableOpacity
                          onPress={pickWorkPhotos}
                          activeOpacity={0.8}
                          style={{ width: 90, height: 90, borderRadius: 10, borderWidth: 2, borderColor: "rgba(255,107,0,0.4)", borderStyle: "dashed", backgroundColor: "rgba(255,107,0,0.03)", alignItems: "center", justifyContent: "center" }}>
                          <Text style={{ fontSize: 28, color: "#FF6B00" }}>+</Text>
                          <Text style={{ color: "#FF6B00", fontSize: 11, marginTop: 2 }}>Add Photos</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={{ color: "#888", fontSize: 12, textAlign: "right", marginBottom: 12 }}>{workPhotos.length} / 10 photos</Text>
                    {!!message && <Text style={[s.msg, { color: msgOk ? "#22c55e" : "#ef4444" }]}>{message}</Text>}
                    <TouchableOpacity style={s.btnOrange} onPress={handleRegister} disabled={loading} activeOpacity={0.85}>
                      {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>Create Account →</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity style={s.btnBack} onPress={() => { setRegStep(2); setMessage(""); }} activeOpacity={0.85}>
                      <Text style={s.btnBackTxt}>← Back</Text>
                    </TouchableOpacity>
                  </>
                )}
              </>
            )}

            {/* ══════════════ LOGIN TAB ══════════════ */}
            {tab === "login" && (
              <>
                <Text style={s.fieldLabel}>EMAIL</Text>
                <TextInput style={s.input} placeholder="your@email.com" placeholderTextColor="#aaa" keyboardType="email-address" autoCapitalize="none" value={loginForm.email} onChangeText={v => setLoginForm({ ...loginForm, email: v })} />
                <Text style={s.fieldLabel}>PASSWORD</Text>
                <View style={s.passwordWrap}>
                  <TextInput
                    style={s.passwordInput}
                    placeholder="Your password"
                    placeholderTextColor="#aaa"
                    secureTextEntry={!showLoginPassword}
                    value={loginForm.password}
                    onChangeText={v => setLoginForm({ ...loginForm, password: v })}
                  />
                  <TouchableOpacity style={s.eyeBtn} onPress={() => setShowLoginPassword(!showLoginPassword)}>
                    <Ionicons name={showLoginPassword ? "eye-off" : "eye"} size={20} color="#888" />
                  </TouchableOpacity>
                </View>
                {!!message && <Text style={[s.msg, { color: msgOk ? "#22c55e" : "#ef4444" }]}>{message}</Text>}
                <TouchableOpacity onPress={() => setShowForgot(true)} style={{ alignSelf: "flex-end", paddingVertical: 8, marginBottom: 4 }}>
                  <Text style={{ color: "#FF6B00", fontWeight: "700", fontSize: 14 }}>Forgot password?</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.btnOrange} onPress={handleLogin} disabled={loading} activeOpacity={0.85}>
                  {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>Login to Dashboard →</Text>}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setTab("register"); setMessage(""); }}>
                  <Text style={s.switchTxt}>No account? <Text style={{ color: "#FF6B00" }}>Register here</Text></Text>
                </TouchableOpacity>
              </>
            )}

          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:            { flex: 1, backgroundColor: "#0a0a0a" },
  header:          { alignItems: "center", paddingTop: 60, paddingBottom: 24, paddingHorizontal: 20 },
  headerIcon:      { width: 60, height: 60, borderRadius: 16, backgroundColor: "#FF6B00", alignItems: "center", justifyContent: "center", marginBottom: 14 },
  headerTitle:     { color: "#fff", fontSize: 26, fontWeight: "bold" },
  headerSub:       { color: "#888", fontSize: 14, marginTop: 4, textAlign: "center" },
  tabRow:          { flexDirection: "row", marginHorizontal: 20, backgroundColor: "#161616", borderRadius: 12, padding: 4, marginBottom: 24, borderWidth: 1, borderColor: "#222" },
  tab:             { flex: 1, paddingVertical: 13, alignItems: "center", borderRadius: 10 },
  tabActive:       { backgroundColor: "#FF6B00" },
  tabTxt:          { color: "#555", fontWeight: "bold", fontSize: 15 },
  tabTxtActive:    { color: "#fff" },
  form:            { paddingHorizontal: 20, paddingBottom: 50 },
  row2:            { flexDirection: "row", marginBottom: 4 },
  fieldLabel:      { color: "#888", fontSize: 11, fontWeight: "bold", letterSpacing: 0.8, marginBottom: 6, marginTop: 4 },
  input:           { backgroundColor: "#fff", borderRadius: 12, padding: 14, color: "#000", fontSize: 15, marginBottom: 14, borderWidth: 1, borderColor: "#ddd" },
  passwordWrap:    { position: "relative", justifyContent: "center", marginBottom: 14 },
  passwordInput:   { backgroundColor: "#fff", borderRadius: 12, padding: 14, paddingRight: 46, color: "#000", fontSize: 15, borderWidth: 1, borderColor: "#ddd" },
  eyeBtn:          { position: "absolute", right: 14, padding: 6 },
  dropdown:        { backgroundColor: "#fff", borderRadius: 12, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: "#ddd", flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  dropVal:         { color: "#000", fontSize: 15 },
  dropPh:          { color: "#aaa", fontSize: 15 },
  btnOrange:       { backgroundColor: "#FF6B00", borderRadius: 14, paddingVertical: 17, alignItems: "center", marginTop: 8, marginBottom: 10 },
  btnTxt:          { color: "#fff", fontWeight: "bold", fontSize: 16 },
  btnBack:         { backgroundColor: "transparent", borderRadius: 14, paddingVertical: 15, alignItems: "center", marginBottom: 16, borderWidth: 1, borderColor: "#333" },
  btnBackTxt:      { color: "#888", fontWeight: "bold", fontSize: 15 },
  switchTxt:       { color: "#888", textAlign: "center", fontSize: 14 },
  msg:             { textAlign: "center", marginBottom: 12, fontSize: 14 },
  overlay:         { flex: 1, backgroundColor: "rgba(0,0,0,0.78)", justifyContent: "flex-end" },
  sheet:           { backgroundColor: "#161616", borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "70%", paddingBottom: 30 },
  sheetHdr:        { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 20, borderBottomWidth: 1, borderBottomColor: "#222" },
  sheetHdrTxt:     { color: "#fff", fontSize: 16, fontWeight: "bold" },
  sheetItem:       { padding: 16, borderBottomWidth: 1, borderBottomColor: "#1e1e1e" },
  sheetItemTxt:    { color: "#fff", fontSize: 15 },
  termsRow:        { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 16, padding: 12, backgroundColor: "rgba(255,107,0,0.06)", borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,107,0,0.2)" },
  checkbox:        { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: "#FF6B00", backgroundColor: "transparent", alignItems: "center", justifyContent: "center", marginTop: 1, flexShrink: 0 },
  checkboxChecked: { backgroundColor: "#FF6B00" },
  checkmark:       { color: "#fff", fontSize: 14, fontWeight: "900" },
  termsTxt:        { color: "#ccc", fontSize: 13, lineHeight: 20, flex: 1 },
  termsLink:       { color: "#FF6B00", fontWeight: "700" },
});