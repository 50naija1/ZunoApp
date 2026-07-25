import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Image,
  Keyboard,
  Linking,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import GuestMessagesScreen from "../screens/GuestMessagesScreen";
import { useAuth } from "../services/context";
import BrowseAllSheet from "./BrowseAllSheet";

const API    = "https://zuno.ng/api";
const SITE   = "https://zuno.ng";
const SCREEN = Dimensions.get("window");

// ─── Brand tokens ─────────────────────────────────────────────────────────────
const C = {
  bg:          "#080808",
  surface:     "#111111",
  surface2:    "#181818",
  border:      "#242424",
  orange:      "#f97316",
  orangeDeep:  "#ea6c0a",
  orangeDim:   "rgba(249,115,22,0.13)",
  green:       "#22c55e",
  greenDim:    "rgba(34,197,94,0.12)",
  greenDeep:   "#16a34a",
  amber:       "#f59e0b",
  blue:        "#60a5fa",
  purple:      "#a78bfa",
  white:       "#ffffff",
  grey1:       "#cccccc",
  grey2:       "#888888",
  grey3:       "#555555",
  grey4:       "#2a2a2a",
};

// ─── URL helper — prepends base domain for relative paths ─────────────────────
const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `https://zuno.ng${p}`;

// ─────────────────────────────────────────────────────────────────────────────
// ─── SEARCH — categories mirror the website's zunoServiceList ────────────────
// ─────────────────────────────────────────────────────────────────────────────
const SEARCH_CATEGORIES = [
  { name: "AC Technician",       icon: "❄️", count: 48 },
  { name: "Electrician",         icon: "🔌", count: 62 },
  { name: "Plumber",             icon: "🔧", count: 55 },
  { name: "Cleaner",             icon: "🧹", count: 74 },
  { name: "Carpenter",           icon: "🪵", count: 31 },
  { name: "Painter",             icon: "🎨", count: 29 },
  { name: "Tiler",               icon: "🚿", count: 22 },
  { name: "Fumigation",          icon: "🐛", count: 18 },
  { name: "Locksmith",           icon: "🔒", count: 14 },
  { name: "Electronics Repair",  icon: "📺", count: 38 },
  { name: "Gardener",            icon: "🌿", count: 16 },
  { name: "Auto Mechanic",       icon: "🚗", count: 27 },
];

const QUICK_CHIPS = [
  { label: "AC Repair",   category: "AC Technician" },
  { label: "Plumber",     category: "Plumber" },
  { label: "Electrician", category: "Electrician" },
  { label: "Cleaner",     category: "Cleaner" },
];

// ─────────────────────────────────────────────────────────────────────────────
// ─── POPULAR SERVICES — mirrors .popular-services2 on the website ────────────
// Real photos load from https://zuno.ng/images/services/*.webp — the same
// files your website already serves. Falls back to the emoji badge only if
// a photo fails to load, it does not use placeholder icons by default.
// ─────────────────────────────────────────────────────────────────────────────
const POPULAR_SERVICES = [
  { name: "AC Repair",               icon: "❄️", price: "₦20,000", image: "/images/services/ac-repair.webp",        category: "AC Technician",          bg: "#1e3a5f" },
  { name: "Plumbing",                icon: "🚰", price: "₦15,000", image: "/images/services/plumbing.webp",          category: "Plumber",                bg: "#1a4d4d" },
  { name: "Electrical",              icon: "⚡", price: "₦17,000", image: "/images/services/electrical.webp",        category: "Electrician",            bg: "#5c3a0e" },
  { name: "Cleaning",                icon: "🧹", price: "₦10,000", image: "/images/services/cleaning.webp",          category: "Cleaner",                bg: "#1f4d2e" },
  { name: "Washing Machine Repair",  icon: "🧺", price: "₦30,000", image: "/images/services/washing-machine.webp",   category: "Washing Machine Repair", bg: "#3d1f4d" },
  { name: "Refrigerator Repair",     icon: "🧊", price: "₦20,000", image: "/images/services/refrigerator.webp",      category: "Refrigerator Repair",    bg: "#0e4d5c" },
  { name: "Painting",                icon: "🎨", price: "₦25,000", image: "/images/services/painting.webp",          category: "Painter",                bg: "#5c1e3a" },
  { name: "CCTV Installation",       icon: "📹", price: "₦30,000", image: "/images/services/cctv.webp",              category: "CCTV / Security",        bg: "#26282c" },
];

const WA_NUMBER = "2348144202404";

// ─────────────────────────────────────────────────────────────────────────────
// ─── BILLBOARD — HOW TO CUSTOMIZE ────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// FRONT PROMOS → edit PROMOS array (emoji, text, color)
// BACK ADVERT  → edit ADVERT_TEXT, ADVERT_SUB, ADVERT_WA
// TIMING       → change FRONT_DURATION, BACK_DURATION, PROMO_INTERVAL (ms)
// SIZE         → change bb.container width/height
// FRONT COLOR  → change bb.front backgroundColor and borderColor
// BACK COLOR   → change bb.back backgroundColor and borderColor
// ─────────────────────────────────────────────────────────────────────────────

const PROMOS = [
  { emoji: "❄️", text: "AC Repair from ₦5,000",   color: "#60a5fa" },
  { emoji: "⚡", text: "Get matched in 2 mins",     color: "#22c55e" },
  { emoji: "🔧", text: "340+ Verified Artisans",    color: "#f97316" },
  { emoji: "⭐", text: "Rated 4.8★ by Lagos",       color: "#f59e0b" },
  { emoji: "🔌", text: "Electricians from ₦3,000",  color: "#a78bfa" },
  { emoji: "🧹", text: "Cleaners available today",  color: "#22c55e" },
];

const ADVERT_TEXT     = "Place Your Advert Here";
const ADVERT_SUB      = "Reach 10,000+ Lagos customers daily & beyond Nigeria";
const ADVERT_WA       = "https://wa.me/2348144202404?text=Hi%20Zuno!%20I%27d%20like%20to%20advertise%20on%20your%20platform.";
const FRONT_DURATION  = 5000;
const BACK_DURATION   = 5000;
const PROMO_INTERVAL  = 3000;

