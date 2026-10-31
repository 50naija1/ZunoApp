import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useZunoCatalog } from "../screens/useZunoCatalog";
const API      = "https://zuno.ng/api";
const ADMIN_WA = "2348144202404";
const { width: SW, height: SH } = Dimensions.get("window");

// Card sizes
const CARD_W      = 158;                    // horizontal row card
const GRID_GAP    = 12;
const GRID_CARD_W = (SW - 32 - GRID_GAP) / 2; // 2-column "See all" grid

const C = {
  bg:        "#080808",
  surface:   "#111111",
  surface2:  "#181818",
  card:      "#141414",
  border:    "#242424",
  orange:    "#f97316",
  orangeDeep:"#ea6c0a",
  orangeDim: "rgba(249,115,22,0.12)",
  green:     "#22c55e",
  greenDim:  "rgba(34,197,94,0.10)",
  amber:     "#f59e0b",
  blue:      "#60a5fa",
  purple:    "#a78bfa",
  white:     "#ffffff",
  g1:        "#cccccc",
  g2:        "#888888",
  g3:        "#555555",
  g4:        "#2a2a2a",
};

const LGAS = [
  "All Areas","Lekki","Victoria Island","Ikoyi","Ajah","Ikeja",
  "Surulere","Yaba","Gbagada","Magodo","Ojodu","Ikorodu","Mushin",
  "Oshodi","Agege","Apapa","Alimosho","Kosofe","Shomolu",
  "Maryland","Festac","Badagry","Epe","Other",
];

const TRADES = [
  { key:"All",               icon:"view-grid"    },
  { key:"AC Technician",     icon:"snowflake"    },
  { key:"Electrician",       icon:"flash"        },
  { key:"Plumber",           icon:"faucet"       },
  { key:"Cleaner",           icon:"broom"        },
  { key:"Painter",           icon:"format-paint" },
  { key:"Carpenter",         icon:"wrench"       },
  { key:"Welder",            icon:"fire"         },
  { key:"Generator Repair",  icon:"engine"       },
  { key:"Tiler",             icon:"home-variant" },
  { key:"Fumigation",        icon:"bug"          },
  { key:"CCTV / Security",   icon:"cctv"         },
  { key:"Auto Mechanic",     icon:"car-wrench"   },
];

type Trade = { key: string; icon: string };

const TRADE_ICONS: Record<string, string> = {
  "AC Technician": "snowflake", "Electrician": "flash", "Plumber": "faucet", "Cleaner": "broom",
  "Painter": "format-paint", "Carpenter": "wrench", "Welder": "fire", "Generator Repair": "engine",
  "Tiler": "home-variant", "Fumigation": "bug", "CCTV / Security": "cctv", "Auto Mechanic": "car-wrench",
  "Washing Machine Repair": "washing-machine", "Refrigerator Repair": "fridge", "Roof Repair": "home-roof",
  "Inverter / Solar": "solar-power", "Photography": "camera", "Computer & Phone Repair": "laptop",
  "Locksmith": "key",
};
const iconFor = (k: string) => TRADE_ICONS[k] || "tools";
const isOnline = (a: any) => a.is_available === 1;

// Set of all named trade keys (excluding "All") — used to filter "Other Services"
const NAMED_TRADES = new Set(TRADES.filter(t => t.key !== "All").map(t => t.key));

const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `https://zuno.ng${p}`;

const ringCol = (a: any) =>
  a.subscription_plan && a.subscription_plan !== "basic"
    ? C.orange : a.is_available === 1 ? C.green : C.g4;

const dotCol = (a: any) =>
  a.subscription_plan && a.subscription_plan !== "basic"
    ? C.orange : a.is_available === 1 ? C.green : C.g3;

// ─── Artisan Card (large, professional) ──────────────────────────────────────
const ArtisanCard = memo(function ArtisanCard({ artisan, onPress, width = CARD_W }: {
  artisan: any; onPress: (a: any) => void; width?: number;
}) {
  const uri      = photoUrl(artisan.profile_photo);
  const online   = artisan.is_available === 1;
  const premium  = !!artisan.subscription_plan && artisan.subscription_plan !== "basic";
  const ratingN  = artisan.rating ? parseFloat(artisan.rating) : 0;
  const hasRate  = ratingN > 0;
  const distance = artisan.distance_km != null && !isNaN(Number(artisan.distance_km))
    ? `${Number(artisan.distance_km).toFixed(1)} km` : null;
  const photoH   = Math.round(width * 0.82);

  return (
    <TouchableOpacity
      style={[ac.card, premium && ac.cardPro, { width }]}
      onPress={() => onPress(artisan)}
      activeOpacity={0.88}>

      <View style={[ac.photoWrap, { height: photoH }]}>
        {uri
          ? <Image source={{ uri }} style={ac.photo} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
          : <View style={ac.photoFallback}>
              <Ionicons name="person" size={photoH * 0.5} color="#2c2c2c" />
            </View>
        }

        <View style={ac.statusBadge}>
          <View style={[ac.statusDot, { backgroundColor: online ? C.green : C.g3 }]} />
          <Text style={[ac.statusTxt, { color: online ? C.white : C.g1 }]}>
            {online ? "Online" : "Offline"}
          </Text>
        </View>

        <View style={ac.ratingBadge}>
          {hasRate
            ? <>
                <Ionicons name="star" size={11} color={C.amber} />
                <Text style={ac.ratingTxt}>{ratingN.toFixed(1)}</Text>
              </>
            : <Text style={ac.newTxt}>New</Text>
          }
        </View>

        {premium && (
          <View style={ac.proBadge}>
            <Ionicons name="ribbon" size={10} color={C.white} />
            <Text style={ac.proTxt}>PRO</Text>
          </View>
        )}
      </View>

      <View style={ac.info}>
        <Text style={ac.name} numberOfLines={1}>{(artisan.full_name || "—").split(" ")[0]}</Text>
        <Text style={ac.trade} numberOfLines={1}>{artisan.category || "Artisan"}</Text>
        <View style={ac.locRow}>
          <Ionicons name="location" size={12} color={C.g1} />
          <Text style={ac.loc} numberOfLines={1}>{artisan.lga ? `${artisan.lga}, Lagos` : "Lagos"}</Text>
          {!!distance && <Text style={ac.dist}>{distance}</Text>}
        </View>
      </View>

      <View style={ac.btn}>
        <Text style={ac.btnTxt}>View Profile</Text>
        <Ionicons name="arrow-forward" size={14} color={C.white} />
      </View>
    </TouchableOpacity>
  );
});

