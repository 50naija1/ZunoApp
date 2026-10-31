// screens/PromoPopup.tsx  (v4)
// Server-driven popup ads (image-only banners).
//
// What it does:
//  - Fetches active ads from /api/popup-ads/active and keeps the last good list on the device,
//    so a slow or failed request still shows a valid ad.
//  - Downloads the banner image BEFORE showing anything, so there is never an empty black card.
//  - Fades/scales in over a dimmed backdrop (about 240 ms, skipped if reduced motion is on).
//  - Only the X button closes it. Tapping the banner, empty space or the dim backdrop does nothing,
//    and the Android back button does not dismiss it.
//  - Real call-to-action: either a native button under the banner, or an invisible tap area placed
//    exactly over a button printed on the banner (position stored as percentages of the image).
//  - Links open in the phone's own browser. If the phone has no usable browser, the page opens in an
//    in-app browser window instead, so the button always works. If all fails, a message is shown.
//  - One ad per app launch per audience; frequency is controlled by "max shows per day" in admin.
//
// Standalone: never throws, never blocks the dashboard. If anything fails, it shows nothing.

import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  Animated,
  Easing,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// In-app browser window (used only when the phone has no browser app). Loaded safely.
let WebViewComp: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  WebViewComp = require("react-native-webview").WebView;
} catch {}

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";
const SEEN_KEY = "zuno_popup_seen_v1";
const CACHE_KEY = "zuno_popup_cache_v2_";
const CACHE_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000; // ignore a saved list older than 3 days
const SHOW_DELAY_MS = 2000;      // pause after the dashboard is ready
const FETCH_TIMEOUT_MS = 3500;   // then fall back to the saved list
const IMAGE_TIMEOUT_MS = 8000;   // skip an ad whose image will not download
const RENDER_TIMEOUT_MS = 6000;  // safety: if the image never renders, close quietly

type ActionType = "none" | "link" | "screen" | "whatsapp" | "call";
type Ad = {
  id: number;
  image_url: string;
  action_type: ActionType;
  action_value: string | null;
  max_per_day: number;
  priority: number;
  end_date?: string | null;
  cta_label?: string | null;
  cta_mode?: "button" | "overlay";
  cta_x?: number | null;
  cta_y?: number | null;
  cta_w?: number | null;
  cta_h?: number | null;
};
type ReadyAd = Ad & { ratio: number };
type Props = {
  audience: "customer" | "artisan";
  enabled: boolean;
  onNavigate?: (screen: string) => void;
};
type SeenMap = Record<string, { day: string; count: number }>;

// One popup per app launch, per audience.
const shown: Record<string, boolean> = {};

// ─── small helpers ───────────────────────────────────────────────────────────
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const imgUrl = (u: string) => (u.startsWith("http") ? u : `${ORIGIN}${u}`);

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>(resolve => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then(v => { clearTimeout(t); resolve(v); }).catch(() => { clearTimeout(t); resolve(fallback); });
  });
}

// Downloads into the device's image cache. Resolves instantly when already cached.
const prefetchImage = (url: string) => withTimeout(Image.prefetch(url), IMAGE_TIMEOUT_MS, false);

// Real pixel ratio (width / height), used to size the banner and place the tap area.
const imageRatio = (url: string) =>
  withTimeout(
    new Promise<number>(resolve => {
      Image.getSize(url, (w, h) => resolve(w > 0 && h > 0 ? w / h : 0), () => resolve(0));
    }),
    4000,
    0
  );

async function loadSeen(): Promise<SeenMap> {
  try {
    const raw = await AsyncStorage.getItem(SEEN_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
function saveSeen(m: SeenMap) {
  AsyncStorage.setItem(SEEN_KEY, JSON.stringify(m)).catch(() => {});
}

async function fetchAds(audience: string): Promise<Ad[] | null> {
  try {
    const res = await fetch(`${API}/popup-ads/active?audience=${audience}`);
    const data = await res.json();
    return data?.success && Array.isArray(data.ads) ? (data.ads as Ad[]) : null;
  } catch {
    return null;
  }
}
async function readCache(audience: string): Promise<Ad[]> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY + audience);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - Number(parsed.t) > CACHE_MAX_AGE_MS || !Array.isArray(parsed.ads)) return [];
    return parsed.ads as Ad[];
  } catch {
    return [];
  }
}

