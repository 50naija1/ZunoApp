import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  BackHandler,
  Dimensions,
  Image,
  Keyboard,
  Linking,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ScheduledJobDashboardCard, { pickActiveScheduledJob } from "../../components/dashboard/ScheduledJobDashboardCard";
import RatingPopup from "../../components/RatingPopup";
import GuestSettingsScreen from "../../screens/GuestSettingsScreen";
import PromoPopup from "../../screens/PromoPopup";
import { iconEmoji, useZunoCatalog } from "../../screens/useZunoCatalog";
import { setupGuestPushNotifications, setupNotificationListeners } from "../../services/notificationService";
import { norm, smartSearch, type SearchCategory, type SearchHit, type SearchService } from "../../services/smartSearch";
import { setThemeMode } from "../../services/themeStore";
import { useRatingPrompt } from "../../services/useRatingPrompt";
import BrowseScreen from "./browse";
import PostJobScreen from "./post";
const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";
const SESSION_KEY = "zuno_guest_session";
const THEME_KEY = "zuno_dashboard_theme";
const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get("window");
const DRAWER_WIDTH = Math.min(320, SCREEN_WIDTH * 0.84);
// Window height excludes the Android system bars, so slide fully past the screen.
const SEARCH_OFFSCREEN = SCREEN_HEIGHT + 400;

const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `${ORIGIN}${p}`;

const DARK = {
  mode: "dark" as const,
  bg: "#080808",
  surface: "#111111",
  surface2: "#181818",
  border: "#242424",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.13)",
  green: "#22c55e",
  greenDim: "rgba(34,197,94,0.12)",
  amber: "#f59e0b",
  red: "#ef4444",
  blue: "#60a5fa",
  text: "#ffffff",
  grey1: "#cccccc",
  grey2: "#888888",
  grey3: "#555555",
  navBg: "#0e1116",
  navLine: "rgba(255,255,255,0.06)",
  overlay: "rgba(0,0,0,0.6)",
};

const LIGHT = {
  mode: "light" as const,
  bg: "#f4f4f6",
  surface: "#ffffff",
  surface2: "#edeef0",
  border: "#e2e2e7",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.10)",
  green: "#15803d",
  greenDim: "rgba(21,128,61,0.10)",
  amber: "#b45309",
  red: "#dc2626",
  blue: "#2563eb",
  text: "#111111",
  grey1: "#333333",
  grey2: "#6b6b6b",
  grey3: "#9a9a9a",
  navBg: "#ffffff",
  navLine: "#e2e2e7",
  overlay: "rgba(0,0,0,0.45)",
};

type Theme = typeof DARK;
type Tab = "home" | "job" | "history" | "profile";

const statusColor = (C: Theme): Record<string, string> => ({
  pending: C.amber,
  accepted: C.orange,
  in_progress: C.orange,
  completed: C.green,
  cancelled: C.red,
  expired: C.grey2,
  open: C.amber,
  assigned: C.orange,
});

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  accepted: "Accepted",
  in_progress: "In Progress",
  completed: "Completed",
  cancelled: "Cancelled",
  expired: "Expired",
  open: "Open",
  assigned: "Assigned",
};

// ─── History helpers ────────────────────────────────────────────────────
function formatNaira(n: number) {
  return "₦" + Number(n || 0).toLocaleString("en-NG");
}
function makeIdempotencyKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
const MONTH_NAMES = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

// ─────────────────────────────────────────────────────────────────────────────
// ─── Smart Search helpers — everything comes from the REAL Zuno catalog
// (useZunoCatalog), the same data Post Job uses, so every category and service
// is searchable and every tap lands on a name Post Job recognises.
// ─────────────────────────────────────────────────────────────────────────────
type PostTarget = { service?: string; categorySlug?: string };

// Words used to pick "popular" services out of the real catalog.
const POPULAR_HINTS = [
  "ac technician", "cleaner", "driver", "massage", "plumber", "electrician",
  "chair", "refrigerator", "painter", "generator", "barber", "makeup",
];

function pickPopular(services: SearchService[]): SearchService[] {
  const out: SearchService[] = [];
  const seen = new Set<string>();
  for (const hint of POPULAR_HINTS) {
    const m = services.find(sv => !seen.has(sv.name) && norm(sv.name).includes(hint));
    if (m) { seen.add(m.name); out.push(m); }
  }
  for (const sv of services) {
    if (out.length >= 10) break;
    if (!seen.has(sv.name)) { seen.add(sv.name); out.push(sv); }
  }
  return out;
}

function runSearch(query: string, services: SearchService[], categories: SearchCategory[]): SearchHit[] {
  const q = norm(query);
  if (!q) return [];
  // smartSearch needs 2+ characters; a single letter = "starts with" match.
  if (q.length < 2) {
    const catLabel = new Map(categories.map(c => [c.slug, c.label]));
    const hits: SearchHit[] = [];
    for (const c of categories) {
      if (norm(c.label).split(" ").some(w => w.startsWith(q))) {
        hits.push({ kind: "category", name: c.label, categorySlug: c.slug, categoryLabel: c.label, score: 70 });
      }
    }
    for (const sv of services) {
      if (norm(sv.name).split(" ").some(w => w.startsWith(q))) {
        hits.push({ kind: "service", name: sv.name, categorySlug: sv.categorySlug, categoryLabel: catLabel.get(sv.categorySlug) || "", emoji: sv.emoji, score: 80 });
      }
    }
    return hits.sort((x, y) => y.score - x.score || x.name.localeCompare(y.name)).slice(0, 40);
  }
  return smartSearch(query, services, categories, 40);
}

// ─── Area-level reverse geocoding (OpenStreetMap Nominatim) ─────────────────
// The phone's built-in geocoder usually returns only the LGA ("Eti-Osa") or
// just "Lagos". Nominatim returns the actual suburb/neighbourhood
// (e.g. "Lekki Phase 1", "Ikate", "Chevron") which is what we want to show.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>(r => setTimeout(() => r(null), ms))]);
}

