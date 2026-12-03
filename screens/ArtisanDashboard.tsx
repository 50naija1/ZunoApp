// screens/ArtisanDashboard.tsx
// Premium artisan workspace — ONE continuous vertical scroll.
// Order: header → profile card → Zuno Boost → Quick Access (horizontal) →
// Featured Artisan → Promote Another Service.
// All logic (sockets, beep, availability, snooze, bookings, promotions, missed
// jobs, location) is carried over unchanged from the old dashboard that lived
// inside app/(tabs)/artisan.tsx. Only layout + styling are new.

import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PremiumGateModal from "../components/PremiumGateModal";
import RatingPopup from "../components/RatingPopup";
import { useAuth } from "../services/context";
import { registerChatRequestHandler, setupNotificationListeners, setupPushNotifications } from "../services/notificationService";
import { usePremiumPlan } from "../services/premiumPlan";
import { startRingtone, stopRingtone } from "../services/ringtone";
import { socketService } from "../services/socketService";
import { useRatingPrompt } from "../services/useRatingPrompt";
import AdvertiseScreen from "./advertise";
import AskZunoBar from "./ArtisanZuno/AskZunoBar";
import ChatRequestScreen from "./ChatRequestScreen";
import InviteEarnScreen from "./InviteEarnScreen";
import MissedJobsScreen, { MissedJobsCard } from "./MissedJobsScreen";
import MyAdsScreen from "./MyAdsScreen";
import PerformanceScreen from "./PerformanceScreen";
import PromoPopup from "./PromoPopup";
import PromoteServiceScreen from "./PromoteServiceScreen";
import SettingsScreen from "./SettingsScreen";

const API = "https://zuno.ng/api";
const ADMIN_WA = "2348144202404"; // used by the booking accept flow

// Optional hero photo for the promo card (worker on the right side).
// Add a transparent PNG to your assets and set it here, e.g.
//   const HERO_IMG: any = require("../assets/images/artisan-hero.png");
// Leave as null and the card uses a clean icon treatment instead.
const HERO_IMG: any = null;

// ─── Design tokens ────────────────────────────────────────────────────────────
// ORANGE = brand/primary action · GREEN = online/success · GOLD = premium/rating
// PURPLE = featured/analytics · BLUE = communication. Everything else neutral.
const C = {
  bg:        "#090B10",
  surface:   "#11141B",
  surface2:  "#171B24",
  line:      "rgba(255,255,255,0.07)",
  lineHi:    "rgba(255,255,255,0.13)",
  text:      "#F5F7FA",
  soft:      "#A0A8B7",
  dim:       "#667085",
  orange:    "#FF6B00",
  orangeBg:  "rgba(255,107,0,0.14)",
  orangeLine:"rgba(255,107,0,0.35)",
  green:     "#22C55E",
  greenBg:   "rgba(34,197,94,0.12)",
  gold:      "#FFB800",
  goldBg:    "rgba(255,184,0,0.12)",
  goldLine:  "rgba(255,184,0,0.35)",
  purple:    "#8B5CF6",
  purpleSoft:"#A78BFA",
  purpleBg:  "rgba(139,92,246,0.14)",
  blue:      "#3B82F6",
  blueBg:    "rgba(59,130,246,0.14)",
  red:       "#EF4444",
  redBg:     "rgba(239,68,68,0.12)",
};
const R = 18; // the ONE card radius used across the dashboard

// ─── Helpers ──────────────────────────────────────────────────────────────────
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>(r => setTimeout(() => r(null), ms))]);
}

// Neighbourhood name from OpenStreetMap (same method as the customer dashboard).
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