// Validate the destination before running anything.
function validAction(ad: Ad): boolean {
  const v = String(ad.action_value || "").trim();
  switch (ad.action_type) {
    case "link":     return /^https?:\/\/\S+$/i.test(v);
    case "screen":   return /^[a-z0-9_\-\/]+$/i.test(v);
    case "whatsapp": return /^\d{8,15}$/.test(v.replace(/\D/g, ""));
    case "call":     return /^\+?\d{6,15}$/.test(v.replace(/[\s-]/g, ""));
    default:         return false;
  }
}
function overlayOk(ad: Ad): boolean {
  const { cta_x: x, cta_y: y, cta_w: w, cta_h: h } = ad;
  return (
    typeof x === "number" && typeof y === "number" && typeof w === "number" && typeof h === "number" &&
    w >= 3 && h >= 3 && x >= 0 && y >= 0 && x + w <= 100.5 && y + h <= 100.5
  );
}
const DEFAULT_LABEL: Record<string, string> = {
  link: "Learn more",
  screen: "Open",
  whatsapp: "Chat on WhatsApp",
  call: "Call now",
};
function eligible(ad: Ad, seen: SeenMap, day: string): boolean {
  if (ad.end_date && ad.end_date < day) return false; // a saved ad may have ended since
  const s = seen[String(ad.id)];
  if (!s) return true;
  return !(s.day === day && s.count >= (ad.max_per_day || 1));
}