async function nominatimArea(lat: number, lng: number): Promise<{ area: string | null; state: string | null } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=16&accept-language=en&lat=${lat}&lon=${lng}`,
      { headers: { "User-Agent": "ZunoApp/1.0 (https://zuno.ng)" }, signal: ctrl.signal }
    );
    const j = await res.json();
    const a = j?.address || {};
    const state: string | null = a.state ? String(a.state).replace(/\s*State$/i, "") : null;
    const cityOk = a.city && (!state || String(a.city).toLowerCase() !== state.toLowerCase()) ? a.city : null;
    const area =
      a.suburb || a.neighbourhood || a.quarter || a.city_district ||
      a.village || a.hamlet || a.town || cityOk || null;
    return { area: area ? String(area) : null, state };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export default function DashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();

  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string>("there");
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [tab, setTab] = useState<Tab>("home");

  const [isDark, setIsDark] = useState(true);
  const C = useMemo(() => (isDark ? DARK : LIGHT), [isDark]);
  const styles = useMemo(() => buildStyles(C), [C]);

  // Real catalog (same source as Post Job) → search + popular chips.
  const { categories: zunoCategories, flatServices } = useZunoCatalog();
  const searchServicesList = useMemo<SearchService[]>(() => (flatServices || []) as any, [flatServices]);
  const searchCategoriesList = useMemo<SearchCategory[]>(() => (zunoCategories || []) as any, [zunoCategories]);
  const popularServices = useMemo(() => pickPopular(searchServicesList), [searchServicesList]);

  // ─── Go home helper (replaces all onClose() calls) ────────────────────────
  const goHome = useCallback(() => {
    router.replace("/");
  }, [router]);

  // ─── Ask Zuno passes back ?tab=job via router.replace after posting a job.
  // Consume it once so the dashboard lands on the right tab.
  useEffect(() => {
    if (params.tab === "job" || params.tab === "home" || params.tab === "history" || params.tab === "profile") {
      setTab(params.tab as Tab);
    }
  }, [params.tab]);

  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(THEME_KEY);
        if (stored === "light") setIsDark(false);
        if (stored === "dark") setIsDark(true);
      } catch {}
    })();
  }, []);

  // Tells the Status pages which theme is active
  useEffect(() => {
    setThemeMode(isDark ? "dark" : "light");
  }, [isDark]);

  const toggleTheme = useCallback(async () => {
    setIsDark(prev => {
      const next = !prev;
      AsyncStorage.setItem(THEME_KEY, next ? "dark" : "light").catch(() => {});
      return next;
    });
  }, []);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;

  useEffect(() => {
    Animated.timing(drawerAnim, {
      toValue: drawerOpen ? 0 : -DRAWER_WIDTH,
      duration: 260,
      useNativeDriver: true,
    }).start();
  }, [drawerOpen]);

  const openDrawer = () => setDrawerOpen(true);
  const closeDrawer = () => setDrawerOpen(false);

  const comingSoon = (label: string) => {
    closeDrawer();
    Alert.alert(label, "This is coming soon.");
  };

  const [showSettings, setShowSettings] = useState(false);
  const [showPostJob, setShowPostJob] = useState(false);
  const [hasOpenedPostJob, setHasOpenedPostJob] = useState(false);
  const [navHeight, setNavHeight] = useState(80);
  const postJobSlide = useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  useEffect(() => {
    Animated.timing(postJobSlide, {
      toValue: showPostJob ? 0 : SCREEN_HEIGHT,
      duration: 280,
      useNativeDriver: true,
    }).start();
  }, [showPostJob]);

  const closePostJob = () => setShowPostJob(false);

  // ─── Scheduled Jobs — real route ("/scheduled"). ─────────────────────────
  const openScheduled = useCallback(() => {
    closeDrawer();
    router.push("/scheduled");
  }, [router]);

  const goTab = (t: Tab) => {
    closeDrawer();
    setShowPostJob(false);
    setShowBrowse(false);
    setShowSearch(false);
    setTab(t);
  };

  // ─── Chat — real Stack push. Explicit role=guest so app/chat.tsx never
  // falls back to a possibly-stale artisanToken. ────────────────────────────
  const openChat = () => {
    closeDrawer();
    setShowPostJob(false);
    setShowBrowse(false);
    setShowSearch(false);
    router.push("/chat?role=guest");
  };

  // ─── Post Job — optional `category` pre-selects the category inside the
  // existing PostJobScreen (via initialCategory). The key bump remounts the
  // screen so the new category is applied even though it was already mounted.
  const [postJobTarget, setPostJobTarget] = useState<PostTarget | null>(null);
  const [postJobKey, setPostJobKey] = useState(0);
  const openPostJob = useCallback((target?: PostTarget) => {
    closeDrawer();
    setShowBrowse(false);
    setShowSearch(false);
    setPostJobTarget(target ?? null);
    if (target) setPostJobKey(k => k + 1);
    setHasOpenedPostJob(true);
    setShowPostJob(true);
  }, []);

  // ─── Ask Zuno — real full-screen route ────────────────────────────────────
  const openZunoAI = useCallback(() => {
    closeDrawer();
    router.push("/ask-zuno");
  }, [router]);

  const [showBrowse, setShowBrowse] = useState(false);
  const [hasOpenedBrowse, setHasOpenedBrowse] = useState(false);
  const browseSlide = useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  useEffect(() => {
    Animated.timing(browseSlide, {
      toValue: showBrowse ? 0 : SCREEN_HEIGHT,
      duration: 280,
      useNativeDriver: true,
    }).start();
  }, [showBrowse]);

  const openBrowse = useCallback(() => {
    closeDrawer();
    setShowPostJob(false);
    setShowSearch(false);
    setHasOpenedBrowse(true);
    setShowBrowse(true);
  }, []);
  const closeBrowse = () => setShowBrowse(false);
  const toggleBrowse = () => (showBrowse ? closeBrowse() : openBrowse());

  // ─── Smart Search overlay (category search → Post Job) ───────────────────
  const [showSearch, setShowSearch] = useState(false);
  const searchSlide = useRef(new Animated.Value(SEARCH_OFFSCREEN)).current;

  useEffect(() => {
    Animated.timing(searchSlide, {
      toValue: showSearch ? 0 : SEARCH_OFFSCREEN,
      duration: 240,
      useNativeDriver: true,
    }).start();
  }, [showSearch]);

  const openSearch = useCallback(() => {
    closeDrawer();
    setShowSearch(true);
  }, []);
  const closeSearch = useCallback(() => setShowSearch(false), []);

  // ─── Quick Access "See all" sheet ─────────────────────────────────────────
  const [showQuickSheet, setShowQuickSheet] = useState(false);
  const quickSheetSlide = useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  useEffect(() => {
    Animated.timing(quickSheetSlide, {
      toValue: showQuickSheet ? 0 : SCREEN_HEIGHT,
      duration: 280,
      useNativeDriver: true,
    }).start();
  }, [showQuickSheet]);

  const openQuickSheet = useCallback(() => setShowQuickSheet(true), []);
  const closeQuickSheet = useCallback(() => setShowQuickSheet(false), []);

  const [jobs, setJobs] = useState<any[]>([]);
  const [savedArtisans, setSavedArtisans] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationCount, setNotificationCount] = useState(0);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [onlineArtisans, setOnlineArtisans] = useState<any[]>([]);
  const [scheduledJobs, setScheduledJobs] = useState<any[]>([]);
const [scheduledLoading, setScheduledLoading] = useState(true);

  // ─── Ratings: the customer's own reputation + pending "rate your artisan" popup ───
  const [ratingSummary, setRatingSummary] = useState<{ rating: number | null; review_count: number; jobs_requested: number } | null>(null);

  const fetchRatingSummary = useCallback(async (token: string) => {
    try {
      const res = await fetch(`${API}/ratings/guest/summary`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data?.success) {
        setRatingSummary({
          rating: data.rating,
          review_count: data.review_count,
          jobs_requested: data.jobs_requested,
        });
      }
    } catch {}
  }, []);

  const rating = useRatingPrompt("guest", sessionToken);

  useEffect(() => {
    if (!sessionToken) return;
    fetchRatingSummary(sessionToken);
    const iv = setInterval(() => fetchRatingSummary(sessionToken), 60000);
    return () => clearInterval(iv);
  }, [sessionToken, fetchRatingSummary]);

  // ─── Active artisan (shown only while a job is accepted and active) ───────
  const [activeArtisan, setActiveArtisan] = useState<any | null>(null);

  const fetchActiveArtisan = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const res = await fetch(`${API}/guest/active-artisan`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = await res.json();
      setActiveArtisan(data.success ? data.active || null : null);
    } catch {}
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) return;
    fetchActiveArtisan();
    const iv = setInterval(fetchActiveArtisan, 20000);
    return () => clearInterval(iv);
  }, [sessionToken, fetchActiveArtisan]);

  const fetchOnlineArtisans = useCallback(async () => {
    try {
      const res = await fetch(`${API}/artisan/list?limit=50`);
      const data = await res.json();
      const all = Array.isArray(data.artisans) ? data.artisans : [];
      setOnlineArtisans(all.filter((a: any) => a.is_available === 1));
    } catch {}
  }, []);

  useEffect(() => {
    fetchOnlineArtisans();
    const iv = setInterval(fetchOnlineArtisans, 45000);
    return () => clearInterval(iv);
  }, [fetchOnlineArtisans]);

  // ─── Automatic location detection ─────────────────────────────────────────
  // One-shot (no background tracking / no polling): runs when the dashboard
  // gains focus, at most once every 2 minutes, and again on pull-to-refresh
  // or when the user taps the location row.
  const [locationLabel, setLocationLabel] = useState("Detecting location...");
  const [locationState, setLocationState] = useState<"detecting" | "ready" | "unset">("detecting");
  const locBusyRef = useRef(false);
  const locAskedRef = useRef(false);
  const locLastRef = useRef<{ t: number; lat: number; lng: number } | null>(null);

  const detectLocation = useCallback(async (opts?: { force?: boolean; ask?: boolean }) => {
    if (locBusyRef.current) return;
    const now = Date.now();
    if (!opts?.force && locLastRef.current && now - locLastRef.current.t < 120000) return;
    locBusyRef.current = true;
    if (!locLastRef.current || opts?.ask) setLocationState("detecting");
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted && perm.canAskAgain && (opts?.ask || !locAskedRef.current)) {
        locAskedRef.current = true;
        perm = await Location.requestForegroundPermissionsAsync();
      }
      if (!perm.granted) {
        setLocationLabel("Set your location");
        setLocationState("unset");
        return;
      }

      // Real device reading only. Order: very recent precise fix → fresh
      // high-accuracy GPS (12s) → fresh balanced fix (8s) → a fix no older
      // than 10 minutes. Anything older is rejected rather than shown.
      let pos: Location.LocationObject | null = null;
      if (!opts?.force) {
        pos = await Location.getLastKnownPositionAsync({ maxAge: 60000, requiredAccuracy: 300 });
      }
      if (!pos) pos = await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), 12000);
      if (!pos) pos = await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 8000);
      if (!pos) pos = await Location.getLastKnownPositionAsync({ maxAge: 600000 });
      if (!pos) throw new Error("no position");
      const { latitude, longitude } = pos.coords;

      // Skip re-geocoding if the user hasn't moved meaningfully (~300 m).
      const prev = locLastRef.current;
      if (prev && !opts?.force) {
        if (Math.abs(prev.lat - latitude) < 0.003 && Math.abs(prev.lng - longitude) < 0.003) {
          locLastRef.current = { t: now, lat: prev.lat, lng: prev.lng };
          return;
        }
      }

      let p: any = null;
      try {
        const results = await Location.reverseGeocodeAsync({ latitude, longitude });
        p = results?.[0] ?? null;
      } catch {}

      let region: string | null = p?.region ? String(p.region).replace(/\s*State$/i, "") : null;
      let area: string | null = p?.district || null;

      // Device geocoder gave no neighbourhood → ask OpenStreetMap for it.
      if (!area) {
        const osm = await nominatimArea(latitude, longitude);
        if (osm?.area) area = osm.area;
        if (osm?.state) region = osm.state;
      }
      // Last resort: city / LGA from the device geocoder.
      if (!area) {
        const cityIsRegion = p?.city && region && String(p.city).toLowerCase() === region.toLowerCase();
        area = (p?.city && !cityIsRegion ? p.city : null) || p?.subregion || null;
      }

      locLastRef.current = { t: now, lat: latitude, lng: longitude };
      if (area) {
        const sameAsRegion = region && area.toLowerCase() === region.toLowerCase();
        setLocationLabel(region && !sameAsRegion ? `${area}, ${region}` : area);
        setLocationState("ready");
      } else if (region) {
        setLocationLabel(region);
        setLocationState("ready");
      } else {
        setLocationLabel("Set your location");
        setLocationState("unset");
      }
    } catch {
      if (!locLastRef.current) {
        setLocationLabel("Set your location");
        setLocationState("unset");
      }
    } finally {
      locBusyRef.current = false;
    }
  }, []);

  const onLocationPress = useCallback(async () => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted && !perm.canAskAgain) {
        Alert.alert(
          "Location is off",
          "Turn on location permission for Zuno in your phone settings to see artisans near you.",
          [
            { text: "Not now", style: "cancel" },
            { text: "Open settings", onPress: () => Linking.openSettings().catch(() => {}) },
          ]
        );
        return;
      }
    } catch {}
    detectLocation({ force: true, ask: true });
  }, [detectLocation]);

  // ─── Session check — redirect to home if invalid ──────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(SESSION_KEY);
        if (!stored) {
          setCheckingSession(false);
          router.replace("/");
          return;
        }
        const parsed = JSON.parse(stored);
        const token = parsed.token;
        setSessionToken(token);
        if (parsed.display_name) setDisplayName(parsed.display_name);
        if (parsed.profile_photo) setProfilePhoto(parsed.profile_photo);
        setCheckingSession(false);
        try {
          const res = await fetch(`${API}/guest/session`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = await res.json();
          if (data && data.authenticated === false) {
            await AsyncStorage.removeItem(SESSION_KEY);
            router.replace("/");
            return;
          }
          if (data && data.display_name) setDisplayName(data.display_name);
          if (data && data.profile_photo) setProfilePhoto(data.profile_photo);
        } catch {}
      } catch {
        setCheckingSession(false);
        router.replace("/");
      }
    })();
  }, []);

  // ─── Push notifications — register token + listen once session is ready ──
  useEffect(() => {
    if (!sessionToken) return;
    setupGuestPushNotifications(sessionToken).catch(() => {});
    const removeListeners = setupNotificationListeners(
      (_jobId: string) => { setTab("job"); fetchJobs(sessionToken); },
      (_conversationPublicId: string) => { router.push("/chat?role=guest"); },
      (_scheduleId: string) => { openScheduled(); }
    );
    return removeListeners;
  }, [sessionToken]);

  const fetchJobs = useCallback(async (token: string) => {
    setLoadingJobs(true);
    try {
      const res = await fetch(`${API}/guest/jobs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setJobs(data.jobs || []);
    } catch {}
    setLoadingJobs(false);
  }, []);

  const fetchSavedArtisans = useCallback(async (token: string) => {
    setLoadingSaved(true);
    try {
      const res = await fetch(`${API}/guest/saved-artisans`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setSavedArtisans(data.saved_artisans || []);
    } catch {}
    setLoadingSaved(false);
  }, []);

  const fetchUnreadCount = useCallback(async (token: string) => {
    try {
      const res = await fetch(`${API}/guest/unread-count`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) setUnreadCount(data.unread_count || 0);
    } catch {}
  }, []);

    const [supportUnread, setSupportUnread] = useState(0);
  const fetchSupportUnread = useCallback(async (token: string) => {
    try {
      const res = await fetch(`${API}/guest/support-unread`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data?.success) setSupportUnread(Math.max(0, Number(data.unread) || 0));
    } catch {}
  }, []);

  useEffect(() => {
    if (!sessionToken) return;
    fetchSupportUnread(sessionToken);
    const iv = setInterval(() => fetchSupportUnread(sessionToken), 15000);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") fetchSupportUnread(sessionToken); });
    return () => { clearInterval(iv); sub.remove(); };
  }, [sessionToken, fetchSupportUnread]);

  useFocusEffect(useCallback(() => { if (sessionToken) fetchSupportUnread(sessionToken); }, [sessionToken, fetchSupportUnread]));

    const fetchScheduledJobs = useCallback(async (token: string) => {
    try {
      const res = await fetch(`${API}/guest/scheduled-jobs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setScheduledJobs(data.success ? data.scheduled_jobs || [] : []);
    } catch (e) {
      // A failure here must never break the dashboard: just show no card.
      console.warn("[dashboard] scheduled jobs failed to load", e);
      setScheduledJobs([]);
    }
    setScheduledLoading(false);
  }, []);

   useEffect(() => {
    if (!sessionToken) return;
    fetchJobs(sessionToken);
    fetchSavedArtisans(sessionToken);
    fetchUnreadCount(sessionToken);
    fetchScheduledJobs(sessionToken);
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) return;
    const iv = setInterval(() => fetchUnreadCount(sessionToken), 15000);
    return () => clearInterval(iv);
  }, [sessionToken]);

  // ─── Refetch + re-detect location when this tab regains focus. ───────────
    useFocusEffect(
    useCallback(() => {
      detectLocation();
      if (!sessionToken) return;
      fetchJobs(sessionToken);
      fetchUnreadCount(sessionToken);
      fetchScheduledJobs(sessionToken);
    }, [sessionToken, detectLocation])
  );
 useFocusEffect(
    useCallback(() => {
      const onBack = () => {
        if (showSettings) { setShowSettings(false); return true; }
        if (drawerOpen) { setDrawerOpen(false); return true; }
        if (showSearch) { setShowSearch(false); return true; }
        if (showQuickSheet) { setShowQuickSheet(false); return true; }
        if (showPostJob) { setShowPostJob(false); return true; }
        if (showBrowse) { setShowBrowse(false); return true; }
        if (tab !== "home") { setTab("home"); return true; }
        BackHandler.exitApp();
        return true;
      };
      const sub = BackHandler.addEventListener("hardwareBackPress", onBack);
      return () => sub.remove();
    }, [showSettings, drawerOpen, showSearch, showQuickSheet, showPostJob, showBrowse, tab])
  );

  const unsaveArtisan = async (artisanId: number) => {
    if (!sessionToken) return;
    setSavedArtisans(prev => prev.filter(a => a.artisan_id !== artisanId));
    try {
      await fetch(`${API}/guest/saved-artisans/${artisanId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
    } catch {}
  };


      const deleteJob = (job: any) => {
    if (!sessionToken) return;
    if (!["completed", "cancelled", "expired"].includes(job.status)) {
      Alert.alert("Can't delete yet", "Only completed, cancelled or expired jobs can be deleted.");
      return;
    }
    Alert.alert("Delete this job?", "It will be removed from your list.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: async () => {
          setJobs(prev => prev.filter(j => j.id !== job.id));
          try {
            const res = await fetch(`${API}/guest/jobs/${job.id}`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${sessionToken}` },
            });
            if (!res.ok) throw new Error("fail");
          } catch {
            Alert.alert("Could not delete", "Check your connection and try again.");
            fetchJobs(sessionToken);
          }
        },
      },
    ]);
  };

  const updateCachedSession = async (patch: Record<string, any>) => {try {
      const stored = await AsyncStorage.getItem(SESSION_KEY);
      const parsed = stored ? JSON.parse(stored) : {};
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ ...parsed, ...patch }));
    } catch {}
  };

  const pickProfilePhoto = async () => {
    if (!sessionToken) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", "Please allow photo access to update your profile picture.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    const ext = asset.uri.split(".").pop()?.toLowerCase() ?? "jpg";
    const mimeType = ext === "png" ? "image/png" : "image/jpeg";

    setUploadingPhoto(true);
    try {
      const uploadRes = await FileSystem.uploadAsync(
        `${API}/guest/profile-photo`,
        asset.uri,
        {
          httpMethod: "POST",
          uploadType: 1,
          fieldName: "photo",
          mimeType,
          headers: { Authorization: `Bearer ${sessionToken}` },
        }
      );
      let data: any = {};
      try {
        data = JSON.parse(uploadRes.body);
      } catch {
        console.error(
          "[pickProfilePhoto] non-JSON response",
          "status:", uploadRes.status,
          "url:", `${API}/guest/profile-photo`,
          "body:", uploadRes.body?.slice(0, 500)
        );
        Alert.alert(
          "Upload failed",
          uploadRes.status === 404
            ? "This feature isn't available on the server right now (404). Please try again later."
            : `Server error (${uploadRes.status}). Try a smaller image.`
        );
        setUploadingPhoto(false);
        return;
      }

      if (data.success && data.photo_url) {
        setProfilePhoto(data.photo_url);
        await updateCachedSession({ profile_photo: data.photo_url });
      } else {
        Alert.alert("Upload failed", data.message || "Could not upload photo. Please try again.");
      }
    } catch {
      Alert.alert("Upload failed", "Check your connection and try again.");
    }
    setUploadingPhoto(false);
  };

  const inviteFriends = async () => {
    try {
      await Share.share({
        message:
          "Need a plumber, electrician, or AC technician fast? I use Zuno to find verified artisans near me in Lagos. Get the app: https://zuno.ng/download",
      });
    } catch {}
  };

  const logout = async () => {
    closeDrawer();
    await AsyncStorage.removeItem(SESSION_KEY);
    await new Promise(r => setTimeout(r, 150));
    router.replace("/");
  };

  // Where popup-ad taps of type "app screen" go. Type these names in the admin panel.
  const handlePromoNavigate = (screen: string) => {
    switch (screen) {
      case "ask-zuno":  openZunoAI(); break;
      case "post-job":  openPostJob(); break;
      case "browse":    openBrowse(); break;
      case "scheduled": openScheduled(); break;
      case "invite":    inviteFriends(); break;
      case "jobs":      goTab("job"); break;
      case "history":   goTab("history"); break;
      case "profile":   goTab("profile"); break;
      case "chat":      openChat(); break;
      case "support":   router.push("/support-chat"); break;
      case "status":    router.push("/status"); break;
      default: break;
    }
  };

  const firstName = displayName.split(" ")[0];

  // Stable callbacks so the memoised HomeTab doesn't re-render while scrolling.
  const pickService = useCallback((target: PostTarget) => openPostJob(target), [openPostJob]);
const openPostJobPlain = useCallback(() => openPostJob(), [openPostJob]);

  const activeScheduledJob = useMemo(
    () => (scheduledLoading ? null : pickActiveScheduledJob(scheduledJobs)),
    [scheduledJobs, scheduledLoading]
  );

  // ─── Quick Access — data-driven. One array feeds both the Home grid
  // (core=true items) and the full "See all" sheet (every item). ───────────
  const allQuickItems = useMemo(() => ([
      { key: "askzuno",   icon: "sparkles",            label: "Ask Zuno",        sub: "Get instant help and guidance",   color: "#8b5cf6", badge: 0,                     onPress: openZunoAI,                      core: true },
    { key: "jobs",      icon: "briefcase",           label: "My Jobs",         sub: "Track your jobs",                 color: "#f04438", badge: 0,                     onPress: () => goTab("job"),              core: true },
    { key: "scheduled", icon: "calendar",            label: "Scheduled Jobs",  sub: "Manage recurring services",       color: "#8b5cf6", badge: 0,                     onPress: openScheduled,                   core: true },
    { key: "invite",    icon: "people",              label: "Invite Friends",  sub: "Bring friends to Zuno",           color: "#3b82f6", badge: 0,                     onPress: inviteFriends,                   core: true },
    { key: "notifs",    icon: "notifications",       label: "Notifications",   sub: "Job & booking alerts",            color: "#ef4444", badge: notificationCount,    onPress: () => comingSoon("Notifications"), core: true },
    { key: "saved",     icon: "star",                label: "Saved Artisans",  sub: "Your favorite pros",              color: "#f59e0b", badge: 0,                     onPress: () => goTab("profile"),          core: true },
    { key: "support",   icon: "headset",             label: "Support",         sub: "We're here to help",              color: "#22c55e", badge: 0,                     onPress: () => { closeDrawer(); router.push("/support-chat"); }, core: true },
    { key: "browse",    icon: "compass",             label: "Browse artisans", sub: "See all artisans near you",       color: "#06b6d4", badge: 0,                     onPress: openBrowse,                      core: true },
    { key: "payments",  icon: "card",                label: "Payments",        sub: "Manage payment methods",          color: "#a78bfa", badge: 0,                     onPress: () => comingSoon("Payments"),    core: false },
  ]), [unreadCount, notificationCount, savedArtisans.length]);

  // ─── Loading state — no Modal, just full-screen view ─────────────────────
  if (checkingSession) {
    return (
      <View style={{ flex: 1, backgroundColor: DARK.bg, alignItems: "center", justifyContent: "center" }}>
        <StatusBar barStyle="light-content" backgroundColor={DARK.bg} />
        <Text style={{ color: DARK.orange, fontSize: 32, fontWeight: "900", marginBottom: 20 }}>Zuno</Text>
        <ActivityIndicator color={DARK.orange} size="large" />
      </View>
    );
  }

  // ─── Main screen — no <Modal> wrapper ────────────────────────────────────
  return (
    <View style={styles.s.root}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={C.bg} />

      {/* ─── Top header: ☰ Zuno ............ 🔔 👤 ─────────────────────── */}
      <View style={[styles.s.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.s.headerTopRow}>
          <TouchableOpacity
            style={styles.s.hamburgerBtn}
            onPress={openDrawer}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="menu" size={24} color={C.text} />
          </TouchableOpacity>
          <View>
            <Text style={styles.s.logo}>Zuno</Text>
          </View>
           <View style={{ flex: 1 }} />
          <Switch
            value={isDark}
            onValueChange={toggleTheme}
            trackColor={{ false: C.border, true: C.orange }}
            thumbColor="#ffffff"
            style={{ marginRight: 4, transform: [{ scale: 0.85 }] }}
          />
          <TouchableOpacity
            style={styles.s.bellBtn}
            onPress={() => comingSoon("Notifications")}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="notifications-outline" size={24} color={C.text} />
            {notificationCount > 0 && (
              <View style={styles.s.bellBadge}>
                <Text style={styles.s.bellBadgeTxt}>
                  {notificationCount > 9 ? "9+" : notificationCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => goTab("profile")} style={styles.s.headerAvatarRow}>
            <View style={styles.s.headerAvatar}>
              {profilePhoto ? (
                <Image source={{ uri: photoUrl(profilePhoto) ?? undefined }} style={styles.s.headerAvatarImg} />
              ) : (
                <Ionicons name="person" size={18} color={C.text} />
              )}
            </View>
            <Ionicons name="chevron-forward" size={14} color={C.grey3} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: navHeight + 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        {tab === "home" && (
          <HomeTab
            C={C}
            styles={styles}
            firstName={firstName}
            locationLabel={locationLabel}
            locationState={locationState}
            onLocationPress={onLocationPress}
            quickItems={allQuickItems}
            onOpenSearch={openSearch}
            onlineArtisans={onlineArtisans}
            popularServices={popularServices}
            onOpenBrowse={openBrowse}
            onPickService={pickService}
            onOpenPostJob={openPostJobPlain}
            onOpenScheduled={openScheduled}
          onSeeAllQuick={openQuickSheet}
      scheduledJob={activeScheduledJob}
            ratingSummary={ratingSummary}
            profilePhoto={profilePhoto}
            pendingRating={rating.current ? null : (rating.pendingItems[0] || null)}
            onOpenRating={rating.openItem}
             onOpenRatingSummary={() => goTab("profile")}
             onOpenSupport={() => router.push("/support-chat")}
            supportUnread={supportUnread}    onOpenSupport={() => router.push("/support-chat")}
            activeArtisan={activeArtisan}
            onTrack={() => router.push({ pathname: "/track", params: { job_id: String(activeArtisan?.job_id) } } as any)}
          />
        )}
         {tab === "job" && <JobTab C={C} styles={styles} jobs={jobs} loading={loadingJobs} onDelete={deleteJob} />}
        {tab === "history" && (
          <HistoryTab C={C} styles={styles} sessionToken={sessionToken} />
        )}
        {tab === "profile" && (
          <ProfileTab
            C={C}
            styles={styles}
            displayName={displayName}
            profilePhoto={profilePhoto}
            uploadingPhoto={uploadingPhoto}
            onPickPhoto={pickProfilePhoto}
            savedArtisans={savedArtisans}
            loadingSaved={loadingSaved}
            onUnsave={unsaveArtisan}
            onLogout={logout}
            onInvite={inviteFriends}
            onMenuItem={comingSoon}
            onSettings={() => setShowSettings(true)}
          />
        )}
      </ScrollView>

            <RatingPopup
        visible={!!rating.current}
        item={rating.current}
        raterRole="customer"
        submitting={rating.submitting}
        success={rating.success}
        error={rating.error}
        onClose={rating.dismiss}
        onSubmit={rating.submit}
      />

       <PromoPopup
        audience="customer"
        enabled={
          !checkingSession && !!sessionToken && tab === "home" &&
          !showPostJob && !showBrowse && !showSearch && !showQuickSheet &&
          !drawerOpen && !showSettings && !rating.current
        }
        onNavigate={handlePromoNavigate}
      />

      <GuestSettingsScreen
        visible={showSettings}
        onClose={() => setShowSettings(false)}
        sessionToken={sessionToken}
        displayName={displayName}
        onUpdated={(patch) => { if (patch.display_name) setDisplayName(patch.display_name); }}
        onLogout={() => { setShowSettings(false); logout(); }}
      />

      {/* ─── Post Job overlay ──────────────────────────────────────────────── */}
      <Animated.View
        pointerEvents={showPostJob ? "auto" : "none"}
        style={[styles.ov.overlay, { bottom: navHeight, transform: [{ translateY: postJobSlide }] }]}
      >
        {hasOpenedPostJob && (
          <PostJobScreen
            key={postJobKey}
            onClose={closePostJob}
            initialCategory={postJobTarget?.service}
            initialCategorySlug={postJobTarget?.categorySlug}
          />
        )}
      </Animated.View>

      {/* ─── Browse overlay ────────────────────────────────────────────────── */}
      <Animated.View
        pointerEvents={showBrowse ? "auto" : "none"}
        style={[styles.ov.overlay, { bottom: navHeight, transform: [{ translateY: browseSlide }] }]}
      >
        <TouchableOpacity
          style={[styles.s.browseCloseBtn, { top: insets.top + 10 }]}
          onPress={closeBrowse}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close" size={20} color="#ffffff" />
        </TouchableOpacity>
        {hasOpenedBrowse && <BrowseScreen />}
      </Animated.View>

      {/* ─── Quick Access "See all" sheet ──────────────────────────────────── */}
      <Animated.View
        pointerEvents={showQuickSheet ? "auto" : "none"}
        style={[styles.ov.overlay, { bottom: navHeight, transform: [{ translateY: quickSheetSlide }] }]}
      >
        <View style={[styles.qs.header, { paddingTop: insets.top + 14 }]}>
          <Text style={styles.qs.title}>Quick Access</Text>
          <TouchableOpacity
            onPress={closeQuickSheet}
            style={styles.qs.closeBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close" size={20} color={C.text} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View style={styles.home.quickGridWide}>
            {allQuickItems.map(item => (
              <QuickCard
                key={item.key}
                C={C}
                styles={styles}
                icon={item.icon}
                label={item.label}
                sub={item.sub}
                color={item.color}
                badge={item.badge}
                onPress={() => { closeQuickSheet(); item.onPress(); }}
                wide
              />
            ))}
          </View>
        </ScrollView>
      </Animated.View>

      {/* ─── Smart Search overlay — category suggestions → Post Job ───────── */}
      <Animated.View
        pointerEvents={showSearch ? "auto" : "none"}
        style={[
          styles.ov.searchOverlay,
          {
            opacity: searchSlide.interpolate({ inputRange: [0, 120], outputRange: [1, 0], extrapolate: "clamp" }),
            transform: [{ translateY: searchSlide }],
          },
        ]}
      >
        <SearchOverlay
          C={C}
          styles={styles}
          visible={showSearch}
          topInset={insets.top}
          bottomInset={insets.bottom}
          onClose={closeSearch}
          services={searchServicesList}
          categories={searchCategoriesList}
          popular={popularServices}
          onSelect={(target: PostTarget) => openPostJob(target)}
          onBrowseAll={() => openPostJob()}
        />
      </Animated.View>
      {/* ─── Custom bottom nav ─────────────────────────────────────────────── */}
      <View
        style={[styles.nav.wrap, { paddingBottom: Math.max(insets.bottom, 14) }]}
        onLayout={e => setNavHeight(e.nativeEvent.layout.height)}
      >
        <NavItem
          C={C} styles={styles} icon="home" label="Home"
          active={tab === "home" && !showPostJob && !showBrowse}
          onPress={() => goTab("home")}
        />
        <NavItem
          C={C} styles={styles} icon="images" label="Status" highlight
          onPress={() => router.push("/status")}
        />
        <NavItem
          C={C} styles={styles} icon="chatbubble-ellipses" label="Chat" filled
          badge={unreadCount}
          onPress={openChat}
        />
        <NavItem
          C={C} styles={styles} icon="time" label="History"
          active={tab === "history" && !showPostJob && !showBrowse}
          onPress={() => goTab("history")}
        />
        <NavItem
          C={C} styles={styles} icon="person" label="Profile"
          active={tab === "profile" && !showPostJob && !showBrowse}
          onPress={() => goTab("profile")}
        />
      </View>

      {/* ─── Drawer backdrop ───────────────────────────────────────────────── */}
      {drawerOpen && (
        <TouchableOpacity
          style={[styles.drawer.backdrop, { backgroundColor: C.overlay }]}
          activeOpacity={1}
          onPress={closeDrawer}
        />
      )}

      {/* ─── Side drawer ───────────────────────────────────────────────────── */}
      <Animated.View
        pointerEvents={drawerOpen ? "auto" : "none"}
        style={[
          styles.drawer.panel,
          { paddingTop: insets.top + 20, transform: [{ translateX: drawerAnim }] },
        ]}
      >
        <SideDrawer
          C={C}
          styles={styles}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          activeTab={tab}
          showPostJob={showPostJob}
          unreadCount={unreadCount}
          notificationCount={notificationCount}
          displayName={displayName}
          profilePhoto={profilePhoto}
          onClose={closeDrawer}
          onHome={() => goTab("home")}
          onChats={openChat}
          onPostJob={() => openPostJob()}
          onMyJobs={() => goTab("job")}
          onScheduled={openScheduled}
          onSavedArtisans={() => goTab("profile")}
          onProfile={() => goTab("profile")}
          onInvite={inviteFriends}
          onComingSoon={comingSoon}
          onSettings={() => { closeDrawer(); setShowSettings(true); }}
          onSupport={() => { closeDrawer(); router.push("/support-chat"); }}
        />
      </Animated.View>
    </View>
  );
}
// ─────────────────────────────────────────────────────────────────────────────
// ─── Helpers ──────────────────────────────────────────────────────────────────

// UnreadBadge: big, bold, pulsing red count badge. Shows 1, 2, 3 ... 99+.
function UnreadBadge({ count, ring, style, size = 26 }: { count: number; ring: string; style?: any; size?: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const on = count > 0;
  useEffect(() => {
    if (!on) { pulse.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [on]);
  if (!on) return null;
  const label = count > 99 ? "99+" : String(count);
  return (
    <View pointerEvents="none" style={[{ position: "absolute", alignItems: "center", justifyContent: "center", zIndex: 10 }, style]}>
      <Animated.View
        style={{
          position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: "#EF4444",
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }],
        }}
      />
      <View
        style={{
          minWidth: size, height: size, borderRadius: size / 2, paddingHorizontal: label.length > 1 ? 7 : 0,
          backgroundColor: "#EF4444", alignItems: "center", justifyContent: "center", borderWidth: 2.5, borderColor: ring,
        }}>
        <Text style={{ color: "#fff", fontSize: size * 0.58, fontWeight: "900", includeFontPadding: false }}>{label}</Text>
      </View>
    </View>
  );
}

function timeOfDay() {
  const h = new Date().getHours();
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

// ─────────────────────────────────────────────────────────────────────────────
// ─── Sub-components ───────────────────────────────────────────────────────────

// ─── Smart Search overlay — filters the local catalog as the user types and
// hands the chosen category straight to Post Job. NOT Ask Zuno. ─────────────
function SearchOverlay({
  C, styles, visible, topInset, bottomInset, services, categories, popular,
  onClose, onSelect, onBrowseAll,
}: any) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<TextInput>(null);

  // Deliberate-tap guard: a touch that is really a scroll must never open a
  // service. Taps are ignored while (and just after) the list is scrolling.
  const scrollingRef = useRef(false);
  const lastScrollRef = useRef(0);
  const markScroll = (active: boolean) => {
    scrollingRef.current = active;
    lastScrollRef.current = Date.now();
  };
  const handleSelect = (target: PostTarget) => {
    if (scrollingRef.current || Date.now() - lastScrollRef.current < 250) return;
    onSelect(target);
  };

  useEffect(() => {
    if (visible) {
      const t = setTimeout(() => inputRef.current?.focus(), 260);
      return () => clearTimeout(t);
    }
    inputRef.current?.blur();
    setQuery("");
  }, [visible]);

  const hits: SearchHit[] = useMemo(() => runSearch(query, services, categories), [query, services, categories]);
  const catMeta = useMemo(() => {
    const m: Record<string, { emoji: string; label: string; count: number }> = {};
    for (const c of categories) {
      m[c.slug] = { emoji: iconEmoji(c.icon), label: c.label, count: (c.services || []).length };
    }
    return m;
  }, [categories]);
  const typing = query.trim().length > 0;
  const catalogReady = services.length > 0;

  const renderRow = (key: string, emoji: string, title: string, sub: string, target: PostTarget) => (
    <TouchableOpacity
      key={key}
      style={styles.so.row}
      activeOpacity={0.7}
      onPress={() => handleSelect(target)}
    >
      <View style={styles.so.rowIcon}>
        <Text style={styles.so.rowEmoji}>{emoji}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.so.rowTxt} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={styles.so.rowSub} numberOfLines={1}>{sub}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={16} color={C.grey3} />
    </TouchableOpacity>
  );

  return (
    <View style={{ flex: 1, paddingTop: topInset + 10 }}>
      <View style={styles.so.header}>
        <TouchableOpacity
          style={styles.so.backBtn}
          onPress={onClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={20} color={C.text} />
        </TouchableOpacity>
        <View style={styles.so.inputWrap}>
          <Ionicons name="search" size={19} color={C.grey2} />
          <TextInput
            ref={inputRef}
            style={styles.so.input}
            value={query}
            onChangeText={setQuery}
            placeholder="What service do you need?"
            placeholderTextColor={C.grey2}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            onSubmitEditing={() => Keyboard.dismiss()}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery("")} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close-circle" size={18} color={C.grey3} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="never"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: Math.max(bottomInset, 16) + 24 }}
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => markScroll(true)}
        onScrollEndDrag={() => markScroll(false)}
        onMomentumScrollBegin={() => markScroll(true)}
        onMomentumScrollEnd={() => markScroll(false)}
      >
        {!catalogReady ? (
          <View style={styles.so.empty}>
            <ActivityIndicator color={C.orange} />
            <Text style={styles.so.emptySub}>Loading services...</Text>
          </View>
        ) : !typing ? (
          <>
            <Text style={styles.so.sectionLabel}>Popular services</Text>
            {popular.map((sv: any) =>
              renderRow(
                `p:${sv.categorySlug}:${sv.name}`,
                sv.emoji || catMeta[sv.categorySlug]?.emoji || "🛠️",
                sv.name,
                catMeta[sv.categorySlug]?.label || "",
                { service: sv.name, categorySlug: sv.categorySlug }
              )
            )}
            <Text style={styles.so.sectionLabel}>All categories</Text>
            {categories.map((c: any) =>
              renderRow(
                `c:${c.slug}`,
                catMeta[c.slug]?.emoji || "🛠️",
                c.label,
                `${catMeta[c.slug]?.count ?? 0} services`,
                { categorySlug: c.slug }
              )
            )}
          </>
        ) : hits.length === 0 ? (
          <View style={styles.so.empty}>
            <Text style={styles.so.emptyTitle}>No matching service</Text>
            <Text style={styles.so.emptySub}>Try another word, or browse all categories in Post a Job.</Text>
            <TouchableOpacity style={styles.so.emptyBtn} activeOpacity={0.85} onPress={onBrowseAll}>
              <Text style={styles.so.emptyBtnTxt}>Browse categories</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <Text style={styles.so.sectionLabel}>Results</Text>
            {hits.map(h =>
              h.kind === "category"
                ? renderRow(
                    `c:${h.categorySlug}`,
                    catMeta[h.categorySlug]?.emoji || "🛠️",
                    h.name,
                    `Category  •  ${catMeta[h.categorySlug]?.count ?? 0} services`,
                    { categorySlug: h.categorySlug }
                  )
                : renderRow(
                    `s:${h.categorySlug}:${h.name}`,
                    h.emoji || catMeta[h.categorySlug]?.emoji || "🛠️",
                    h.name,
                    h.categoryLabel,
                    { service: h.name, categorySlug: h.categorySlug }
                  )
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function SideDrawer({
  C, styles, isDark, onToggleTheme, activeTab, showPostJob, unreadCount,
  notificationCount, displayName, profilePhoto, onClose, onHome, onChats,
  onPostJob, onMyJobs, onScheduled, onSavedArtisans, onProfile, onInvite, onComingSoon, onSettings, onSupport,
}: any) {
  const items = [
    { key: "home",      icon: "home-outline",               label: "Home",           badge: 0,                 onPress: onHome,                              active: activeTab === "home" && !showPostJob },
    { key: "chats",     icon: "chatbubble-ellipses-outline", label: "Chats",          badge: unreadCount,       onPress: onChats,                             active: false },
    { key: "post",      icon: "add-circle-outline",          label: "Post a Job",     badge: 0,                 onPress: onPostJob,                           active: showPostJob },
    { key: "jobs",      icon: "briefcase-outline",           label: "My Jobs",        badge: 0,                 onPress: onMyJobs,                            active: activeTab === "job" },
    { key: "scheduled", icon: "calendar-outline",            label: "Scheduled Jobs", badge: 0,                 onPress: onScheduled,                         active: false },
    { key: "saved",     icon: "star-outline",                label: "Saved Artisans", badge: 0,                 onPress: onSavedArtisans,                     active: false },
    { key: "payments",  icon: "card-outline",                label: "Payments",       badge: 0,                 onPress: () => onComingSoon("Payments"),       active: false },
    { key: "notifs",    icon: "notifications-outline",       label: "Notifications",  badge: notificationCount, onPress: () => onComingSoon("Notifications"), active: false },
    { key: "invite",    icon: "gift-outline",                label: "Invite & Earn",  badge: 0,                 onPress: onInvite,                            active: false },
    { key: "help",      icon: "help-circle-outline",         label: "Help & Support", badge: 0,                 onPress: onSupport, active: false },
    { key: "settings",  icon: "settings-outline",            label: "Settings",       badge: 0,                 onPress: onSettings,                          active: false },
  ];

  return (
    <View style={{ flex: 1 }}>
      <TouchableOpacity
        style={styles.drawer.closeBtn}
        onPress={onClose}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        <Ionicons name="close" size={22} color={C.text} />
      </TouchableOpacity>
      <Text style={styles.drawer.logo}>Zuno</Text>
      <Text style={styles.drawer.tagline}>Pay Less. Get More.</Text>
      <ScrollView style={{ flex: 1, marginTop: 20 }} showsVerticalScrollIndicator={false}>
        {items.map(item => (
          <TouchableOpacity
            key={item.key}
            style={[styles.drawer.item, item.active && styles.drawer.itemActive]}
            activeOpacity={0.75}
            onPress={item.onPress}
          >
            <Ionicons name={item.icon as any} size={20} color={item.active ? C.orange : C.text} />
            <Text style={[styles.drawer.itemTxt, item.active && { color: C.orange }]}>
              {item.label}
            </Text>
            {item.badge > 0 && (
              <View style={styles.drawer.itemBadge}>
                <Text style={styles.drawer.itemBadgeTxt}>
                  {item.badge > 9 ? "9+" : item.badge}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        ))}
        <View style={styles.drawer.divider} />
        <TouchableOpacity style={styles.drawer.profileRow} activeOpacity={0.8} onPress={onProfile}>
          {profilePhoto ? (
            <Image
              source={{ uri: photoUrl(profilePhoto) ?? undefined }}
              style={styles.drawer.profileAvatarImg}
            />
          ) : (
            <View style={styles.drawer.profileAvatar}>
              <Ionicons name="person" size={20} color="#ffffff" />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.drawer.profileName}>{displayName}</Text>
            <Text style={styles.drawer.profileRole}>Customer</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.grey3} />
        </TouchableOpacity>
        <View style={styles.drawer.divider} />
        <View style={styles.drawer.darkModeRow}>
          <Ionicons name="moon-outline" size={19} color={C.text} />
          <Text style={styles.drawer.darkModeTxt}>Dark Mode</Text>
          <View style={{ flex: 1 }} />
          <Switch
            value={isDark}
            onValueChange={onToggleTheme}
            trackColor={{ false: C.border, true: C.orange }}
            thumbColor="#ffffff"
          />
        </View>
        <View style={styles.drawer.trustBox}>
          <View style={styles.drawer.trustIconWrap}>
            <Ionicons name="shield-checkmark" size={16} color={C.green} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.drawer.trustTitle}>Safe. Secure. Trusted.</Text>
            <Text style={styles.drawer.trustSub}>
              Your safety is our priority. We verify all artisans and protect your payments.
            </Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

// ─── Bottom nav item: round button + label (all 5 identical in size) ─────────
const NavItem = memo(function NavItem({ C, styles, icon, label, active, highlight, filled, badge, onPress }: any) {
  const orange = active || highlight;
  return (
    <TouchableOpacity
      style={styles.nav.item}
      activeOpacity={0.7}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
    >
      <View
        style={[
          styles.nav.circle,
          orange && styles.nav.circleActive,
          filled && styles.nav.circleFilled,
        ]}
      >
        <Ionicons
          name={icon}
          size={24}
          color={filled ? "#ffffff" : orange ? C.orange : C.grey2}
        />
        {badge > 0 && (
          <View style={styles.nav.badge}>
            <Text style={styles.nav.badgeTxt}>{badge > 9 ? "9+" : badge}</Text>
          </View>
        )}
      </View>
      <Text style={[styles.nav.itemTxt, (orange || filled) && styles.nav.itemTxtActive]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
});

// ─── HOME TAB — the new dashboard ────────────────────────────────────────────
// Greeting → location → Smart Search → service chips → Post/Schedule →
// Quick Access → compact promo.
const HomeTab = memo(function HomeTab({
  C, styles, firstName, locationLabel, locationState, onLocationPress,
  quickItems, onOpenSearch, onlineArtisans, popularServices, onOpenBrowse, onPickService, onOpenPostJob, onOpenScheduled, onSeeAllQuick, scheduledJob, activeArtisan, onTrack,
  ratingSummary, profilePhoto, pendingRating, onOpenRating, onOpenRatingSummary, onOpenSupport, supportUnread,
}: any) {
  const { width } = useWindowDimensions();
  const gridGap = 10;
  const cardWidth = Math.floor((width - 32 - gridGap * 2) / 3);
  const coreItems = quickItems.filter((i: any) => i.core);

  return (
    <View>
         {/* Greeting */}
      <View style={[styles.home.greetWrap, { paddingRight: 92 }]}>
        <TouchableOpacity
          onPress={onOpenSupport}
          style={styles.home.helpWrap}
          accessibilityRole="button"
          accessibilityLabel="Help. Contact customer care">
           <View style={styles.home.helpCircle}>
            <Ionicons name="headset" size={22} color={C.orange} />
          </View>
          <UnreadBadge count={supportUnread} ring={C.bg} style={{ top: -8, right: -10 }} />
          <Text style={styles.home.helpTxt}>Help</Text>
        </TouchableOpacity>
        <Text style={styles.home.greetTxt} numberOfLines={2}>
          Good {timeOfDay()},{" "}
          <Text style={styles.home.greetName}>{firstName}</Text>
        </Text>

        {/* Auto-detected location */}
        <TouchableOpacity
          style={styles.home.locRow}
          activeOpacity={0.7}
          onPress={onLocationPress}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="location-sharp" size={17} color={locationState === "unset" ? C.orange : C.grey2} />
          <Text
            style={[styles.home.locTxt, locationState === "unset" && { color: C.orange }]}
            numberOfLines={1}
          >
            {locationLabel}
          </Text>
          {locationState === "detecting" ? (
            <ActivityIndicator size="small" color={C.grey2} style={{ marginLeft: 8, transform: [{ scale: 0.7 }] }} />
          ) : (
            <Ionicons name="chevron-forward" size={15} color={C.grey2} style={{ marginLeft: 4 }} />
          )}
        </TouchableOpacity>
      </View>

       

      {/* Smart Search bar */}
      <TouchableOpacity style={styles.home.searchBar} activeOpacity={0.85} onPress={onOpenSearch}>
        <Ionicons name="search" size={22} color={C.grey1} />
        <Text style={styles.home.searchTxt} numberOfLines={1}>What service do you need?</Text>
        <Ionicons name="chevron-forward" size={20} color={C.grey1} />
      </TouchableOpacity>

         {/* Customer rating summary — real values from the server, never typed in */}
      <TouchableOpacity style={styles.rt.strip} activeOpacity={0.85} onPress={onOpenRatingSummary}>
        <View style={styles.rt.avatarRing}>
          {profilePhoto ? (
            <Image source={{ uri: photoUrl(profilePhoto) ?? undefined }} style={styles.rt.avatarImg} />
          ) : (
            <Ionicons name="person" size={26} color="#ffffff" />
          )}
        </View>
        <View style={styles.rt.cell}>
          <View style={styles.rt.valRow}>
            <Ionicons name="star" size={20} color="#f59e0b" />
            <Text style={styles.rt.val}>
              {ratingSummary && ratingSummary.review_count > 0 && ratingSummary.rating != null
                ? ratingSummary.rating.toFixed(1)
                : "—"}
            </Text>
          </View>
          <Text style={styles.rt.lbl}>
            ({ratingSummary?.review_count ?? 0} {ratingSummary?.review_count === 1 ? "Review" : "Reviews"})
          </Text>
        </View>
        <View style={styles.rt.divider} />
        <View style={styles.rt.cell}>
          <View style={styles.rt.valRow}>
            <Ionicons name="briefcase" size={20} color={C.orange} />
            <Text style={styles.rt.val}>{ratingSummary?.jobs_requested ?? 0}</Text>
          </View>
          <Text style={styles.rt.lbl}>Jobs Requested</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={C.grey2} />
      </TouchableOpacity>

      {pendingRating && (
        <TouchableOpacity style={styles.rt.rateCard} activeOpacity={0.85} onPress={() => onOpenRating(pendingRating)}>
          <View style={styles.rt.rateIcon}><Ionicons name="star" size={20} color="#f59e0b" /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.rt.rateTitle}>Rate {pendingRating.other_name}</Text>
            <Text style={styles.rt.rateSub} numberOfLines={1}>{pendingRating.job_title} · tap to rate</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#f59e0b" />
        </TouchableOpacity>
      )}

      {/* Primary actions */}
      <View style={styles.home.actionsRow}>
        <TouchableOpacity style={[styles.home.actionCard, styles.home.actionPost]} activeOpacity={0.88} onPress={onOpenPostJob}>
          <View style={styles.home.actionIconPost}>
            <Ionicons name="add" size={26} color={C.orange} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.home.actionTitle} numberOfLines={1}>Post a Job</Text>
            <Text style={styles.home.actionSubPost} numberOfLines={2}>Find a professional</Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity style={[styles.home.actionCard, styles.home.actionSchedule]} activeOpacity={0.88} onPress={onOpenScheduled}>
          <View style={styles.home.actionIconSchedule}>
            <Ionicons name="calendar" size={22} color="#ffffff" />
          </View>
          <View style={{ flex: 1 }}>
        <Text style={styles.home.actionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Schedule Job</Text>
            <Text style={styles.home.actionSubSchedule} numberOfLines={2}>Weekly / Monthly</Text>
          </View>
        </TouchableOpacity>
      </View>

            {activeArtisan && (() => {
        const stage = activeArtisan.stage || "accepted";
        const stageText: Record<string, string> = {
          accepted: "Accepted", on_the_way: "On the way", arrived: "Arrived",
          working: "Job in progress", getting_materials: "Getting materials", returning: "Returning",
        };
        const stageColor: Record<string, string> = {
          getting_materials: C.amber, accepted: C.orange,
        };
        const color = stageColor[stage] || C.green;
        const a = activeArtisan.artisan || {};
        const img = photoUrl(a.photo);
        return (
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={onTrack}
            style={{
              marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: 18,
              backgroundColor: C.surface, borderWidth: 1, borderColor: C.orange,
              flexDirection: "row", alignItems: "center", gap: 12,
            }}>
            {img ? (
              <Image source={{ uri: img }} style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderColor: C.orange }} />
            ) : (
              <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: C.orange, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="person" size={24} color="#fff" />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.grey2, fontSize: 11, fontWeight: "800", letterSpacing: 0.6 }}>YOUR ARTISAN</Text>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: "900", marginTop: 1 }} numberOfLines={1}>{a.name || "Artisan"}</Text>
              <Text style={{ color: C.grey1, fontSize: 12.5 }} numberOfLines={1}>
                {a.category || activeArtisan.job_title}{a.rating ? `  ·  ⭐ ${a.rating.toFixed(1)}` : ""}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", marginTop: 5, gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
                <Text style={{ color, fontSize: 12.5, fontWeight: "800" }}>{stageText[stage] || "Accepted"}</Text>
              </View>
            </View>
            <View style={{ backgroundColor: C.orange, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 }}>
              <Text style={{ color: "#fff", fontWeight: "900", fontSize: 12.5 }}>Track Arrival</Text>
            </View>
          </TouchableOpacity>
        );
      })()}

      {scheduledJob && (
        <ScheduledJobDashboardCard C={C} job={scheduledJob} onPress={onOpenScheduled} />
      )}

      {/* Quick Access */}
      <View style={styles.home.sectionRow}>
        <Text style={styles.home.sectionRowTitle}>Quick Access</Text>
        <TouchableOpacity onPress={onSeeAllQuick} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={styles.home.seeAllRow}>
          <Text style={styles.home.viewAllTxt}>See all</Text>
          <Ionicons name="chevron-forward" size={15} color={C.orange} />
        </TouchableOpacity>
      </View>
      <View style={[styles.home.quickGrid, { gap: gridGap }]}>
        {coreItems.map((item: any) => (
          <QuickCard
            key={item.key}
            C={C}
            styles={styles}
            icon={item.icon}
            label={item.label}
            sub={item.sub}
            color={item.color}
            badge={item.badge}
            onPress={item.onPress}
            cardWidth={cardWidth}
          />
        ))}
      </View>

      {/* Online artisans — live count + rotating avatars, opens Browse */}
      {onlineArtisans.length > 0 && (
        <NeedHelpCard C={C} styles={styles} artisans={onlineArtisans} onPress={onOpenBrowse} />
      )}
    </View>
  );
});

// ─── QuickCard — the one reusable card used by the Home grid and the "See all"
// sheet. `wide` = 2-column tile (sheet); otherwise a 3-column tile (Home) sized
// by `cardWidth` so it adapts to any screen width. ────────────────────────────
const QuickCard = memo(function QuickCard({ C, styles, icon, label, sub, badge, color, onPress, wide, cardWidth }: any) {
  const accent = color || C.orange;
  return (
    <TouchableOpacity
      style={[
        styles.home.quickCard,
        wide ? styles.home.quickCardWide : [styles.home.quickCardGrid, { width: cardWidth }],
      ]}
      activeOpacity={0.8}
      onPress={onPress}
    >
      <View style={[styles.home.quickIconWrap, { backgroundColor: accent + "22" }]}>
        <Ionicons name={icon} size={22} color={accent} />
        {!!badge && badge > 0 && (
          <View style={styles.home.quickBadge}>
            <Text style={styles.home.quickBadgeTxt}>{badge > 9 ? "9+" : badge}</Text>
          </View>
        )}
      </View>
      <Text style={styles.home.quickLabel} numberOfLines={2}>{label}</Text>
      <Text style={styles.home.quickSub} numberOfLines={2}>{sub}</Text>
    </TouchableOpacity>
  );
});

// ─── Online artisans card — live "N online right now" count, avatars that
// rotate a few at a time, tap anywhere to open Browse. ───────────────────────
const NeedHelpCard = memo(function NeedHelpCard({ C, styles, artisans, onPress }: any) {
  const SHOW = 4;
  const [offset, setOffset] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (artisans.length <= SHOW) return;
    const iv = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => {
        setOffset(o => (o + SHOW) % artisans.length);
        Animated.timing(fade, { toValue: 1, duration: 350, useNativeDriver: true }).start();
      });
    }, 3000);
    return () => clearInterval(iv);
  }, [artisans.length]);

  const preview = Array.from(
    { length: Math.min(SHOW, artisans.length) },
    (_, i) => artisans[(offset + i) % artisans.length]
  );
  const more = artisans.length - preview.length;

  return (
    <TouchableOpacity style={styles.home.needCard} activeOpacity={0.88} onPress={onPress}>
      <View style={styles.home.onlineRow}>
        <View style={styles.home.onlineDot} />
        <Text style={styles.home.onlineTxt}>{artisans.length} online right now</Text>
      </View>
      <Text style={styles.home.needTitle}>Need help now?</Text>
      <Text style={styles.home.needSub}>Verified artisans are ready near you.</Text>
      <View style={styles.home.needRow}>
        <View style={styles.home.needBtn}>
          <Text style={styles.home.needBtnTxt}>Find One Now  →</Text>
        </View>
        <View style={{ alignItems: "center" }}>
          <Animated.View style={[styles.home.avatarStack, { opacity: fade }]}>
            {preview.map((a: any, i: number) => {
              const uri = photoUrl(a?.profile_photo);
              return (
                <View
                  key={`${a?.id ?? "x"}-${i}`}
                  style={[styles.home.avatarStackItem, i > 0 && { marginLeft: -12 }]}
                >
                  {uri ? (
                    <Image source={{ uri }} style={styles.home.avatarStackImg} />
                  ) : (
                    <View style={[styles.home.avatarStackImg, styles.home.avatarStackFallback]}>
                      <Ionicons name="person" size={14} color="#ffffff" />
                    </View>
                  )}
                </View>
              );
            })}
          </Animated.View>
          {more > 0 && <Text style={styles.home.moreTxt}>+{more} more</Text>}
        </View>
      </View>
    </TouchableOpacity>
  );
});

function JobTab({ C, styles, jobs, loading, onDelete }: any) {
  if (loading) return <ActivityIndicator color={C.orange} style={{ marginTop: 40 }} />;
  if (jobs.length === 0) {
    return (
      <View style={styles.home.emptyBox}>
        <Text style={styles.home.emptyEmoji}>🧰</Text>
        <Text style={styles.home.emptyTitle}>You haven't posted any jobs yet.</Text>
        <Text style={styles.home.emptySub}>
          Tap "Post a Job" on Home to connect with trusted artisans near you.
        </Text>
      </View>
    );
  }
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
     {jobs.map((j: any) => <JobCard key={j.id} C={C} styles={styles} job={j} onDelete={onDelete} />)}
    </View>
  );
}

const JobCard = memo(function JobCard({ C, styles, job, onDelete }: any) {
  const colors = statusColor(C);
  const color = colors[job.status] || C.grey2;
  const label = STATUS_LABEL[job.status] || job.status;
  const img = photoUrl(job.profile_photo);
  return (
      <TouchableOpacity
      style={styles.jc.card}
      activeOpacity={0.85}
      delayLongPress={400}
      onLongPress={() => onDelete && onDelete(job)}
    >
      {img ? (
        <Image source={{ uri: img }} style={styles.jc.avatar} />
      ) : (
        <View style={[styles.jc.avatar, styles.jc.avatarFallback]}>
          <Ionicons name="construct" size={20} color={C.orange} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.jc.title} numberOfLines={1}>{job.category}</Text>
        <Text style={styles.jc.meta} numberOfLines={1}>📍 {job.location || job.lga || "Lagos"}</Text>
        <Text style={styles.jc.meta}>
          🕐 {job.created_at
            ? new Date(job.created_at).toLocaleDateString("en-NG", { day: "2-digit", month: "short" })
            : ""}
        </Text>
      </View>
      <View style={[styles.jc.statusPill, { backgroundColor: color + "22", borderColor: color + "55" }]}>
       <Text style={[styles.jc.statusTxt, { color }]}>{label}</Text>
      </View>
    </TouchableOpacity>
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// ─── History Tab — Customer spending history & manual amount entry ────────
// Three local views inside one tab: list (month summary + categories) →
// category (services within that category) → service (full cost
// breakdown + "+ Add Manual Amount" for cash/transfer paid directly to
// the artisan). Talks to /api/history/* — the same guest session token
// already used everywhere else in this app.
// ═══════════════════════════════════════════════════════════════════════════
function HistoryTab({ C, styles, sessionToken }: any) {
  const [view, setView] = useState<"list" | "category" | "service">("list");
  const [period, setPeriod] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });

  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summary, setSummary] = useState<any>(null);

  const [loadingWeekly, setLoadingWeekly] = useState(false);
  const [weekly, setWeekly] = useState<any>(null);

  const [selectedCategory, setSelectedCategory] = useState<{ id: number; name: string } | null>(null);
  const [loadingCategory, setLoadingCategory] = useState(false);
  const [categoryData, setCategoryData] = useState<any>(null);

  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [loadingService, setLoadingService] = useState(false);
  const [serviceData, setServiceData] = useState<any>(null);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualAmount, setManualAmount] = useState("");
  const [manualDescription, setManualDescription] = useState("");
  const [manualMethod, setManualMethod] = useState<"cash" | "bank_transfer" | "other">("cash");
  const [savingManual, setSavingManual] = useState(false);

  const authHeader = useMemo(
    () => (sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    [sessionToken]
  );

  const fetchSummary = useCallback(async () => {
    if (!sessionToken) return;
    setLoadingSummary(true);
    try {
      const res = await fetch(`${API}/history/summary?year=${period.year}&month=${period.month}`, {
        headers: authHeader,
      });
      const data = await res.json();
      if (data.success) setSummary(data);
    } catch {}
    setLoadingSummary(false);
  }, [sessionToken, period]);

  useEffect(() => { fetchSummary(); }, [fetchSummary]);

  const fetchWeekly = useCallback(async () => {
    if (!sessionToken) return;
    setLoadingWeekly(true);
    try {
      const res = await fetch(`${API}/history/weekly?year=${period.year}&month=${period.month}`, {
        headers: authHeader,
      });
      const data = await res.json();
      if (data.success) setWeekly(data);
    } catch {}
    setLoadingWeekly(false);
  }, [sessionToken, period]);

  useEffect(() => { fetchWeekly(); }, [fetchWeekly]);

  const openCategory = async (id: number, name: string) => {
    setSelectedCategory({ id, name });
    setView("category");
    setLoadingCategory(true);
    try {
      const res = await fetch(
        `${API}/history/category/${id}?year=${period.year}&month=${period.month}`,
        { headers: authHeader }
      );
      const data = await res.json();
      if (data.success) setCategoryData(data);
    } catch {}
    setLoadingCategory(false);
  };

  const openService = async (jobId: number) => {
    setSelectedJobId(jobId);
    setView("service");
    setShowManualForm(false);
    setLoadingService(true);
    try {
      const res = await fetch(`${API}/history/service/${jobId}`, { headers: authHeader });
      const data = await res.json();
      if (data.success) setServiceData(data);
    } catch {}
    setLoadingService(false);
  };

  const refreshService = async () => {
    if (!selectedJobId) return;
    try {
      const res = await fetch(`${API}/history/service/${selectedJobId}`, { headers: authHeader });
      const data = await res.json();
      if (data.success) setServiceData(data);
    } catch {}
  };

  const submitManualAmount = async () => {
    const amountNum = Number(manualAmount);
    if (!amountNum || amountNum <= 0) {
      Alert.alert("Enter a valid amount", "Please type how much was paid.");
      return;
    }
    if (!selectedJobId) return;
    setSavingManual(true);
    try {
      const res = await fetch(`${API}/history/manual-expense`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader },
        body: JSON.stringify({
          job_id: selectedJobId,
          amount: amountNum,
          description: manualDescription || undefined,
          payment_method: manualMethod,
          idempotency_key: makeIdempotencyKey(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setManualAmount("");
        setManualDescription("");
        setManualMethod("cash");
        setShowManualForm(false);
        await refreshService();
        fetchSummary();
      } else {
        Alert.alert("Couldn't save", data.message || "Please try again.");
      }
    } catch {
      Alert.alert("Couldn't save", "Check your connection and try again.");
    }
    setSavingManual(false);
  };

  const changeMonth = (delta: number) => {
    setPeriod(prev => {
      let m = prev.month + delta;
      let y = prev.year;
      if (m < 1) { m = 12; y -= 1; }
      if (m > 12) { m = 1; y += 1; }
      return { year: y, month: m };
    });
  };

  const monthLabel = `${MONTH_NAMES[period.month - 1]} ${period.year}`;

  // ─── Service detail view ────────────────────────────────────────────────
  if (view === "service") {
    return (
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <TouchableOpacity style={styles.hs.backRow} onPress={() => setView("category")}>
          <Ionicons name="chevron-back" size={18} color={C.orange} />
          <Text style={styles.hs.backTxt}>Back</Text>
        </TouchableOpacity>

        {loadingService || !serviceData ? (
          <ActivityIndicator color={C.orange} style={{ marginTop: 40 }} />
        ) : (
          <>
            <View style={styles.hs.serviceCard}>
              <Text style={styles.hs.serviceTitle}>{serviceData.service.title}</Text>
              <View style={[styles.hs.statusPill, { backgroundColor: (statusColor(C)[serviceData.service.status] || C.grey2) + "22", borderColor: (statusColor(C)[serviceData.service.status] || C.grey2) + "55" }]}>
                <Text style={[styles.hs.statusPillTxt, { color: statusColor(C)[serviceData.service.status] || C.grey2 }]}>
                  {STATUS_LABEL[serviceData.service.status] || serviceData.service.status}
                </Text>
              </View>

              {serviceData.service.artisan_name && (
                <View style={styles.hs.infoRow}>
                  <Ionicons name="person-outline" size={16} color={C.grey2} />
                  <Text style={styles.hs.infoTxt}>{serviceData.service.artisan_name}</Text>
                  {serviceData.service.artisan_verified && (
                    <Ionicons name="checkmark-circle" size={14} color={C.green} style={{ marginLeft: 6 }} />
                  )}
                </View>
              )}
              {serviceData.service.location && (
                <View style={styles.hs.infoRow}>
                  <Ionicons name="location-outline" size={16} color={C.grey2} />
                  <Text style={styles.hs.infoTxt}>{serviceData.service.location}</Text>
                </View>
              )}
              {serviceData.service.date && (
                <View style={styles.hs.infoRow}>
                  <Ionicons name="calendar-outline" size={16} color={C.grey2} />
                  <Text style={styles.hs.infoTxt}>
                    {new Date(serviceData.service.date).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}
                  </Text>
                </View>
              )}
            </View>

            <Text style={styles.hs.sectionLabel}>Cost Breakdown</Text>
            <View style={styles.hs.expenseCard}>
              {serviceData.expenses.map((e: any) => (
                <View key={e.id} style={styles.hs.expenseRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.hs.expenseType}>
                      {e.type === "service_fee" ? "Service Fee" : e.description || "Manual Payment"}
                    </Text>
                    <Text style={styles.hs.expenseMeta}>
                      {e.payment_method === "cash" ? "Cash" : e.payment_method === "bank_transfer" ? "Bank Transfer" : "Other"}
                      {"  •  "}
                      {new Date(e.created_at).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}
                    </Text>
                  </View>
                  <Text style={styles.hs.expenseAmount}>{formatNaira(e.amount)}</Text>
                </View>
              ))}
              <View style={styles.hs.totalRow}>
                <Text style={styles.hs.totalLabel}>Total</Text>
                <Text style={styles.hs.totalAmount}>{formatNaira(serviceData.total_expense)}</Text>
              </View>
            </View>

            {!showManualForm ? (
              <TouchableOpacity
                style={styles.hs.addManualBtn}
                activeOpacity={0.85}
                onPress={() => setShowManualForm(true)}
              >
                <Ionicons name="add-circle-outline" size={19} color="#ffffff" />
                <Text style={styles.hs.addManualBtnTxt}>  Add Manual Amount</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.hs.manualForm}>
                <Text style={styles.hs.manualFormTitle}>Add Manual Amount</Text>
                <Text style={styles.hs.manualFormHint}>
                  Use this if you paid the artisan directly — cash in hand, or a bank transfer
                  outside the app.
                </Text>

                <Text style={styles.hs.fieldLabel}>Amount (₦)</Text>
                <TextInput
                  style={styles.hs.input}
                  placeholder="Enter amount"
                  placeholderTextColor={C.grey3}
                  keyboardType="numeric"
                  value={manualAmount}
                  onChangeText={setManualAmount}
                />

                <Text style={styles.hs.fieldLabel}>Description (optional)</Text>
                <TextInput
                  style={styles.hs.input}
                  placeholder="e.g. Extra parts, cash paid to technician"
                  placeholderTextColor={C.grey3}
                  value={manualDescription}
                  onChangeText={setManualDescription}
                />

                <Text style={styles.hs.fieldLabel}>Payment Type</Text>
                <View style={styles.hs.methodRow}>
                  {(["cash", "bank_transfer", "other"] as const).map(m => (
                    <TouchableOpacity
                      key={m}
                      style={[styles.hs.methodChip, manualMethod === m && styles.hs.methodChipActive]}
                      onPress={() => setManualMethod(m)}
                    >
                      <Text style={[styles.hs.methodChipTxt, manualMethod === m && styles.hs.methodChipTxtActive]}>
                        {m === "cash" ? "Cash" : m === "bank_transfer" ? "Transfer" : "Other"}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.hs.warningTxt}>
                  This amount will be added to this service's expense history and included in
                  your spending summary.
                </Text>

                <View style={styles.hs.formBtnRow}>
                  <TouchableOpacity
                    style={styles.hs.cancelBtn}
                    onPress={() => { setShowManualForm(false); setManualAmount(""); setManualDescription(""); }}
                    disabled={savingManual}
                  >
                    <Text style={styles.hs.cancelBtnTxt}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.hs.saveBtn, savingManual && { opacity: 0.7 }]}
                    onPress={submitManualAmount}
                    disabled={savingManual}
                  >
                    {savingManual ? (
                      <ActivityIndicator color="#ffffff" size="small" />
                    ) : (
                      <Text style={styles.hs.saveBtnTxt}>Save</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {serviceData.service.notes ? (
              <View>
                <Text style={styles.hs.sectionLabel}>Service Notes</Text>
                <View style={styles.hs.notesCard}>
                  <Text style={styles.hs.notesTxt}>{serviceData.service.notes}</Text>
                </View>
              </View>
            ) : null}
          </>
        )}
      </View>
    );
  }

  // ─── Category detail view ───────────────────────────────────────────────
  if (view === "category") {
    return (
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <TouchableOpacity style={styles.hs.backRow} onPress={() => setView("list")}>
          <Ionicons name="chevron-back" size={18} color={C.orange} />
          <Text style={styles.hs.backTxt}>Back</Text>
        </TouchableOpacity>

        {loadingCategory || !categoryData ? (
          <ActivityIndicator color={C.orange} style={{ marginTop: 40 }} />
        ) : (
          <>
            <Text style={styles.hs.categoryTitle}>{categoryData.category.name}</Text>
            <Text style={styles.hs.categorySub}>
              {categoryData.service_count} {categoryData.service_count === 1 ? "service" : "services"}  •  {formatNaira(categoryData.total_spent)}
            </Text>

            {categoryData.services.length === 0 ? (
              <Text style={styles.hs.emptyTxt}>No spending recorded for this month.</Text>
            ) : (
              categoryData.services.map((svc: any) => (
                <TouchableOpacity
                  key={svc.job_id}
                  style={styles.hs.serviceRow}
                  activeOpacity={0.8}
                  onPress={() => openService(svc.job_id)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.hs.serviceRowTitle} numberOfLines={1}>{svc.title}</Text>
                    <Text style={styles.hs.serviceRowMeta} numberOfLines={1}>
                      {svc.artisan_name ? `${svc.artisan_name}  •  ` : ""}{svc.location || ""}
                    </Text>
                    <Text style={styles.hs.serviceRowDate}>
                      {svc.date ? new Date(svc.date).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : ""}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={styles.hs.serviceRowAmount}>{formatNaira(svc.total_amount)}</Text>
                    <Ionicons name="chevron-forward" size={16} color={C.grey3} />
                  </View>
                </TouchableOpacity>
              ))
            )}
          </>
        )}
      </View>
    );
  }

  // ─── Main list view: month selector + total spent + categories ────────
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
      <Text style={styles.hs.pageTitle}>History</Text>
      <Text style={styles.hs.pageSub}>Your service history and spending</Text>

      <View style={styles.hs.monthRow}>
        <TouchableOpacity onPress={() => changeMonth(-1)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={20} color={C.orange} />
        </TouchableOpacity>
        <View style={styles.hs.monthLabelWrap}>
          <Ionicons name="calendar-outline" size={15} color={C.grey2} />
          <Text style={styles.hs.monthLabelTxt}>  {monthLabel}</Text>
        </View>
        <TouchableOpacity onPress={() => changeMonth(1)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-forward" size={20} color={C.orange} />
        </TouchableOpacity>
      </View>

      {loadingSummary || !summary ? (
        <ActivityIndicator color={C.orange} style={{ marginTop: 40 }} />
      ) : (
        <>
          <View style={styles.hs.totalCard}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <View>
                <Text style={styles.hs.totalCardLabel}>Total Spent</Text>
                <Text style={styles.hs.totalCardAmount}>{formatNaira(summary.total_spent)}</Text>
                <Text style={styles.hs.totalCardMonth}>{summary.period.label}</Text>
              </View>
              <View style={styles.hs.totalCardIconWrap}>
                <Ionicons name="wallet-outline" size={22} color={C.orange} />
              </View>
            </View>
            {summary.percentage_change !== null && (
              <View style={[
                styles.hs.changeChip,
                { backgroundColor: summary.percentage_change <= 0 ? C.greenDim : "rgba(239,68,68,0.12)" }
              ]}>
                <Ionicons
                  name={summary.percentage_change <= 0 ? "arrow-down" : "arrow-up"}
                  size={11}
                  color={summary.percentage_change <= 0 ? C.green : C.red}
                />
                <Text style={[styles.hs.changeChipTxt, { color: summary.percentage_change <= 0 ? C.green : C.red }]}>
                  {"  "}{Math.abs(summary.percentage_change).toFixed(0)}% from last month
                </Text>
              </View>
            )}
          </View>

          {weekly && weekly.weekly && weekly.weekly.some((w: any) => w.total_spent > 0) && (
            <View>
              <Text style={styles.hs.sectionLabel}>Weekly Breakdown</Text>
              <View style={styles.hs.weeklyCard}>
                {(() => {
                  const max = Math.max(...weekly.weekly.map((w: any) => w.total_spent), 1);
                  return weekly.weekly.map((w: any) => (
                    <View key={w.week} style={styles.hs.weekRow}>
                      <Text style={styles.hs.weekLabel}>{w.label}</Text>
                      <View style={styles.hs.weekBarTrack}>
                        <View style={[styles.hs.weekBarFill, { width: `${Math.max(4, (w.total_spent / max) * 100)}%` }]} />
                      </View>
                      <Text style={styles.hs.weekAmount}>{formatNaira(w.total_spent)}</Text>
                    </View>
                  ));
                })()}
              </View>
            </View>
          )}

           <Text style={styles.hs.sectionLabel}>Service Categories</Text>
          {summary.total_spent === 0 && (summary.categories || []).length > 0 && (
            <Text style={{ color: C.amber, fontSize: 12, marginBottom: 10 }}>
              Some jobs have no price yet. Open one and tap Add Manual Amount.
            </Text>
          )}
            {(summary.categories || []).length === 0 ? (
            <View style={styles.hs.emptyBox}>
              <Ionicons name="file-tray-outline" size={30} color={C.grey2} />
              <Text style={styles.hs.emptyBoxTitle}>No spending recorded for this month.</Text>
            </View>
          ) : (
            summary.categories.map((cat: any) => (
              <TouchableOpacity
                key={cat.id ?? "other"}
                style={styles.hs.catRow}
                activeOpacity={0.8}
                onPress={() => openCategory(cat.id, cat.name)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.hs.catRowName}>{cat.name}</Text>
                  <Text style={styles.hs.catRowCount}>
                    {cat.service_count} {cat.service_count === 1 ? "service" : "services"}
                  </Text>
                </View>
                <Text style={styles.hs.catRowAmount}>{formatNaira(cat.total_spent)}</Text>
                <Ionicons name="chevron-forward" size={16} color={C.grey3} style={{ marginLeft: 8 }} />
              </TouchableOpacity>
            ))
          )}
        </>
      )}
    </View>
  );
}

function ProfileTab({
  C, styles, displayName, profilePhoto, uploadingPhoto, onPickPhoto,
  savedArtisans, loadingSaved, onUnsave, onLogout, onInvite, onMenuItem, onSettings,
}: any) {
  const menuItems = [
    { icon: "person-add-outline",    label: "Invite Friends",  onPress: onInvite },
    { icon: "card-outline",          label: "Payments",        onPress: () => onMenuItem("Payments") },
    { icon: "notifications-outline", label: "Notifications",   onPress: () => onMenuItem("Notifications") },
    { icon: "help-circle-outline",   label: "Help & Support",  onPress: () => onMenuItem("Help & Support") },
    { icon: "settings-outline",      label: "Settings",        onPress: onSettings },
  ];
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
      <View style={styles.pf.card}>
        <TouchableOpacity style={styles.pf.avatarWrap} activeOpacity={0.8} onPress={onPickPhoto}>
          {profilePhoto ? (
            <Image
              source={{ uri: photoUrl(profilePhoto) ?? undefined }}
              style={styles.pf.avatarImg}
            />
          ) : (
            <View style={styles.pf.avatar}>
              <Ionicons name="person" size={26} color="#ffffff" />
            </View>
          )}
          <View style={styles.pf.avatarEditBadge}>
            {uploadingPhoto ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Ionicons name="camera" size={13} color="#ffffff" />
            )}
          </View>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.pf.name}>{displayName}</Text>
          <Text style={styles.pf.role}>Customer</Text>
        </View>
      </View>
      <Text style={styles.home.sectionTitle}>Saved Artisans</Text>
      {loadingSaved ? (
        <ActivityIndicator color={C.orange} style={{ marginVertical: 20 }} />
      ) : savedArtisans.length === 0 ? (
        <Text style={styles.pf.emptySmall}>No saved artisans yet.</Text>
      ) : (
        savedArtisans.map((a: any) => (
          <View key={a.saved_id} style={styles.pf.savedRow}>
            <Text style={styles.pf.savedName} numberOfLines={1}>{a.full_name}</Text>
            <Text style={styles.pf.savedCat} numberOfLines={1}>{a.category}</Text>
            <TouchableOpacity onPress={() => onUnsave(a.artisan_id)}>
              <Ionicons name="close-circle" size={20} color={C.grey3} />
            </TouchableOpacity>
          </View>
        ))
      )}
      <Text style={styles.home.sectionTitle}>Settings</Text>
      {menuItems.map(item => (
        <TouchableOpacity
          key={item.label}
          style={styles.pf.menuRow}
          activeOpacity={0.7}
          onPress={item.onPress}
        >
          <Ionicons name={item.icon as any} size={19} color={C.grey1} />
          <Text style={styles.pf.menuTxt}>{item.label}</Text>
          <Ionicons name="chevron-forward" size={16} color={C.grey3} />
        </TouchableOpacity>
      ))}
      <TouchableOpacity style={styles.pf.logoutBtn} onPress={onLogout} activeOpacity={0.8}>
        <Ionicons name="log-out-outline" size={18} color={C.red} />
        <Text style={styles.pf.logoutTxt}>  Logout</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ─── Styles ───────────────────────────────────────────────────────────────────

function buildStyles(C: Theme) {
  const s = StyleSheet.create({
    root:           { flex: 1, backgroundColor: C.bg },
    header:         { paddingHorizontal: 16, paddingBottom: 6 },
    headerTopRow:   { flexDirection: "row", alignItems: "center", marginBottom: 6 },
    hamburgerBtn:   { width: 40, height: 40, borderRadius: 12, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", marginRight: 12 },
    logo:           { color: C.orange, fontSize: 26, fontWeight: "900" },
    bellBtn:        { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", marginRight: 8 },
    bellBadge:      { position: "absolute", top: 2, right: 2, minWidth: 17, height: 17, borderRadius: 9, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
    bellBadgeTxt:   { color: "#ffffff", fontSize: 9, fontWeight: "900" },
    headerAvatarRow:{ flexDirection: "row", alignItems: "center", gap: 2 },
    headerAvatar:   { width: 40, height: 40, borderRadius: 20, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    headerAvatarImg:{ width: 40, height: 40, borderRadius: 20 },
    browseCloseBtn: { position: "absolute", right: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", zIndex: 60 },
  });

  const nav = StyleSheet.create({
    wrap:          { flexDirection: "row", alignItems: "flex-start", position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: C.navBg, borderTopWidth: 1, borderTopColor: C.navLine, paddingTop: 10, paddingHorizontal: 6, elevation: 24, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, zIndex: 20 },
    item:          { flex: 1, alignItems: "center" },
    circle:        { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: C.mode === "dark" ? "#3a3d42" : C.border, backgroundColor: C.mode === "dark" ? "#1a1d22" : C.surface2 },
    circleActive:  { borderColor: C.orange, backgroundColor: C.orange + "1F" },
    circleFilled:  { borderColor: C.orange, backgroundColor: C.orange },
    itemTxt:       { color: C.grey2, fontSize: 12, fontWeight: "700", marginTop: 5, letterSpacing: 0.2 },
    itemTxtActive: { color: C.orange, fontWeight: "900" },
    badge:         { position: "absolute", top: -6, right: -6, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center", paddingHorizontal: 5, borderWidth: 2, borderColor: C.navBg },
    badgeTxt:      { color: "#ffffff", fontSize: 11, fontWeight: "900" },
  });
  const dark = C.mode === "dark";

  const home = StyleSheet.create({
    // ─── Greeting + location ────────────────────────────────────────────
    greetWrap:      { paddingHorizontal: 16, marginTop: 10 },
    greetTxt:       { color: C.grey1, fontSize: 20, fontWeight: "500" },
      greetName:    { color: C.text, fontSize: 26, fontWeight: "900" },
    helpWrap:       { position: "absolute", right: 16, top: 0, alignItems: "center", zIndex: 5 },
    helpCircle:     { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: C.orange, backgroundColor: C.orangeDim, alignItems: "center", justifyContent: "center" },
    helpTxt:        { color: C.orange, fontSize: 11.5, fontWeight: "800", marginTop: 3 },
    locRow:         { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", marginTop: 6, maxWidth: "100%" },
    locTxt:         { color: C.grey1, fontSize: 15, fontWeight: "500", marginLeft: 6, flexShrink: 1 },

    // ─── Smart Search bar ───────────────────────────────────────────────
    searchBar:      { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginTop: 18, minHeight: 56, borderRadius: 28, borderWidth: 1.5, borderColor: dark ? "#3a3d42" : C.border, backgroundColor: dark ? "#14171b" : C.surface, paddingHorizontal: 18, paddingVertical: 8 },
    searchTxt:      { flex: 1, color: C.grey1, fontSize: 16, marginLeft: 12, marginRight: 8 },

    // ─── Popular service chips ──────────────────────────────────────────
    chipsContent:   { paddingHorizontal: 16, paddingVertical: 14, gap: 8 },
    chip:           { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: dark ? "#14171b" : C.surface },
    chipTxt:        { color: C.text, fontSize: 13.5, fontWeight: "500" },

    // ─── Post / Schedule actions ────────────────────────────────────────
    actionsRow:     { flexDirection: "row", gap: 12, paddingHorizontal: 16, marginTop: 4 },
      actionCard:     { flex: 1, height: 84, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 18, paddingHorizontal: 10 },
    actionPost:     { backgroundColor: C.orange },
    actionSchedule: { backgroundColor: dark ? "#0b3b26" : "#dff5e7", borderWidth: 1, borderColor: "rgba(34,197,94,0.35)" },
    actionIconPost: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#ffffff", alignItems: "center", justifyContent: "center" },
    actionIconSchedule: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#22c55e", alignItems: "center", justifyContent: "center" },
    actionTitle:    { color: dark ? "#ffffff" : "#111111", fontSize: 14.5, fontWeight: "800" },
    actionSubPost:  { color: "rgba(255,255,255,0.92)", fontSize: 11.5, marginTop: 2 },
    actionSubSchedule: { color: dark ? "#b7e4c7" : "#166534", fontSize: 11.5, marginTop: 2 },

    // ─── Section header ─────────────────────────────────────────────────
    sectionRow:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginHorizontal: 16, marginTop: 22, marginBottom: 12 },
    sectionRowTitle:{ color: C.text, fontSize: 19, fontWeight: "900" },
    seeAllRow:      { flexDirection: "row", alignItems: "center" },
    viewAllTxt:     { color: C.orange, fontSize: 13.5, fontWeight: "800" },
    sectionTitle:   { color: C.text, fontSize: 17, fontWeight: "900", marginHorizontal: 16, marginTop: 8, marginBottom: 12 },

    // ─── Quick Access — 3-column grid on Home, 2-column in the sheet ────
    quickGrid:      { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 16 },
    quickGridWide:  { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingHorizontal: 16 },
    quickCard:      { backgroundColor: dark ? "#0f1216" : C.surface, borderRadius: 16, borderWidth: 1, borderColor: dark ? "#22262c" : C.border },
    quickCardGrid:  { padding: 12, minHeight: 124 },
    quickCardWide:  { width: "48%", padding: 16, marginBottom: 12 },
    quickIconWrap:  { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center", marginBottom: 10, position: "relative" },
    quickBadge:     { position: "absolute", top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderWidth: 1.5, borderColor: C.surface },
    quickBadgeTxt:  { color: "#ffffff", fontSize: 10, fontWeight: "900" },
    quickLabel:     { color: C.text, fontSize: 13, fontWeight: "800", marginBottom: 2 },
    quickSub:       { color: C.grey2, fontSize: 11.5, lineHeight: 15 },

    // ─── Online artisans card ───────────────────────────────────────────
    needCard:       { marginHorizontal: 16, marginTop: 10, marginBottom: 8, backgroundColor: dark ? "#0d1f14" : "#eaf7ee", borderRadius: 20, padding: 16, borderWidth: 1, borderColor: "rgba(34,197,94,0.25)" },
    onlineRow:      { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 },
    onlineDot:      { width: 8, height: 8, borderRadius: 4, backgroundColor: C.green },
    onlineTxt:      { color: C.green, fontSize: 13, fontWeight: "800" },
    needTitle:      { color: C.text, fontSize: 17, fontWeight: "900", marginBottom: 2 },
    needSub:        { color: C.grey2, fontSize: 12.5, marginBottom: 14 },
    needRow:        { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    needBtn:        { backgroundColor: "#ffffff", borderRadius: 24, paddingHorizontal: 18, paddingVertical: 12 },
    needBtnTxt:     { color: "#111111", fontWeight: "800", fontSize: 13 },
    avatarStack:    { flexDirection: "row", alignItems: "center" },
    avatarStackItem:{ borderRadius: 18, borderWidth: 2, borderColor: dark ? "#0d1f14" : "#eaf7ee" },
    avatarStackImg: { width: 34, height: 34, borderRadius: 17 },
    avatarStackFallback: { backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
    moreTxt:        { color: C.grey2, fontSize: 11, fontWeight: "700", marginTop: 4 },

    // ─── Empty state (My Jobs tab) ──────────────────────────────────────
    emptyBox:       { alignItems: "center", paddingHorizontal: 32, paddingTop: 70, gap: 8 },
    emptyEmoji:     { fontSize: 40, marginBottom: 6 },
    emptyTitle:     { color: C.text, fontSize: 16, fontWeight: "800", textAlign: "center" },
    emptySub:       { color: C.grey2, fontSize: 13, textAlign: "center", lineHeight: 19 },
  });

  // ─── Smart Search overlay styles ────────────────────────────────────────
  const so = StyleSheet.create({
    header:      { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
    backBtn:     { width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" },
    inputWrap:   { flex: 1, flexDirection: "row", alignItems: "center", minHeight: 48, borderRadius: 24, borderWidth: 1.5, borderColor: C.orange, backgroundColor: dark ? "#14171b" : C.surface, paddingHorizontal: 14 },
    input:       { flex: 1, color: C.text, fontSize: 15.5, marginLeft: 8, paddingVertical: 8 },
    sectionLabel:{ color: C.grey2, fontSize: 13, fontWeight: "700", marginHorizontal: 16, marginTop: 8, marginBottom: 6 },
    row:         { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
    rowIcon:     { width: 38, height: 38, borderRadius: 12, backgroundColor: C.orangeDim, alignItems: "center", justifyContent: "center" },
    rowTxt:      { color: C.text, fontSize: 15.5, fontWeight: "600" },
    rowSub:      { color: C.grey2, fontSize: 12, marginTop: 2 },
    rowEmoji:    { fontSize: 20 },
    empty:       { alignItems: "center", paddingHorizontal: 32, paddingTop: 40, gap: 6 },
    emptyTitle:  { color: C.text, fontSize: 16, fontWeight: "800" },
    emptySub:    { color: C.grey2, fontSize: 13, textAlign: "center", lineHeight: 19 },
    emptyBtn:    { marginTop: 12, backgroundColor: C.orange, borderRadius: 24, paddingHorizontal: 22, paddingVertical: 11 },
    emptyBtnTxt: { color: "#ffffff", fontWeight: "900", fontSize: 13.5 },
  });

  const jc = StyleSheet.create({
    card:          { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 12, marginBottom: 10 },
    avatar:        { width: 44, height: 44, borderRadius: 12 },
    avatarFallback:{ backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" },
    title:         { color: C.text, fontWeight: "800", fontSize: 14 },
    meta:          { color: C.grey2, fontSize: 11.5, marginTop: 2 },
    statusPill:    { borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
    statusTxt:     { fontSize: 11, fontWeight: "800" },
  });

  // ─── History tab styles ─────────────────────────────────────────────────
  const hs = StyleSheet.create({
    pageTitle:      { color: C.text, fontSize: 24, fontWeight: "900" },
    pageSub:        { color: C.grey2, fontSize: 13, marginTop: 2, marginBottom: 16 },
    backRow:        { flexDirection: "row", alignItems: "center", marginBottom: 14 },
    backTxt:        { color: C.orange, fontSize: 14, fontWeight: "800", marginLeft: 2 },

    monthRow:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 16 },
    monthLabelWrap: { flexDirection: "row", alignItems: "center" },
    monthLabelTxt:  { color: C.text, fontSize: 15, fontWeight: "800" },

    totalCard:      { backgroundColor: C.surface, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 18, marginBottom: 20 },
    totalCardLabel: { color: C.grey2, fontSize: 12.5, fontWeight: "700", marginBottom: 4 },
    totalCardAmount:{ color: C.text, fontSize: 28, fontWeight: "900" },
    totalCardMonth: { color: C.grey2, fontSize: 12, marginTop: 2 },
    totalCardIconWrap:{ width: 44, height: 44, borderRadius: 14, backgroundColor: C.orangeDim, alignItems: "center", justifyContent: "center" },
    changeChip:     { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6, marginTop: 14 },
    changeChipTxt:  { fontSize: 11.5, fontWeight: "800" },

    sectionLabel:   { color: C.text, fontSize: 16, fontWeight: "900", marginBottom: 12, marginTop: 4 },

    weeklyCard:     { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 20 },
    weekRow:        { flexDirection: "row", alignItems: "center", marginBottom: 14 },
    weekLabel:      { color: C.grey1, fontSize: 12, fontWeight: "700", width: 64 },
    weekBarTrack:   { flex: 1, height: 10, borderRadius: 5, backgroundColor: C.surface2, marginHorizontal: 10, overflow: "hidden" },
    weekBarFill:    { height: 10, borderRadius: 5, backgroundColor: C.orange },
    weekAmount:     { color: C.text, fontSize: 12.5, fontWeight: "800", width: 78, textAlign: "right" },

    emptyBox:       { alignItems: "center", backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingVertical: 34, gap: 10 },
    emptyBoxTitle:  { color: C.grey2, fontSize: 13.5, fontWeight: "700" },
    emptyTxt:       { color: C.grey2, fontSize: 13, textAlign: "center", paddingVertical: 24 },

    catRow:         { flexDirection: "row", alignItems: "center", backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 10 },
    catRowName:     { color: C.text, fontSize: 14.5, fontWeight: "800" },
    catRowCount:    { color: C.grey2, fontSize: 12, marginTop: 2 },
    catRowAmount:   { color: C.text, fontSize: 14.5, fontWeight: "800" },

    categoryTitle:  { color: C.text, fontSize: 20, fontWeight: "900" },
    categorySub:    { color: C.grey2, fontSize: 13, marginTop: 4, marginBottom: 18 },

    serviceRow:     { flexDirection: "row", alignItems: "center", backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 10 },
    serviceRowTitle:{ color: C.text, fontSize: 14, fontWeight: "800" },
    serviceRowMeta: { color: C.grey2, fontSize: 12, marginTop: 2 },
    serviceRowDate: { color: C.grey3, fontSize: 11, marginTop: 2 },
    serviceRowAmount:{ color: C.text, fontSize: 14, fontWeight: "800", marginBottom: 4 },

    serviceCard:    { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 18 },
    serviceTitle:   { color: C.text, fontSize: 18, fontWeight: "900", marginBottom: 8 },
    statusPill:     { alignSelf: "flex-start", borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 12 },
    statusPillTxt:  { fontSize: 11.5, fontWeight: "800" },
    infoRow:        { flexDirection: "row", alignItems: "center", marginBottom: 8 },
    infoTxt:        { color: C.grey1, fontSize: 13, marginLeft: 8 },

    expenseCard:    { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 18 },
    expenseRow:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
    expenseType:    { color: C.text, fontSize: 13.5, fontWeight: "700" },
    expenseMeta:    { color: C.grey2, fontSize: 11.5, marginTop: 2 },
    expenseAmount:  { color: C.text, fontSize: 14, fontWeight: "800" },
    totalRow:       { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 14 },
    totalLabel:     { color: C.text, fontSize: 15, fontWeight: "900" },
    totalAmount:    { color: C.orange, fontSize: 18, fontWeight: "900" },

    addManualBtn:   { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: C.orange, borderRadius: 16, paddingVertical: 14, marginBottom: 18 },
    addManualBtnTxt:{ color: "#ffffff", fontWeight: "900", fontSize: 14.5 },

    manualForm:     { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.orange, padding: 16, marginBottom: 18 },
    manualFormTitle:{ color: C.text, fontSize: 15.5, fontWeight: "900", marginBottom: 6 },
    manualFormHint: { color: C.grey2, fontSize: 12, lineHeight: 17, marginBottom: 14 },
    fieldLabel:     { color: C.grey1, fontSize: 12.5, fontWeight: "700", marginBottom: 6, marginTop: 10 },
    input:          { backgroundColor: C.surface2, borderRadius: 12, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 12, color: C.text, fontSize: 14 },
    methodRow:      { flexDirection: "row", gap: 8 },
    methodChip:     { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface2 },
    methodChipActive:{ backgroundColor: C.orangeDim, borderColor: C.orange },
    methodChipTxt:  { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
    methodChipTxtActive:{ color: C.orange },
    warningTxt:     { color: C.amber, fontSize: 11.5, lineHeight: 16, marginTop: 14, marginBottom: 4 },
    formBtnRow:     { flexDirection: "row", gap: 10, marginTop: 14 },
    cancelBtn:      { flex: 1, alignItems: "center", paddingVertical: 13, borderRadius: 14, borderWidth: 1, borderColor: C.border },
    cancelBtnTxt:   { color: C.grey1, fontWeight: "800", fontSize: 13.5 },
    saveBtn:        { flex: 1, alignItems: "center", paddingVertical: 13, borderRadius: 14, backgroundColor: C.orange },
    saveBtnTxt:     { color: "#ffffff", fontWeight: "900", fontSize: 13.5 },

    notesCard:      { backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 30 },
    notesTxt:       { color: C.grey1, fontSize: 13, lineHeight: 19 },
  });

  const pf = StyleSheet.create({
    card:           { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 8 },
    avatar:         { width: 54, height: 54, borderRadius: 27, backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
    avatarWrap:     { position: "relative" },
    avatarImg:      { width: 54, height: 54, borderRadius: 27 },
    avatarEditBadge:{ position: "absolute", bottom: -2, right: -2, width: 22, height: 22, borderRadius: 11, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: C.surface },
    name:           { color: C.text, fontSize: 17, fontWeight: "900" },
    role:           { color: C.green, fontSize: 12.5, fontWeight: "700", marginTop: 2 },
    emptySmall:     { color: C.grey2, fontSize: 13, marginHorizontal: 16, marginBottom: 8 },
    savedRow:       { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 12, marginBottom: 8 },
    savedName:      { color: C.text, fontWeight: "800", fontSize: 13.5, flex: 1 },
    savedCat:       { color: C.grey2, fontSize: 11.5 },
    menuRow:        { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 8 },
    menuTxt:        { color: C.grey1, fontSize: 14, fontWeight: "700", flex: 1 },
    logoutBtn:      { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 16, marginTop: 8 },
    logoutTxt:      { color: C.red, fontWeight: "800", fontSize: 14.5 },
  });

  const ov = StyleSheet.create({
    overlay: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: dark ? "#0a0a0a" : "#ffffff", elevation: 12 },
    // Search covers the whole screen (including the nav) so the keyboard and
    // suggestions get the full height.
    searchOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.bg, elevation: 30, zIndex: 30 },
  });

  // ─── Quick Access "See all" sheet header ──────────────────────────────
  const qs = StyleSheet.create({
    header:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: C.border },
    title:    { color: C.text, fontSize: 20, fontWeight: "900" },
    closeBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" },
  });

  const drawer = StyleSheet.create({
    backdrop:      { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 40 },
    panel:         { position: "absolute", top: 0, left: 0, bottom: 0, width: DRAWER_WIDTH, backgroundColor: C.surface, paddingHorizontal: 20, zIndex: 50, borderRightWidth: 1, borderRightColor: C.border, elevation: 24, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 4, height: 0 } },
    closeBtn:      { width: 32, height: 32, borderRadius: 16, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center", marginBottom: 10 },
    logo:          { color: C.orange, fontSize: 30, fontWeight: "900" },
    tagline:       { color: C.grey2, fontSize: 13, marginTop: 2 },
    item:          { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 13, paddingHorizontal: 10, borderRadius: 12, marginBottom: 2 },
    itemActive:    { backgroundColor: C.orangeDim },
    itemTxt:       { color: C.text, fontSize: 15, fontWeight: "700", flex: 1 },
    itemBadge:     { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
    itemBadgeTxt:  { color: "#ffffff", fontSize: 11, fontWeight: "900" },
    divider:       { height: 1, backgroundColor: C.border, marginVertical: 16 },
    profileRow:    { flexDirection: "row", alignItems: "center", gap: 12 },
    profileAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
    profileAvatarImg:{ width: 42, height: 42, borderRadius: 21 },
    profileName:   { color: C.text, fontSize: 15, fontWeight: "800" },
    profileRole:   { color: C.green, fontSize: 12, fontWeight: "700", marginTop: 1 },
    darkModeRow:   { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
    darkModeTxt:   { color: C.text, fontSize: 15, fontWeight: "700" },
    trustBox:      { flexDirection: "row", gap: 10, backgroundColor: C.greenDim, borderRadius: 16, borderWidth: 1, borderColor: "rgba(34,197,94,0.2)", padding: 14, marginTop: 20, marginBottom: 30 },
    trustIconWrap: { width: 28, height: 28, borderRadius: 14, backgroundColor: dark ? "#0d1f14" : "#ffffff", alignItems: "center", justifyContent: "center" },
    trustTitle:    { color: C.text, fontSize: 13.5, fontWeight: "800", marginBottom: 4 },
    trustSub:      { color: C.grey2, fontSize: 11.5, lineHeight: 16 },
  });

    // ─── Rating strip + "rate your artisan" card ─────────────────────────────
  const rt = StyleSheet.create({
    strip:      { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginTop: 14, backgroundColor: dark ? "#0f1216" : C.surface, borderRadius: 20, borderWidth: 1, borderColor: dark ? "#2a2e35" : C.border, paddingVertical: 12, paddingHorizontal: 12 },
    avatarRing: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: C.orange, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", overflow: "hidden", marginRight: 12 },
    avatarImg:  { width: "100%", height: "100%" },
    cell:       { flex: 1, alignItems: "center" },
    valRow:     { flexDirection: "row", alignItems: "center", gap: 6 },
    val:        { color: C.text, fontSize: 22, fontWeight: "900" },
    lbl:        { color: C.grey2, fontSize: 12.5, marginTop: 2 },
    divider:    { width: 1, height: 40, backgroundColor: C.border, marginHorizontal: 6 },
    rateCard:   { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 16, marginTop: 12, backgroundColor: "rgba(245,158,11,0.12)", borderRadius: 16, borderWidth: 1, borderColor: "rgba(245,158,11,0.4)", padding: 14 },
    rateIcon:   { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(245,158,11,0.18)", alignItems: "center", justifyContent: "center" },
    rateTitle:  { color: C.text, fontSize: 15, fontWeight: "800" },
    rateSub:    { color: C.grey2, fontSize: 12.5, marginTop: 2 },
  });

  return { s, nav, home, jc, hs, pf, ov, qs, drawer, so, rt };
}