async function playBeep() {
  startRingtone();
}
// ─── Small UI primitives ──────────────────────────────────────────────────────
// Press: fast, subtle press-scale feedback for every tappable card/button.
function Press({ onPress, style, wrapStyle, fill, disabled, children }: any) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.timing(scale, { toValue: v, duration: 90, useNativeDriver: true }).start();
  return (
    <Pressable onPress={onPress} disabled={disabled} onPressIn={() => to(0.97)} onPressOut={() => to(1)} style={wrapStyle}>
      <Animated.View style={[fill && { flex: 1 }, style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

// PulseDot: soft pulsing ring — used only for the live "Online" state.
function PulseDot({ color, active = true, size = 9 }: { color: string; active?: boolean; size?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) { a.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(a, { toValue: 1, duration: 1500, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [active]);
  const box = size * 2.6;
  return (
    <View style={{ width: box, height: box, alignItems: "center", justifyContent: "center" }}>
      {active && (
        <Animated.View
          style={{
            position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: color,
            opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
            transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
          }}
        />
      )}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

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

function SectionHeader({ title, sub, right }: { title: string; sub?: string; right?: any }) {
  return (
    <View style={st.secHead}>
      <View style={{ flex: 1 }}>
        <Text style={st.secTitle}>{title}</Text>
        {!!sub && <Text style={st.secSub}>{sub}</Text>}
      </View>
      {right}
    </View>
  );
}

// OnlineToggle: simple, highly visible ON/OFF pill. Tapping flips availability
// immediately (green = online, grey = offline).
function OnlineToggle({ online, busy, onPress }: { online: boolean; busy?: boolean; onPress: () => void }) {
  const tint = useRef(new Animated.Value(online ? 1 : 0)).current; // colour (JS driver)
  const pop  = useRef(new Animated.Value(1)).current;              // knob pop (native driver)
  useEffect(() => {
    Animated.timing(tint, { toValue: online ? 1 : 0, duration: 220, useNativeDriver: false }).start();
    Animated.sequence([
      Animated.timing(pop, { toValue: 0.82, duration: 80, useNativeDriver: true }),
      Animated.spring(pop, { toValue: 1, friction: 5, useNativeDriver: true }),
    ]).start();
  }, [online]);
  const bg     = tint.interpolate({ inputRange: [0, 1], outputRange: ["#242833", C.green] });
  const border = tint.interpolate({ inputRange: [0, 1], outputRange: ["rgba(255,255,255,0.12)", "rgba(255,255,255,0.28)"] });
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      hitSlop={6}
      accessibilityRole="switch"
      accessibilityState={{ checked: online, busy: !!busy }}
      accessibilityLabel={online ? "Online. Tap to go offline" : "Offline. Tap to go online"}
      style={{ opacity: busy ? 0.7 : 1 }}
    >
      <Animated.View style={[st.toggle, { backgroundColor: bg, borderColor: border }]}>
        <View style={[st.toggleRow, !online && { flexDirection: "row-reverse" }]}>
          <Animated.View style={[st.knob, !online && st.knobOff, { transform: [{ scale: pop }] }]} />
          <Text style={[st.toggleTxt, !online && { color: C.soft }]}>{online ? "Online" : "Offline"}</Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

// QuickTile: one card in the horizontal Quick Access carousel.
function QuickTile({ item, width }: any) {
  return (
    <Press onPress={item.onPress} wrapStyle={{ width }} style={st.qTile}>
      <View style={[st.qIcon, { backgroundColor: item.tint + "22" }]}>
        <Ionicons name={item.icon} size={22} color={item.tint} />
        {item.badge > 0 && (
          <View style={st.qBadge}><Text style={st.qBadgeTxt}>{item.badge > 9 ? "9+" : item.badge}</Text></View>
        )}
      </View>
      <Text style={st.qLabel} numberOfLines={2}>{item.title}</Text>
    </Press>
  );
}

// ─── Availability Sheet ───────────────────────────────────────────────────────
// Opens from the "Available for jobs" chip. Keeps Snooze / Go Offline without a
// second Availability card on the dashboard.
function AvailabilitySheet({ visible, online, activeSnooze, onClose, onSnooze, onGoOffline, onGoOnline }: any) {
  const status = online
    ? "You are online — receiving job alerts"
    : activeSnooze ? `Snoozed ${activeSnooze}hr — auto-resumes` : "You are offline";
  const rows = online
    ? [
        { key: "s1",  icon: "pause-circle-outline", tint: C.soft,  title: "Snooze for 1 hour",  sub: "Pause alerts, resumes automatically", act: () => onSnooze(1) },
        { key: "s3",  icon: "pause-circle-outline", tint: C.soft,  title: "Snooze for 3 hours", sub: "Pause alerts, resumes automatically", act: () => onSnooze(3) },
        { key: "off", icon: "power",                tint: C.red,   title: "Go offline",         sub: "Stop receiving job alerts",           act: onGoOffline },
      ]
    : [
        { key: "on",  icon: "flash",                tint: C.green, title: "Go online",          sub: "Start receiving job alerts",          act: onGoOnline },
      ];
  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose} statusBarTranslucent>
      <TouchableOpacity style={sm.overlay} activeOpacity={1} onPress={onClose}>
        <View style={sm.sheet}>
          <View style={sm.sheetHandle} />
          <Text style={sm.sheetHead}>Availability</Text>
          <Text style={sm.sheetStatus}>{status}</Text>
          {rows.map((r, i) => (
            <TouchableOpacity
              key={r.key}
              style={[sm.item, i === rows.length - 1 && { borderBottomWidth: 0 }]}
              activeOpacity={0.75}
              onPress={() => { onClose(); r.act(); }}>
              <View style={[sm.iconBox, { backgroundColor: r.tint + "22" }]}>
                <Ionicons name={r.icon as any} size={22} color={r.tint} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={sm.itemLabel}>{r.title}</Text>
                <Text style={sm.itemSub}>{r.sub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={C.dim} />
            </TouchableOpacity>
          ))}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── Quick Access "See all" Sheet ─────────────────────────────────────────────
function QuickAccessSheet({ visible, items, onClose }: any) {
  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose} statusBarTranslucent>
      <TouchableOpacity style={sm.overlay} activeOpacity={1} onPress={onClose}>
        <View style={sm.sheet}>
          <View style={sm.sheetHandle} />
          <Text style={sm.sheetHead}>All tools</Text>
          <ScrollView style={{ maxHeight: 440 }} showsVerticalScrollIndicator={false}>
            {items.map((it: any, i: number) => (
              <TouchableOpacity
                key={it.id}
                style={[sm.item, i === items.length - 1 && { borderBottomWidth: 0 }]}
                activeOpacity={0.75}
                onPress={() => { onClose(); it.onPress(); }}>
                <View style={[sm.iconBox, { backgroundColor: it.tint + "22" }]}>
                  <Ionicons name={it.icon} size={22} color={it.tint} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={sm.itemLabel}>{it.title}</Text>
                  <Text style={sm.itemSub}>{it.sub}</Text>
                </View>
                {it.badge > 0 && (
                  <View style={st.qBadgeInline}><Text style={st.qBadgeTxt}>{it.badge > 9 ? "9+" : it.badge}</Text></View>
                )}
                <Ionicons name="chevron-forward" size={16} color={C.dim} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── Job Alert Popup ──────────────────────────────────────────────────────────
function JobAlertPopup({ job, onAccept, onDecline, isBasic, onUpgrade }: { job: any; onAccept: () => void; onDecline: () => void; isBasic?: boolean; onUpgrade?: () => void }) {
  // Anchored to the server's real dispatch-time expiry when available
  // (job.alert_expires_at), so a late-joining artisan sees correct
  // remaining time instead of a fresh 10:00 — falls back to a flat 600s
  // only if the payload doesn't carry one (older shape).
  const computeSecondsLeft = () => {
    if (job?.alert_expires_at) {
      const diff = Math.floor((new Date(job.alert_expires_at).getTime() - Date.now()) / 1000);
      return diff > 0 ? diff : 0;
    }
    return 600;
  };
  const [secondsLeft, setSecondsLeft] = useState(computeSecondsLeft);
  const scaleAnim   = useRef(new Animated.Value(0.85)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim,   { toValue: 1, useNativeDriver: true, tension: 120, friction: 8 }),
      Animated.timing(opacityAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      setSecondsLeft(computeSecondsLeft());
    }, 1000);
    return () => clearInterval(t);
  }, [job?.alert_expires_at]);

  useEffect(() => {
    if (secondsLeft === 0) {
      onDecline();
    }
  }, [secondsLeft]);

  const mins        = Math.floor(secondsLeft / 60);
  const secs        = secondsLeft % 60;
  const timeStr     = `${mins}:${secs.toString().padStart(2, "0")}`;
  const urgentColor = secondsLeft < 60 ? C.red : C.orange;

  return (
    <Modal transparent animationType="none" statusBarTranslucent>
      <View style={pp.overlay}>
        <Animated.View style={[pp.card, { transform: [{ scale: scaleAnim }], opacity: opacityAnim }]}>
          <View style={pp.header}>
            <View style={pp.headerLeft}>
              <View style={pp.bellIcon}><Ionicons name="notifications" size={20} color={C.orange} /></View>
              <View>
                <Text style={pp.headerTag}>PREMIUM JOB ALERT</Text>
                <Text style={pp.headerTitle}>New job near you</Text>
                <Text style={pp.headerSub}>Alert repeating until accepted</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onDecline} style={pp.closeBtn}>
              <Ionicons name="close" size={18} color={C.soft} />
            </TouchableOpacity>
          </View>
          <View style={pp.grid}>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>Service</Text>
              <Text style={pp.gridValue}>{job.category || job.title || "New Job"}</Text>
            </View>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>Location</Text>
              <Text style={pp.gridValue}>{job.lga || job.location || "Lagos"}</Text>
            </View>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>Distance</Text>
              <Text style={pp.gridValue}>
                {job.distance_km != null ? `${Number(job.distance_km).toFixed(1)} km` : (job.distance || "Nearby")}
              </Text>
            </View>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>Budget</Text>
              <Text style={[pp.gridValue, { color: C.green }]}>₦{Number(job.budget || 0).toLocaleString()}</Text>
            </View>
          </View>
          <View style={pp.timerRow}>
            <Ionicons name="time-outline" size={14} color={urgentColor} />
            <Text style={[pp.timerText, { color: urgentColor }]}>{"  "}Expires in {timeStr}</Text>
          </View>
          <View style={pp.btnRow}>
            <TouchableOpacity
              style={[pp.acceptBtn, isBasic && { backgroundColor: C.orange }]}
              onPress={isBasic ? onUpgrade : onAccept}
              activeOpacity={0.85}>
              <Ionicons name={isBasic ? "lock-closed" : "checkmark-circle"} size={20} color="#fff" />
              <Text style={pp.acceptBtnTxt}>{isBasic ? " Upgrade to accept" : " Accept job"}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={pp.declineBtn} onPress={onDecline} activeOpacity={0.85}>
              <Ionicons name="close" size={16} color={C.red} />
              <Text style={pp.declineBtnTxt}> Decline</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Accepted Job Card ────────────────────────────────────────────────────────
function AcceptedJobCard({ clientName, jobTitle, onDismiss, onChat }: {
  clientName: string; jobTitle: string; onDismiss: () => void; onChat: () => void;
}) {
  const [minutesLeft, setMinutesLeft] = useState(60);

  useEffect(() => {
    const t = setInterval(() => {
      setMinutesLeft(m => { if (m <= 1) { clearInterval(t); onDismiss(); return 0; } return m - 1; });
    }, 60000);
    return () => clearInterval(t);
  }, []);

  return (
    <View style={[st.block, ac.card]}>
      <View style={ac.cardTop}>
        <View style={ac.iconBox}><Ionicons name="checkmark-circle" size={22} color={C.green} /></View>
        <View style={{ flex: 1 }}>
          <Text style={ac.cardTitle}>Job accepted</Text>
          <Text style={ac.cardSub}>{jobTitle}</Text>
        </View>
        <TouchableOpacity onPress={onDismiss} style={ac.closeBtn}>
          <Ionicons name="close" size={16} color={C.dim} />
        </TouchableOpacity>
      </View>

      <View style={ac.clientRow}>
        <View style={ac.clientAvatar}><Ionicons name="person" size={16} color={C.green} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={ac.clientLabel}>CLIENT</Text>
          <Text style={ac.clientNameTxt} numberOfLines={1}>{clientName}</Text>
        </View>
      </View>

      <TouchableOpacity style={ac.chatBtn} onPress={onChat} activeOpacity={0.85}>
        <View style={ac.chatIconWrap}>
          <Ionicons name="chatbubble-ellipses" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={ac.chatBtnTxt}>Chat with client</Text>
          <Text style={ac.chatBtnSub}>Message safely, right in the app</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="rgba(255,255,255,0.85)" />
      </TouchableOpacity>

      <View style={ac.footNote}>
        <Ionicons name="shield-checkmark-outline" size={12} color={C.dim} />
        <Text style={ac.footNoteTxt}>{"  "}All communication for this job stays in Zuno chat</Text>
      </View>
    </View>
  );
}

// ─── Featured Artisan Card (promotion management + analytics) ────────────────
function FaHead({ right, children }: { right?: any; children?: any }) {
  return (
    <View style={fa.head}>
      <View style={fa.crown}><MaterialCommunityIcons name="crown" size={22} color={C.gold} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={fa.title}>FEATURED ARTISAN</Text>
        {children}
      </View>
      {right}
    </View>
  );
}

function Metric({ icon, value, label, stacked }: { icon: string; value: any; label: string; stacked: boolean }) {
  return (
    <View style={[fa.metric, stacked && fa.metricStacked]}>
      <View style={fa.metricIcon}><Ionicons name={icon as any} size={15} color={C.purpleSoft} /></View>
      <View style={stacked ? { alignItems: "center" } : { flex: 1 }}>
        <Text style={fa.metricNum}>{value}</Text>
        <Text style={[fa.metricLbl, stacked && { textAlign: "center" }]} numberOfLines={2}>{label}</Text>
      </View>
    </View>
  );
}

function FeaturedArtisanCard({ promotion, loading, onPromote, onViewPerformance }: { promotion: any; loading: boolean; onPromote: () => void; onViewPerformance: () => void }) {
  const { width } = useWindowDimensions();
  const stacked = width < 380; // small phones: icon above number so labels never clip

  if (loading) {
    return (
      <View style={[st.block, fa.card, { alignItems: "center", paddingVertical: 26 }]}>
        <ActivityIndicator color={C.purpleSoft} />
      </View>
    );
  }

  if (!promotion) {
    return (
      <View style={[st.block, fa.card]}>
        <FaHead>
          <View style={fa.statusRow}>
            <View style={[fa.dot, { backgroundColor: C.red }]} />
            <Text style={[fa.statusTxt, { color: C.red }]}>Not active</Text>
          </View>
        </FaHead>
        <Text style={fa.sub}>Appear in front of customers searching for your services.</Text>
        <Press onPress={onPromote} style={fa.btnFill}>
          <Text style={fa.btnFillTxt}>Promote my profile</Text>
        </Press>
      </View>
    );
  }

  if (promotion.payment_status === "pending_verification") {
    return (
      <View style={[st.block, fa.card]}>
        <FaHead>
          <View style={fa.statusRow}>
            <View style={[fa.dot, { backgroundColor: "#EAB308" }]} />
            <Text style={[fa.statusTxt, { color: "#EAB308" }]}>Payment verification pending</Text>
          </View>
        </FaHead>
        <Text style={fa.sub}>Your payment has been submitted and is waiting for verification.</Text>
      </View>
    );
  }

  if (promotion.status === "active" && promotion.payment_status === "successful") {
    const expiresDate = promotion.expires_at ? new Date(promotion.expires_at) : null;
    const daysLeft = expiresDate ? Math.max(0, Math.ceil((expiresDate.getTime() - Date.now()) / 86400000)) : null;
    const a = promotion.analytics || {};
    return (
      <View style={[st.block, fa.card]}>
        <FaHead
          right={daysLeft !== null ? (
            <View style={fa.daysBadge}>
              <Text style={fa.daysBadgeTxt}>{daysLeft}</Text>
              <Text style={fa.daysBadgeLbl}>{daysLeft === 1 ? "Day left" : "Days left"}</Text>
            </View>
          ) : undefined}
        >
          <View style={fa.statusRow}>
            <PulseDot color={C.green} size={7} />
            <Text style={[fa.statusTxt, { color: C.green }]}>Active</Text>
          </View>
          <Text style={fa.meta} numberOfLines={1}>{promotion.category} • {promotion.lga}</Text>
          {expiresDate && (
            <Text style={fa.expires} numberOfLines={1}>
              Expires on {expiresDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
            </Text>
          )}
        </FaHead>
        <View style={fa.metrics}>
          <Metric stacked={stacked} icon="eye-outline"          value={a.profile_views ?? 0}  label="Profile views" />
          <Metric stacked={stacked} icon="chatbubble-outline"   value={a.chat_clicks ?? 0}    label="Chat clicks" />
          <Metric stacked={stacked} icon="briefcase-outline"    value={a.job_enquiries ?? 0}  label="Job enquiries" />
        </View>
        <View style={fa.btnRow}>
          <Press onPress={onViewPerformance} wrapStyle={{ flex: 1.2 }} style={fa.btnGhost}>
            <Ionicons name="stats-chart" size={14} color={C.purpleSoft} />
            <Text style={fa.btnGhostTxt} numberOfLines={1}>View Performance</Text>
          </Press>
          <Press onPress={onPromote} wrapStyle={{ flex: 1 }} style={fa.btnFill}>
            <Ionicons name="refresh" size={16} color="#fff" />
            <Text style={fa.btnFillTxt} numberOfLines={1}>Renew Now</Text>
          </Press>
        </View>
      </View>
    );
  }

  return (
    <View style={[st.block, fa.card]}>
      <FaHead>
        <View style={fa.statusRow}>
          <View style={[fa.dot, { backgroundColor: "#666" }]} />
          <Text style={[fa.statusTxt, { color: C.soft }]}>
            {promotion.payment_status === "rejected" ? "Payment could not be verified" : "Promotion expired"}
          </Text>
        </View>
      </FaHead>
      <Press onPress={onPromote} style={fa.btnFill}>
        <Text style={fa.btnFillTxt}>{promotion.payment_status === "rejected" ? "Try again" : "Promote again"}</Text>
      </Press>
    </View>
  );
}

// ─── Notification Bell Dropdown ───────────────────────────────────────────────
// Shows BOTH job alerts and booking-request alerts. Tapping a booking alert
// reopens the Accept/Decline modal via onBookingTap.
function NotificationBell({ alerts, onClose, onBookingTap }: { alerts: any[]; onClose: () => void; onBookingTap: (booking: any) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <TouchableOpacity style={nb.overlay} activeOpacity={1} onPress={onClose}>
        <View style={[nb.dropdown, { top: insets.top + 64 }]}>
          <View style={nb.header}>
            <Text style={nb.headerTxt}>Notifications</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={20} color={C.soft} /></TouchableOpacity>
          </View>
          {alerts.length === 0 ? (
            <View style={nb.empty}>
              <Ionicons name="notifications-off-outline" size={30} color={C.dim} />
              <Text style={nb.emptyTxt}>No notifications yet</Text>
            </View>
          ) : (
            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {alerts.slice(0, 10).map((a, i) => {
                const isBooking = a.type === "booking";
                return (
                  <TouchableOpacity
                    key={a.id ?? i}
                    style={nb.item}
                    activeOpacity={isBooking ? 0.7 : 1}
                    disabled={!isBooking}
                    onPress={isBooking ? () => onBookingTap(a.booking) : undefined}
                  >
                    <View style={nb.itemDot} />
                    <View style={{ flex: 1 }}>
                      <Text style={nb.itemTitle}>{a.title || a.category || a.service || "Job Alert"}</Text>
                      <Text style={nb.itemSub}>
                        {a.lga || a.location || "Lagos"}
                        {a.budget ? `  ·  ₦${Number(a.budget).toLocaleString()}` : ""}
                      </Text>
                      <Text style={nb.itemTime}>{a.time || a.created_at || "Just now"}</Text>
                      {isBooking && <Text style={nb.itemTapHint}>Tap to accept or decline</Text>}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── Booking Alert Modal ──────────────────────────────────────────────────────
// Driven by a socket listener that lives in ArtisanDashboard, which stays
// mounted the whole time the artisan is using the app.
function BookingAlertModal({ booking, onClose, onAccept, onDecline }: {
  booking: any; onClose: () => void; onAccept: () => void; onDecline: () => void;
}) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={bm.overlay}>
        <View style={bm.sheet}>
          <View style={bm.handle} />

          <View style={bm.headerRow}>
            <View style={bm.headerIcon}>
              <Ionicons name="calendar" size={26} color={C.orange} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={bm.headerTitle}>New booking request</Text>
              <Text style={bm.headerSub}>A customer wants to book you</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={bm.closeBtn}>
              <Ionicons name="close" size={20} color={C.soft} />
            </TouchableOpacity>
          </View>

          <View style={bm.detailBox}>
            <View style={bm.detailRow}>
              <Text style={bm.detailLabel}>Client</Text>
              <Text style={bm.detailValue}>{booking.client_name || "—"}</Text>
            </View>
            <View style={bm.detailRow}>
              <Text style={bm.detailLabel}>Trade</Text>
              <Text style={[bm.detailValue, { color: C.orange }]}>{booking.trade || "—"}</Text>
            </View>
            <View style={bm.detailRow}>
              <Text style={bm.detailLabel}>Location</Text>
              <Text style={[bm.detailValue, { color: C.green }]}>{booking.lga || "Lagos"}</Text>
            </View>
            <View style={[bm.detailRow, { borderBottomWidth: 0 }]}>
              <Text style={bm.detailLabel}>Job</Text>
              <Text style={[bm.detailValue, { flex: 1, textAlign: "right" }]}>{booking.job_desc || "Not specified"}</Text>
            </View>
          </View>

          <View style={bm.privacyNote}>
            <Ionicons name="shield-checkmark" size={14} color={C.orange} />
            <Text style={bm.privacyTxt}>  Client contact shared by admin after you accept</Text>
          </View>

          <TouchableOpacity style={bm.acceptBtn} onPress={onAccept} activeOpacity={0.85}>
            <Ionicons name="logo-whatsapp" size={20} color="#fff" />
            <Text style={bm.acceptBtnTxt}>  Accept — contact admin</Text>
          </TouchableOpacity>

          <TouchableOpacity style={bm.declineBtn} onPress={onDecline} activeOpacity={0.85}>
            <Text style={bm.declineBtnTxt}>Decline</Text>
          </TouchableOpacity>

          <Text style={bm.note}>Admin will share client details after confirming</Text>
        </View>
      </View>
    </Modal>
  );
}

// ─── Support Menu ─────────────────────────────────────────────────────────────
function SupportMenu({ visible, onClose, onLiveChat }: {
  visible: boolean; onClose: () => void; onLiveChat: () => void;
}) {
  const items = [
    {
      icon: "help-circle-outline" as const,
      label: "FAQ",
      sub: "Frequently asked questions",
      action: () => { onClose(); Linking.openURL("https://zuno.ng/help"); },
    },
    {
      icon: "document-text-outline" as const,
      label: "Terms & Conditions",
      sub: "Our terms of use",
      action: () => { onClose(); Linking.openURL("https://zuno.ng/terms"); },
    },
    {
      icon: "chatbubble-ellipses-outline" as const,
      label: "Live Chat Support",
      sub: "Chat with our support team",
      action: () => { onClose(); onLiveChat(); },
    },
    {
      icon: "logo-whatsapp" as const,
      label: "WhatsApp Support",
      sub: "Message us on WhatsApp",
      action: () => { onClose(); Linking.openURL("https://zuno.ng/whatsapp"); },
    },
  ];

  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
      <TouchableOpacity style={sm.overlay} activeOpacity={1} onPress={onClose}>
        <View style={sm.sheet}>
          <View style={sm.sheetHandle} />
          <Text style={sm.sheetTitle}>How can we help?</Text>
          {items.map((item, i) => (
            <TouchableOpacity
              key={i}
              style={[sm.item, i === items.length - 1 && { borderBottomWidth: 0 }]}
              onPress={item.action}
              activeOpacity={0.75}>
              <View style={[sm.iconBox, item.icon === "logo-whatsapp" && { backgroundColor: "rgba(37,211,102,0.12)" }]}>
                <Ionicons
                  name={item.icon}
                  size={22}
                  color={item.icon === "logo-whatsapp" ? "#25D366" : C.orange}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={sm.itemLabel}>{item.label}</Text>
                <Text style={sm.itemSub}>{item.sub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={C.dim} />
            </TouchableOpacity>
          ))}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── Right-side Nav Drawer (hamburger menu) ───────────────────────────────────
function NavDrawer({ visible, onClose, onNotifications, onProfile, onSupport, onPremiumPlan, onSettings, onLogout }: {
  visible: boolean; onClose: () => void; onNotifications: () => void; onProfile: () => void;
  onSupport: () => void; onPremiumPlan: () => void; onSettings: () => void; onLogout: () => void;
}) {
  const insets = useSafeAreaInsets();
  const topItems = [
    { icon: "notifications-outline" as const, label: "Notifications", action: onNotifications },
    { icon: "person-outline"        as const, label: "Profile",       action: onProfile },
    { icon: "help-buoy-outline"     as const, label: "Support",       action: onSupport },
  ];
  const midItems = [
    { icon: "diamond-outline"  as const, label: "Premium Plan", action: onPremiumPlan },
    { icon: "settings-outline" as const, label: "Settings",     action: onSettings },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={StyleSheet.absoluteFill}>
        <TouchableOpacity activeOpacity={1} style={nd.overlay} onPress={onClose} />
        <View style={[nd.drawer, { paddingTop: insets.top + 24 }]}>
          <View style={nd.header}>
            <Text style={nd.title}>Menu</Text>
            <TouchableOpacity onPress={onClose} style={nd.closeBtn}>
              <Ionicons name="close" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          <View>
            {topItems.map(item => (
              <TouchableOpacity key={item.label} style={nd.item} activeOpacity={0.7} onPress={item.action}>
                <View style={nd.iconWrap}><Ionicons name={item.icon} size={18} color={C.orange} /></View>
                <Text style={nd.itemLabel}>{item.label}</Text>
                <Ionicons name="chevron-forward" size={16} color={C.dim} />
              </TouchableOpacity>
            ))}
          </View>
          <View style={nd.divider} />
          <View>
            {midItems.map(item => (
              <TouchableOpacity key={item.label} style={nd.item} activeOpacity={0.7} onPress={item.action}>
                <View style={nd.iconWrap}><Ionicons name={item.icon} size={18} color={C.orange} /></View>
                <Text style={nd.itemLabel}>{item.label}</Text>
                <Ionicons name="chevron-forward" size={16} color={C.dim} />
              </TouchableOpacity>
            ))}
          </View>
          <View style={nd.divider} />
          <TouchableOpacity style={nd.item} activeOpacity={0.7} onPress={onLogout}>
            <View style={[nd.iconWrap, { backgroundColor: C.redBg }]}><Ionicons name="log-out-outline" size={18} color={C.red} /></View>
            <Text style={[nd.itemLabel, { color: C.red }]}>Logout</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Active Job Warning Modal ─────────────────────────────────────────────────
function ActiveJobWarningModal({ visible, onStayOffline, onGoOnline }: {
  visible: boolean; onStayOffline: () => void; onGoOnline: () => void;
}) {
  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent>
      <View style={aw.overlay}>
        <View style={aw.sheet}>
          <View style={aw.iconWrap}><Ionicons name="warning" size={30} color={C.orange} /></View>
          <Text style={aw.title}>Active job in progress</Text>
          <Text style={aw.sub}>
            You still have an active job assigned to you.{"\n\n"}
            <Text style={{ color: C.red, fontWeight: "700" }}>
              Repeated no-shows or abandoned jobs may lead to temporary account suspension.
            </Text>
          </Text>
          <TouchableOpacity style={aw.onlineBtn} onPress={onGoOnline} activeOpacity={0.85}>
            <Text style={aw.onlineBtnTxt}>Go online anyway</Text>
          </TouchableOpacity>
          <TouchableOpacity style={aw.offlineBtn} onPress={onStayOffline} activeOpacity={0.85}>
            <Text style={aw.offlineBtnTxt}>Stay offline</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Account Blocked Modal (suspended / premium required) ────────────────────
function AccountBlockedModal({ visible, reason, onClose, onContactSupport, onUpgrade }: {
  visible: boolean; reason: "suspended" | "premium_required" | null;
  onClose: () => void; onContactSupport: () => void; onUpgrade: () => void;
}) {
  if (!reason) return null;
  const isSuspended = reason === "suspended";
  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={bk.overlay}>
        <View style={[bk.sheet, { borderColor: isSuspended ? C.red : C.gold }]}>
          <View style={[bk.iconWrap, { backgroundColor: isSuspended ? C.redBg : C.goldBg }]}>
            <Ionicons name={isSuspended ? "lock-closed" : "diamond"} size={30} color={isSuspended ? C.red : C.gold} />
          </View>
          <Text style={bk.title}>{isSuspended ? "Account suspended" : "Premium required"}</Text>
          <Text style={bk.sub}>
            {isSuspended
              ? "Your account has been suspended, so you can't go online or receive jobs right now. Contact support to resolve this."
              : "Your Premium subscription has expired or isn't active. Upgrade to Premium to go online and start receiving live customer jobs."}
          </Text>
          {isSuspended ? (
            <TouchableOpacity style={[bk.primaryBtn, { backgroundColor: C.red }]} onPress={onContactSupport} activeOpacity={0.85}>
              <Ionicons name="chatbubble-ellipses" size={18} color="#fff" />
              <Text style={bk.primaryBtnTxt}>  Contact support</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={[bk.primaryBtn, { backgroundColor: C.orange }]} onPress={onUpgrade} activeOpacity={0.85}>
              <MaterialCommunityIcons name="crown" size={18} color="#fff" />
              <Text style={bk.primaryBtnTxt}>  Upgrade to Premium</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={bk.laterBtn} onPress={onClose}>
            <Text style={bk.laterTxt}>Maybe later</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Upgrade Bottom Sheet ─────────────────────────────────────────────────────
function UpgradeBottomSheet({ job, onClose, onUpgrade }: { job: any; onClose: () => void; onUpgrade: () => void }) {
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={ub.overlay} activeOpacity={1} onPress={onClose}>
        <View style={ub.sheet}>
          <View style={ub.handle} />
          <View style={ub.iconWrap}><Ionicons name="flash" size={28} color={C.gold} /></View>
          <Text style={ub.title}>You're missing real money</Text>
          <Text style={ub.sub}>
            This {job?.skill || "artisan"} job paid{" "}
            <Text style={{ color: C.gold, fontWeight: "700" }}>
              ₦{Number(job?.budget || 0).toLocaleString()}+
            </Text>. Pro artisans got it instantly. You didn't.
          </Text>
          <View style={ub.featureList}>
            {[
              "Receive all job alerts instantly",
              "Priority over Basic artisans",
              "Unlimited job notifications",
              "24/7 real-time dispatch",
            ].map((f, i) => (
              <View key={i} style={ub.featureRow}>
                <View style={ub.featureCheck}><Ionicons name="checkmark" size={13} color={C.green} /></View>
                <Text style={ub.featureTxt}>{f}</Text>
              </View>
            ))}
          </View>
          <TouchableOpacity style={ub.upgradeBtn} onPress={onUpgrade} activeOpacity={0.85}>
            <Text style={ub.upgradeBtnTxt}>Upgrade to Pro now</Text>
          </TouchableOpacity>
          <TouchableOpacity style={ub.laterBtn} onPress={onClose}>
            <Text style={ub.laterTxt}>Maybe later</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── Artisan Dashboard ────────────────────────────────────────────────────────
export default function ArtisanDashboard({ artisan, token }: any) {
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const router = useRouter();
  const { refreshArtisanData, logoutArtisan } = useAuth();
   const rating = useRatingPrompt("artisan", token, {
    onSubmitted: () => { refreshArtisanData().catch(() => {}); },
  });
  const [online,           setOnline]           = useState<boolean>(
    artisan?.availability_toggle === 1 || artisan?.availability_toggle === true
  );
  const [alerts,           setAlerts]           = useState<any[]>([]);
  const [refreshing,       setRefreshing]       = useState(false);
  const [togglingOnline,   setTogglingOnline]   = useState(false);
  const [pendingJob,       setPendingJob]       = useState<any | null>(null);
  const [showAvailability, setShowAvailability] = useState(false);
  const [showAllTools,     setShowAllTools]     = useState(false);
  const [acceptedInfo,     setAcceptedInfo]     = useState<any | null>(null);
  const [chatRoom,         setChatRoom]         = useState<string>("");
  const [showBell,         setShowBell]         = useState(false);
  const [showSupportMenu,  setShowSupportMenu]  = useState(false);
  const [showDrawer,       setShowDrawer]       = useState(false);
  const [showSettings,     setShowSettings]     = useState(false);
  const [activeSnooze,     setActiveSnooze]     = useState<number | null>(null);
  const [showActiveJobWarn, setShowActiveJobWarn] = useState(false);
  const [blockedReason,    setBlockedReason]     = useState<null | "suspended" | "premium_required">(null);
  // Missed-jobs data is still fetched/updated, but is no longer a dashboard section.
  const [missedJobs,       setMissedJobs]       = useState<any[]>([]);
  const [missedTotal,      setMissedTotal]      = useState(0);
  const [missedEarnings,   setMissedEarnings]   = useState(0);
  const [showUpgradeSheet, setShowUpgradeSheet] = useState(false);
  const [selectedMissedJob, setSelectedMissedJob] = useState<any>(null);
  const [locationGranted,  setLocationGranted]  = useState<boolean | null>(null);
  const [locationBlocked,  setLocationBlocked]  = useState(false);
  // Booking request state — lives here so the modal fires on any tab.
  const [bookingAlert,     setBookingAlert]     = useState<any | null>(null);

  const [myPromotion,      setMyPromotion]      = useState<any>(null);
  const [loadingPromotion, setLoadingPromotion] = useState(true);
  const [showAdvertise,    setShowAdvertise]    = useState(false);
  const [showPromoteService, setShowPromoteService] = useState(false);
  const [showMyAds,        setShowMyAds]        = useState(false);
  const [showPerformance,  setShowPerformance]  = useState(false);
  // Invite & Earn — referral/wallet feature entry point
  const [showInviteEarn,   setShowInviteEarn]   = useState(false);
  const [showMissedJobs,   setShowMissedJobs]   = useState(false);
  const [chatReqId,        setChatReqId]        = useState<string | null>(null);
  const [supportUnread, setSupportUnread] = useState(0);


 const [premiumGate, setPremiumGate] = useState<null | "required" | "expired">(null);
  const premiumPlan = usePremiumPlan(token);
  const beepInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const snoozeTimer  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenJobIds   = useRef<Set<string>>(new Set());
  const toggleBusyRef = useRef(false);

  const locationInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  const captureAndSendLocation = async () => {
    try {
      const result = await Location.requestForegroundPermissionsAsync();
      if (result.status !== "granted") {
        setLocationGranted(false);
        setLocationBlocked(!result.canAskAgain);
        return;
      }
      setLocationGranted(true);
      setLocationBlocked(false);
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await fetch(`${API}/artisan/location`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
               body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null }),
      });
    } catch (e) {
      console.warn("[Location] capture failed:", e);
    }
  };

  useEffect(() => {
    captureAndSendLocation();
  }, []);

    // ─── Detected area, shown in the top card ──────────────────────────────────
  const [areaLabel, setAreaLabel] = useState<string>("Detecting location...");
  const [areaState, setAreaState] = useState<"detecting" | "ready" | "unset">("detecting");
  const areaBusyRef = useRef(false);
  const areaLastRef = useRef<{ lat: number; lng: number } | null>(null);

  const detectArea = async (force = false) => {
    if (areaBusyRef.current) return;
    areaBusyRef.current = true;
    if (force || !areaLastRef.current) setAreaState("detecting");
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      const enabled = perm.granted ? await Location.hasServicesEnabledAsync() : false;
      if (!perm.granted || !enabled) {
        areaLastRef.current = null;
        setAreaLabel("Location is off");
        setAreaState("unset");
        return;
      }

      // Real reading only: fresh fix first, then a fix no older than 2 minutes.
      let pos: Location.LocationObject | null =
        await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 10000);
      if (!pos) pos = await Location.getLastKnownPositionAsync({ maxAge: 120000, requiredAccuracy: 300 });
      if (!pos) {
        if (!areaLastRef.current) { setAreaLabel("Location unavailable"); setAreaState("unset"); }
        else setAreaState("ready");
        return;
      }
      const { latitude, longitude } = pos.coords;

      // Skip the lookup if the artisan has not moved about 300 m.
      const prev = areaLastRef.current;
      if (prev && !force && Math.abs(prev.lat - latitude) < 0.003 && Math.abs(prev.lng - longitude) < 0.003) {
        setAreaState("ready");
        return;
      }

      let p: any = null;
      try {
        const results = await Location.reverseGeocodeAsync({ latitude, longitude });
        p = results?.[0] ?? null;
      } catch {}

      let region: string | null = p?.region ? String(p.region).replace(/\s*State$/i, "") : null;
      let area: string | null = p?.district || null;

      if (!area) {
        const osm = await nominatimArea(latitude, longitude);
        if (osm?.area) area = osm.area;
        if (osm?.state) region = osm.state;
      }
      if (!area) {
        const cityIsRegion = p?.city && region && String(p.city).toLowerCase() === region.toLowerCase();
        area = (p?.city && !cityIsRegion ? p.city : null) || p?.subregion || null;
      }

      if (area) {
        const sameAsRegion = region && area.toLowerCase() === region.toLowerCase();
        areaLastRef.current = { lat: latitude, lng: longitude };
        setAreaLabel(region && !sameAsRegion ? `${area}, ${region}` : area);
        setAreaState("ready");
      } else if (region) {
        areaLastRef.current = { lat: latitude, lng: longitude };
        setAreaLabel(region);
        setAreaState("ready");
      } else if (!areaLastRef.current) {
        setAreaLabel("Location unavailable");
        setAreaState("unset");
      }
    } catch {
      if (!areaLastRef.current) { setAreaLabel("Location unavailable"); setAreaState("unset"); }
    } finally {
      areaBusyRef.current = false;
    }
  };

  // Detect as soon as location access is granted, then re-check every 3 minutes.
  useEffect(() => {
    if (locationGranted) detectArea(true);
  }, [locationGranted]);

  useEffect(() => {
    const iv = setInterval(() => detectArea(false), 3 * 60 * 1000);
    return () => clearInterval(iv);
  }, []);

  // Returns a real location reading quickly, or null if location can't be used.
  // Order: very recent saved fix (instant) -> fresh fix (10s) -> network fix (6s) -> fix up to 10 min old.
  const getReadyLocation = async (): Promise<{ lat: number; lng: number; accuracy: number | null } | null> => {
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setLocationBlocked(!perm.canAskAgain);
        return null;
      }
      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) return null;

      let pos: Location.LocationObject | null =
        await Location.getLastKnownPositionAsync({ maxAge: 120000, requiredAccuracy: 300 });
      if (!pos) pos = await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 10000);
       if (!pos) pos = await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }), 6000);
      if (!pos) return null;
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy ?? null,
      };
    } catch {
      return null;
    }
  };

   useEffect(() => {
    if (online) {
      locationInterval.current = setInterval(captureAndSendLocation, 5 * 60 * 1000);
    } else if (locationInterval.current) {
      clearInterval(locationInterval.current);
      locationInterval.current = null;
    }
    return () => { if (locationInterval.current) clearInterval(locationInterval.current); };
  }, [online]);

    // While a job is active, send the real location every 15 seconds (app open).
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const activeJob = await AsyncStorage.getItem("zuno_active_job");
        if (!activeJob || stopped) return;
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return;
        if (!(await Location.hasServicesEnabledAsync())) return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (stopped) return;
        await fetch(`${API}/artisan/location`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null }),
        });
      } catch {}
    };
    const iv = setInterval(tick, 15000);
    return () => { stopped = true; clearInterval(iv); };
  }, [token]);

  const stopBeep = () => {
    if (beepInterval.current) { clearInterval(beepInterval.current); beepInterval.current = null; } stopRingtone();
  };
  const startBeep = () => {
    stopBeep();
    playBeep();
    // ringtone loops by itself until stopBeep()
  };

  useEffect(() => {
    if (!artisan?.id) return;

    const unsubJobAlert = socketService.onJobAlert((job: any) => {
      const jid = String(job.job_id || job.id);
      if (seenJobIds.current.has(jid)) return;
      seenJobIds.current.add(jid);
      setPendingJob(job);
      startBeep();
      setAlerts(prev => [{ ...job, id: jid, status: "pending" }, ...prev]);
    });

     // Tells the server this artisan opened the app (used by the inactivity reminder)
    fetch(`${API}/artisan/app-open`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});

    fetchAlerts();
    fetchMissedJobs();
    fetchMyPromotion();
    // logs the real error so you can see what's failing
    setupPushNotifications(token).catch((err) => {
      console.error("[Push] FAILED:", err);
    });
       const removeSub = setupNotificationListeners((_jobId: any) => { fetchAlerts(); });
    registerChatRequestHandler((id: string) => setChatReqId(id));

    // job_taken: another artisan accepted — stop beep and dismiss popup
    const unsubJobTaken = socketService.onJobTaken((data: any) => {
      const takenJobId = String(data.job_id || data.id || "");
      setPendingJob(prev => {
        if (!prev) return prev;
        const pendingJobId = String(prev.job_id || prev.id || "");
        if (!takenJobId || takenJobId === pendingJobId) {
          stopBeep();
          return null; // dismiss popup
        }
        return prev;
      });
      fetchAlerts();
    });

    // job_alert_reminder: server sends 2 extra loud reminders during the
    // 10-minute window (on top of the initial alert) — re-arm the beep as
    // a defensive measure in case it stopped for any reason.
    const unsubReminder = socketService.onJobAlertReminder((data: any) => {
      setPendingJob(prev => {
        if (!prev) return prev;
        const pid = String(prev.job_id || prev.id || "");
        if (String(data.job_id) === pid) startBeep();
        return prev;
      });
    });

    // account_update: admin suspend/unsuspend or subscription expiry,
    // pushed live so an open session reacts immediately instead of
    // waiting for a restart/refetch.
    const unsubAccount = socketService.onAccountUpdate((update: any) => {
      refreshArtisanData().catch(() => {});
      if (update?.type === "suspended") {
        setOnline(false);
        setBlockedReason("suspended");
      } else if (update?.type === "plan_expired") {
        setOnline(false);
        setBlockedReason("premium_required");
      } else if (update?.type === "unsuspended" || (update?.type === "plan_updated" && update?.status === "active")) {
        setBlockedReason(null);
      }
    });

    // missedJobAdded: real-time counter update
    const unsubMissedJob = socketService.onMissedJobAdded((data: any) => {
      setMissedTotal(data.totalMissedJobs   || 0);
      setMissedEarnings(data.potentialEarnings || 0);
      if (data.missedJob) {
        setMissedJobs(prev => [data.missedJob, ...prev].slice(0, 20));
      }
    });

    // New booking request — Accept/Decline modal fires on any tab
    const unsubBooking = socketService.onNewBooking((booking: any) => {
      setBookingAlert(booking);
      setAlerts(prev => [{
        id:         `booking_${booking.booking_id}`,
        title:      `New Booking — ${booking.trade || "Service Request"}`,
        message:    `${booking.client_name} needs ${booking.trade} in ${booking.lga}`,
        lga:        booking.lga,
        budget:     null,
        type:       "booking",
        read:       false,
        created_at: new Date().toLocaleTimeString(),
        booking,
      }, ...prev]);
    });

    return () => {
      unsubMissedJob();
      unsubJobAlert();
      unsubJobTaken();
      unsubReminder();
      unsubAccount();
      unsubBooking();
      removeSub();
      registerChatRequestHandler(null);
      stopBeep();
      if (snoozeTimer.current) clearTimeout(snoozeTimer.current);
    };
  }, [artisan?.id]);

  const fetchAlerts = async () => {
    try {
      const res  = await fetch(`${API}/artisan/alerts`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      let jobs: any[] = [];
      if (Array.isArray(data.alerts))    jobs = data.alerts;
      else if (Array.isArray(data.jobs)) jobs = data.jobs;
      else if (Array.isArray(data))      jobs = data;
      // Preserve booking-type alerts already in state — this endpoint only
      // returns job alerts, so a plain overwrite would drop booking requests.
      setAlerts(prev => [...prev.filter(a => a.type === "booking"), ...jobs]);
    } catch {}
  };

  const fetchMissedJobs = async () => {
    if (!artisan?.id) return;
    try {
      const res  = await fetch(`${API}/jobs/missed/${artisan.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setMissedJobs(data.jobs     || []);
        setMissedTotal(data.totalMissedJobs  || 0);
        setMissedEarnings(data.potentialEarnings || 0);
      }
    } catch {}
  };

  const fetchMyPromotion = async () => {
    try {
      const res  = await fetch(`${API}/featured/my-promotion`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) setMyPromotion(data.promotion ? { ...data.promotion, analytics: data.analytics } : null);
    } catch {} finally {
      setLoadingPromotion(false);
    }
  };

    const fetchSupportUnread = useCallback(async () => {
    try {
      const res = await fetch(`${API}/artisan/support/unread`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data?.success) setSupportUnread(Math.max(0, Number(data.unread) || 0));
    } catch {}
  }, [token]);

  useFocusEffect(useCallback(() => { fetchSupportUnread(); }, [fetchSupportUnread]));

  useEffect(() => {
    const iv = setInterval(fetchSupportUnread, 15000);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") fetchSupportUnread(); });
    return () => { clearInterval(iv); sub.remove(); };
  }, [fetchSupportUnread]);

  const handleAccept = async () => {
    stopBeep();
    if (!pendingJob) return;
    const jobId = pendingJob.job_id || pendingJob.id;
    try {
      const res  = await fetch(`${API}/artisan/jobs/${jobId}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setAcceptedInfo({
          clientName: data.client?.full_name || data.client_name || "Client",
          phone:      data.client?.phone     || data.phone       || "",
          jobTitle:   pendingJob.category    || pendingJob.title || "Job",
          conversationPublicId: data.conversation_public_id || null,
        });
        setChatRoom(`job_${jobId}`);
        setOnline(false);
        setActiveSnooze(null);
        socketService.emitToggle(artisan.id, 0);
        fetch(`${API}/artisan/availability`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ is_online: false }),
        }).catch(() => {});
        AsyncStorage.setItem("zuno_active_job", String(jobId)).catch(() => {});
        fetchAlerts();
   } else if (data.code === "premium_required" || data.code === "premium_expired") {
        setPremiumGate(data.code === "premium_expired" ? "expired" : "required");
        if (!premiumPlan.plan) premiumPlan.reload();
      } else if (data.code === "suspended") {
        setBlockedReason(data.code);
      } else {
        Alert.alert("Job unavailable", data.message || "This job is no longer available.");
      }
    } catch {}
    setPendingJob(null);
  };

  const handleDecline = () => {
    stopBeep();
    if (pendingJob) {
      const jobId = pendingJob.job_id || pendingJob.id;
      fetch(`${API}/artisan/jobs/${jobId}/decline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setPendingJob(null);
  };

  // Booking accept/decline
  const acceptBooking = (booking: any) => {
    const msg = encodeURIComponent(
      `Hi Zuno Admin 👋\n\nI'm accepting a booking:\n\n` +
      `👤 Client: ${booking.client_name}\n` +
      `🔧 Trade: ${booking.trade}\n` +
      `📍 Area: ${booking.lga}\n` +
      `📝 Job: ${booking.job_desc || "Not specified"}\n\n` +
      `Please share the client's contact so I can proceed. Thank you!`
    );
    Linking.openURL(`https://wa.me/${ADMIN_WA}?text=${msg}`);
    setBookingAlert(null);
  };

  const declineBooking = async (booking: any) => {
    try {
      await fetch(`${API}/booking/${booking.booking_id}/status`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ status: "cancelled" }),
      });
    } catch {}
    setBookingAlert(null);
    setAlerts(prev => prev.filter(a => a.id !== `booking_${booking.booking_id}`));
  };

  // After accepting a chat request: go offline and mark the artisan busy.
  const goBusyAfterAccept = () => {
    setOnline(false);
    setActiveSnooze(null);
    if (snoozeTimer.current) { clearTimeout(snoozeTimer.current); snoozeTimer.current = null; }
    socketService.emitToggle(artisan.id, 0);
    fetch(`${API}/artisan/availability`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ is_online: false }),
    }).catch(() => {});
    AsyncStorage.setItem("zuno_active_job", "chat").catch(() => {});
  };

  const toggleOnline = async (val: boolean) => {
    if (val) {
         const activeJob = await AsyncStorage.getItem("zuno_active_job").catch(() => null);
      if (activeJob) {
        let stillBusy = true;
        if (activeJob === "chat") {
          try {
            const r = await fetch(`${API}/chat-requests/artisan/jobs`, { headers: { Authorization: `Bearer ${token}` } });
            const d = await r.json();
            if (d.success && Array.isArray(d.jobs)) stillBusy = d.jobs.some((j: any) => j.status === "accepted");
          } catch {}
          if (!stillBusy) AsyncStorage.removeItem("zuno_active_job").catch(() => {});
        }
        if (stillBusy) { setShowActiveJobWarn(true); return; }
      }
    }
    await _doToggleOnline(val);
  };

   const _doToggleOnline = async (val: boolean) => {
    if (val) {
      if (toggleBusyRef.current) return;
      toggleBusyRef.current = true;
      setTogglingOnline(true);
      try {
        const loc = await getReadyLocation();
        if (!loc) {
          setOnline(false);
          Alert.alert(
            "Location is required to go online",
            "Please turn on location and allow Zuno to use it, then try again.",
            [
              { text: "Not now", style: "cancel" },
              { text: "Open settings", onPress: () => Linking.openSettings().catch(() => {}) },
            ]
          );
          return;
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        let res: Response;
        try {
          res = await fetch(`${API}/artisan/availability`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ is_online: true, lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy }),
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setOnline(false);
          if (data.code === "suspended" || data.code === "premium_required") {
            setBlockedReason(data.code);
          } else if (data.code === "location_required") {
            Alert.alert("Location is required to go online", data.message || "Please enable location and try again.");
          } else {
            Alert.alert("Could not go online", data.message || "Please try again.");
          }
          return;
        }
        setOnline(true);
        setActiveSnooze(null);
        if (snoozeTimer.current) { clearTimeout(snoozeTimer.current); snoozeTimer.current = null; }
        socketService.emitToggle(artisan.id, 1);
      } catch {
        setOnline(false);
        Alert.alert("Could not go online", "Check your internet connection and try again.");
      } finally {
        toggleBusyRef.current = false;
        setTogglingOnline(false);
      }
      return;
    }

    // Going offline is always allowed, no server gate needed.
    setOnline(false);
    setActiveSnooze(null);
    if (snoozeTimer.current) { clearTimeout(snoozeTimer.current); snoozeTimer.current = null; }
    setTogglingOnline(true);
    socketService.emitToggle(artisan.id, 0);
    try {
      await fetch(`${API}/artisan/availability`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ is_online: false }),
      });
    } catch {}
    setTogglingOnline(false);
  };

  const snooze = (hours: number) => {
    if (snoozeTimer.current) clearTimeout(snoozeTimer.current);
    if (hours === 0) { _doToggleOnline(false); setActiveSnooze(null); return; }
    setOnline(false);
    setActiveSnooze(hours);
    socketService.emitToggle(artisan.id, 0);
    fetch(`${API}/artisan/availability`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ is_online: false }),
    }).catch(() => {});
    snoozeTimer.current = setTimeout(() => {
      setActiveSnooze(null);
      _doToggleOnline(true);
    }, hours * 3600000);
  };

  // Same logout as the Profile page: confirm, then logoutArtisan().
  // Then go back to the home page.
  const confirmLogout = () => {
    const doLogout = async () => {
      stopBeep();
      if (snoozeTimer.current) clearTimeout(snoozeTimer.current);
      try { await logoutArtisan(); } catch (e) { console.warn("[Logout] failed:", e); }
      router.replace("/");
    };
    if (Platform.OS === "web") {
      if (window.confirm("Are you sure you want to log out?")) doLogout();
      return;
    }
    Alert.alert("Logout", "Are you sure you want to log out?", [
      { text: "Cancel", style: "cancel" },
      { text: "Logout", style: "destructive", onPress: doLogout },
    ]);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchAlerts(), fetchMissedJobs(), fetchMyPromotion(), refreshArtisanData()]);
    setRefreshing(false);
  };

  const subExpiredNow = artisan?.subscription_expiry ? new Date(artisan.subscription_expiry).getTime() < Date.now() : false;
  const isBasic = !(
    artisan?.free_access == 1 ||
    (artisan?.subscription_plan === "premium" && artisan?.subscription_status === "active" && !subExpiredNow)
  );
  const photoUri   = artisan?.profile_photo || artisan?.photo || null;
  // Booking alerts live in the Notifications bell; the Jobs badge counts pending job alerts only.
  const unreadCount   = alerts.filter((a: any) => a.type !== "booking" && (a.status === "pending" || !a.read)).length;

  const plan        = artisan?.subscription_plan;
  const planActive  = !!plan && plan !== "basic";
  const planLabel   = planActive ? `${String(plan).charAt(0).toUpperCase()}${String(plan).slice(1)} Artisan` : "Basic plan";

  if (locationGranted === null) {
    return (
      <View style={[st.root, st.center]}>
        <StatusBar barStyle="light-content" />
        <ActivityIndicator color={C.orange} size="large" />
        <Text style={{ color: C.soft, marginTop: 16, fontSize: 14 }}>Checking location access...</Text>
      </View>
    );
  }

  if (locationGranted === false) {
    return (
      <View style={[st.root, st.center, { padding: 28 }]}>
        <StatusBar barStyle="light-content" />
        <View style={st.locIcon}><Ionicons name="location" size={44} color={C.orange} /></View>
        <Text style={{ color: C.text, fontSize: 20, fontWeight: "800", marginTop: 20, textAlign: "center" }}>
          Location required
        </Text>
        <Text style={{ color: C.soft, fontSize: 14, marginTop: 10, textAlign: "center", lineHeight: 21 }}>
          {locationBlocked
            ? "Location access is turned off in your phone settings. Please enable it there to continue using Zuno."
            : "Zuno needs your location to match you with nearby jobs and show customers how far away you are. Please enable location access to continue."}
        </Text>
        <TouchableOpacity
          style={{ backgroundColor: C.orange, borderRadius: 14, paddingVertical: 16, paddingHorizontal: 32, marginTop: 28 }}
          onPress={locationBlocked ? () => Linking.openSettings() : captureAndSendLocation}
          activeOpacity={0.85}>
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>
            {locationBlocked ? "Open settings" : "Enable location"}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Quick Access items (each card goes to its OWN destination) ─────────────
  const promoActive = myPromotion?.status === "active" && myPromotion?.payment_status === "successful";
  const qW = Math.max(76, Math.floor((winW - 32 - 10 * 3) / 3.6)); // ~3.6 cards visible → hints "swipe"
   // Where popup-ad taps of type "app screen" go. Type these names in the admin panel.
  const handlePromoNavigate = (screen: string) => {
    switch (screen) {
      case "plans":   router.push("/plans"); break;
      case "boost":   setShowAdvertise(true); break;
      case "invite":  setShowInviteEarn(true); break;
      case "jobs":    router.push("/jobs"); break;
      case "status":  router.push("/status"); break;
      case "profile": router.push("/profile"); break;
      case "support": router.push("/support"); break;
      default: break;
    }
  };

  // The popup waits until nothing else is on screen.
  const popupReady =
    locationGranted === true && !pendingJob && !bookingAlert && !acceptedInfo &&
    !showDrawer && !showSettings && !showAdvertise && !showPromoteService && !showMyAds &&
    !showPerformance && !showInviteEarn && !showMissedJobs && !premiumGate && !blockedReason &&
    !showUpgradeSheet && !showAvailability && !showAllTools && !showBell && !showSupportMenu &&
    !showActiveJobWarn && !rating.current;

  const quickItems = [
    { id: "invite",    icon: "person-add",  tint: C.orange,     title: "Invite Friends", sub: "Earn ₦4,000 per referral",   onPress: () => setShowInviteEarn(true) },
    { id: "jobs",      icon: "briefcase",   tint: C.blue,       title: "Jobs",           sub: "Job alerts & bookings",      badge: unreadCount, onPress: () => router.push("/jobs") },
    { id: "status",    icon: "sparkles",    tint: C.green,      title: "Status",         sub: "Open your status",           onPress: () => router.push("/status") },
    { id: "plans",     icon: "star",        tint: C.purpleSoft, title: "Plans",          sub: "Upgrade for priority jobs",  onPress: () => router.push("/plans") },
    { id: "profile",   icon: "person",      tint: "#AAB1C2",    title: "Profile",        sub: "View & edit your profile",   onPress: () => router.push("/profile") },
    { id: "analytics", icon: "stats-chart", tint: C.purpleSoft, title: "Analytics",      sub: promoActive ? "Promotion performance" : "Boost to unlock stats", onPress: () => (promoActive ? setShowPerformance(true) : setShowAdvertise(true)) },
    { id: "settings",  icon: "settings",    tint: "#AAB1C2",    title: "Settings",       sub: "Account & app settings",     onPress: () => setShowSettings(true) },
  ];

  return (
    <View style={st.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} translucent />

      {/* ── Overlays / modals (unchanged behaviour) ───────────────────────── */}
      {pendingJob && (
        <JobAlertPopup
          job={pendingJob}
          onAccept={handleAccept}
          onDecline={handleDecline}
         isBasic={false}
          onUpgrade={() => {
            stopBeep();
            setPendingJob(null);
            setSelectedMissedJob(pendingJob);
            setShowUpgradeSheet(true);
          }}
        />
      )}

        <RatingPopup
        visible={!!rating.current}
        item={rating.current}
        raterRole="artisan"
        submitting={rating.submitting}
        success={rating.success}
        error={rating.error}
        onClose={rating.dismiss}
        onSubmit={rating.submit}
      />

      {showBell && (
        <NotificationBell
          alerts={alerts}
          onClose={() => setShowBell(false)}
          onBookingTap={(booking) => { setShowBell(false); setBookingAlert(booking); }}
        />
      )}
      {bookingAlert && (
        <BookingAlertModal
          booking={bookingAlert}
          onClose={() => setBookingAlert(null)}
          onAccept={() => acceptBooking(bookingAlert)}
          onDecline={() => declineBooking(bookingAlert)}
        />
      )}
      <SupportMenu visible={showSupportMenu} onClose={() => setShowSupportMenu(false)} onLiveChat={() => router.push("/support")} />
      <ActiveJobWarningModal
        visible={showActiveJobWarn}
        onStayOffline={() => setShowActiveJobWarn(false)}
        onGoOnline={() => {
          setShowActiveJobWarn(false);
          AsyncStorage.removeItem("zuno_active_job").catch(() => {});
          _doToggleOnline(true);
        }}
      />
      <PremiumGateModal
        visible={!!premiumGate}
        reason={premiumGate || "required"}
        plan={premiumPlan.plan}
        loadingPlan={premiumPlan.loading}
        onRetryPlan={premiumPlan.reload}
        onViewPlans={() => { setPremiumGate(null); router.push("/plans"); }}
        onChatAdmin={() => { setPremiumGate(null); router.push("/support"); }}
        onClose={() => setPremiumGate(null)}
      />
      <AccountBlockedModal
        visible={!!blockedReason}
        reason={blockedReason}
        onClose={() => setBlockedReason(null)}
        onContactSupport={() => { setBlockedReason(null); router.push("/support"); }}
        onUpgrade={() => { setBlockedReason(null); router.push("/plans"); }}
      />
      {showUpgradeSheet && selectedMissedJob && (
        <UpgradeBottomSheet
          job={selectedMissedJob}
          onClose={() => setShowUpgradeSheet(false)}
          onUpgrade={() => { setShowUpgradeSheet(false); router.push("/plans"); }}
        />
      )}

      {/* ── Header ────────────────────────────────────────────────────────── */}
      <View style={[st.topBar, { paddingTop: insets.top + 10 }]}>
        <View>
          <Text style={st.brand}>Zuno</Text>
          <View style={st.brandBar} />
        </View>
        <View style={{ flex: 1 }} />
           <Press onPress={() => router.push("/support")} wrapStyle={{ marginRight: 10 }} style={st.helpBtn}>
          <Ionicons name="headset" size={18} color={C.orange} />
          <Text style={st.helpTxt}>Help</Text>
          <UnreadBadge count={supportUnread} ring={C.bg} style={{ top: -13, right: -11 }} />
        </Press>
        <Press onPress={() => setShowMyAds(true)} wrapStyle={{ marginRight: 10 }} style={st.iconBtn}>
          <Ionicons name="megaphone-outline" size={20} color={C.text} />
          {myPromotion?.status === "active" && (
            <View style={st.iconBadge}><Text style={st.iconBadgeTxt}>1</Text></View>
          )}
        </Press>
        <Press onPress={() => setShowDrawer(true)} style={st.iconBtn}>
          <Ionicons name="menu" size={22} color={C.text} />
        </Press>
      </View>

      <NavDrawer
        visible={showDrawer}
        onClose={() => setShowDrawer(false)}
        onNotifications={() => { setShowDrawer(false); setShowBell(true); }}
        onProfile={() => { setShowDrawer(false); router.push("/profile"); }}
        onSupport={() => { setShowDrawer(false); setShowSupportMenu(true); }}
        onPremiumPlan={() => { setShowDrawer(false); router.push("/plans"); }}
        onSettings={() => { setShowDrawer(false); setShowSettings(true); }}
        onLogout={() => { setShowDrawer(false); confirmLogout(); }}
      />
      <SettingsScreen
        visible={showSettings}
        onClose={() => setShowSettings(false)}
        onLogout={() => { setShowSettings(false); confirmLogout(); }}
      />
      <AdvertiseScreen
        visible={showAdvertise}
        onClose={() => setShowAdvertise(false)}
        artisan={artisan}
        token={token}
        onActivated={fetchMyPromotion}
      />
      <PromoteServiceScreen
        visible={showPromoteService}
        onClose={() => setShowPromoteService(false)}
        artisan={artisan}
        token={token}
        onActivated={fetchMyPromotion}
      />
      <MyAdsScreen
        visible={showMyAds}
        onClose={() => setShowMyAds(false)}
        token={token}
      />
      <PerformanceScreen
        visible={showPerformance}
        onClose={() => setShowPerformance(false)}
        promotion={myPromotion}
      />
            <InviteEarnScreen
        visible={showInviteEarn}
        onClose={() => setShowInviteEarn(false)}
        token={token}
      />
      <Modal
        visible={showMissedJobs}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setShowMissedJobs(false)}>
        <MissedJobsScreen
          jobs={missedJobs}
          total={missedTotal}
          onRefresh={fetchMissedJobs}
          onClose={() => setShowMissedJobs(false)}
        />
      </Modal>

      <AvailabilitySheet
        visible={showAvailability}
        online={online}
        activeSnooze={activeSnooze}
        onClose={() => setShowAvailability(false)}
        onSnooze={snooze}
        onGoOffline={() => snooze(0)}
        onGoOnline={() => toggleOnline(true)}
      />
       <ChatRequestScreen
        requestId={chatReqId}
        token={token}
        onClose={() => setChatReqId(null)}
          onAccepted={(convId) => {
          goBusyAfterAccept();
          setChatReqId(null);
          if (convId) router.push({ pathname: "/chat/[room]", params: { room: convId, socketRoom: convId, publicId: convId, customerName: "Customer" } });
        }}
        onNeedPlan={() => { setChatReqId(null); router.push("/plans"); }}
      />
      <QuickAccessSheet visible={showAllTools} items={quickItems} onClose={() => setShowAllTools(false)} />
      <PromoPopup audience="artisan" enabled={popupReady} onNavigate={handlePromoNavigate} />

      {/* ── ONE continuous scroll ─────────────────────────────────────────── */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 56 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.orange} progressBackgroundColor={C.surface2} />}>

        {acceptedInfo && (
          <AcceptedJobCard
            clientName={acceptedInfo.clientName}
            jobTitle={acceptedInfo.jobTitle}
            onDismiss={() => setAcceptedInfo(null)}
            onChat={() => router.push({
              pathname: "/chat/[room]",
              params: {
                room: chatRoom,
                socketRoom: chatRoom,
                publicId: acceptedInfo.conversationPublicId || chatRoom,
                customerName: acceptedInfo.clientName,
              },
            })}
          />
        )}

                {rating.pendingItems.length > 0 && !rating.current && (
          <Press onPress={() => rating.openItem(rating.pendingItems[0])} wrapStyle={st.block} style={st.rateCard}>
            <View style={st.rateIcon}><Ionicons name="star" size={20} color={C.gold} /></View>
            <View style={{ flex: 1 }}>
              <Text style={st.rateTitle}>Rate {rating.pendingItems[0].other_name}</Text>
              <Text style={st.rateSub} numberOfLines={1}>{rating.pendingItems[0].job_title} · tap to rate</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={C.gold} />
          </Press>
        )}

        <AskZunoBar />

        {/* 1 · ARTISAN PROFILE CARD — identity, invite, online toggle, status, plan */}
          <View style={[st.block, st.card, st.profile]}>
          <View style={st.topActions}>
            <Press onPress={() => setShowInviteEarn(true)} style={st.inviteBtn}>
              <Ionicons name="people" size={15} color={C.orange} />
              <Text style={st.inviteTxt} numberOfLines={1}>Invite Friends</Text>
            </Press>
            <OnlineToggle online={online} busy={togglingOnline} onPress={() => toggleOnline(!online)} />
          </View>

          <View style={st.profileRow}>
            <View style={st.avatarRing}>
              <View style={st.avatar}>
                {photoUri
                  ? <Image source={{ uri: photoUri }} style={st.avatarImg} />
                  : <Ionicons name="person" size={28} color="#fff" />}
              </View>
              <View style={[st.avatarDot, { backgroundColor: online ? C.green : "#4B5563" }]} />
            </View>

            <View style={st.profileRight}>
                <View style={st.idBlock}>
                <Text style={st.greet}>Good day,</Text>
                <Text style={st.name} numberOfLines={1}>{artisan?.full_name || artisan?.name || "Artisan"}</Text>
                <Text style={st.skill} numberOfLines={1}>{artisan?.category || artisan?.skill || "Technician"}</Text>
                   {areaState !== "unset" && (
                  <TouchableOpacity
                    style={st.locRow}
                    activeOpacity={0.7}
                    onPress={() => detectArea(true)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Ionicons name="location-sharp" size={13} color={C.orange} />
                    <Text style={st.loc} numberOfLines={1}>
                      {areaLabel}
                    </Text>
                    {areaState === "detecting" && (
                      <ActivityIndicator size="small" color={C.soft} style={{ marginLeft: 6, transform: [{ scale: 0.6 }] }} />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

                    {/* Stats: real values from the server, never typed in */}
          <View style={st.statsRow}>
            <View style={st.statCell}>
              <MaterialCommunityIcons name="wrench" size={20} color={C.orange} />
              <Text style={st.statNum}>{Number(artisan?.jobs_completed ?? 0).toLocaleString()}</Text>
              <Text style={st.statLbl}>Jobs Completed</Text>
            </View>
            <View style={st.statDivider} />
            <View style={st.statCell}>
              <Ionicons name="star" size={20} color={C.gold} />
              <Text style={st.statNum}>
                {Number(artisan?.total_reviews ?? 0) > 0 ? Number(artisan?.rating).toFixed(1) : "—"}
              </Text>
              <Text style={st.statLbl}>Rating</Text>
            </View>
            <View style={st.statDivider} />
            <View style={st.statCell}>
              <Ionicons name="chatbubble-ellipses" size={20} color={C.orange} />
              <Text style={st.statNum}>{Number(artisan?.total_reviews ?? 0).toLocaleString()}</Text>
              <Text style={st.statLbl}>Reviews</Text>
            </View>
          </View>

          <View style={st.chipRow}>
            <Press onPress={() => setShowAvailability(true)} style={[st.chip, { backgroundColor: online ? C.greenBg : "rgba(255,255,255,0.06)" }]}>
              <View style={[st.chipDot, { backgroundColor: online ? C.green : "#6B7280" }]} />
              <Text style={[st.chipTxt, { color: online ? C.green : C.soft }]} numberOfLines={1}>
                {online ? "Available for jobs" : activeSnooze ? `Snoozed ${activeSnooze}hr` : "Offline"}
              </Text>
              <Ionicons name="chevron-down" size={13} color={online ? C.green : C.soft} style={{ marginLeft: 4 }} />
            </Press>
            <Press onPress={() => router.push("/plans")} style={[st.chip, { backgroundColor: planActive ? C.goldBg : "rgba(255,255,255,0.06)" }]}>
              <MaterialCommunityIcons name="crown" size={14} color={planActive ? C.gold : C.soft} />
              <Text style={[st.chipTxt, { color: planActive ? C.gold : C.soft }]} numberOfLines={1}> {planLabel}</Text>
              <Ionicons name="chevron-forward" size={13} color={planActive ? C.gold : C.soft} />
            </Press>
          </View>
        </View>

        {/* 2 · ZUNO BOOST — entry point into the promotion / advertising flow */}
        <View style={[st.block, st.promo]}>
          <View style={st.promoGlowA} />
          <View style={st.promoGlowB} />
          {HERO_IMG
            ? <Image source={HERO_IMG} style={st.promoImg} resizeMode="contain" />
            : <View style={st.promoIcon}><MaterialCommunityIcons name="hard-hat" size={92} color="rgba(255,184,0,0.85)" /></View>}
          <View style={{ maxWidth: HERO_IMG ? "62%" : "70%" }}>
            <View style={st.promoBadge}>
              <Ionicons name="rocket" size={13} color={C.orange} />
              <Text style={st.promoBadgeTxt}> Zuno Boost</Text>
            </View>
            <Text style={st.promoH}>
              More jobs.{"\n"}More clients.{"\n"}
              <Text style={{ color: C.orange }}>More growth.</Text>
            </Text>
            <Text style={st.promoSub}>Get discovered by customers looking for your skill.</Text>
            <Press onPress={() => setShowAdvertise(true)} wrapStyle={{ alignSelf: "flex-start" }} style={st.promoCta}>
              <Ionicons name="rocket" size={16} color="#fff" />
              <Text style={st.promoCtaTxt}>Boost Your Profile</Text>
              <Ionicons name="arrow-forward" size={16} color="#fff" />
            </Press>
          </View>
        </View>

        {/* 3 · QUICK ACCESS — ONE horizontal, swipeable row */}
        <View style={st.block}>
          <SectionHeader
            title="Quick Access"
            right={
              <Press onPress={() => setShowAllTools(true)} style={st.seeAll}>
                <Text style={st.seeAllTxt}>See all</Text>
                <Ionicons name="arrow-forward" size={14} color={C.soft} />
              </Press>
            }
          />
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToAlignment="start"
          snapToOffsets={quickItems.map((_, i) => i * (qW + 10))}
          contentContainerStyle={st.qScroll}
          style={st.qWrap}>
          {quickItems.map(it => <QuickTile key={it.id} item={it} width={qW} />)}
        </ScrollView>

        {/* 4 · FEATURED ARTISAN — promotion management + analytics */}
        <FeaturedArtisanCard
          promotion={myPromotion}
          loading={loadingPromotion}
          onPromote={() => setShowAdvertise(true)}
          onViewPerformance={() => setShowPerformance(true)}
        />

        {/* 5 · PROMOTE ANOTHER SERVICE */}
        <Press onPress={() => setShowPromoteService(true)} wrapStyle={st.block} style={st.promoteMore}>
          <View style={st.promoteGlow} />
          <View style={st.promoteMoreIcon}><Ionicons name="add" size={22} color="#fff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={st.promoteMoreTitle}>Promote Another Service</Text>
            <Text style={st.promoteMoreSub}>Promote another skill and get more jobs</Text>
          </View>
         <Ionicons name="chevron-forward" size={18} color={C.orange} />
        </Press>

        {/* 6 · MISSED JOBS — only shows when there is at least one */}
                <View style={st.block}>
          <MissedJobsCard
            count={missedTotal || missedJobs.length}
            onPress={() => setShowMissedJobs(true)}
          />
        </View>
      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
// Type scale: 24 name · 22 hero/section-number · 17 section · 15 card title ·
// 13 body · 11.5 meta. Spacing: 16 side margin, 16 between blocks, 10-12 gaps.
const st = StyleSheet.create({
  root:    { flex: 1, backgroundColor: C.bg },
  center:  { alignItems: "center", justifyContent: "center" },
  block:   { marginHorizontal: 16, marginTop: 16 },
  card:    { backgroundColor: C.surface, borderRadius: R, borderWidth: 1, borderColor: C.line },
  locIcon: { width: 88, height: 88, borderRadius: 44, backgroundColor: C.orangeBg, alignItems: "center", justifyContent: "center" },

   statsRow:    { flexDirection: "row", alignItems: "center", marginTop: 14, backgroundColor: "rgba(255,255,255,0.03)", borderRadius: 16, borderWidth: 1, borderColor: C.line, paddingVertical: 12 },
  statCell:    { flex: 1, alignItems: "center", gap: 3 },
  statNum:     { color: C.text, fontSize: 22, fontWeight: "900" },
  statLbl:     { color: C.soft, fontSize: 12, fontWeight: "600" },
  statDivider: { width: 1, height: 44, backgroundColor: C.line },
  rateCard:    { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.goldBg, borderWidth: 1, borderColor: C.goldLine, borderRadius: R, padding: 14 },
  rateIcon:    { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,184,0,0.18)", alignItems: "center", justifyContent: "center" },
  rateTitle:   { color: C.text, fontSize: 15, fontWeight: "800" },
  rateSub:     { color: C.soft, fontSize: 12.5, marginTop: 2 },

  // header
  topBar:       { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, backgroundColor: C.bg },
  brand:        { color: C.orange, fontSize: 28, fontWeight: "900", letterSpacing: -1 },
  brandBar:     { height: 3, width: 26, borderRadius: 2, backgroundColor: C.orange, opacity: 0.55, marginTop: -2, marginLeft: 2 },
  iconBtn:      { width: 42, height: 42, borderRadius: 13, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  iconBadge:    { position: "absolute", top: -5, right: -5, backgroundColor: C.orange, borderRadius: 9, minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderWidth: 2, borderColor: C.bg },
  iconBadgeTxt: { color: "#fff", fontSize: 10, fontWeight: "800" },
  helpBtn: { flexDirection: "row", alignItems: "center", gap: 6, height: 42, paddingHorizontal: 12, borderRadius: 21, borderWidth: 1.5, borderColor: C.orange, backgroundColor: C.orangeBg },
  helpTxt: { color: C.orange, fontSize: 13, fontWeight: "800" },

  // section header
  secHead:  { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  secTitle: { color: C.text, fontSize: 17, fontWeight: "800" },
  secSub:   { color: C.soft, fontSize: 12.5, marginTop: 2 },
  seeAll:    { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingLeft: 8 },
  seeAllTxt: { color: C.soft, fontSize: 13, fontWeight: "700" },

  // profile card
  profile:      { padding: 14 },
  profileRow:   { flexDirection: "row", alignItems: "center", gap: 10 },
  avatarRing:   { width: 76, height: 76, borderRadius: 38, borderWidth: 2, borderColor: C.orange, padding: 2 },
  avatar:       { flex: 1, borderRadius: 36, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarImg:    { width: "100%", height: "100%" },
  avatarDot:    { position: "absolute", right: -1, bottom: 2, width: 15, height: 15, borderRadius: 8, borderWidth: 2.5, borderColor: C.surface },
  profileRight: { flex: 1, minWidth: 0 },
   topActions:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  inviteBtn:    { flexDirection: "row", alignItems: "center", gap: 4, height: 36, paddingHorizontal: 8, borderRadius: 18, borderWidth: 1.5, borderColor: C.orange, backgroundColor: "rgba(255,107,0,0.08)" },
  inviteTxt:    { color: C.orange, fontSize: 12, fontWeight: "800" },
  toggle:       { width: 90, height: 36, borderRadius: 18, borderWidth: 1, justifyContent: "center", alignItems: "center" },
  toggleRow:    { flexDirection: "row", alignItems: "center", gap: 6 },
  knob:         { width: 26, height: 26, borderRadius: 13, backgroundColor: "#fff" },
  knobOff:      { backgroundColor: "#9AA3B2" },
  toggleTxt:    { color: "#fff", fontSize: 12.5, fontWeight: "800" },
  idBlock:      { marginTop: 0 },
  greet:        { color: C.soft, fontSize: 12.5 },
  name:         { color: C.text, fontSize: 24, fontWeight: "800", marginTop: 1 },
  skill:        { color: C.orange, fontSize: 14, fontWeight: "700", marginTop: 1 },
  locRow:       { flexDirection: "row", alignItems: "center", marginTop: 3, gap: 3 },
  loc:          { color: C.soft, fontSize: 12.5, flexShrink: 1 },
  chipRow:      { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  chip:         { flexDirection: "row", alignItems: "center", borderRadius: 999, paddingHorizontal: 11, paddingVertical: 8 },
  chipDot:      { width: 7, height: 7, borderRadius: 4, marginRight: 7 },
  chipTxt:      { fontSize: 12, fontWeight: "700" },

  // zuno boost hero
  promo:         { backgroundColor: "#130D08", borderRadius: R, borderWidth: 1, borderColor: C.orangeLine, padding: 16, overflow: "hidden" },
  promoGlowA:    { position: "absolute", right: -60, top: -60, width: 230, height: 230, borderRadius: 115, backgroundColor: "rgba(255,107,0,0.10)" },
  promoGlowB:    { position: "absolute", right: -20, top: -20, width: 140, height: 140, borderRadius: 70, backgroundColor: "rgba(255,107,0,0.12)" },
  promoImg:      { position: "absolute", right: 0, bottom: 0, width: "44%", height: "92%" },
  promoIcon:     { position: "absolute", right: 12, bottom: 10 },
  promoBadge:    { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", backgroundColor: C.orangeBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 10 },
  promoBadgeTxt: { color: C.orange, fontSize: 12, fontWeight: "800" },
  promoH:        { color: C.text, fontSize: 24, fontWeight: "900", lineHeight: 28, letterSpacing: -0.4 },
  promoSub:      { color: C.soft, fontSize: 12.5, lineHeight: 18, marginTop: 8, marginBottom: 14 },
  promoCta:      { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.orange, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16 },
  promoCtaTxt:   { color: "#fff", fontSize: 14, fontWeight: "800" },

  // quick access (horizontal carousel)
  qWrap:        { marginTop: -2 },
  qScroll:      { paddingHorizontal: 16, gap: 10 },
  qTile:        { backgroundColor: C.surface, borderRadius: R, borderWidth: 1, borderColor: "rgba(255,255,255,0.09)", paddingVertical: 12, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", minHeight: 104 },
  qIcon:        { width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  qLabel:       { color: C.text, fontSize: 12.5, fontWeight: "800", textAlign: "center", lineHeight: 16 },
  qBadge:       { position: "absolute", top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderWidth: 2, borderColor: C.surface },
  qBadgeInline: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: C.orange, alignItems: "center", justifyContent: "center", paddingHorizontal: 5, marginRight: 8 },
  qBadgeTxt:    { color: "#fff", fontSize: 10, fontWeight: "900" },

  // promote another
  promoteMore:      { flexDirection: "row", alignItems: "center", gap: 14, borderWidth: 1, borderColor: C.orangeLine, borderRadius: R, padding: 14, backgroundColor: "#130D08", overflow: "hidden" },
  promoteGlow:      { position: "absolute", right: -30, top: -40, width: 130, height: 130, borderRadius: 65, backgroundColor: "rgba(255,107,0,0.10)" },
  promoteMoreIcon:  { width: 40, height: 40, borderRadius: 20, backgroundColor: C.orange, alignItems: "center", justifyContent: "center" },
  promoteMoreTitle: { color: C.orange, fontSize: 15, fontWeight: "800" },
  promoteMoreSub:   { color: C.soft, fontSize: 12.5, marginTop: 2 },
});

const ac = StyleSheet.create({
  card:          { backgroundColor: "#0B1A10", borderRadius: R, padding: 16, borderWidth: 1.5, borderColor: C.green },
  cardTop:       { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  iconBox:       { width: 36, height: 36, borderRadius: 18, backgroundColor: C.greenBg, alignItems: "center", justifyContent: "center" },
  cardTitle:     { color: C.green, fontWeight: "800", fontSize: 15 },
  cardSub:       { color: C.soft, fontSize: 12 },
  closeBtn:      { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  clientRow:     { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "rgba(255,255,255,0.04)", borderRadius: 12, padding: 12, marginBottom: 12 },
  clientAvatar:  { width: 32, height: 32, borderRadius: 16, backgroundColor: C.greenBg, alignItems: "center", justifyContent: "center" },
  clientLabel:   { color: C.dim, fontSize: 10, fontWeight: "800", letterSpacing: 0.6 },
  clientNameTxt: { color: C.text, fontWeight: "800", fontSize: 15, marginTop: 1 },
  chatBtn:       { flexDirection: "row", alignItems: "center", backgroundColor: C.orange, borderRadius: 14, padding: 14, marginBottom: 10, gap: 12 },
  chatIconWrap:  { width: 38, height: 38, borderRadius: 19, backgroundColor: "rgba(255,255,255,0.18)", alignItems: "center", justifyContent: "center" },
  chatBtnTxt:    { color: "#fff", fontWeight: "800", fontSize: 15 },
  chatBtnSub:    { color: "rgba(255,255,255,0.85)", fontSize: 11.5, marginTop: 1 },
  footNote:      { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  footNoteTxt:   { color: C.dim, fontSize: 11 },
});

const fa = StyleSheet.create({
  card:         { backgroundColor: "#140F24", borderRadius: R, padding: 16, borderWidth: 1.5, borderColor: C.purple },
  head:         { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 14 },
  crown:        { width: 46, height: 46, borderRadius: 23, backgroundColor: C.purpleBg, alignItems: "center", justifyContent: "center" },
  title:        { color: C.purpleSoft, fontWeight: "900", fontSize: 13.5, letterSpacing: 0.5 },
  sub:          { color: C.soft, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  statusRow:    { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  dot:          { width: 8, height: 8, borderRadius: 4, marginHorizontal: 5 },
  statusTxt:    { fontSize: 13.5, fontWeight: "800" },
  meta:         { color: C.text, fontSize: 14, fontWeight: "700", marginTop: 2 },
  expires:      { color: C.soft, fontSize: 12, marginTop: 2 },
  daysBadge:    { backgroundColor: C.purpleBg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, alignItems: "center", borderWidth: 1, borderColor: C.purple },
  daysBadgeTxt: { color: C.purpleSoft, fontWeight: "900", fontSize: 18 },
  daysBadgeLbl: { color: C.soft, fontSize: 10 },
  metrics:      { flexDirection: "row", gap: 8, marginBottom: 14 },
  metric:       { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(255,255,255,0.05)", borderRadius: 14, padding: 8, minHeight: 60 },
  metricStacked:{ flexDirection: "column", gap: 4, paddingVertical: 10 },
  metricIcon:   { width: 26, height: 26, borderRadius: 13, backgroundColor: C.purpleBg, alignItems: "center", justifyContent: "center" },
  metricNum:    { color: C.text, fontWeight: "900", fontSize: 17 },
  metricLbl:    { color: C.soft, fontSize: 10.5, lineHeight: 13 },
  btnRow:       { flexDirection: "row", gap: 10 },
  btnGhost:     { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 13, paddingVertical: 12, paddingHorizontal: 8, borderWidth: 1, borderColor: C.purple },
  btnGhostTxt:  { color: C.purpleSoft, fontWeight: "800", fontSize: 12.5, flexShrink: 1 },
  btnFill:      { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: C.purple, borderRadius: 13, paddingVertical: 13, paddingHorizontal: 8 },
  btnFillTxt:   { color: "#fff", fontWeight: "800", fontSize: 13, flexShrink: 1 },
});

const pp = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.78)", justifyContent: "center", alignItems: "center", padding: 20 },
  card:         { backgroundColor: C.surface, borderRadius: R + 4, width: "100%", borderWidth: 1.5, borderColor: C.orange, overflow: "hidden" },
  header:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: C.surface2, padding: 16 },
  headerLeft:   { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  bellIcon:     { width: 36, height: 36, borderRadius: 18, backgroundColor: C.orangeBg, alignItems: "center", justifyContent: "center" },
  headerTag:    { color: C.gold, fontWeight: "900", fontSize: 10, letterSpacing: 1, marginBottom: 1 },
  headerTitle:  { color: C.orange, fontWeight: "800", fontSize: 15 },
  headerSub:    { color: C.soft, fontSize: 11.5, marginTop: 1 },
  closeBtn:     { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  grid:         { flexDirection: "row", flexWrap: "wrap", padding: 16, gap: 12 },
  gridCell:     { width: "47%", backgroundColor: C.bg, borderRadius: 12, padding: 14 },
  gridLabel:    { color: C.dim, fontSize: 11, fontWeight: "700", marginBottom: 6 },
  gridValue:    { color: C.text, fontWeight: "800", fontSize: 15 },
  timerRow:     { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingBottom: 14 },
  timerText:    { fontWeight: "800", fontSize: 13 },
  btnRow:       { flexDirection: "row", padding: 16, paddingTop: 4, gap: 10 },
  acceptBtn:    { flex: 1.3, backgroundColor: C.green, borderRadius: 14, paddingVertical: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: C.green, shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } },
  acceptBtnTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
  declineBtn:   { flex: 1, backgroundColor: C.redBg, borderRadius: 14, paddingVertical: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.red },
  declineBtnTxt:{ color: C.red, fontWeight: "800", fontSize: 15 },
});

const nb = StyleSheet.create({
  overlay:    { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  dropdown:   { position: "absolute", right: 16, width: 300, backgroundColor: C.surface, borderRadius: R, borderWidth: 1, borderColor: C.lineHi, overflow: "hidden", shadowColor: "#000", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 10 },
  header:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, borderBottomWidth: 1, borderBottomColor: C.line },
  headerTxt:  { color: C.text, fontWeight: "800", fontSize: 15 },
  empty:      { alignItems: "center", padding: 28, gap: 8 },
  emptyTxt:   { color: C.soft, fontSize: 13 },
  item:       { flexDirection: "row", padding: 14, borderBottomWidth: 1, borderBottomColor: C.line, gap: 10, alignItems: "flex-start" },
  itemDot:    { width: 8, height: 8, borderRadius: 4, backgroundColor: C.orange, marginTop: 5 },
  itemTitle:  { color: C.text, fontWeight: "700", fontSize: 13, marginBottom: 2 },
  itemSub:    { color: C.green, fontSize: 12 },
  itemTime:   { color: C.dim, fontSize: 11, marginTop: 2 },
  itemTapHint:{ color: C.orange, fontSize: 11, fontWeight: "700", marginTop: 4 },
});

const bm = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "flex-end" },
  sheet:        { backgroundColor: C.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingBottom: 40, paddingTop: 8, borderWidth: 1, borderColor: C.line },
  handle:       { width: 40, height: 4, backgroundColor: "#2A2F3A", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  headerRow:    { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 20 },
  headerIcon:   { width: 56, height: 56, borderRadius: 28, backgroundColor: C.orangeBg, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.orangeLine },
  headerTitle:  { color: C.text, fontSize: 18, fontWeight: "900" },
  headerSub:    { color: C.soft, fontSize: 12, marginTop: 2 },
  closeBtn:     { width: 34, height: 34, borderRadius: 17, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" },
  detailBox:    { backgroundColor: C.surface2, borderRadius: R, marginBottom: 14, borderWidth: 1, borderColor: C.line },
  detailRow:    { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: C.line },
  detailLabel:  { color: C.dim, fontSize: 12, fontWeight: "700" },
  detailValue:  { color: C.text, fontSize: 14, fontWeight: "700" },
  privacyNote:  { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,107,0,0.08)", borderRadius: 10, padding: 12, marginBottom: 16, borderWidth: 1, borderColor: "rgba(255,107,0,0.2)" },
  privacyTxt:   { color: C.orange, fontSize: 12, fontWeight: "600" },
  acceptBtn:    { backgroundColor: "#25D366", borderRadius: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", marginBottom: 10 },
  acceptBtnTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
  declineBtn:   { borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: C.lineHi, marginBottom: 12 },
  declineBtnTxt:{ color: C.red, fontWeight: "700", fontSize: 15 },
  note:         { color: C.dim, fontSize: 11, textAlign: "center" },
});

const sm = StyleSheet.create({
  overlay:    { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet:      { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36, paddingTop: 12 },
  sheetHandle:{ width: 40, height: 4, backgroundColor: "#2A2F3A", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  sheetHead:  { color: C.text, fontSize: 17, fontWeight: "800", paddingHorizontal: 20, marginBottom: 4 },
  sheetStatus:{ color: C.soft, fontSize: 13, paddingHorizontal: 20, marginBottom: 10 },
  sheetTitle: { color: C.soft, fontSize: 13, fontWeight: "700", paddingHorizontal: 20, marginBottom: 8 },
  item:       { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: C.line, gap: 14 },
  iconBox:    { width: 42, height: 42, borderRadius: 21, backgroundColor: C.orangeBg, alignItems: "center", justifyContent: "center" },
  itemLabel:  { color: C.text, fontSize: 15, fontWeight: "700" },
  itemSub:    { color: C.dim, fontSize: 12, marginTop: 2 },
});

const nd = StyleSheet.create({
  overlay:        { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  drawer:         { position: "absolute", right: 0, top: 0, bottom: 0, width: "80%", backgroundColor: "#0D1016", paddingHorizontal: 18, borderTopLeftRadius: 22, borderBottomLeftRadius: 22, shadowColor: "#000", shadowOffset: { width: -4, height: 0 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 16 },
  header:         { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
  title:          { color: C.text, fontSize: 18, fontWeight: "800" },
  closeBtn:       { width: 32, height: 32, borderRadius: 10, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" },
  item:           { flexDirection: "row", alignItems: "center", paddingVertical: 13 },
  iconWrap:       { width: 34, height: 34, borderRadius: 11, backgroundColor: C.orangeBg, alignItems: "center", justifyContent: "center", marginRight: 12 },
  itemLabel:      { flex: 1, color: "#E5E7EB", fontSize: 15, fontWeight: "600" },
  divider:        { height: 1, backgroundColor: C.line, marginVertical: 10 },
});

const aw = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", justifyContent: "center", alignItems: "center", padding: 24 },
  sheet:        { backgroundColor: C.surface, borderRadius: 24, padding: 28, width: "100%", borderWidth: 1.5, borderColor: C.orange, alignItems: "center" },
  iconWrap:     { width: 64, height: 64, borderRadius: 32, backgroundColor: C.orangeBg, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  title:        { color: C.text, fontSize: 20, fontWeight: "800", marginBottom: 10, textAlign: "center" },
  sub:          { color: C.soft, fontSize: 14, lineHeight: 22, textAlign: "center", marginBottom: 24 },
  onlineBtn:    { width: "100%", backgroundColor: C.orangeBg, borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10, borderWidth: 1.5, borderColor: C.orange },
  onlineBtnTxt: { color: C.orange, fontWeight: "800", fontSize: 16 },
  offlineBtn:   { width: "100%", backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: C.lineHi },
  offlineBtnTxt:{ color: C.soft, fontWeight: "600", fontSize: 15 },
});

const bk = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", justifyContent: "center", alignItems: "center", padding: 24 },
  sheet:        { backgroundColor: C.surface, borderRadius: 24, padding: 28, width: "100%", borderWidth: 1.5, alignItems: "center" },
  iconWrap:     { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  title:        { color: C.text, fontSize: 20, fontWeight: "800", marginBottom: 10, textAlign: "center" },
  sub:          { color: C.soft, fontSize: 14, lineHeight: 22, textAlign: "center", marginBottom: 24 },
  primaryBtn:   { flexDirection: "row", width: "100%", borderRadius: 14, paddingVertical: 16, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  primaryBtnTxt:{ color: "#fff", fontWeight: "800", fontSize: 16 },
  laterBtn:     { paddingVertical: 12, alignItems: "center" },
  laterTxt:     { color: C.dim, fontSize: 13 },
});

const ub = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "flex-end" },
  sheet:        { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40, borderWidth: 1, borderColor: C.line, borderBottomWidth: 0 },
  handle:       { width: 40, height: 4, backgroundColor: "#2A2F3A", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  iconWrap:     { width: 60, height: 60, borderRadius: 30, backgroundColor: C.goldBg, alignItems: "center", justifyContent: "center", alignSelf: "center", marginBottom: 12 },
  title:        { color: C.text, fontWeight: "800", fontSize: 20, textAlign: "center", marginBottom: 8 },
  sub:          { color: C.soft, fontSize: 13.5, textAlign: "center", lineHeight: 20, marginBottom: 20 },
  featureList:  { backgroundColor: C.bg, borderRadius: 14, padding: 16, marginBottom: 16, gap: 10 },
  featureRow:   { flexDirection: "row", alignItems: "center", gap: 10 },
  featureCheck: { width: 22, height: 22, borderRadius: 7, backgroundColor: C.greenBg, alignItems: "center", justifyContent: "center" },
  featureTxt:   { color: "#D1D5DB", fontSize: 13.5 },
  upgradeBtn:   { backgroundColor: C.orange, borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10 },
  upgradeBtnTxt:{ color: "#fff", fontWeight: "800", fontSize: 16 },
  laterBtn:     { paddingVertical: 12, alignItems: "center" },
  laterTxt:     { color: C.dim, fontSize: 13 },
});