// ─── component ───────────────────────────────────────────────────────────────
export default function PromoPopup({ audience, enabled, onNavigate }: Props) {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [ad, setAd] = useState<ReadyAd | null>(null);
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [webUrl, setWebUrl] = useState<string | null>(null);

  const progress = useRef(new Animated.Value(0)).current;
  const seenRef = useRef<SeenMap>({});
  const loadedRef = useRef(false);
  const tappedRef = useRef(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  // Only show while this screen is the focused tab.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );

  const active = enabled && focused;

  // Prepare in the background, then show once everything is ready.
  useEffect(() => {
    if (!active || shown[audience]) return;
    let cancelled = false;
    (async () => {
      try {
        const delay = new Promise<void>(r => setTimeout(r, SHOW_DELAY_MS));
        const cachedPromise = readCache(audience);

        const fresh = await withTimeout(fetchAds(audience), FETCH_TIMEOUT_MS, null);
        if (fresh) {
          AsyncStorage.setItem(CACHE_KEY + audience, JSON.stringify({ t: Date.now(), ads: fresh })).catch(() => {});
        }
        const source = fresh ?? (await cachedPromise); // network failed -> last good list

        const seen = await loadSeen();
        seenRef.current = seen;
        const day = today();
        const candidates = source.filter(a => eligible(a, seen, day));

        let chosen: ReadyAd | null = null;
        for (const a of candidates) {
          if (cancelled) return;
          const url = imgUrl(a.image_url);
          if (!(await prefetchImage(url))) continue; // could not download: try the next ad
          const ratio = await imageRatio(url);
          if (!ratio) continue;
          chosen = { ...a, ratio };
          break;
        }

        await delay;
        if (cancelled || !chosen || shown[audience]) return;
        shown[audience] = true;
        loadedRef.current = false;
        tappedRef.current = false;
        progress.setValue(0);
        setAd(chosen);
        setVisible(true);
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [active, audience, progress]);

  // Safety net: if the image never renders, close quietly instead of leaving a stuck layer.
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      if (!loadedRef.current) setVisible(false);
    }, RENDER_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [visible]);

  // Image is decoded and on screen: count the view and animate in (together with the backdrop).
  const onImageLoaded = () => {
    if (loadedRef.current || !ad) return;
    loadedRef.current = true;

    const key = String(ad.id);
    const day = today();
    const cur = seenRef.current[key];
    seenRef.current[key] = { day, count: cur && cur.day === day ? cur.count + 1 : 1 };
    saveSeen(seenRef.current);
    fetch(`${API}/popup-ads/${ad.id}/view`, { method: "POST" }).catch(() => {});

    Animated.timing(progress, {
      toValue: 1,
      duration: reduceMotion ? 0 : 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };
  const onImageFailed = () => setVisible(false); // never show a broken image

  const close = () => setVisible(false);

  const failedToOpen = (detail?: string) => {
    Alert.alert(
      "Could not open this link",
      __DEV__ && detail ? detail : "Please try again later."
    );
  };

  const runAction = async (a: Ad) => {
    const v = String(a.action_value || "").trim();
    if (!validAction(a)) {
      failedToOpen(`Invalid destination: ${a.action_type} "${v}"`);
      return;
    }
    try {
      if (a.action_type === "link") {
        // 1) the phone's own browser (Chrome etc.)  2) Chrome custom tab  3) in-app browser window
        try {
          await Linking.openURL(v);
        } catch {
          try {
            await WebBrowser.openBrowserAsync(v);
          } catch {
            if (WebViewComp) setWebUrl(v);
            else throw new Error("This phone has no browser app to open the link.");
          }
        }
      } else if (a.action_type === "screen") {
        onNavigate?.(v);
      } else if (a.action_type === "whatsapp") {
        await Linking.openURL(`https://wa.me/${v.replace(/\D/g, "")}`);
      } else if (a.action_type === "call") {
        await Linking.openURL(`tel:${v.replace(/[\s-]/g, "")}`);
      }
    } catch (e: any) {
      failedToOpen(String(e?.message || e));
    }
  };

  // The only thing besides X that can leave the popup. Runs once per popup.
  const onCta = () => {
    if (!ad || tappedRef.current) return;
    tappedRef.current = true;
    fetch(`${API}/popup-ads/${ad.id}/click`, { method: "POST" }).catch(() => {});
    const current = ad;
    if (current.action_type === "screen") {
      // An app screen must open AFTER the popup is gone.
      setVisible(false);
      setTimeout(() => runAction(current), 350);
    } else {
      // Links, WhatsApp and calls: start them first, then close the popup.
      runAction(current).finally(() => setVisible(false));
    }
  };

  // In-app browser window (fallback). Only the X closes it.
  if (webUrl && WebViewComp) {
    const WV = WebViewComp;
    return (
      <Modal visible animationType="slide" onRequestClose={() => setWebUrl(null)}>
        <View style={[s.webWrap, { paddingTop: insets.top }]}>
          <View style={s.webBar}>
            <TouchableOpacity
              onPress={() => setWebUrl(null)}
              style={s.webClose}
              accessibilityRole="button"
              accessibilityLabel="Close page"
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={22} color="#ffffff" />
            </TouchableOpacity>
            <Text style={s.webUrl} numberOfLines={1}>{webUrl}</Text>
          </View>
          <WV
            source={{ uri: webUrl }}
            style={{ flex: 1, backgroundColor: "#ffffff" }}
            startInLoadingState
            onShouldStartLoadWithRequest={(r: any) => /^https?:\/\//i.test(String(r?.url || ""))}
          />
        </View>
      </Modal>
    );
  }

  if (!visible || !ad) return null;

  const hasCta = ad.action_type !== "none" && validAction(ad);
  const useOverlay = hasCta && ad.cta_mode === "overlay" && overlayOk(ad);
  const useButton = hasCta && !useOverlay;
  const label = (ad.cta_label || "").trim() || DEFAULT_LABEL[ad.action_type] || "Open";

  // Size the banner at its real proportions so nothing is cropped and the tap area lines up.
  const buttonSpace = useButton ? 76 : 0;
  const maxImgH = Math.max(240, H - 150 - buttonSpace);
  let imgW = Math.min(W - 40, 400);
  let imgH = imgW / ad.ratio;
  if (imgH > maxImgH) {
    imgH = maxImgH;
    imgW = imgH * ad.ratio;
  }

  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: reduceMotion ? [1, 1] : [0.94, 1],
  });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {}} // Android back must not dismiss: only X or the CTA
    >
      <Animated.View style={[s.backdrop, { opacity: progress }]}>
        <Animated.View style={[s.card, { width: imgW, opacity: progress, transform: [{ scale }] }]}>
          <View style={{ width: imgW, height: imgH }}>
            <Image
              source={{ uri: imgUrl(ad.image_url) }}
              style={{ width: imgW, height: imgH }}
              resizeMode="cover"
              fadeDuration={0}
              onLoad={onImageLoaded}
              onError={onImageFailed}
            />

            {useOverlay && (
              <Pressable
                onPress={onCta}
                accessibilityRole="button"
                accessibilityLabel={label}
                style={({ pressed }) => [
                  s.target,
                  {
                    left: (imgW * (ad.cta_x as number)) / 100,
                    top: (imgH * (ad.cta_y as number)) / 100,
                    width: (imgW * (ad.cta_w as number)) / 100,
                    height: (imgH * (ad.cta_h as number)) / 100,
                  },
                  pressed && s.targetPressed,
                ]}
              />
            )}

            <TouchableOpacity
              style={s.x}
              onPress={close}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Close advertisement"
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="close" size={20} color="#ffffff" />
            </TouchableOpacity>
          </View>

          {useButton && (
            <View style={s.btnWrap}>
              <TouchableOpacity
                style={s.btn}
                onPress={onCta}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={label}
              >
                <Text style={s.btnTxt} numberOfLines={1}>{label}</Text>
                <Ionicons name="arrow-forward" size={18} color="#ffffff" />
              </TouchableOpacity>
            </View>
          )}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.74)",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: "#101012",
  },
  x: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },
  target: {
    position: "absolute",
    borderRadius: 14,
    backgroundColor: "transparent",
  },
  targetPressed: {
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  btnWrap: { padding: 12 },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#f97316",
  },
  btnTxt: { color: "#ffffff", fontSize: 16, fontWeight: "800" },
  webWrap: { flex: 1, backgroundColor: "#101012" },
  webBar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 12,
    backgroundColor: "#101012",
  },
  webClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  webUrl: { flex: 1, color: "#A0A8B7", fontSize: 13 },
});