function CardSkeleton({ width = CARD_W }: { width?: number }) {
  const photoH = Math.round(width * 0.82);
  return (
    <View style={[ac.card, { width }]}>
      <View style={[ac.photoWrap, { height: photoH, backgroundColor: C.surface2, opacity: 0.6 }]} />
      <View style={ac.info}>
        <View style={{ width: "60%", height: 12, borderRadius: 6, backgroundColor: C.surface2 }} />
        <View style={{ width: "80%", height: 9, borderRadius: 5, backgroundColor: C.surface2, marginTop: 8 }} />
        <View style={{ width: "70%", height: 9, borderRadius: 5, backgroundColor: C.surface2, marginTop: 8 }} />
      </View>
      <View style={[ac.btn, { backgroundColor: C.surface2 }]}><Text style={ac.btnTxt}> </Text></View>
    </View>
  );
}

// ─── Data hook: ONE request for everything (was 13+ requests), silent refresh ─
function useArtisans(lga: string, refreshKey: number) {
  const [data,    setData]    = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const sigRef = useRef("");

  useEffect(() => {
    let alive = true;
    const load = (silent: boolean) => {
      if (!silent) setLoading(true);
      const p = new URLSearchParams({ limit: "200" });
      if (lga !== "All Areas") p.set("lga", lga);
      fetch(`${API}/artisan/list?${p}`)
        .then(r => r.json())
        .then(d => {
          if (!alive) return;
          const list = Array.isArray(d.artisans) ? d.artisans : [];
          // Only update state when something actually changed → no needless re-render
          const sig = list.map((a: any) =>
            `${a.id}:${a.is_available}:${a.rating}:${a.profile_photo}:${a.subscription_plan}`).join("|");
          if (sig !== sigRef.current) { sigRef.current = sig; setData(list); }
        })
        .catch(() => {})
        .finally(() => { if (alive) setLoading(false); });
    };
    sigRef.current = "";
    load(false);
    const iv = setInterval(() => load(true), 60000);
    return () => { alive = false; clearInterval(iv); };
  }, [lga, refreshKey]);

  return { data, loading };
}

type Section = { key: string; trade: Trade; items: any[] };
const OTHER_TRADE: Trade = { key: "Other Services", icon: "cog" };
const ROW_LIMIT = 12;
const sectionKey = (s: Section) => s.key;
const artisanKey = (a: any) => String(a.id);

// ─── One trade section (horizontal row of cards) ─────────────────────────────
const TradeSection = memo(function TradeSection({ section, onSelect, onSeeAll }: {
  section: Section; onSelect: (a: any) => void; onSeeAll: (key: string) => void;
}) {
  const { trade, items } = section;
  const rowData = useMemo(() => items.slice(0, ROW_LIMIT), [items]);
  const renderItem = useCallback(
    ({ item }: { item: any }) => <ArtisanCard artisan={item} onPress={onSelect} />,
    [onSelect]
  );

  return (
    <View style={tr.wrap}>
      <View style={tr.header}>
        <View style={tr.titleWrap}>
          <MaterialCommunityIcons name={trade.icon as any} size={26} color={C.orange} />
          <Text style={tr.title}>{trade.key}</Text>
        </View>
        {section.key !== "__other" && (
          <TouchableOpacity onPress={() => onSeeAll(trade.key)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={tr.seeAll}>See all →</Text>
          </TouchableOpacity>
        )}
      </View>
      <FlatList
        data={rowData}
        keyExtractor={artisanKey}
        renderItem={renderItem}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={tr.listPad}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        windowSize={3}
        removeClippedSubviews
      />
    </View>
  );
});

function SkeletonSection() {
  return (
    <View style={tr.wrap}>
      <View style={tr.header}>
        <View style={{ width: 150, height: 22, borderRadius: 8, backgroundColor: C.surface2 }} />
      </View>
      <View style={tr.skeletonRow}>
        {[0, 1, 2].map(i => <CardSkeleton key={i} />)}
      </View>
    </View>
  );
}

// ─── Booking Modal ────────────────────────────────────────────────────────────
function BookingModal({ artisan, visible, onClose }: {
  artisan: any; visible: boolean; onClose: () => void;
}) {
  const [name,    setName]    = useState("");
  const [phone,   setPhone]   = useState("");
  const [address, setAddress] = useState("");
  const [desc,    setDesc]    = useState("");
  const [sent,    setSent]    = useState(false);
  const [err,     setErr]     = useState("");
  const [sending, setSending] = useState(false);

  const reset = () => {
    setName(""); setPhone(""); setAddress("");
    setDesc(""); setSent(false); setErr(""); setSending(false);
  };
  const handleClose = () => { reset(); onClose(); };

  const send = async () => {
    if (!name.trim())    { setErr("Please enter your name."); return; }
    if (!phone.trim())   { setErr("Please enter your phone number."); return; }
    if (!address.trim()) { setErr("Please enter your address / location."); return; }

    setSending(true);
    setErr("");

    const artName = artisan?.full_name || "an artisan";
    const trade   = artisan?.category  || "Artisan";
    const loc     = artisan?.lga       || "Lagos";
    const jobDesc = desc.trim()        || "Not specified";

    try {
      await fetch(`${API}/booking/create`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artisan_id:      artisan?.id,
          artisan_name:    artName,
          trade,
          lga:             loc,
          client_name:     name.trim(),
          client_phone:    phone.trim(),
          client_address:  address.trim(),
          job_description: jobDesc,
          status:          "pending",
        }),
      });
    } catch (e) {
      console.warn("Booking network error:", e);
    }

    const msg = encodeURIComponent(
      `Hi Zuno! 👋 I'd like to book an artisan.\n\n` +
      `👤 Artisan: ${artName}\n🔧 Trade: ${trade}\n📍 Area: ${loc}\n\n` +
      `🏠 My address: ${address.trim()}\n📝 Job: ${jobDesc}\n\n` +
      `My name: ${name.trim()}\nMy phone: ${phone.trim()}\n\n` +
      `Please confirm availability and connect me. Thank you!`
    );
    Linking.openURL(`https://wa.me/${ADMIN_WA}?text=${msg}`);
    setSending(false);
    setSent(true);
  };

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={handleClose} statusBarTranslucent>
      <View style={bm.overlay}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={bm.kavWrap}>
          <View style={bm.sheet}>
            <View style={bm.handle} />
            <TouchableOpacity style={bm.closeBtn} onPress={handleClose}>
              <Ionicons name="close" size={20} color={C.g2} />
            </TouchableOpacity>

            {sent ? (
              <View style={bm.successBox}>
                <Text style={bm.successIcon}>✅</Text>
                <Text style={bm.successTitle}>Booking Sent!</Text>
                <Text style={bm.successSub}>
                  Admin has received your request for{" "}
                  <Text style={{ color: C.white, fontWeight: "700" }}>
                    {(artisan?.full_name || "").split(" ")[0]}
                  </Text>.{"\n\n"}
                  You'll get a WhatsApp reply within{" "}
                  <Text style={{ color: C.green, fontWeight: "700" }}>15 minutes</Text>.
                </Text>
                <Text style={bm.refTxt}>
                  Ref: #ZNO{String(artisan?.id || 0).padStart(4, "0")}{Date.now().toString().slice(-4)}
                </Text>
                <TouchableOpacity style={bm.doneBtn} onPress={handleClose}>
                  <Text style={bm.doneBtnTxt}>Done</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView
                style={bm.scrollArea}
                showsVerticalScrollIndicator={true}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingBottom: 40 }}>

                <View style={bm.artisanRow}>
                  <View style={[bm.artisanAvatar, { borderColor: ringCol(artisan) }]}>
                    {photoUrl(artisan?.profile_photo)
                      ? <Image source={{ uri: photoUrl(artisan.profile_photo)! }} style={bm.artisanAvatarImg} resizeMode="cover" />
                      : <Ionicons name="person" size={20} color={C.white} />
                    }
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={bm.artisanName}>{artisan?.full_name || "—"}</Text>
                    <Text style={bm.artisanTrade}>{artisan?.category} · {artisan?.lga}</Text>
                  </View>
                  <View style={bm.availPill}>
                    <View style={[bm.availDot, { backgroundColor: artisan?.is_available ? C.green : C.g3 }]} />
                    <Text style={[bm.availTxt, { color: artisan?.is_available ? C.green : C.g2 }]}>
                      {artisan?.is_available ? "Online" : "Offline"}
                    </Text>
                  </View>
                </View>

                <Text style={bm.sectionHd}>📋 Your Booking Details</Text>

                <Text style={bm.label}>YOUR NAME *</Text>
                <TextInput
                  style={bm.input}
                  placeholder="e.g. Chidi Okonkwo"
                  placeholderTextColor="#999"
                  value={name}
                  onChangeText={t => { setName(t); setErr(""); }}
                  autoCapitalize="words"
                  returnKeyType="next"
                />

                <Text style={bm.label}>YOUR PHONE NUMBER *</Text>
                <TextInput
                  style={bm.input}
                  placeholder="e.g. 08012345678"
                  placeholderTextColor="#999"
                  value={phone}
                  onChangeText={t => { setPhone(t); setErr(""); }}
                  keyboardType="phone-pad"
                  returnKeyType="next"
                />

                <Text style={bm.label}>YOUR ADDRESS / LOCATION *</Text>
                <TextInput
                  style={bm.input}
                  placeholder="e.g. 12 Admiralty Way, Lekki Phase 1"
                  placeholderTextColor="#999"
                  value={address}
                  onChangeText={t => { setAddress(t); setErr(""); }}
                  autoCapitalize="words"
                  returnKeyType="next"
                />

                <Text style={bm.label}>DESCRIBE THE JOB (optional)</Text>
                <TextInput
                  style={[bm.input, bm.inputMulti]}
                  placeholder="e.g. My AC stopped cooling. It's a split unit 1.5HP..."
                  placeholderTextColor="#999"
                  value={desc}
                  onChangeText={setDesc}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                />

                {!!err && (
                  <View style={bm.errBox}>
                    <Ionicons name="alert-circle" size={14} color="#ef4444" />
                    <Text style={bm.errTxt}> {err}</Text>
                  </View>
                )}

                <View style={bm.routeBox}>
                  <Text style={bm.routeStep}>1️⃣  Your request goes to Zuno Admin</Text>
                  <Text style={bm.routeStep}>2️⃣  Admin confirms artisan is available</Text>
                  <Text style={bm.routeStep}>3️⃣  Admin connects you directly via WhatsApp</Text>
                </View>

                <TouchableOpacity
                  style={[bm.sendBtn, sending && { opacity: 0.7 }]}
                  onPress={send}
                  disabled={sending}
                  activeOpacity={0.88}>
                  {sending
                    ? <ActivityIndicator color={C.white} size="small" />
                    : <>
                        <Ionicons name="logo-whatsapp" size={20} color={C.white} />
                        <Text style={bm.sendBtnTxt}>  Send Booking to Admin →</Text>
                      </>
                  }
                </TouchableOpacity>

                <Text style={bm.note}>Free to book · No hidden charges · Admin responds within 15 min</Text>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// ─── Artisan Profile Sheet ────────────────────────────────────────────────────