// ─── Billboard Component ──────────────────────────────────────────────────────
function Billboard() {
  const [isFront,    setIsFront]    = useState(true);
  const [promoIndex, setPromoIndex] = useState(0);
  const promoFade  = useRef(new Animated.Value(1)).current;
  const flipAnim   = useRef(new Animated.Value(0)).current;
  const cycleRef   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const promoRef   = useRef<ReturnType<typeof setInterval> | null>(null);

  const flipToBack = () => {
    Animated.timing(flipAnim, { toValue: 1, duration: 600, useNativeDriver: true }).start(() => setIsFront(false));
  };
  const flipToFront = () => {
    Animated.timing(flipAnim, { toValue: 0, duration: 600, useNativeDriver: true }).start(() => setIsFront(true));
  };

  useEffect(() => {
    const cycle = () => {
      cycleRef.current = setTimeout(() => {
        flipToBack();
        cycleRef.current = setTimeout(() => {
          flipToFront();
          cycle();
        }, BACK_DURATION + 700);
      }, FRONT_DURATION);
    };
    cycle();
    return () => { if (cycleRef.current) clearTimeout(cycleRef.current); };
  }, []);

  useEffect(() => {
    promoRef.current = setInterval(() => {
      Animated.timing(promoFade, { toValue: 0, duration: 300, useNativeDriver: true }).start(() => {
        setPromoIndex(i => (i + 1) % PROMOS.length);
        Animated.timing(promoFade, { toValue: 1, duration: 300, useNativeDriver: true }).start();
      });
    }, PROMO_INTERVAL);
    return () => { if (promoRef.current) clearInterval(promoRef.current); };
  }, []);

  const promo = PROMOS[promoIndex];

  const frontRotate  = flipAnim.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["0deg", "-90deg", "-90deg"] });
  const backRotate   = flipAnim.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["90deg", "90deg", "0deg"] });
  const frontOpacity = flipAnim.interpolate({ inputRange: [0, 0.45, 0.55, 1], outputRange: [1, 0, 0, 0] });
  const backOpacity  = flipAnim.interpolate({ inputRange: [0, 0.45, 0.55, 1], outputRange: [0, 0, 1, 1] });

  return (
    <View style={bb.container}>
      {/* FRONT — Orange theme */}
      <Animated.View style={[bb.face, bb.front, { transform: [{ perspective: 800 }, { rotateY: frontRotate }], opacity: frontOpacity }]}>
        <View style={bb.frontHeader}>
          <View style={bb.frontDot} />
          <Text style={bb.frontHeaderTxt}>LIVE DEALS</Text>
        </View>
        <Animated.View style={[bb.promoBody, { opacity: promoFade }]}>
          <Text style={bb.promoEmoji}>{promo.emoji}</Text>
          <Text style={[bb.promoTxt, { color: promo.color }]}>{promo.text}</Text>
        </Animated.View>
        <View style={bb.frontFooter}>
          <View style={bb.frontFooterDot} />
          <Text style={bb.frontFooterTxt}>zuno.ng</Text>
        </View>
      </Animated.View>

      {/* BACK — Purple theme */}
      <Animated.View style={[bb.face, bb.back, { transform: [{ perspective: 800 }, { rotateY: backRotate }], opacity: backOpacity }]}>
        <View style={bb.backHeader}>
          <Text style={bb.backHeaderEmoji}>📢</Text>
          <Text style={bb.backHeaderTxt}>ADVERTISE</Text>
        </View>
        <View style={bb.backBody}>
          <Text style={bb.backTitle}>{ADVERT_TEXT}</Text>
          <Text style={bb.backSub}>{ADVERT_SUB}</Text>
        </View>
        <TouchableOpacity style={bb.backBtn} activeOpacity={0.85} onPress={() => Linking.openURL(ADVERT_WA)}>
          <Text style={bb.backBtnTxt}>Contact Us →</Text>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

// ─── Star Rating ──────────────────────────────────────────────────────────────
function Stars({ rating }: { rating: number }) {
  return (
    <View style={{ flexDirection: "row", gap: 2 }}>
      {[1,2,3,4,5].map(i => (
        <Ionicons key={i} name={i <= Math.round(rating) ? "star" : "star-outline"} size={13} color={C.amber} />
      ))}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ─── SEARCH BAR — new, mirrors .search-section on the website ────────────────
// ─────────────────────────────────────────────────────────────────────────────
function ServiceSearchBar() {
  const router = useRouter();
  const [query,   setQuery]   = useState("");
  const [focused, setFocused] = useState(false);

  const matches = query.trim()
    ? SEARCH_CATEGORIES.filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase()))
    : [];

  const goToCategory = (category: string) => {
    Keyboard.dismiss();
    setQuery("");
    setFocused(false);
    router.push({ pathname: "/post", params: { category } });
  };

  const showDropdown = focused && query.trim().length > 0;

  return (
    <View style={sb.wrap}>
      <View style={sb.inputRow}>
        <Ionicons name="search" size={17} color="#999" style={{ marginRight: 8 }} />
        <TextInput
          style={sb.input}
          placeholder="What service do you need?"
          placeholderTextColor="#8a8a8a"
          value={query}
          onChangeText={setQuery}
          onFocus={() => setFocused(true)}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery("")}>
            <Ionicons name="close-circle" size={18} color="#999" />
          </TouchableOpacity>
        )}
      </View>

      {showDropdown && (
        <View style={sb.dropdown}>
          {matches.length === 0 ? (
            <Text style={sb.noMatch}>No matching services</Text>
          ) : (
            matches.map((item, i) => (
              <TouchableOpacity
                key={item.name}
                style={[sb.resultRow, i === matches.length - 1 && { borderBottomWidth: 0 }]}
                onPress={() => goToCategory(item.name)}
                activeOpacity={0.7}>
                <Text style={sb.resultIcon}>{item.icon}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={sb.resultName}>{item.name}</Text>
                  <Text style={sb.resultCount}>{item.count} artisans available</Text>
                </View>
                <Ionicons name="arrow-forward" size={14} color={C.orange} />
              </TouchableOpacity>
            ))
          )}
        </View>
      )}

      <View style={sb.chipsRow}>
        {QUICK_CHIPS.map(chip => (
          <TouchableOpacity key={chip.category} style={sb.chip} onPress={() => goToCategory(chip.category)} activeOpacity={0.7}>
            <Text style={sb.chipTxt}>{chip.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ─── POPULAR SERVICES — new, mirrors .popular-services2 on the website ───────
// ─────────────────────────────────────────────────────────────────────────────
function PopularServiceCard({ svc }: { svc: typeof POPULAR_SERVICES[number] }) {
  const router = useRouter();
  const [imgFailed, setImgFailed] = useState(false);
  const imgUri = photoUrl(svc.image);

  return (
    <View style={ps.card}>
      <View style={[ps.imgBox, { backgroundColor: svc.bg }]}>
        {!imgFailed && imgUri ? (
          <Image
            source={{ uri: imgUri }}
            style={ps.img}
            resizeMode="cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <Text style={ps.fallbackEmoji}>{svc.icon}</Text>
        )}
        <View style={ps.badge}><Text style={ps.badgeTxt}>{svc.icon}</Text></View>
      </View>
      <View style={ps.body}>
        <Text style={ps.name} numberOfLines={1}>{svc.name}</Text>
        <Text style={ps.price}>Starting from <Text style={ps.priceStrong}>{svc.price}</Text></Text>
        <View style={ps.actions}>
          <TouchableOpacity
            style={ps.bookBtn}
            activeOpacity={0.85}
            onPress={() => router.push({ pathname: "/post", params: { category: svc.category } })}>
            <Text style={ps.bookBtnTxt}>Book Now</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={ps.waBtn}
            activeOpacity={0.85}
            onPress={() => Linking.openURL(`https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(`Hi, I'd like to book ${svc.name} on Zuno`)}`)}>
            <Ionicons name="logo-whatsapp" size={15} color={C.green} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function PopularServicesSection() {
  const router = useRouter();
  return (
    <View style={s.section}>
      <View style={s.sectionRow}>
        <Text style={s.sectionTitle}>Popular Services</Text>
        <TouchableOpacity onPress={() => router.push("/browse")}>
          <Text style={s.viewAll}>See all →</Text>
        </TouchableOpacity>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 4 }}>
        {POPULAR_SERVICES.map(svc => <PopularServiceCard key={svc.name} svc={svc} />)}
      </ScrollView>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ─── REVIEWS / RATINGS — new, mirrors "What Our Customers Say" on the website ─
// Pulls live from /api/user/reviews/recent, same endpoint as zuno.ng
// ─────────────────────────────────────────────────────────────────────────────
function ReviewCard({ review }: { review: any }) {
  const initial = (review.client_name || "?").trim().charAt(0).toUpperCase();
  return (
    <View style={rv.card}>
      <Stars rating={review.rating} />
      <Text style={rv.quote} numberOfLines={4}>“{review.comment}”</Text>
      <View style={rv.personRow}>
        <View style={rv.avatar}><Text style={rv.avatarTxt}>{initial}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={rv.name} numberOfLines={1}>{review.client_name || "Customer"}</Text>
          <Text style={rv.forTxt} numberOfLines={1}>
            {review.category || "Service"}{review.artisan_name ? ` · ${review.artisan_name}` : ""}
          </Text>
        </View>
      </View>
    </View>
  );
}

function ReviewsSection() {
  const [reviews, setReviews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API}/user/reviews/recent`)
      .then(r => r.json())
      .then(d => { if (d.success && Array.isArray(d.reviews)) setReviews(d.reviews); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <View style={s.section}>
      <View style={s.sectionRow}>
        <Text style={s.sectionTitle}>What Our Customers Say</Text>
        <TouchableOpacity onPress={() => Linking.openURL("https://wa.me/2348144202404")}>
          <Text style={s.viewAll}>See all →</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator color={C.orange} style={{ marginTop: 16 }} />
      ) : reviews.length === 0 ? (
        <Text style={{ color: C.grey2, fontSize: 13, marginTop: 12 }}>No reviews yet.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 4 }}>
          {reviews.map((r, i) => <ReviewCard key={i} review={r} />)}
        </ScrollView>
      )}
    </View>
  );
}

// ─── Artisan Profile Modal ────────────────────────────────────────────────────
function ArtisanProfileModal({ artisanId, visible, onClose }: {
  artisanId: number | null; visible: boolean; onClose: () => void;
}) {
  const router = useRouter();
  const [artisan,  setArtisan]  = useState<any>(null);
  const [reviews,  setReviews]  = useState<any[]>([]);
  const [loading,  setLoading]  = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const slideAnim = useRef(new Animated.Value(SCREEN.height)).current;

  useEffect(() => {
    if (visible) {
      setArtisan(null); setReviews([]);
      Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }).start();
      if (artisanId) loadProfile(artisanId);
    } else {
      Animated.timing(slideAnim, { toValue: SCREEN.height, duration: 250, useNativeDriver: true }).start();
    }
  }, [visible, artisanId]);

  const loadProfile = async (id: number) => {
    setLoading(true);
    try {
      const res  = await fetch(`${API}/artisan/public/${id}`);
      const data = await res.json();
      if (data.success) { setArtisan(data.artisan); setReviews(data.reviews || []); }
    } catch {}
    setLoading(false);
  };

  const workPhotos: string[] = (() => {
    if (!artisan?.work_photos) return [];
    try {
      const parsed = JSON.parse(artisan.work_photos);
      return Array.isArray(parsed)
        ? parsed.map((ph: string) => photoUrl(ph)!).filter(Boolean)
        : [];
    } catch { return []; }
  })();

  if (!visible) return null;

  // Resolved URLs using photoUrl helper
  const heroUri   = photoUrl(artisan?.hero_image) || photoUrl(artisan?.profile_photo);
  const avatarUri = photoUrl(artisan?.profile_photo);

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={m.overlay}>
        <TouchableOpacity style={m.backdrop} activeOpacity={1} onPress={onClose} />
        <Animated.View style={[m.sheet, { transform: [{ translateY: slideAnim }] }]}>
          <View style={m.dragHandle} />
          <TouchableOpacity style={m.closeBtn} onPress={onClose}>
            <Ionicons name="close" size={20} color={C.grey2} />
          </TouchableOpacity>
          {loading ? (
            <View style={m.loadingBox}>
              <ActivityIndicator color={C.orange} size="large" />
              <Text style={m.loadingTxt}>Loading profile...</Text>
            </View>
          ) : !artisan ? (
            <View style={m.loadingBox}><Text style={m.loadingTxt}>Could not load profile.</Text></View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 50 }}>
              {/* ── Hero image — uses photoUrl to fix relative paths ── */}
              {heroUri
                ? <Image source={{ uri: heroUri }} style={m.heroImg} resizeMode="cover" />
                : <View style={m.heroFallback}><Ionicons name="construct" size={60} color={C.orange} /></View>
              }
              <View style={m.avatarRow}>
                <View style={m.avatarWrap}>
                  {/* ── Avatar — uses photoUrl to fix relative paths ── */}
                  {avatarUri
                    ? <Image source={{ uri: avatarUri }} style={m.avatar} resizeMode="cover" />
                    : <View style={[m.avatar, m.avatarFallback]}><Ionicons name="person" size={36} color={C.white} /></View>
                  }
                  {artisan.is_available === 1 && <View style={m.onlineDot} />}
                </View>
                {artisan.subscription_plan && artisan.subscription_plan !== "basic" && (
                  <View style={m.planBadge}>
                    <Text style={m.planBadgeTxt}>{artisan.subscription_plan === "premium" ? "🌟 Premium" : "⭐ Pro"}</Text>
                  </View>
                )}
              </View>
              <View style={m.body}>
                <View style={m.nameRow}>
                  <Text style={m.name}>{artisan.full_name}</Text>
                  {artisan.is_verified === 1 && (
                    <View style={m.verifiedBadge}>
                      <Ionicons name="checkmark-circle" size={15} color={C.green} />
                      <Text style={m.verifiedTxt}> Verified</Text>
                    </View>
                  )}
                </View>
                <Text style={m.category}>{artisan.category}{artisan.subcategory ? ` · ${artisan.subcategory}` : ""}</Text>
                <Text style={m.location}>📍 {artisan.lga}{artisan.address ? `, ${artisan.address}` : ""}</Text>
                <View style={[m.statusBadge, { backgroundColor: artisan.is_available ? C.greenDim : "rgba(100,100,100,0.1)" }]}>
                  <View style={[m.statusDot, { backgroundColor: artisan.is_available ? C.green : "#666" }]} />
                  <Text style={[m.statusTxt, { color: artisan.is_available ? C.green : "#666" }]}>
                    {artisan.is_available ? "Online — Available now" : "Offline — Not available"}
                  </Text>
                </View>
                <View style={m.statsRow}>
                  {[
                    { num: artisan.jobs_completed ?? 0,                         lbl: "Jobs Done", color: C.orange },
                    { num: (parseFloat(artisan.rating) || 0).toFixed(1) + "★", lbl: "Rating",    color: C.amber  },
                    { num: artisan.total_reviews ?? 0,                          lbl: "Reviews",   color: C.blue   },
                    { num: artisan.years_experience ?? 0,                       lbl: "Yrs Exp",   color: C.purple },
                  ].map((st, i) => (
                    <View key={i} style={m.statBox}>
                      <Text style={[m.statNum, { color: st.color }]}>{st.num}</Text>
                      <Text style={m.statLbl}>{st.lbl}</Text>
                    </View>
                  ))}
                </View>
                {!!artisan.bio && (<><Text style={m.sectionTitle}>About</Text><Text style={m.bio}>{artisan.bio}</Text></>)}
                {workPhotos.length > 0 && (
                  <>
                    <Text style={m.sectionTitle}>Work Photos</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 20 }}>
                      {workPhotos.map((uri, i) => (
                        <TouchableOpacity key={i} onPress={() => setLightbox(uri)} activeOpacity={0.85}>
                          <Image source={{ uri }} style={m.workPhoto} resizeMode="cover" />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </>
                )}
                {reviews.length > 0 && (
                  <>
                    <Text style={m.sectionTitle}>Reviews ({reviews.length})</Text>
                    {reviews.map((r, i) => (
                      <View key={i} style={m.reviewCard}>
                        <View style={m.reviewTop}>
                          <View style={m.reviewAvatar}><Text style={m.reviewAvatarTxt}>{(r.client_name || "C")[0].toUpperCase()}</Text></View>
                          <View style={{ flex: 1 }}>
                            <Text style={m.reviewName}>{r.client_name || "Client"}</Text>
                            <Stars rating={r.rating} />
                          </View>
                          <Text style={m.reviewDate}>{r.created_at ? new Date(r.created_at).toLocaleDateString("en-NG", { month: "short", day: "numeric", year: "numeric" }) : ""}</Text>
                        </View>
                        {!!r.comment && <Text style={m.reviewComment}>{r.comment}</Text>}
                      </View>
                    ))}
                  </>
                )}
                <TouchableOpacity style={m.hireBtn} onPress={() => { onClose(); router.push("/post"); }} activeOpacity={0.85}>
                  <Ionicons name="construct" size={18} color={C.white} />
                  <Text style={m.hireBtnTxt}> Hire {artisan.full_name?.split(" ")[0]} Now</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}
        </Animated.View>
        {lightbox && (
          <Modal visible transparent animationType="fade" onRequestClose={() => setLightbox(null)}>
            <View style={m.lightbox}>
              <TouchableOpacity style={m.lightboxClose} onPress={() => setLightbox(null)}>
                <Ionicons name="close" size={28} color={C.white} />
              </TouchableOpacity>
              <Image source={{ uri: lightbox }} style={m.lightboxImg} resizeMode="contain" />
            </View>
          </Modal>
        )}
      </View>
    </Modal>
  );
}

// ─── Artisan Join Modal ───────────────────────────────────────────────────────
function ArtisanJoinModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router    = useRouter();
  const slideAnim = useRef(new Animated.Value(SCREEN.height)).current;

  useEffect(() => {
    if (visible) {
      Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, tension: 80, friction: 12 }).start();
    } else {
      Animated.timing(slideAnim, { toValue: SCREEN.height, duration: 250, useNativeDriver: true }).start();
    }
  }, [visible]);

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={j.overlay}>
        <TouchableOpacity style={j.backdrop} activeOpacity={1} onPress={onClose} />
        <Animated.View style={[j.sheet, { transform: [{ translateY: slideAnim }] }]}>
          <View style={j.dragHandle} />
          <TouchableOpacity style={j.closeBtn} onPress={onClose}>
            <Ionicons name="close" size={20} color={C.grey2} />
          </TouchableOpacity>
          <View style={j.header}>
            <View style={j.iconCircle}><Ionicons name="construct" size={28} color={C.white} /></View>
            <Text style={j.title}>Join Zuno as an Artisan</Text>
            <Text style={j.subtitle}>Connect with hundreds of clients in Lagos. Get paid for your skills.</Text>
          </View>
          <View style={j.benefitsBox}>
            {[
              { icon: "flash",            text: "Get instant job alerts in your area" },
              { icon: "shield-checkmark", text: "Verified badge builds client trust"  },
              { icon: "trending-up",      text: "Grow your income month over month"   },
              { icon: "people",           text: "Join 340+ active artisans on Zuno"   },
            ].map((b, i) => (
              <View key={i} style={j.benefitRow}>
                <View style={j.benefitIcon}><Ionicons name={b.icon as any} size={16} color={C.green} /></View>
                <Text style={j.benefitTxt}>{b.text}</Text>
              </View>
            ))}
          </View>
          <TouchableOpacity style={j.registerBtn} activeOpacity={0.85} onPress={() => { onClose(); router.push("/artisan"); }}>
            <Ionicons name="person-add" size={18} color={C.white} />
            <Text style={j.registerBtnTxt}>  Register as Artisan</Text>
          </TouchableOpacity>
          <TouchableOpacity style={j.loginBtn} activeOpacity={0.85} onPress={() => { onClose(); router.push("/artisan"); }}>
            <Text style={j.loginBtnTxt}>Already have an account? Login →</Text>
          </TouchableOpacity>
          <Text style={j.footerNote}>Free to join · No hidden charges · Start earning today</Text>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Home Screen ──────────────────────────────────────────────────────────────
export default function HomeScreen() {
  const router  = useRouter();
  const insets  = useSafeAreaInsets();
  const { artisanToken, isLoadingAuth } = useAuth();

 const [artisans,       setArtisans]       = useState<any[]>([]);
const [selectedId,     setSelectedId]     = useState<number | null>(null);
const [showJoinModal,  setShowJoinModal]  = useState(false);
const [showBrowse,     setShowBrowse]     = useState(false);
const [broadcast,      setBroadcast]      = useState<any>(null);
const [seenBroadcasts, setSeenBroadcasts] = useState<Set<number>>(new Set());
const [showDrawer,     setShowDrawer]     = useState(false);
const [unreadCount,    setUnreadCount]    = useState(0);
const [showMessages,   setShowMessages]   = useState(false);

  useEffect(() => {
    if (!isLoadingAuth && artisanToken) router.replace("/artisan");
  }, [isLoadingAuth, artisanToken]);

  useEffect(() => {
    fetch(`${API}/artisan/list?featured=1&limit=10`)
      .then(r => r.json())
      .then(d => { const list = Array.isArray(d.artisans) ? d.artisans : []; if (list.length > 0) setArtisans(list); })
      .catch(() => {});
  }, []);

  // ─── Fetch latest broadcast on app load ───
  useEffect(() => {
    fetch(`${API}/chat/broadcasts/latest`)
      .then(r => r.json())
      .then(data => {
        if (data.broadcast && !seenBroadcasts.has(data.broadcast.id)) {
          setBroadcast(data.broadcast);
          setSeenBroadcasts(prev => new Set([...prev, data.broadcast.id]));
        }
      })
      .catch(() => {});
  }, []);

  if (isLoadingAuth) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={C.orange} size="large" />
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <ArtisanProfileModal artisanId={selectedId} visible={selectedId !== null} onClose={() => setSelectedId(null)} />
      <ArtisanJoinModal visible={showJoinModal} onClose={() => setShowJoinModal(false)} />
      <BrowseAllSheet visible={showBrowse} onClose={() => setShowBrowse(false)} />
      <NavDrawer visible={showDrawer} onClose={() => setShowDrawer(false)} onOpenMessages={() => setShowMessages(true)} />
      <GuestMessagesScreen visible={showMessages} onClose={() => setShowMessages(false)} />

      {/* ─── Header ─────────────────────────────────────────────────────── */}
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <Text style={s.brand}>Zuno</Text>
        <View style={s.headerRight}>
          <TouchableOpacity style={s.chatBtn} onPress={() => setShowMessages(true)} activeOpacity={0.85}>
            <Ionicons name="chatbubble-ellipses" size={16} color={C.white} />
            <Text style={s.chatBtnTxt}>Chat</Text>
            {unreadCount > 0 && (
              <View style={s.chatBadge}>
                <Text style={s.chatBadgeTxt}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity style={s.hamburgerBtn} onPress={() => setShowDrawer(true)} activeOpacity={0.85}>
            <Ionicons name="menu" size={22} color={C.white} />
          </TouchableOpacity>
        </View>
      </View>

      {/* ─── BROADCAST BANNER ─── */}
      {broadcast && (
        <View style={bb_banner.container}>
          <View style={bb_banner.content}>
            <Text style={bb_banner.title}>📢 {broadcast.title}</Text>
            <Text style={bb_banner.message}>{broadcast.message}</Text>
          </View>
          <TouchableOpacity style={bb_banner.closeBtn} onPress={() => setBroadcast(null)} activeOpacity={0.7}>
            <Ionicons name="close" size={16} color={C.white} />
          </TouchableOpacity>
        </View>
      )}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 36 }} keyboardShouldPersistTaps="handled">

        {/* ─── SEARCH BAR — new, mirrors website's search-section ─────────── */}
        <ServiceSearchBar />

        {/* ─── HERO ───────────────────────────────────────────────────────── */}
        <View style={s.hero}>

          <View style={s.heroBadge}>
            <View style={s.heroBadgeDot} />
            <Text style={s.heroBadgeTxt}>Lagos's #1 Artisan Platform</Text>
          </View>

          <Text style={s.h1}>Fix It Fast.{"\n"}<Text style={s.h1Orange}>Pay Less.</Text></Text>
          <Text style={s.heroSub}>Verified artisans in your area — AC, plumbing, electrical and more. Get matched in minutes.</Text>

          {/* Stats grid */}
          <View style={s.statsGrid}>
            {[
              { num: "340+",   lbl: "Artisans online",   color: C.orange },
              { num: "Fast",   lbl: "Avg response time", color: C.green  },
              { num: "1,200+", lbl: "Jobs completed",    color: C.blue   },
              { num: "4.8★",   lbl: "Average rating",    color: C.amber  },
            ].map((st, i) => (
              <View key={i} style={s.statBox}>
                <Text style={[s.statNum, { color: st.color }]}>{st.num}</Text>
                <Text style={s.statLbl}>{st.lbl}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity style={s.primaryBtn} onPress={() => router.push("/post")} activeOpacity={0.85}>
            <Ionicons name="construct" size={18} color={C.white} />
            <Text style={s.primaryBtnTxt}>  Post a Job Now →</Text>
          </TouchableOpacity>

          <TouchableOpacity style={s.secondaryBtn} onPress={() => setShowJoinModal(true)} activeOpacity={0.85}>
            <Ionicons name="person-add" size={18} color={C.green} />
            <Text style={s.secondaryBtnTxt}>  Join as an Artisan</Text>
          </TouchableOpacity>

          <View style={s.trustRow}>
            <Ionicons name="shield-checkmark" size={14} color={C.grey3} />
            <Text style={s.trustTxt}>  Verified artisans · Secure payments · Rated 4.8★</Text>
          </View>
        </View>

        {/* ─── POPULAR SERVICES — new, mirrors .popular-services2 ─────────── */}
        <PopularServicesSection />

        {/* ─── DIVIDER ────────────────────────────────────────────────────── */}
        <View style={s.divider}>
          <View style={s.dividerLine} />
          <Text style={s.dividerTxt}>Featured Artisans</Text>
          <View style={s.dividerLine} />
        </View>

        {/* ─── TOP ARTISANS ───────────────────────────────────────────────── */}
        <View style={s.section}>
          <View style={s.sectionRow}>
            <Text style={s.sectionTitle}>Top Artisans Near You</Text>
            <TouchableOpacity onPress={() => setShowBrowse(true)}>
              <Text style={s.viewAll}>Browse all →</Text>
            </TouchableOpacity>
          </View>

          {artisans.length === 0 ? (
            // ─── Skeleton placeholders ───────────────────────────────────
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }}>
              {[1,2,3].map(i => (
                <View key={i} style={[s.artCard, { opacity: 0.4 }]}>
                  <View style={[s.artImg, { backgroundColor: C.surface2 }]} />
                  <View style={s.artInfo}>
                    <View style={{ height: 14, backgroundColor: C.surface2, borderRadius: 6, marginBottom: 8, width: "70%" }} />
                    <View style={{ height: 10, backgroundColor: C.surface, borderRadius: 6, width: "50%" }} />
                  </View>
                </View>
              ))}
            </ScrollView>
          ) : (
            // ─── Artisan cards ───────────────────────────────────────────
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }}>
              {artisans.map((a, i) => {
                // ── Use photoUrl so relative paths load correctly ──
                const cardImg = photoUrl(a.profile_photo);
                return (
                  <TouchableOpacity
                    key={a.id ?? i}
                    style={s.artCard}
                    onPress={() => setSelectedId(a.id)}
                    activeOpacity={0.88}>

                    <View style={s.artImgBox}>
                      {cardImg
                        ? <Image source={{ uri: cardImg }} style={s.artImg} resizeMode="cover" />
                        : <View style={[s.artImg, s.artImgFallback]}>
                            <Ionicons name="construct" size={40} color="#f97316" />
                          </View>
                      }

                      {/* dark overlay at bottom so name text is readable */}
                      <View style={s.artImgOverlay} />

                      {/* top badges */}
                      <View style={s.artBadgeRow}>
                        {a.is_available === 1 && (
                          <View style={s.onlineBadge}>
                            <View style={s.onlineDot} />
                            <Text style={s.onlineTxt}>Online</Text>
                          </View>
                        )}
                        {a.subscription_plan && a.subscription_plan !== "basic" && (
                          <View style={s.premiumBadge}>
                            <Text style={s.premiumBadgeTxt}>⭐ Premium</Text>
                          </View>
                        )}
                      </View>

                      {/* jobs count bottom-left over image */}
                      <View style={s.artJobsOverlay}>
                        <Ionicons name="checkmark-circle" size={11} color="#22c55e" />
                        <Text style={s.artJobsOverlayTxt}> {a.jobs_completed ?? 0} jobs</Text>
                      </View>
                    </View>

                    {/* info below image */}
                    <View style={s.artInfo}>
                      <View style={s.artNameRow}>
                        <Text style={s.artName} numberOfLines={1}>{a.full_name}</Text>
                        {a.is_verified === 1 && (
                          <Ionicons name="checkmark-circle" size={14} color="#22c55e" />
                        )}
                      </View>
                      <Text style={s.artSkillLga} numberOfLines={1}>{a.category} · {a.lga}</Text>
                      <View style={s.artFooter}>
                        <Text style={s.artRating}>
                          {a.rating > 0 ? `★ ${parseFloat(a.rating).toFixed(1)}` : "★ New"}
                        </Text>
                        <Text style={s.viewProfile}>View →</Text>
                      </View>
                    </View>

                    {/* orange left accent for premium artisans */}
                    {a.subscription_plan && a.subscription_plan !== "basic" && (
                      <View style={s.premiumAccent} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>

        {/* ─── REVIEWS / RATINGS — new, sits right after Top Artisans ──────── */}
        <ReviewsSection />

      </ScrollView>
    </View>
  );
}


// ─── Search Bar Styles ─────────────────────────────────────────────────────────
const sb = StyleSheet.create({
  wrap:        { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  inputRow:    { flexDirection: "row", alignItems: "center", backgroundColor: "#ffffff", borderRadius: 14, borderWidth: 2, borderColor: "rgba(249,115,22,0.3)", paddingHorizontal: 14, height: 50 },
  input:       { flex: 1, fontSize: 15, fontWeight: "600", color: "#0a0a0a" },
  dropdown:    { backgroundColor: "#ffffff", borderRadius: 14, marginTop: 6, overflow: "hidden", borderWidth: 2, borderColor: "rgba(249,115,22,0.3)" },
  resultRow:   { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: "rgba(0,0,0,0.06)" },
  resultIcon:  { fontSize: 20, width: 26, textAlign: "center" },
  resultName:  { fontSize: 13.5, fontWeight: "700", color: "#0a0a0a" },
  resultCount: { fontSize: 11, color: "#888" },
  noMatch:     { padding: 16, color: "#888", fontSize: 13 },
  chipsRow:    { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  chip:        { paddingVertical: 7, paddingHorizontal: 13, backgroundColor: "rgba(249,115,22,0.1)", borderRadius: 20, borderWidth: 1, borderColor: "rgba(249,115,22,0.25)" },
  chipTxt:     { color: C.orange, fontSize: 12, fontWeight: "700" },
});

// ─── Popular Services Styles ────────────────────────────────────────────────────
const ps = StyleSheet.create({
  card:          { flexDirection: "row", backgroundColor: C.surface, borderRadius: 20, borderWidth: 1, borderColor: C.border, overflow: "hidden", width: 270, height: 122, marginRight: 12 },
  imgBox:        { width: 118, height: 122, position: "relative", alignItems: "center", justifyContent: "center" },
  img:           { ...StyleSheet.absoluteFillObject, width: "100%", height: "100%" },
  fallbackEmoji: { fontSize: 36 },
  badge:         { position: "absolute", top: 8, left: 8, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  badgeTxt:      { fontSize: 11 },
  body:          { flex: 1, paddingHorizontal: 12, paddingVertical: 10, justifyContent: "center", gap: 6 },
  name:          { color: C.white, fontWeight: "800", fontSize: 13.5 },
  price:         { color: C.grey2, fontSize: 11.5 },
  priceStrong:   { color: C.orange, fontWeight: "800", fontSize: 12.5 },
  actions:       { flexDirection: "row", gap: 6, marginTop: 2 },
  bookBtn:       { flex: 1, backgroundColor: C.orange, borderRadius: 20, alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  bookBtnTxt:    { color: C.white, fontSize: 11, fontWeight: "800" },
  waBtn:         { width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(34,197,94,0.1)", borderWidth: 1, borderColor: "rgba(34,197,94,0.35)", alignItems: "center", justifyContent: "center" },
});

// ─── Reviews Styles ──────────────────────────────────────────────────────────────
const rv = StyleSheet.create({
  card:      { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 18, width: 230, marginRight: 12 },
  quote:     { color: "#d9d9d9", fontSize: 13, lineHeight: 20, marginTop: 10, marginBottom: 14, minHeight: 60 },
  personRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar:    { width: 34, height: 34, borderRadius: 17, backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
  avatarTxt: { color: C.white, fontWeight: "900", fontSize: 13 },
  name:      { color: C.white, fontSize: 12.5, fontWeight: "700" },
  forTxt:    { color: C.grey2, fontSize: 11 },
});

// ─── Billboard Styles ─────────────────────────────────────────────────────────
const bb = StyleSheet.create({
  container:       { width: 130, height: 165, position: "relative" },
  face:            { position: "absolute", width: 130, height: 165, borderRadius: 16, overflow: "hidden", backfaceVisibility: "hidden" },
  front:           { backgroundColor: "#0d0800", borderWidth: 1, borderColor: "rgba(249,115,22,0.4)" },
  frontHeader:     { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingTop: 10, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: "rgba(249,115,22,0.15)" },
  frontDot:        { width: 6, height: 6, borderRadius: 3, backgroundColor: C.orange },
  frontHeaderTxt:  { color: C.orange, fontSize: 9, fontWeight: "900", letterSpacing: 1.5 },
  promoBody:       { flex: 1, alignItems: "center", justifyContent: "center", padding: 10 },
  promoEmoji:      { fontSize: 28, marginBottom: 8 },
  promoTxt:        { fontSize: 12, fontWeight: "800", textAlign: "center", lineHeight: 16 },
  frontFooter:     { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 7, borderTopWidth: 1, borderTopColor: "rgba(249,115,22,0.12)" },
  frontFooterDot:  { width: 4, height: 4, borderRadius: 2, backgroundColor: C.orange },
  frontFooterTxt:  { color: "rgba(249,115,22,0.5)", fontSize: 9, fontWeight: "700" },
  back:            { backgroundColor: "#08080f", borderWidth: 1, borderColor: "rgba(167,139,250,0.4)" },
  backHeader:      { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: "rgba(167,139,250,0.15)" },
  backHeaderEmoji: { fontSize: 14 },
  backHeaderTxt:   { color: C.purple, fontSize: 9, fontWeight: "900", letterSpacing: 1.5 },
  backBody:        { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  backTitle:       { color: C.white, fontSize: 12, fontWeight: "900", textAlign: "center", lineHeight: 16, marginBottom: 6 },
  backSub:         { color: C.grey2, fontSize: 9, textAlign: "center", lineHeight: 13 },
  backBtn:         { backgroundColor: C.purple, marginHorizontal: 10, marginBottom: 12, borderRadius: 8, paddingVertical: 7, alignItems: "center" },
  backBtnTxt:      { color: C.white, fontSize: 10, fontWeight: "800" },
});

// ─── Profile Modal Styles ─────────────────────────────────────────────────────
const m = StyleSheet.create({
  overlay:         { flex: 1, justifyContent: "flex-end" },
  backdrop:        { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.65)" },
  sheet:           { backgroundColor: "#0f0f0f", borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: SCREEN.height * 0.93, overflow: "hidden" },
  dragHandle:      { width: 40, height: 4, backgroundColor: "#333", borderRadius: 2, alignSelf: "center", marginTop: 10 },
  closeBtn:        { position: "absolute", top: 16, right: 16, zIndex: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" },
  loadingBox:      { alignItems: "center", paddingVertical: 80, gap: 12 },
  loadingTxt:      { color: C.grey2, fontSize: 14 },
  heroImg:         { width: "100%", height: 200 },
  heroFallback:    { width: "100%", height: 180, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
  avatarRow:       { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingHorizontal: 20, marginTop: -40, marginBottom: 12 },
  avatarWrap:      { position: "relative" },
  avatar:          { width: 80, height: 80, borderRadius: 40, borderWidth: 3, borderColor: "#0f0f0f" },
  avatarFallback:  { backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
  onlineDot:       { position: "absolute", bottom: 4, right: 4, width: 16, height: 16, borderRadius: 8, backgroundColor: C.green, borderWidth: 2, borderColor: "#0f0f0f" },
  planBadge:       { backgroundColor: C.orangeDim, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: C.orange },
  planBadgeTxt:    { color: C.orange, fontWeight: "800", fontSize: 12 },
  body:            { paddingHorizontal: 20 },
  nameRow:         { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  name:            { color: C.white, fontSize: 22, fontWeight: "900" },
  verifiedBadge:   { flexDirection: "row", alignItems: "center", backgroundColor: C.greenDim, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3 },
  verifiedTxt:     { color: C.green, fontSize: 12, fontWeight: "700" },
  category:        { color: C.orange, fontSize: 14, fontWeight: "700", marginTop: 4 },
  location:        { color: C.grey2, fontSize: 13, marginTop: 2, marginBottom: 10 },
  statusBadge:     { flexDirection: "row", alignItems: "center", borderRadius: 10, padding: 10, marginBottom: 16 },
  statusDot:       { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  statusTxt:       { fontSize: 13, fontWeight: "600" },
  statsRow:        { flexDirection: "row", gap: 8, marginBottom: 20 },
  statBox:         { flex: 1, backgroundColor: C.surface, borderRadius: 12, padding: 12, alignItems: "center", borderWidth: 1, borderColor: C.border },
  statNum:         { fontSize: 16, fontWeight: "900" },
  statLbl:         { color: C.grey2, fontSize: 9, marginTop: 3, textAlign: "center" },
  sectionTitle:    { color: C.white, fontSize: 16, fontWeight: "800", marginBottom: 10 },
  bio:             { color: "#aaa", fontSize: 14, lineHeight: 22, marginBottom: 20 },
  workPhoto:       { width: 140, height: 110, borderRadius: 12, marginRight: 10, backgroundColor: C.surface },
  reviewCard:      { backgroundColor: C.surface, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  reviewTop:       { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 },
  reviewAvatar:    { width: 36, height: 36, borderRadius: 18, backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
  reviewAvatarTxt: { color: C.white, fontWeight: "900", fontSize: 14 },
  reviewName:      { color: C.white, fontWeight: "700", fontSize: 13, marginBottom: 3 },
  reviewDate:      { color: C.grey3, fontSize: 11 },
  reviewComment:   { color: "#aaa", fontSize: 13, lineHeight: 20 },
  hireBtn:         { backgroundColor: C.orange, borderRadius: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 24 },
  hireBtnTxt:      { color: C.white, fontWeight: "900", fontSize: 16 },
  lightbox:        { flex: 1, backgroundColor: "rgba(0,0,0,0.95)", justifyContent: "center", alignItems: "center" },
  lightboxClose:   { position: "absolute", top: 50, right: 20, zIndex: 10 },
  lightboxImg:     { width: SCREEN.width, height: SCREEN.height * 0.7 },
});

// ─── Artisan Join Modal Styles ────────────────────────────────────────────────
const j = StyleSheet.create({
  overlay:        { flex: 1, justifyContent: "flex-end" },
  backdrop:       { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.65)" },
  sheet:          { backgroundColor: "#0a1a0a", borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingBottom: 40, borderWidth: 1, borderColor: "rgba(34,197,94,0.2)" },
  dragHandle:     { width: 40, height: 4, backgroundColor: "#1a3a1a", borderRadius: 2, alignSelf: "center", marginTop: 10, marginBottom: 8 },
  closeBtn:       { position: "absolute", top: 16, right: 16, zIndex: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: "#111", alignItems: "center", justifyContent: "center" },
  header:         { alignItems: "center", paddingHorizontal: 24, paddingTop: 16, paddingBottom: 20 },
  iconCircle:     { width: 64, height: 64, borderRadius: 32, backgroundColor: C.green, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  title:          { color: C.white, fontSize: 22, fontWeight: "900", textAlign: "center", marginBottom: 8 },
  subtitle:       { color: "#888", fontSize: 14, textAlign: "center", lineHeight: 21 },
  benefitsBox:    { marginHorizontal: 24, backgroundColor: "#0d1f0d", borderRadius: 16, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: "rgba(34,197,94,0.15)" },
  benefitRow:     { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  benefitIcon:    { width: 32, height: 32, borderRadius: 10, backgroundColor: "rgba(34,197,94,0.12)", alignItems: "center", justifyContent: "center" },
  benefitTxt:     { color: "#ccc", fontSize: 14, flex: 1 },
  registerBtn:    { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: C.green, marginHorizontal: 24, borderRadius: 14, paddingVertical: 17, marginBottom: 10 },
  registerBtnTxt: { color: C.white, fontWeight: "900", fontSize: 16 },
  loginBtn:       { alignItems: "center", paddingVertical: 12, marginHorizontal: 24, borderRadius: 14, borderWidth: 1, borderColor: "rgba(34,197,94,0.3)", marginBottom: 14 },
  loginBtnTxt:    { color: C.green, fontWeight: "700", fontSize: 14 },
  footerNote:     { color: "#444", fontSize: 12, textAlign: "center", paddingHorizontal: 24 },
});



// ─── Broadcast Banner Styles ─────────────────────────────────────────────────
const bb_banner = StyleSheet.create({
  container: { 
    backgroundColor: C.orange, 
    marginHorizontal: 12, 
    marginVertical: 10, 
    borderRadius: 12, 
    padding: 14, 
    flexDirection: "row", 
    alignItems: "center", 
    gap: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)"
  },
  content: { flex: 1 },
  title: { 
    color: C.white, 
    fontSize: 14, 
    fontWeight: "800", 
    marginBottom: 3 
  },
  message: { 
    color: "rgba(255,255,255,0.9)", 
    fontSize: 12, 
    lineHeight: 18 
  },
  closeBtn: { 
    width: 32, 
    height: 32, 
    borderRadius: 16, 
    backgroundColor: "rgba(255,255,255,0.2)", 
    alignItems: "center", 
    justifyContent: "center" 
  },
});

// ─── Home Screen Styles ───────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:        { flex: 1, backgroundColor: C.bg },
  header:      { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12, backgroundColor: C.bg },
  brand:       { color: C.white, fontSize: 26, fontWeight: "900", letterSpacing: -0.5 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  chatBtn:     { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.orange, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, position: "relative" },
  chatBtnTxt:  { color: C.white, fontSize: 13, fontWeight: "800" },
  chatBadge:   { position: "absolute", top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderWidth: 1.5, borderColor: C.bg },
  chatBadgeTxt:{ color: C.white, fontSize: 10, fontWeight: "900" },
  hamburgerBtn:{ width: 38, height: 38, borderRadius: 19, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border },
  livePill:    { flexDirection: "row", alignItems: "center", backgroundColor: C.greenDim, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: "rgba(34,197,94,0.25)" },
  liveDot:     { width: 7, height: 7, borderRadius: 3.5, backgroundColor: C.green, marginRight: 5 },
  livePillTxt: { color: C.green, fontSize: 12, fontWeight: "700" },
  postBtn:     { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: C.orange, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  postBtnTxt:  { color: C.white, fontSize: 13, fontWeight: "800" },

  hero: {
    minHeight: SCREEN.height * 0.7,
    backgroundColor: C.bg,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 40,
    justifyContent: "center",
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  heroBadge:    { flexDirection: "row", alignItems: "center", backgroundColor: C.orangeDim, borderWidth: 1, borderColor: "rgba(249,115,22,0.3)", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6, alignSelf: "flex-start", marginBottom: 18 },
  heroBadgeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.orange, marginRight: 7 },
  heroBadgeTxt: { color: C.orange, fontSize: 12, fontWeight: "700" },
  heroTopRow:   { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 24 },
  heroLeft:     { flex: 1 },
  h1:           { fontSize: 44, fontWeight: "900", color: C.white, lineHeight: 40, letterSpacing: -1.5, marginBottom: 10 },
  h1Orange:     { color: C.orange, fontStyle: "italic" },
  heroSub:      { color: C.white, fontSize: 15, lineHeight: 24, fontWeight: "700", marginBottom: 32, marginTop: 8 },

  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 32 },
  statBox:   { flex: 1, minWidth: "45%", backgroundColor: C.surface, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.border },
  statNum:   { fontSize: 26, fontWeight: "900", marginBottom: 4 },
  statLbl:   { color: C.grey2, fontSize: 12 },

  primaryBtn:    { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: C.orange, borderRadius: 16, paddingVertical: 18, marginBottom: 12 },
  primaryBtnTxt: { color: C.white, fontWeight: "900", fontSize: 17 },

  secondaryBtn:    { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: "transparent", borderRadius: 16, paddingVertical: 17, borderWidth: 1.5, borderColor: C.green, marginBottom: 20 },
  secondaryBtnTxt: { color: C.green, fontWeight: "800", fontSize: 16 },

  trustRow: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  trustTxt: { color: C.grey3, fontSize: 12 },

  divider:     { flexDirection: "row", alignItems: "center", marginHorizontal: 20, marginTop: 28, gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: C.border },
  dividerTxt:  { color: C.grey3, fontSize: 12, fontWeight: "700", letterSpacing: 0.5 },

  section:      { paddingHorizontal: 16, paddingTop: 20 },
  sectionRow:   { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  sectionTitle: { color: C.white, fontSize: 19, fontWeight: "900", marginBottom: 14 },
  viewAll:      { color: C.orange, fontSize: 13 },

  // ─── Artisan card ──────────────────────────────────────────────────────────
  artCard:           { backgroundColor: "#141414", borderRadius: 20, marginRight: 14, width: 168, borderWidth: 1, borderColor: "#242424", overflow: "hidden" },
  artImgBox:         { position: "relative" },
  artImg:            { width: "100%", height: 160 },
  artImgFallback:    { backgroundColor: "#181818", alignItems: "center", justifyContent: "center" },
  artImgOverlay:     { position: "absolute", bottom: 0, left: 0, right: 0, height: 56, backgroundColor: "rgba(0,0,0,0.52)" },
  artBadgeRow:       { position: "absolute", top: 8, left: 8, right: 8, flexDirection: "row", gap: 5, flexWrap: "wrap" },
  onlineBadge:       { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.72)", borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3, borderWidth: 1, borderColor: "rgba(34,197,94,0.35)" },
  onlineDot:         { width: 6, height: 6, borderRadius: 3, backgroundColor: "#22c55e", marginRight: 4 },
  onlineTxt:         { color: "#22c55e", fontSize: 10, fontWeight: "700" },
  premiumBadge:      { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(249,115,22,0.9)", borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 },
  premiumBadgeTxt:   { color: "#ffffff", fontSize: 10, fontWeight: "800" },
  artJobsOverlay:    { position: "absolute", bottom: 8, left: 10, flexDirection: "row", alignItems: "center" },
  artJobsOverlayTxt: { color: "#22c55e", fontSize: 10, fontWeight: "700" },
  artInfo:           { padding: 12, paddingBottom: 14 },
  artNameRow:        { flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 3 },
  artName:           { color: "#ffffff", fontWeight: "800", fontSize: 14, flex: 1 },
  artSkillLga:       { color: "#888888", fontSize: 11, marginBottom: 8 },
  artFooter:         { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  artRating:         { color: "#f59e0b", fontSize: 12, fontWeight: "700" },
  viewProfile:       { color: "#f97316", fontSize: 11, fontWeight: "700" },
  premiumAccent:     { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, backgroundColor: "#f97316" },
});

// ─── Right-Side Navigation Drawer ──────────────────────────────────────────
function NavDrawer({ visible, onClose, onOpenMessages }: { visible: boolean; onClose: () => void; onOpenMessages: () => void }) {
  const router = useRouter();
  const slideAnim = useRef(new Animated.Value(SCREEN.width)).current;

  useEffect(() => {
    if (visible) {
      Animated.timing(slideAnim, { toValue: 0, duration: 280, useNativeDriver: true }).start();
    } else {
      Animated.timing(slideAnim, { toValue: SCREEN.width, duration: 220, useNativeDriver: true }).start();
    }
  }, [visible]);

  if (!visible) return null;

  const items: { icon: any; label: string; badge?: string; onPress: () => void }[] = [
    { icon: "people",             label: "Live Artisans",  badge: "340+", onPress: () => { onClose(); } },
    { icon: "add-circle",         label: "Post a Job",     onPress: () => { onClose(); router.push("/post"); } },
    { icon: "briefcase",          label: "My Jobs",        onPress: () => { onClose(); } },
    { icon: "chatbubbles",        label: "Messages (Chat)",onPress: () => { onClose(); onOpenMessages(); } },
    { icon: "notifications",      label: "Notifications",  onPress: () => { onClose(); } },
    { icon: "help-circle",        label: "Help & Support", onPress: () => { onClose(); } },
    { icon: "information-circle", label: "About Zuno",     onPress: () => { onClose(); } },
    { icon: "settings",           label: "Settings",       onPress: () => { onClose(); } },
  ];

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={nd.overlay}>
        <TouchableOpacity style={nd.backdrop} activeOpacity={1} onPress={onClose} />
        <Animated.View style={[nd.drawer, { transform: [{ translateX: slideAnim }] }]}>
          <View style={nd.header}>
            <View style={nd.userRow}>
              <View style={nd.userAvatar}><Ionicons name="person" size={20} color={C.white} /></View>
              <Text style={nd.userName}>Guest User</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={nd.closeBtn}>
              <Ionicons name="close" size={20} color={C.grey2} />
            </TouchableOpacity>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            {items.map((it, i) => (
              <TouchableOpacity key={i} style={nd.item} onPress={it.onPress} activeOpacity={0.75}>
                <Ionicons name={it.icon} size={20} color={C.grey1} />
                <Text style={nd.itemTxt}>{it.label}</Text>
                {it.badge && (
                  <View style={nd.itemBadge}><Text style={nd.itemBadgeTxt}>{it.badge}</Text></View>
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Nav Drawer Styles ────────────────────────────────────────────────────
const nd = StyleSheet.create({
  overlay:      { flex: 1, flexDirection: "row" },
  backdrop:     { flex: 1, backgroundColor: "rgba(0,0,0,0.6)" },
  drawer:       { width: SCREEN.width * 0.8, backgroundColor: "#0f0f0f", borderTopLeftRadius: 20, borderBottomLeftRadius: 20, paddingTop: 60, borderLeftWidth: 1, borderColor: "#242424" },
  header:       { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: "#242424" },
  userRow:      { flexDirection: "row", alignItems: "center", gap: 10 },
  userAvatar:   { width: 40, height: 40, borderRadius: 20, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  userName:     { color: "#ffffff", fontSize: 16, fontWeight: "800" },
  closeBtn:     { width: 32, height: 32, borderRadius: 16, backgroundColor: "#181818", alignItems: "center", justifyContent: "center" },
  item:         { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#161616" },
  itemTxt:      { color: "#cccccc", fontSize: 15, fontWeight: "600", flex: 1 },
  itemBadge:    { backgroundColor: "rgba(34,197,94,0.12)", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  itemBadgeTxt: { color: "#22c55e", fontSize: 12, fontWeight: "800" },
});