function ArtisanSheet({ artisan, onClose }: { artisan: any; onClose: () => void }) {
  const slideAnim     = useRef(new Animated.Value(SH)).current;
  const [full,        setFull]        = useState<any>(artisan);
  const [reviews,     setReviews]     = useState<any[]>([]);
  const [loading,     setLoading]     = useState(false);
  const [showBooking, setShowBooking] = useState(false);

  useEffect(() => {
    Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }).start();
    if (artisan?.id) {
      setLoading(true);
      fetch(`${API}/artisan/public/${artisan.id}`)
        .then(r => r.json())
        .then(d => { if (d.success) { setFull(d.artisan); setReviews(d.reviews || []); } })
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  }, [artisan?.id]);

  const close = () => {
    Animated.timing(slideAnim, { toValue: SH, duration: 260, useNativeDriver: true }).start(onClose);
  };

  const shareProfile = async () => {
    try {
      const url = `https://zuno.ng/artisan/${full?.id}`;
      const name = full?.full_name || "this artisan";
      const trade = full?.category || "artisan";
      const lga = full?.lga || "Lagos";
      await Share.share({
        message: `${name} - ${trade} in ${lga} - Book on Zuno\n${url}`,
        url,
        title: `${name} on Zuno`,
      });
    } catch (e) {
      console.warn("Share error:", e);
    }
  };

  const uri   = photoUrl(full?.profile_photo);
  const stars = full?.rating && parseFloat(full.rating) > 0 ? parseFloat(full.rating).toFixed(1) : null;

  const workPhotos: string[] = (() => {
    try {
      const wp = full?.work_photos;
      if (!wp) return [];
      const list = typeof wp === "string" ? JSON.parse(wp) : wp;
      return Array.isArray(list) ? list.map((p: string) => photoUrl(p)!).filter(Boolean) : [];
    } catch { return []; }
  })();

  return (
    <>
      <BookingModal artisan={full} visible={showBooking} onClose={() => setShowBooking(false)} />
      <TouchableOpacity style={ap.backdrop} activeOpacity={1} onPress={close} />
      <Animated.View style={[ap.sheet, { transform: [{ translateY: slideAnim }] }]}>
        <View style={ap.handle} />
        <TouchableOpacity style={ap.closeBtn} onPress={close}>
          <Ionicons name="close" size={20} color={C.g2} />
        </TouchableOpacity>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
          <View style={{ position: "relative" }}>
            {(photoUrl(full?.hero_image) || uri)
              ? <Image source={{ uri: photoUrl(full?.hero_image) || uri! }} style={ap.hero} resizeMode="cover" />
              : <View style={ap.heroFallback}>
                  <Ionicons name="person-circle" size={80} color={C.orange} />
                  <Text style={{ color: C.g2, fontSize: 13, marginTop: 8 }}>No photo uploaded yet</Text>
                </View>
            }
            <View style={ap.heroOverlay}>
              <Text style={ap.heroCategory}>{full?.category || ""}</Text>
            </View>
          </View>

          <View style={ap.avatarRow}>
            <View style={[ap.avatarRing, { borderColor: ringCol(full) }]}>
              {uri
                ? <Image source={{ uri }} style={ap.avatarImg} resizeMode="cover" />
                : <View style={[ap.avatarImg, ap.avatarFallback]}><Ionicons name="person" size={30} color={C.white} /></View>
              }
              {full?.is_available === 1 && <View style={ap.onlineDot} />}
            </View>
            {full?.subscription_plan && full.subscription_plan !== "basic" && (
              <View style={ap.planBadge}>
                <Text style={ap.planBadgeTxt}>🌟 {full.subscription_plan === "premium" ? "Premium" : "Pro"}</Text>
              </View>
            )}
          </View>

          <View style={ap.body}>
            <View style={ap.nameRow}>
              <Text style={ap.name}>{full?.full_name || "—"}</Text>
              {full?.is_verified === 1 && (
                <View style={ap.verBadge}>
                  <Ionicons name="checkmark-circle" size={14} color={C.green} />
                  <Text style={ap.verTxt}> Verified</Text>
                </View>
              )}
            </View>
            <Text style={ap.trade}>{full?.category || "—"}</Text>
            <Text style={ap.loc}>📍 {full?.lga || "Lagos"}{full?.address ? `, ${full.address}` : ""}</Text>

            <View style={[ap.availRow, { backgroundColor: full?.is_available ? C.greenDim : "rgba(80,80,80,0.1)" }]}>
              <View style={[ap.availDot, { backgroundColor: full?.is_available ? C.green : C.g3 }]} />
              <Text style={[ap.availTxt, { color: full?.is_available ? C.green : C.g2 }]}>
                {full?.is_available ? "Online — Available now" : "Offline — Currently unavailable"}
              </Text>
            </View>

            {loading
              ? <ActivityIndicator color={C.orange} style={{ marginVertical: 20 }} />
              : (
                <View style={ap.statsRow}>
                  {[
                    { v: full?.jobs_completed ?? 0,                                    l: "Jobs Done",  c: C.orange },
                    { v: stars ? `${stars}★` : "New",                                 l: "Rating",     c: C.amber  },
                    { v: full?.total_reviews ?? 0,                                     l: "Reviews",    c: C.blue   },
                    { v: full?.years_experience ? `${full.years_experience}yr` : "—", l: "Experience", c: C.purple },
                  ].map((s, i) => (
                    <View key={i} style={ap.statBox}>
                      <Text style={[ap.statVal, { color: s.c }]}>{s.v}</Text>
                      <Text style={ap.statLbl}>{s.l}</Text>
                    </View>
                  ))}
                </View>
              )
            }

            {!!full?.bio && (
              <><Text style={ap.secHd}>About</Text><Text style={ap.bio}>{full.bio}</Text></>
            )}

            {workPhotos.length > 0 && (
              <>
                <Text style={ap.secHd}>Past Work ({workPhotos.length})</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 20 }}>
                  {workPhotos.map((u, i) => (
                    <Image key={i} source={{ uri: u }} style={ap.workPhoto} resizeMode="cover" />
                  ))}
                </ScrollView>
              </>
            )}

            {reviews.length > 0 && (
              <>
                <Text style={ap.secHd}>Reviews ({reviews.length})</Text>
                {reviews.slice(0, 4).map((r, i) => (
                  <View key={i} style={ap.reviewCard}>
                    <View style={ap.reviewTop}>
                      <View style={ap.reviewAv}>
                        <Text style={ap.reviewAvTxt}>{(r.client_name || "C")[0].toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={ap.reviewName}>{r.client_name || "Client"}</Text>
                        <Text style={{ color: C.amber, fontSize: 11, marginTop: 1 }}>
                          {"★".repeat(Math.min(5, Math.round(r.rating || 0)))}
                        </Text>
                      </View>
                      <Text style={ap.reviewDate}>
                        {r.created_at ? new Date(r.created_at).toLocaleDateString("en-NG", { month:"short", day:"numeric" }) : ""}
                      </Text>
                    </View>
                    {!!r.comment && <Text style={ap.reviewComment}>{r.comment}</Text>}
                  </View>
                ))}
              </>
            )}
          </View>
        </ScrollView>

        <View style={ap.ctaBar}>
          <TouchableOpacity style={ap.bookBtn} onPress={() => setShowBooking(true)} activeOpacity={0.88}>
            <Ionicons name="calendar" size={18} color={C.white} />
            <Text style={ap.bookBtnTxt}>  Book Now</Text>
          </TouchableOpacity>
          <View style={ap.ctaSecRow}>
            <TouchableOpacity
              style={[ap.ctaSecBtn, { borderColor: C.blue }]}
              onPress={shareProfile}
              activeOpacity={0.85}>
              <Ionicons name="share-social" size={15} color={C.blue} />
              <Text style={[ap.ctaSecTxt, { color: C.blue }]}>  Share</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={ap.ctaSecBtn}
              onPress={() => {
                const msg = encodeURIComponent(`Hi Zuno Admin! I need a ${full?.category||"artisan"} in ${full?.lga||"Lagos"}. Can you help?`);
                Linking.openURL(`https://wa.me/${ADMIN_WA}?text=${msg}`);
              }}
              activeOpacity={0.85}>
              <Ionicons name="headset" size={15} color={C.orange} />
              <Text style={ap.ctaSecTxt}>  Contact Admin</Text>
            </TouchableOpacity>
            {full?.phone && (
              <TouchableOpacity
                style={[ap.ctaSecBtn, { borderColor: "#25D366" }]}
                onPress={() => {
                  const n = (full.phone || "").replace(/\D/g,"").replace(/^0/,"234");
                  const msg = encodeURIComponent(`Hi ${(full.full_name||"").split(" ")[0]}, I found you on Zuno. I need a ${full.category||"artisan"} in ${full.lga||"Lagos"}.`);
                  Linking.openURL(`https://wa.me/${n}?text=${msg}`);
                }}
                activeOpacity={0.85}>
                <Ionicons name="logo-whatsapp" size={15} color="#25D366" />
                <Text style={[ap.ctaSecTxt, { color: "#25D366" }]}>  Chat Artisan</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text style={ap.ctaNote}>📋 Admin confirms availability before connecting you · Free service</Text>
        </View>
      </Animated.View>
    </>
  );
}

// ─── Main Browse Screen ───────────────────────────────────────────────────────
export default function BrowseScreen({ visible = true, initialOnlineOnly = false }: {
visible?: boolean; onClose?: () => void; initialOnlineOnly?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [selectedLGA,     setSelectedLGA]     = useState("All Areas");
  const [activeTrade,     setActiveTrade]     = useState("All");
  const [lgaOpen,         setLgaOpen]         = useState(false);
  const [lgaSearch,       setLgaSearch]       = useState("");
  const [selectedArtisan, setSelectedArtisan] = useState<any>(null);
  const [refreshKey,      setRefreshKey]      = useState(0);
  const [query,           setQuery]           = useState("");
  const [q,               setQ]               = useState("");   // debounced

  const { data, loading } = useArtisans(selectedLGA, refreshKey);

  // Debounce typing so the list doesn't rebuild on every keystroke
  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim().toLowerCase()), 200);
    return () => clearTimeout(t);
  }, [query]);

  const { cities } = useZunoCatalog();
  const [onlineOnly, setOnlineOnly] = useState(initialOnlineOnly);

  const lgaOptions = useMemo(() => ["All Areas", ...cities], [cities]);
  const filteredLGAs = useMemo(
    () => lgaOptions.filter(l => l.toLowerCase().includes(lgaSearch.toLowerCase())),
    [lgaOptions, lgaSearch]
  );

  const onlineTotal = useMemo(() => data.filter(isOnline).length, [data]);
  const shown = useMemo(() => (onlineOnly ? data.filter(isOnline) : data), [data, onlineOnly]);

  const byTrade = useMemo(() => {
    const m: Record<string, any[]> = {};
    for (const a of shown) {
      const cat = a.category && String(a.category).trim() ? a.category : "Other";
      (m[cat] = m[cat] || []).push(a);
    }
    return m;
  }, [shown]);

  const trades = useMemo<Trade[]>(() => {
    const onlineIn = (k: string) => byTrade[k].filter(isOnline).length;
    const keys = Object.keys(byTrade).sort((a, b) =>
      (onlineIn(b) - onlineIn(a)) || (byTrade[b].length - byTrade[a].length) || a.localeCompare(b));
    return [{ key: "All", icon: "view-grid" }, ...keys.map(k => ({ key: k, icon: iconFor(k) }))];
  }, [byTrade]);

  const expanded = activeTrade !== "All";
  const activeIcon = trades.find(t => t.key === activeTrade)?.icon || "view-grid";

  const sections = useMemo<Section[]>(() => {
    if (expanded) return [];
    const out: Section[] = [];
    for (const t of trades) {
      if (t.key === "All") continue;
      if (q && !t.key.toLowerCase().includes(q)) continue;
      out.push({ key: t.key, trade: t, items: byTrade[t.key] });
    }
    return out;
  }, [expanded, q, trades, byTrade]);

  const gridItems = useMemo(() => {
    if (!expanded) return [];
    if (q && !activeTrade.toLowerCase().includes(q)) return [];
    return byTrade[activeTrade] || [];
  }, [expanded, q, activeTrade, byTrade]);

  const renderSection = useCallback(
    ({ item }: { item: Section }) => (
      <TradeSection section={item} onSelect={setSelectedArtisan} onSeeAll={setActiveTrade} />
    ), []
  );
  const renderGridItem = useCallback(
    ({ item }: { item: any }) => (
      <ArtisanCard artisan={item} width={GRID_CARD_W} onPress={setSelectedArtisan} />
    ), []
  );

  const header = (
    <View>
      {/* Hero card with search */}
      <View style={sc.hero}>
        <View style={sc.heroDecor} pointerEvents="none">
          <MaterialCommunityIcons name="hammer-wrench" size={150} color="rgba(249,115,22,0.10)" />
        </View>
        <Text style={sc.heroKicker}>Find Trusted Artisans</Text>
        <Text style={sc.heroTitle}>Get the right{"\n"}artisan, fast.</Text>
        <Text style={sc.heroSub}>Reliable, skilled and available{"\n"}in your area.</Text>

        <View style={sc.searchBox}>
          <Ionicons name="search" size={18} color={C.g1} />
          <TextInput
            style={sc.searchInput}
            placeholder="Search for a trade, e.g. AC Technician..."
            placeholderTextColor={C.g2}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            onSubmitEditing={Keyboard.dismiss}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery("")} hitSlop={{ top:8, bottom:8, left:8, right:8 }}>
              <Ionicons name="close-circle" size={18} color={C.g2} />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={sc.searchGo} onPress={Keyboard.dismiss} activeOpacity={0.85}>
            <Ionicons name="arrow-forward" size={18} color={C.white} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Area selector */}
      <View style={sc.lgaRow}>
        <Ionicons name="location" size={17} color={C.orange} style={{ marginLeft: 16 }} />
        <TouchableOpacity style={sc.lgaBtn} onPress={() => { setLgaSearch(""); setLgaOpen(true); }} activeOpacity={0.85}>
          <Text style={sc.lgaBtnTxt}>{selectedLGA}</Text>
          {selectedLGA !== "All Areas" && (
            <TouchableOpacity onPress={() => setSelectedLGA("All Areas")} hitSlop={{ top:8, bottom:8, left:8, right:8 }}>
              <Ionicons name="close-circle" size={16} color={C.orange} style={{ marginRight: 4 }} />
            </TouchableOpacity>
          )}
          <Ionicons name="chevron-down" size={14} color={C.orange} />
        </TouchableOpacity>
      </View>

          <TouchableOpacity style={[sc.onlineChip, onlineOnly && sc.onlineChipOn]} onPress={() => setOnlineOnly(v => !v)} activeOpacity={0.85}>
        <View style={sc.onlineChipDot} />
        <Text style={[sc.onlineChipTxt, onlineOnly && { color: C.white }]}>{onlineTotal} online now</Text>
      </TouchableOpacity>

      {/* Trade tiles */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={sc.tilesRow} style={sc.tilesScroll}>
      {trades.map(t => {
          const on = activeTrade === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              style={[sc.tile, on && sc.tileOn]}
              onPress={() => setActiveTrade(t.key)}
              activeOpacity={0.85}>
              <MaterialCommunityIcons name={t.icon as any} size={28} color={on ? C.white : C.g1} />
              <Text style={[sc.tileTxt, on && sc.tileTxtOn]} numberOfLines={2}>{t.key}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Title row when a single trade is opened via See all */}
      {expanded && (
        <View style={[tr.header, { marginTop: 16 }]}>
          <View style={tr.titleWrap}>
            <MaterialCommunityIcons name={activeIcon as any} size={26} color={C.orange} />
            <Text style={tr.title}>{activeTrade}</Text>
          </View>
          <TouchableOpacity onPress={() => setActiveTrade("All")} hitSlop={{ top:8, bottom:8, left:8, right:8 }}>
            <Text style={tr.seeAll}>Show less</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  const empty = loading ? (
    <View><SkeletonSection /><SkeletonSection /></View>
  ) : (
    <View style={sc.emptyBox}>
      <Ionicons name="search" size={30} color={C.g3} />
      <Text style={sc.emptyTxt}>
        {q ? `No trade matches "${query}"` : "No artisans found in this area yet"}
      </Text>
    </View>
  );

  if (!visible) return null;

  return (
    <View style={[sc.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      {/* Top bar */}
      <View style={sc.header}>
        <View>
          <Text style={sc.headerTitle}>Browse Artisans</Text>
          <Text style={sc.headerSub}>
            {selectedLGA === "All Areas" ? "All Lagos" : selectedLGA}
            {expanded ? ` · ${activeTrade}` : ""}
          </Text>
        </View>
        {/* Right margin leaves room for the dashboard's floating close (X) button */}
        <TouchableOpacity
          style={[sc.refreshBtn, { marginRight: 44 }]}
          onPress={() => setRefreshKey(k => k + 1)}
          hitSlop={{ top:8, bottom:8, left:8, right:8 }}>
          <Ionicons name="refresh" size={18} color={C.orange} />
        </TouchableOpacity>
      </View>

      {expanded ? (
        <FlatList
          key="grid"
          data={gridItems}
          keyExtractor={artisanKey}
          renderItem={renderGridItem}
          numColumns={2}
          columnWrapperStyle={sc.gridRow}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          initialNumToRender={6}
          maxToRenderPerBatch={4}
          windowSize={7}
          contentContainerStyle={{ paddingBottom: 60 }}
        />
      ) : (
        <FlatList
          key="sections"
          data={sections}
          keyExtractor={sectionKey}
          renderItem={renderSection}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={5}
          contentContainerStyle={{ paddingBottom: 60 }}
        />
      )}

      <Modal visible={lgaOpen} transparent animationType="slide" onRequestClose={() => setLgaOpen(false)}>
        <View style={lg.overlay}>
          <View style={[lg.sheet, { paddingBottom: insets.bottom + 20 }]}>
            <View style={lg.handle} />
            <View style={lg.header}>
              <Text style={lg.headerTitle}>Select Area / LGA</Text>
              <TouchableOpacity onPress={() => setLgaOpen(false)}>
                <Ionicons name="close" size={22} color={C.g2} />
              </TouchableOpacity>
            </View>
            <View style={lg.searchRow}>
              <Ionicons name="search" size={15} color={C.g3} />
              <TextInput style={lg.searchInput} placeholder="Search area..." placeholderTextColor={C.g3} value={lgaSearch} onChangeText={setLgaSearch} autoFocus />
              {lgaSearch.length > 0 && (
                <TouchableOpacity onPress={() => setLgaSearch("")}>
                  <Ionicons name="close-circle" size={16} color={C.g3} />
                </TouchableOpacity>
              )}
            </View>
            <ScrollView style={{ maxHeight: SH * 0.55 }} showsVerticalScrollIndicator={false}>
              {filteredLGAs.map(l => (
                <TouchableOpacity key={l} style={[lg.option, selectedLGA === l && lg.optionOn]} onPress={() => { setSelectedLGA(l); setLgaOpen(false); }} activeOpacity={0.8}>
                  <View style={{ flexDirection:"row", alignItems:"center", gap:8 }}>
                    <Ionicons name="location-sharp" size={14} color={selectedLGA === l ? C.orange : C.g3} />
                    <Text style={[lg.optionTxt, selectedLGA === l && lg.optionTxtOn]}>{l}</Text>
                  </View>
                  {selectedLGA === l && <Ionicons name="checkmark" size={16} color={C.orange} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {selectedArtisan && (
        <Modal visible transparent animationType="none" onRequestClose={() => setSelectedArtisan(null)} statusBarTranslucent>
          <View style={{ flex:1, justifyContent:"flex-end" }}>
            <ArtisanSheet artisan={selectedArtisan} onClose={() => setSelectedArtisan(null)} />
          </View>
        </Modal>
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const ac = StyleSheet.create({
  card:          { backgroundColor:C.card, borderRadius:18, borderWidth:1, borderColor:C.border, padding:6, paddingBottom:8 },
  cardPro:       { borderColor:"rgba(249,115,22,0.55)" },
  photoWrap:     { width:"100%", borderRadius:13, overflow:"hidden", backgroundColor:C.surface2 },
  photo:         { width:"100%", height:"100%" },
  photoFallback: { flex:1, alignItems:"center", justifyContent:"flex-end", backgroundColor:"#161616", overflow:"hidden" },
  statusBadge:   { position:"absolute", top:7, left:7, flexDirection:"row", alignItems:"center", gap:4, backgroundColor:"rgba(0,0,0,0.68)", borderRadius:9, paddingHorizontal:7, paddingVertical:3 },
  statusDot:     { width:7, height:7, borderRadius:3.5 },
  statusTxt:     { fontSize:10, fontWeight:"700" },
  ratingBadge:   { position:"absolute", top:7, right:7, flexDirection:"row", alignItems:"center", gap:3, backgroundColor:"rgba(0,0,0,0.68)", borderRadius:9, paddingHorizontal:7, paddingVertical:3 },
  ratingTxt:     { color:C.white, fontSize:11, fontWeight:"800" },
  newTxt:        { color:C.purple, fontSize:10, fontWeight:"800" },
  proBadge:      { position:"absolute", bottom:7, left:7, flexDirection:"row", alignItems:"center", gap:3, backgroundColor:C.orange, borderRadius:8, paddingHorizontal:6, paddingVertical:2 },
  proTxt:        { color:C.white, fontSize:9, fontWeight:"900", letterSpacing:0.5 },
  info:          { paddingHorizontal:5, paddingTop:9 },
  name:          { color:C.white, fontSize:16, fontWeight:"800" },
  trade:         { color:C.g1, fontSize:12, marginTop:2 },
  locRow:        { flexDirection:"row", alignItems:"center", gap:3, marginTop:7 },
  loc:           { flex:1, color:C.g1, fontSize:11 },
  dist:          { color:C.g1, fontSize:11, fontWeight:"600" },
  btn:           { marginTop:11, marginHorizontal:2, backgroundColor:C.orange, borderRadius:11, paddingVertical:10, flexDirection:"row", alignItems:"center", justifyContent:"center", gap:6 },
  btnTxt:        { color:C.white, fontSize:13, fontWeight:"800" },
});

const tr = StyleSheet.create({
  wrap:       { paddingTop:14, paddingBottom:6 },
  header:     { flexDirection:"row", justifyContent:"space-between", alignItems:"center", paddingHorizontal:16, marginBottom:12 },
  titleWrap:  { flexDirection:"row", alignItems:"center", gap:10 },
  title:      { color:C.white, fontSize:22, fontWeight:"800", letterSpacing:-0.3 },
  seeAll:     { color:C.orange, fontSize:14, fontWeight:"700" },
  skeletonRow:{ flexDirection:"row", gap:12, paddingHorizontal:16, paddingBottom:6 },
  listPad:    { paddingHorizontal:16, gap:12, paddingBottom:6 },
  grid:       { flexDirection:"row", flexWrap:"wrap", gap:GRID_GAP, paddingHorizontal:16, paddingBottom:6 },
});

const sc = StyleSheet.create({
  root:       { flex:1, backgroundColor:C.bg },
  header:     { flexDirection:"row", justifyContent:"space-between", alignItems:"flex-start", paddingHorizontal:16, paddingTop:10, paddingBottom:10 },
  headerTitle:{ color:C.white, fontSize:24, fontWeight:"900", letterSpacing:-0.4 },
  headerSub:  { color:C.g2, fontSize:12, marginTop:2 },
  refreshBtn: { width:38, height:38, borderRadius:19, backgroundColor:C.surface, alignItems:"center", justifyContent:"center", borderWidth:1, borderColor:C.border },

  hero:       { marginHorizontal:16, marginBottom:14, backgroundColor:C.surface, borderRadius:20, borderWidth:1, borderColor:C.border, padding:16, overflow:"hidden" },
  heroDecor:  { position:"absolute", right:-24, top:-6 },
  heroKicker: { color:C.orange, fontSize:13, fontWeight:"700" },
  heroTitle:  { color:C.white, fontSize:28, fontWeight:"900", lineHeight:32, letterSpacing:-0.5, marginTop:6 },
  heroSub:    { color:C.g1, fontSize:13, lineHeight:19, marginTop:8, marginBottom:14 },
  searchBox:  { flexDirection:"row", alignItems:"center", gap:8, backgroundColor:"#0c0c0c", borderRadius:14, borderWidth:1, borderColor:C.border, paddingLeft:12, paddingRight:5, paddingVertical:5 },
  searchInput:{ flex:1, color:C.white, fontSize:13, paddingVertical:8 },
  searchGo:   { width:38, height:38, borderRadius:11, backgroundColor:C.orange, alignItems:"center", justifyContent:"center" },

  lgaRow:     { flexDirection:"row", alignItems:"center", gap:8, marginBottom:12 },
  lgaBtn:     { flex:1, flexDirection:"row", alignItems:"center", backgroundColor:C.surface, borderWidth:1, borderColor:C.orange, borderRadius:12, paddingHorizontal:12, paddingVertical:10, gap:6, marginRight:16 },
  lgaBtnTxt:  { flex:1, color:C.white, fontSize:14, fontWeight:"600" },

  tilesScroll:{ flexGrow:0, marginBottom:4 },
  onlineChip:    { flexDirection:"row", alignItems:"center", alignSelf:"flex-start", gap:7, marginHorizontal:16, marginBottom:12, backgroundColor:C.greenDim, borderWidth:1, borderColor:C.green, borderRadius:20, paddingHorizontal:14, paddingVertical:8 },
  onlineChipOn:  { backgroundColor:C.green },
  onlineChipDot: { width:8, height:8, borderRadius:4, backgroundColor:C.green },
  onlineChipTxt: { color:C.green, fontSize:13, fontWeight:"800" },
  tilesRow:   { paddingHorizontal:16, gap:10, paddingVertical:4 },
  tile:       { width:88, height:88, borderRadius:16, backgroundColor:C.card, borderWidth:1, borderColor:C.border, alignItems:"center", justifyContent:"center", gap:7, paddingHorizontal:6 },
  tileOn:     { backgroundColor:C.orange, borderColor:C.orange, shadowColor:C.orange, shadowOpacity:0.45, shadowRadius:10, shadowOffset:{ width:0, height:4 }, elevation:8 },
  tileTxt:    { color:C.g1, fontSize:11, fontWeight:"700", textAlign:"center" },
  tileTxtOn:  { color:C.white },

  gridRow:    { gap:GRID_GAP, paddingHorizontal:16, marginBottom:GRID_GAP },
  emptyBox:   { alignItems:"center", paddingVertical:50, gap:10 },
  emptyTxt:   { color:C.g2, fontSize:14 },
});

const lg = StyleSheet.create({
  overlay:    { flex:1, backgroundColor:"rgba(0,0,0,0.72)", justifyContent:"flex-end" },
  sheet:      { backgroundColor:C.surface, borderTopLeftRadius:24, borderTopRightRadius:24 },
  handle:     { width:40, height:4, backgroundColor:C.g4, borderRadius:2, alignSelf:"center", marginTop:10, marginBottom:4 },
  header:     { flexDirection:"row", justifyContent:"space-between", alignItems:"center", padding:18, borderBottomWidth:0.5, borderBottomColor:C.border },
  headerTitle:{ color:C.white, fontSize:16, fontWeight:"800" },
  searchRow:  { flexDirection:"row", alignItems:"center", backgroundColor:C.surface2, borderRadius:12, marginHorizontal:16, marginVertical:10, paddingHorizontal:12, gap:8 },
  searchInput:{ flex:1, color:C.white, fontSize:14, paddingVertical:10 },
  option:     { flexDirection:"row", justifyContent:"space-between", alignItems:"center", paddingHorizontal:20, paddingVertical:16, borderBottomWidth:0.5, borderBottomColor:C.border },
  optionOn:   { backgroundColor:"#1e0e00" },
  optionTxt:  { color:C.white, fontSize:16, fontWeight:"600" },
  optionTxtOn:{ color:C.orange, fontWeight:"800" },
});

const ap = StyleSheet.create({
  backdrop:     { ...StyleSheet.absoluteFillObject, backgroundColor:"rgba(0,0,0,0.65)" },
  sheet:        { backgroundColor:"#0f0f0f", borderTopLeftRadius:26, borderTopRightRadius:26, maxHeight:SH*0.94, overflow:"hidden" },
  handle:       { width:40, height:4, backgroundColor:C.g4, borderRadius:2, alignSelf:"center", marginTop:10 },
  closeBtn:     { position:"absolute", top:14, right:16, zIndex:10, width:34, height:34, borderRadius:17, backgroundColor:C.surface2, alignItems:"center", justifyContent:"center" },
  hero:         { width:"100%", height:260 },
  heroFallback: { width:"100%", height:220, backgroundColor:C.surface, alignItems:"center", justifyContent:"center" },
  heroOverlay:  { position:"absolute", bottom:0, left:0, right:0, paddingHorizontal:20, paddingVertical:12, backgroundColor:"rgba(0,0,0,0.55)" },
  heroCategory: { color:C.orange, fontSize:13, fontWeight:"700", marginTop:2 },
  avatarRow:    { flexDirection:"row", justifyContent:"space-between", alignItems:"flex-end", paddingHorizontal:20, marginTop:-40, marginBottom:12 },
  avatarRing:   { borderWidth:3, borderRadius:40, padding:2 },
  avatarImg:    { width:76, height:76, borderRadius:36 },
  avatarFallback:{ backgroundColor:C.orange, alignItems:"center", justifyContent:"center" },
  onlineDot:    { position:"absolute", bottom:4, right:4, width:15, height:15, borderRadius:7.5, backgroundColor:C.green, borderWidth:2, borderColor:"#0f0f0f" },
  planBadge:    { backgroundColor:C.orangeDim, borderRadius:20, paddingHorizontal:12, paddingVertical:5, borderWidth:1, borderColor:C.orange },
  planBadgeTxt: { color:C.orange, fontSize:11, fontWeight:"800" },
  body:         { paddingHorizontal:20 },
  nameRow:      { flexDirection:"row", alignItems:"center", gap:8, flexWrap:"wrap" },
  name:         { color:C.white, fontSize:21, fontWeight:"900" },
  verBadge:     { flexDirection:"row", alignItems:"center", backgroundColor:C.greenDim, borderRadius:20, paddingHorizontal:8, paddingVertical:3 },
  verTxt:       { color:C.green, fontSize:11, fontWeight:"700" },
  trade:        { color:C.orange, fontSize:13, fontWeight:"700", marginTop:3 },
  loc:          { color:C.g2, fontSize:12, marginTop:2, marginBottom:10 },
  availRow:     { flexDirection:"row", alignItems:"center", borderRadius:10, paddingHorizontal:10, paddingVertical:8, marginBottom:14 },
  availDot:     { width:8, height:8, borderRadius:4, marginRight:7 },
  availTxt:     { fontSize:12, fontWeight:"600" },
  statsRow:     { flexDirection:"row", gap:8, marginBottom:18 },
  statBox:      { flex:1, backgroundColor:C.surface, borderRadius:12, padding:10, alignItems:"center", borderWidth:1, borderColor:C.border },
  statVal:      { fontSize:15, fontWeight:"900" },
  statLbl:      { color:C.g2, fontSize:8.5, marginTop:2, textAlign:"center" },
  secHd:        { color:C.white, fontSize:14, fontWeight:"800", marginBottom:10 },
  bio:          { color:"#aaa", fontSize:13, lineHeight:21, marginBottom:18 },
  workPhoto:    { width:130, height:100, borderRadius:12, marginRight:10, backgroundColor:C.surface },
  reviewCard:   { backgroundColor:C.surface, borderRadius:12, padding:12, marginBottom:8, borderWidth:1, borderColor:C.border },
  reviewTop:    { flexDirection:"row", alignItems:"center", gap:8, marginBottom:6 },
  reviewAv:     { width:32, height:32, borderRadius:16, backgroundColor:C.orange, alignItems:"center", justifyContent:"center" },
  reviewAvTxt:  { color:C.white, fontWeight:"900", fontSize:12 },
  reviewName:   { color:C.white, fontWeight:"700", fontSize:12 },
  reviewDate:   { color:C.g3, fontSize:10 },
  reviewComment:{ color:"#aaa", fontSize:12, lineHeight:18 },
  ctaBar:       { position:"absolute", bottom:0, left:0, right:0, backgroundColor:"#0f0f0f", paddingHorizontal:16, paddingTop:12, paddingBottom:28, borderTopWidth:0.5, borderTopColor:C.border },
  bookBtn:      { backgroundColor:C.orange, borderRadius:14, paddingVertical:15, flexDirection:"row", alignItems:"center", justifyContent:"center" },
  bookBtnTxt:   { color:C.white, fontWeight:"900", fontSize:16 },
  ctaSecRow:    { flexDirection:"row", gap:10, marginTop:10 },
  ctaSecBtn:    { flex:1, flexDirection:"row", alignItems:"center", justifyContent:"center", backgroundColor:C.surface, borderWidth:1, borderColor:C.orange, borderRadius:12, paddingVertical:11 },
  ctaSecTxt:    { color:C.orange, fontSize:12, fontWeight:"700" },
  ctaNote:      { color:C.g3, fontSize:9.5, textAlign:"center", marginTop:8, lineHeight:14 },
});

const bm = StyleSheet.create({
  overlay:         { flex:1, backgroundColor:"rgba(0,0,0,0.72)", justifyContent:"flex-end" },
  kavWrap:         { width:"100%", flex:1, justifyContent:"flex-end" },
  sheet:           { backgroundColor:"#0f0f0f", borderTopLeftRadius:26, borderTopRightRadius:26, paddingHorizontal:20, paddingTop:8, paddingBottom:10, maxHeight:SH * 0.88 },
  scrollArea:      { flex:1 },
  handle:          { width:40, height:4, backgroundColor:C.g4, borderRadius:2, alignSelf:"center", marginBottom:18 },
  closeBtn:        { position:"absolute", top:16, right:20, zIndex:10, width:32, height:32, borderRadius:16, backgroundColor:C.surface2, alignItems:"center", justifyContent:"center" },
  artisanRow:      { flexDirection:"row", alignItems:"center", backgroundColor:C.surface, borderRadius:14, padding:12, marginBottom:20, gap:10, borderWidth:1, borderColor:C.border },
  artisanAvatar:   { width:46, height:46, borderRadius:23, borderWidth:2, overflow:"hidden", backgroundColor:C.orange, alignItems:"center", justifyContent:"center" },
  artisanAvatarImg:{ width:"100%", height:"100%" },
  artisanName:     { color:C.white, fontSize:14, fontWeight:"700" },
  artisanTrade:    { color:C.g2, fontSize:11, marginTop:2 },
  availPill:       { flexDirection:"row", alignItems:"center", gap:4, backgroundColor:C.surface2, borderRadius:10, paddingHorizontal:8, paddingVertical:4 },
  availDot:        { width:7, height:7, borderRadius:3.5 },
  availTxt:        { fontSize:10, fontWeight:"700" },
  sectionHd:       { color:C.white, fontSize:16, fontWeight:"800", marginBottom:16 },
  label:           { color:C.g2, fontSize:11, fontWeight:"800", letterSpacing:0.8, marginBottom:6 },
  input:           { backgroundColor:"#ffffff", borderWidth:1.5, borderColor:"#e0e0e0", borderRadius:14, color:"#111111", fontSize:16, fontWeight:"500", paddingHorizontal:16, paddingVertical:15, marginBottom:14 },
  inputMulti:      { minHeight:100, textAlignVertical:"top", paddingTop:14 },
  errBox:          { flexDirection:"row", alignItems:"center", marginBottom:12 },
  errTxt:          { color:"#ef4444", fontSize:13, fontWeight:"600" },
  routeBox:        { backgroundColor:"#0d1f0d", borderRadius:12, padding:14, marginBottom:18, borderWidth:1, borderColor:"rgba(34,197,94,0.15)", gap:8 },
  routeStep:       { color:C.g1, fontSize:12, lineHeight:20 },
  sendBtn:         { backgroundColor:C.orange, borderRadius:14, paddingVertical:16, flexDirection:"row", alignItems:"center", justifyContent:"center", marginBottom:10, minHeight:54 },
  sendBtnTxt:      { color:C.white, fontWeight:"900", fontSize:16 },
  note:            { color:C.g3, fontSize:10, textAlign:"center", lineHeight:16 },
  successBox:      { paddingVertical:32, paddingHorizontal:10, alignItems:"center" },
  successIcon:     { fontSize:52, marginBottom:12 },
  successTitle:    { color:C.green, fontSize:22, fontWeight:"900", marginBottom:10 },
  successSub:      { color:C.g2, fontSize:13, textAlign:"center", lineHeight:21, marginBottom:16 },
  refTxt:          { color:C.orange, fontSize:12, fontWeight:"700", marginBottom:24 },
  doneBtn:         { backgroundColor:C.orange, borderRadius:14, paddingVertical:14, paddingHorizontal:40 },
  doneBtnTxt:      { color:C.white, fontWeight:"900", fontSize:15 },
});