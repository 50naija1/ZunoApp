import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAudioPlayer } from "expo-audio";
import { startRingtone, stopRingtone } from "../services/ringtone";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AdvertiseScreen from "../screens/advertise";
import MessagesScreen from "../screens/MessagesScreen";
import MyAdsScreen from "../screens/MyAdsScreen";
import PerformanceScreen from "../screens/PerformanceScreen";
import PromoteServiceScreen from "../screens/PromoteServiceScreen";
import SettingsScreen from "../screens/SettingsScreen";
import { iconEmoji, useZunoCatalog } from "../screens/useZunoCatalog";
import { useAuth } from "../services/context";
import { setupNotificationListeners, setupPushNotifications } from "../services/notificationService";
import { socketService } from "../services/socketService";

const API = "https://zuno.ng/api";
const ADMIN_WA = "2348144202404"; // used by the booking accept flow (moved here from AlertsScreen)

// ─── Format message timestamp (e.g. "2:45 PM") ────────────────────────────────
function fmtMsgTime(dateStr: string) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  let hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const minStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return `${hours}:${minStr} ${ampm}`;
}

// ─── Beep ─────────────────────────────────────────────────────────────────────
async function playBeep() {
  startRingtone();
}

// ─── Job Alert Popup ──────────────────────────────────────────────────────────
function JobAlertPopup({ job, onAccept, onDecline, isBasic, onUpgrade }: { job: any; onAccept: () => void; onDecline: () => void; isBasic?: boolean; onUpgrade?: () => void }) {
 const [secondsLeft, setSecondsLeft] = useState(600); // 600 seconds = 10 minutes, matches server PREMIUM_WINDOW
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
    setSecondsLeft(s => (s > 0 ? s - 1 : 0));
  }, 1000);
  return () => clearInterval(t);
}, []);

useEffect(() => {
  if (secondsLeft === 0) {
    onDecline();
  }
}, [secondsLeft]);

  const mins        = Math.floor(secondsLeft / 60);
  const secs        = secondsLeft % 60;
  const timeStr     = `${mins}:${secs.toString().padStart(2, "0")}`;
  const urgentColor = secondsLeft < 60 ? "#ef4444" : "#FF6B00";

  return (
    <Modal transparent animationType="none" statusBarTranslucent>
      <View style={pp.overlay}>
        <Animated.View style={[pp.card, { transform: [{ scale: scaleAnim }], opacity: opacityAnim }]}>
          <View style={pp.header}>
            <View style={pp.headerLeft}>
              <View style={pp.bellIcon}><Ionicons name="notifications" size={20} color="#FF6B00" /></View>
              <View>
                <Text style={pp.headerTitle}>NEW JOB NEAR YOU</Text>
                <Text style={pp.headerSub}>Alert repeating until accepted</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onDecline} style={pp.closeBtn}>
              <Ionicons name="close" size={18} color="#888" />
            </TouchableOpacity>
          </View>
          <View style={pp.grid}>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>SERVICE</Text>
              <Text style={pp.gridValue}>{job.category || job.title || "New Job"}</Text>
            </View>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>LOCATION</Text>
              <Text style={pp.gridValue}>{job.lga || job.location || "Lagos"}</Text>
            </View>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>DISTANCE</Text>
              <Text style={pp.gridValue}>
                {job.distance_km != null ? `${Number(job.distance_km).toFixed(1)} km` : (job.distance || "Nearby")}
              </Text>
            </View>
            <View style={pp.gridCell}>
              <Text style={pp.gridLabel}>BUDGET</Text>
              <Text style={[pp.gridValue, pp.budgetText]}>₦{Number(job.budget || 0).toLocaleString()}</Text>
            </View>
          </View>
          <View style={pp.timerRow}>
            <Ionicons name="time-outline" size={14} color={urgentColor} />
            <Text style={[pp.timerText, { color: urgentColor }]}>{"  "}Expires in {timeStr}</Text>
          </View>
          <View style={pp.btnRow}>
            <TouchableOpacity
              style={[pp.acceptBtn, isBasic && { backgroundColor: '#FF6B00' }]}
              onPress={isBasic ? onUpgrade : onAccept}
              activeOpacity={0.85}>
              <Ionicons name={isBasic ? "lock-closed" : "checkmark"} size={18} color="#fff" />
              <Text style={pp.acceptBtnTxt}>{isBasic ? ' UPGRADE TO ACCEPT' : ' ACCEPT JOB'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={pp.declineBtn} onPress={onDecline} activeOpacity={0.85}>
              <Ionicons name="close" size={16} color="#ef4444" />
              <Text style={pp.declineBtnTxt}> Decline</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ─── Accepted Job Card ────────────────────────────────────────────────────────
function AcceptedJobCard({ clientName, phone, jobTitle, onDismiss, onChat }: {
  clientName: string; phone: string; jobTitle: string; onDismiss: () => void; onChat: () => void;
}) {
  const [minutesLeft, setMinutesLeft] = useState(60);

  useEffect(() => {
    const t = setInterval(() => {
      setMinutesLeft(m => { if (m <= 1) { clearInterval(t); onDismiss(); return 0; } return m - 1; });
    }, 60000);
    return () => clearInterval(t);
  }, []);

  const waNumber  = phone.replace(/\D/g, "");
  const waMessage = encodeURIComponent(`Hello, I'm your Zuno artisan for the ${jobTitle} job. I'll be with you shortly.`);
  const waLink    = `https://wa.me/234${waNumber.replace(/^0/, "")}?text=${waMessage}`;

  return (
    <View style={ac.card}>
      <View style={ac.cardTop}>
        <View style={ac.iconBox}><Ionicons name="checkmark-circle" size={22} color="#22c55e" /></View>
        <View style={{ flex: 1 }}>
          <Text style={ac.cardTitle}>Job Accepted!</Text>
          <Text style={ac.cardSub}>{jobTitle}</Text>
        </View>
        <TouchableOpacity onPress={onDismiss} style={ac.closeBtn}>
          <Ionicons name="close" size={16} color="#555" />
        </TouchableOpacity>
      </View>
      <Text style={ac.clientName}>Client: {clientName}</Text>
      <TouchableOpacity style={ac.phoneRow} onPress={() => Linking.openURL(`tel:${phone}`)}>
        <Ionicons name="call" size={18} color="#22c55e" />
        <Text style={ac.phoneNum}>{phone}</Text>
        <Text style={ac.tapHint}>Tap to call</Text>
      </TouchableOpacity>
      <TouchableOpacity style={ac.chatBtn} onPress={onChat}>
        <Ionicons name="chatbubble-ellipses" size={20} color="#fff" />
        <Text style={ac.chatBtnTxt}>Chat with Client</Text>
      </TouchableOpacity>
      <View style={ac.timerRow}>
        <Ionicons name="time-outline" size={12} color="#555" />
        <Text style={ac.timerTxt}>{"  "}Contact info hidden in {minutesLeft} min</Text>
      </View>
    </View>
  );
}

// ─── Featured Artisan Card ────────────────────────────────────────────────────
function FeaturedArtisanCard({ promotion, loading, onPromote, onViewPerformance }: { promotion: any; loading: boolean; onPromote: () => void; onViewPerformance: () => void }) {
  if (loading) {
    return (
      <View style={fa.card}>
        <ActivityIndicator color="#8B5CF6" />
      </View>
    );
  }

  if (!promotion) {
    return (
      <View style={fa.card}>
        <View style={fa.row}>
          <View style={fa.iconCircle}><Text style={{ fontSize: 22 }}>👑</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={fa.title}>FEATURED ARTISAN</Text>
            <Text style={fa.sub}>Get more visibility & appear in front of customers searching for your services.</Text>
          </View>
        </View>
        <View style={fa.statusRow}>
          <View style={fa.dotRed} />
          <Text style={fa.statusTxtRed}>Not Active</Text>
        </View>
        <TouchableOpacity style={fa.promoteBtn} onPress={onPromote} activeOpacity={0.85}>
          <Text style={fa.promoteBtnTxt}>⭐ Promote My Profile</Text>
        </TouchableOpacity>
      </View>
    );
  }

 if (promotion.payment_status === 'pending_verification') {
    return (
      <View style={fa.card}>
        <View style={fa.row}>
          <View style={fa.iconCircle}><Text style={{ fontSize: 22 }}>👑</Text></View>
          <Text style={fa.title}>FEATURED ARTISAN</Text>
        </View>
        <View style={fa.statusRow}>
          <View style={fa.dotYellow} />
          <Text style={fa.statusTxtYellow}>Payment Verification Pending</Text>
        </View>
        <Text style={fa.pendingTxt}>Your payment has been submitted and is waiting for verification.</Text>
      </View>
    );
  }

 if (promotion.status === 'active' && promotion.payment_status === 'successful') {
    const expiresDate = promotion.expires_at ? new Date(promotion.expires_at) : null;
    const daysLeft = expiresDate ? Math.max(0, Math.ceil((expiresDate.getTime() - Date.now()) / 86400000)) : null;
    const a = promotion.analytics || {};
    return (
      <View style={fa.card}>
        <View style={fa.row}>
          <View style={fa.iconCircle}><Text style={{ fontSize: 22 }}>👑</Text></View>
          <Text style={[fa.title, { flex: 1 }]}>FEATURED ARTISAN</Text>
          {daysLeft !== null && (
            <View style={fa.daysBadge}>
              <Text style={fa.daysBadgeTxt}>{daysLeft}</Text>
              <Text style={fa.daysBadgeLbl}>Days Left</Text>
            </View>
          )}
        </View>
        <View style={fa.statusRow}>
          <View style={fa.dotGreen} />
          <Text style={fa.statusTxtGreen}>Active</Text>
        </View>
        <Text style={fa.metaTxt}>{promotion.category} • {promotion.lga}</Text>
        {expiresDate && (
          <Text style={fa.expiresTxt}>
            Expires on {expiresDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
          </Text>
        )}
        <View style={fa.statsRow}>
          <View style={fa.statBox}><Text style={fa.statNum}>{a.profile_views ?? 0}</Text><Text style={fa.statLbl}>Profile Views</Text></View>
          <View style={fa.statBox}><Text style={fa.statNum}>{a.chat_clicks ?? 0}</Text><Text style={fa.statLbl}>Chat Clicks</Text></View>
          <View style={fa.statBox}><Text style={fa.statNum}>{a.job_enquiries ?? 0}</Text><Text style={fa.statLbl}>Job Enquiries</Text></View>
        </View>
        <View style={fa.btnRow}>
         <TouchableOpacity style={fa.ghostBtn} onPress={onViewPerformance} activeOpacity={0.85}>
  <Text style={fa.ghostBtnTxt}>View Performance</Text>
</TouchableOpacity>
<TouchableOpacity style={fa.promoteBtnSm} onPress={onPromote} activeOpacity={0.85}>
  <Text style={fa.promoteBtnTxt}>Renew Now</Text>
</TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={fa.card}>
      <View style={fa.row}>
        <View style={fa.iconCircle}><Text style={{ fontSize: 22 }}>👑</Text></View>
        <Text style={fa.title}>FEATURED ARTISAN</Text>
      </View>
      <View style={fa.statusRow}>
        <View style={fa.dotGrey} />
        <Text style={fa.statusTxtGrey}>
          {promotion.payment_status === 'rejected' ? 'Payment Could Not Be Verified' : 'Promotion Expired'}
        </Text>
      </View>
      <TouchableOpacity style={fa.promoteBtn} onPress={onPromote} activeOpacity={0.85}>
        <Text style={fa.promoteBtnTxt}>
          {promotion.payment_status === 'rejected' ? '⭐ Try Again' : '⭐ Promote Again'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Notification Bell Dropdown ───────────────────────────────────────────────
// Now shows BOTH job alerts and booking-request alerts (merged in from what
// used to be the separate Alerts tab). Tapping a booking alert reopens the
// Accept/Decline modal via onBookingTap.
function NotificationBell({ alerts, onClose, onBookingTap }: { alerts: any[]; onClose: () => void; onBookingTap: (booking: any) => void }) {
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={nb.overlay} activeOpacity={1} onPress={onClose}>
        <View style={nb.dropdown}>
          <View style={nb.header}>
            <Text style={nb.headerTxt}>Notifications</Text>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={20} color="#888" /></TouchableOpacity>
          </View>
          {alerts.length === 0 ? (
            <View style={nb.empty}>
              <Text style={nb.emptyEmoji}>🔕</Text>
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
                      {isBooking && <Text style={nb.itemTapHint}>Tap to Accept or Decline →</Text>}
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
// Moved here from AlertsScreen so it fires no matter which tab the artisan is
// on — it's driven by a socket listener that now lives in ArtisanDashboard,
// which stays mounted the whole time the artisan is using the app.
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
              <Text style={{ fontSize: 28 }}>📅</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={bm.headerTitle}>New Booking Request</Text>
              <Text style={bm.headerSub}>A customer wants to book you</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={bm.closeBtn}>
              <Ionicons name="close" size={20} color="#888" />
            </TouchableOpacity>
          </View>

          <View style={bm.detailBox}>
            <View style={bm.detailRow}>
              <Text style={bm.detailLabel}>CLIENT</Text>
              <Text style={bm.detailValue}>{booking.client_name || "—"}</Text>
            </View>
            <View style={bm.detailRow}>
              <Text style={bm.detailLabel}>TRADE</Text>
              <Text style={[bm.detailValue, { color: "#FF6B00" }]}>{booking.trade || "—"}</Text>
            </View>
            <View style={bm.detailRow}>
              <Text style={bm.detailLabel}>LOCATION</Text>
              <Text style={[bm.detailValue, { color: "#22c55e" }]}>📍 {booking.lga || "Lagos"}</Text>
            </View>
            <View style={[bm.detailRow, { borderBottomWidth: 0 }]}>
              <Text style={bm.detailLabel}>JOB DESC</Text>
              <Text style={[bm.detailValue, { flex: 1, textAlign: "right" }]}>{booking.job_desc || "Not specified"}</Text>
            </View>
          </View>

          <View style={bm.privacyNote}>
            <Ionicons name="shield-checkmark" size={14} color="#FF6B00" />
            <Text style={bm.privacyTxt}>  Client contact shared by admin after you accept</Text>
          </View>

          <TouchableOpacity style={bm.acceptBtn} onPress={onAccept} activeOpacity={0.85}>
            <Ionicons name="logo-whatsapp" size={20} color="#fff" />
            <Text style={bm.acceptBtnTxt}>  Accept — Contact Admin</Text>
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
                  color={item.icon === "logo-whatsapp" ? "#25D366" : "#FF6B00"}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={sm.itemLabel}>{item.label}</Text>
                <Text style={sm.itemSub}>{item.sub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#444" />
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
        <View style={nd.drawer}>
          <View style={nd.header}>
            <Text style={nd.title}>Menu</Text>
            <TouchableOpacity onPress={onClose} style={nd.closeBtn}>
              <Ionicons name="close" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          <View>
            {topItems.map(item => (
              <TouchableOpacity key={item.label} style={nd.item} activeOpacity={0.7} onPress={item.action}>
                <View style={nd.iconWrap}><Ionicons name={item.icon} size={18} color="#FF6B00" /></View>
                <Text style={nd.itemLabel}>{item.label}</Text>
                <Ionicons name="chevron-forward" size={16} color="#4B5563" />
              </TouchableOpacity>
            ))}
          </View>
          <View style={nd.divider} />
          <View>
            {midItems.map(item => (
              <TouchableOpacity key={item.label} style={nd.item} activeOpacity={0.7} onPress={item.action}>
                <View style={nd.iconWrap}><Ionicons name={item.icon} size={18} color="#FF6B00" /></View>
                <Text style={nd.itemLabel}>{item.label}</Text>
                <Ionicons name="chevron-forward" size={16} color="#4B5563" />
              </TouchableOpacity>
            ))}
          </View>
          <View style={nd.divider} />
          <TouchableOpacity style={nd.item} activeOpacity={0.7} onPress={onLogout}>
            <View style={[nd.iconWrap, nd.iconWrapDanger]}><Ionicons name="log-out-outline" size={18} color="#EF4444" /></View>
            <Text style={[nd.itemLabel, nd.itemLabelDanger]}>Logout</Text>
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
          <Text style={aw.emoji}>⚠️</Text>
          <Text style={aw.title}>Active Job In Progress</Text>
          <Text style={aw.sub}>
            You still have an active job assigned to you.{"\n\n"}
            <Text style={{ color: "#ef4444", fontWeight: "700" }}>
              Repeated no-shows or abandoned jobs may lead to temporary account suspension.
            </Text>
          </Text>
          <TouchableOpacity style={aw.onlineBtn} onPress={onGoOnline} activeOpacity={0.85}>
            <Text style={aw.onlineBtnTxt}>Go Online Anyway</Text>
          </TouchableOpacity>
          <TouchableOpacity style={aw.offlineBtn} onPress={onStayOffline} activeOpacity={0.85}>
            <Text style={aw.offlineBtnTxt}>Stay Offline</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Missed Job Card ─────────────────────────────────────────────────────────
const CARD_COLORS = ['#FF6B00']; // single brand color — no more rotating rainbow accents
function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const h = Math.floor(diff / 3600000);
  const m = Math.floor(diff / 60000);
  if (h >= 1) return `${h}h ago`;
  if (m >= 1) return `${m}m ago`;
  return 'Just now';
}
function MissedJobCard({ job, isBasic, onTap }: { job: any; isBasic: boolean; onTap: () => void }) {
  const accent = CARD_COLORS[(job.id || 0) % CARD_COLORS.length];
  return (
    <TouchableOpacity
      activeOpacity={isBasic ? 0.75 : 1}
      onPress={isBasic ? onTap : undefined}
      style={[mj.card, { borderLeftColor: accent }]}
    >
      <View style={mj.cardTop}>
        <View style={[mj.skillIcon, { backgroundColor: accent + '22', borderColor: accent + '44' }]}>
          <Text style={mj.skillEmoji}>🔧</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={mj.skillName}>{job.skill || job.job_category || 'Artisan Job'}</Text>
          <Text style={mj.jobType}>Artisan Job</Text>
        </View>
        <View style={mj.missedBadge}>
          <Text style={mj.missedBadgeTxt}>● MISSED</Text>
        </View>
      </View>
      <View style={mj.cardDetails}>
        <Text style={mj.detailRow}>📍 <Text style={mj.detailArea}>{job.area || job.job_lga || ''}</Text></Text>
        <Text style={mj.detailRow}>🏠 <Text style={mj.detailAddress}>{job.shortAddress || job.job_location || ''}</Text></Text>
      </View>
      <View style={mj.cardBottom}>
        <View style={mj.budgetPill}>
          <Text style={mj.budgetTxt}>💰 ₦{Number(job.budget || job.job_budget || 0).toLocaleString()}+</Text>
        </View>
        <Text style={mj.timeTxt}>🕒 {timeAgo(job.missedAt || job.createdAt || new Date().toISOString())}</Text>
      </View>
      {isBasic && (
        <View style={mj.cardCta}>
          <Text style={mj.ctaHint}>Tap to unlock jobs like this</Text>
          <View style={mj.ctaBadge}><Text style={mj.ctaBadgeTxt}>Upgrade ⚡</Text></View>
        </View>
      )}
    </TouchableOpacity>
  );
}

// ─── Upgrade Bottom Sheet ─────────────────────────────────────────────────────
function UpgradeBottomSheet({ job, onClose, onUpgrade }: { job: any; onClose: () => void; onUpgrade: () => void }) {
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={mj.sheetOverlay} activeOpacity={1} onPress={onClose}>
        <View style={mj.sheet}>
          <View style={mj.sheetHandle} />
          <Text style={mj.sheetEmoji}>⚡</Text>
          <Text style={mj.sheetTitle}>You're missing real money</Text>
          <Text style={mj.sheetSub}>
            This {job?.skill || 'artisan'} job paid{' '}
            <Text style={{ color: '#FFC107', fontWeight: '700' }}>
              ₦{Number(job?.budget || 0).toLocaleString()}+
            </Text>. Pro artisans got it instantly. You didn't.
          </Text>
          <View style={mj.featureList}>
            {[
              'Receive all job alerts instantly',
              'Priority over Basic artisans',
              'Unlimited job notifications',
              '24/7 real-time dispatch',
            ].map((f, i) => (
              <View key={i} style={mj.featureRow}>
                <View style={mj.featureCheck}><Text style={{ color: '#22c55e', fontSize: 12 }}>✓</Text></View>
                <Text style={mj.featureTxt}>{f}</Text>
              </View>
            ))}
          </View>
          <TouchableOpacity style={mj.upgradeBtn} onPress={onUpgrade} activeOpacity={0.85}>
            <Text style={mj.upgradeBtnTxt}>Upgrade to Pro Now ⚡</Text>
          </TouchableOpacity>
          <TouchableOpacity style={mj.laterBtn} onPress={onClose}>
            <Text style={mj.laterTxt}>Maybe later</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

// ─── Artisan Dashboard ────────────────────────────────────────────────────────
function ArtisanDashboard({ artisan, token }: any) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { refreshArtisanData } = useAuth();

  const [online,           setOnline]           = useState<boolean>(
    artisan?.availability_toggle === 1 || artisan?.availability_toggle === true
  );
  const [alerts,           setAlerts]           = useState<any[]>([]);
  const [refreshing,       setRefreshing]       = useState(false);
  const [togglingOnline,   setTogglingOnline]   = useState(false);
  const [pendingJob,       setPendingJob]       = useState<any | null>(null);
  const [acceptedInfo,     setAcceptedInfo]     = useState<any | null>(null);
  const [chatRoom,         setChatRoom]         = useState<string>("");
  const [showBell,         setShowBell]         = useState(false);
  const [showSupportMenu,  setShowSupportMenu]  = useState(false);
  const [showDrawer,       setShowDrawer]       = useState(false);
  const [showMessages,     setShowMessages]     = useState(false);
  const [messagesAutoRoom, setMessagesAutoRoom] = useState<string | null>(null);
  const [showSettings,     setShowSettings]     = useState(false);
  const [activeSnooze,     setActiveSnooze]     = useState<number | null>(null);
  const [showActiveJobWarn, setShowActiveJobWarn] = useState(false);
  const [missedJobs,       setMissedJobs]       = useState<any[]>([]);
  const [missedTotal,      setMissedTotal]      = useState(0);
  const [missedEarnings,   setMissedEarnings]   = useState(0);
  const [showUpgradeSheet, setShowUpgradeSheet] = useState(false);
  const [selectedMissedJob,setSelectedMissedJob]= useState<any>(null);
  const [locationGranted, setLocationGranted] = useState<boolean | null>(null);
  const [locationBlocked, setLocationBlocked] = useState(false);
  // ── Booking request state — moved here from AlertsScreen so the modal
  // fires regardless of which tab the artisan currently has open ──────────
  const [bookingAlert,     setBookingAlert]     = useState<any | null>(null);

  const [myPromotion,      setMyPromotion]      = useState<any>(null);
  const [loadingPromotion, setLoadingPromotion]  = useState(true);
  const [showAdvertise,    setShowAdvertise]     = useState(false);
  const [showPromoteService, setShowPromoteService] = useState(false);
  const [showMyAds, setShowMyAds] = useState(false);
  const [showPerformance, setShowPerformance] = useState(false);

  const beepInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const snoozeTimer  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenJobIds   = useRef<Set<string>>(new Set());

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
      body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
    });
  } catch (e) {
    console.warn("[Location] capture failed:", e);
  }
};

useEffect(() => {
    captureAndSendLocation();
  }, []);

  useEffect(() => {
    if (online) {
      captureAndSendLocation();
      locationInterval.current = setInterval(captureAndSendLocation, 5 * 60 * 1000);
    } else if (locationInterval.current) {
      clearInterval(locationInterval.current);
      locationInterval.current = null;
    }
    return () => { if (locationInterval.current) clearInterval(locationInterval.current); };
  }, [online]);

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

   fetchAlerts();
    fetchMissedJobs();
    fetchMyPromotion();
   // AFTER — logs the real error so you can see what's failing
setupPushNotifications(token).catch((err) => {
  console.error("[Push] FAILED:", err);
});
    const removeSub = setupNotificationListeners((_jobId: any) => { fetchAlerts(); });

    // ── job_taken: another artisan accepted — stop beep and dismiss popup ──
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
      // Also refresh alerts list
      fetchAlerts();
    });

    // ── missedJobAdded: real-time counter update ──────────────────────────
    const unsubMissedJob = socketService.onMissedJobAdded((data: any) => {
      setMissedTotal(data.totalMissedJobs   || 0);
      setMissedEarnings(data.potentialEarnings || 0);
      if (data.missedJob) {
        setMissedJobs(prev => [data.missedJob, ...prev].slice(0, 20));
      }
    });

    // ── New booking request — moved here from AlertsScreen. This listener
    // now lives on the always-mounted Dashboard, so the Accept/Decline modal
    // fires no matter which tab the artisan currently has open ────────────
    const unsubBooking = socketService.onNewBooking((booking: any) => {
      setBookingAlert(booking);
      setAlerts(prev => [{
        id:         `booking_${booking.booking_id}`,
        title:      `📅 New Booking — ${booking.trade || "Service Request"}`,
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
      unsubBooking();
      removeSub();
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
      // Preserve any booking-type alerts already in state — this endpoint
      // only ever returns job alerts, so a plain overwrite would silently
      // drop booking requests every time this refreshes.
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

  // ── Booking accept/decline — moved here from AlertsScreen ────────────────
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

  const toggleOnline = async (val: boolean) => {
    if (val) {
      const activeJob = await AsyncStorage.getItem("zuno_active_job").catch(() => null);
      if (activeJob) { setShowActiveJobWarn(true); return; }
    }
    await _doToggleOnline(val);
  };

  const _doToggleOnline = async (val: boolean) => {
    setOnline(val);
    setActiveSnooze(null);
    if (snoozeTimer.current) { clearTimeout(snoozeTimer.current); snoozeTimer.current = null; }
    setTogglingOnline(true);
    socketService.emitToggle(artisan.id, val ? 1 : 0);
    try {
      await fetch(`${API}/artisan/availability`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ is_online: val }),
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
      setOnline(true);
      setActiveSnooze(null);
      socketService.emitToggle(artisan.id, 1);
      fetch(`${API}/artisan/availability`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ is_online: true }),
      }).catch(() => {});
    }, hours * 3600000);
  };

  const onRefresh = async () => {
    setRefreshing(true);
   await Promise.all([fetchAlerts(), fetchMissedJobs(), fetchMyPromotion(), refreshArtisanData()]);
    setRefreshing(false);
  };

  const isBasic    = !artisan?.subscription_plan || artisan.subscription_plan === 'basic';
  const photoUri   = artisan?.profile_photo || artisan?.photo || null;
  // Job-alerts-only view for the dashboard's "Recent Job Alerts" section —
  // booking alerts now live in the Notifications bell instead, so they're
  // filtered out here to avoid showing up twice in different shapes.
  const jobAlertsOnly = alerts.filter((a: any) => a.type !== "booking");
  const unreadCount   = alerts.filter((a: any) => a.type !== "booking" && (a.status === "pending" || !a.read)).length;
  const topBarPadding = insets.top + 12;

  // An active-job conversation, synthesized locally so it shows up in the
  // Messages list even before/without a dedicated backend conversations record.
  const activeJobConversation = acceptedInfo && chatRoom ? {
    id: chatRoom,
    room: chatRoom,
    customer_name: acceptedInfo.clientName,
    customer_photo: null,
    job_category: acceptedInfo.jobTitle,
    job_location: artisan?.lga || "Lagos",
    last_message: "",
    last_message_time: new Date().toISOString(),
    unread_count: 0,
    status: "active" as const,
    online: true,
  } : null;

if (locationGranted === null) {
    return (
      <View style={[d.root, { alignItems: "center", justifyContent: "center" }]}>
        <StatusBar barStyle="light-content" />
        <ActivityIndicator color="#FF6B00" size="large" />
        <Text style={{ color: "#888", marginTop: 16, fontSize: 14 }}>Checking location access...</Text>
      </View>
    );
  }

 if (locationGranted === false) {
    return (
      <View style={[d.root, { alignItems: "center", justifyContent: "center", padding: 28 }]}>
        <StatusBar barStyle="light-content" />
        <Ionicons name="location" size={64} color="#FF6B00" />
        <Text style={{ color: "#fff", fontSize: 20, fontWeight: "800", marginTop: 20, textAlign: "center" }}>
          Location Required
        </Text>
        <Text style={{ color: "#888", fontSize: 14, marginTop: 10, textAlign: "center", lineHeight: 20 }}>
          {locationBlocked
            ? "Location access is turned off in your phone settings. Please enable it there to continue using Zuno."
            : "Zuno needs your location to match you with nearby jobs and show customers how far away you are. Please enable location access to continue."}
        </Text>
        <TouchableOpacity
          style={{ backgroundColor: "#FF6B00", borderRadius: 14, paddingVertical: 16, paddingHorizontal: 32, marginTop: 28 }}
          onPress={locationBlocked ? () => Linking.openSettings() : captureAndSendLocation}
          activeOpacity={0.85}>
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>
            {locationBlocked ? "Open Settings" : "Enable Location"}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={d.root}>
      <StatusBar barStyle="light-content" backgroundColor="#FF6B00" translucent />
      {pendingJob && (
        <JobAlertPopup
          job={pendingJob}
          onAccept={handleAccept}
          onDecline={handleDecline}
          isBasic={isBasic}
          onUpgrade={() => {
            stopBeep();
            setPendingJob(null);
            setSelectedMissedJob(pendingJob);
            setShowUpgradeSheet(true);
          }}
        />
      )}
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
      {showUpgradeSheet && selectedMissedJob && (
        <UpgradeBottomSheet
          job={selectedMissedJob}
          onClose={() => setShowUpgradeSheet(false)}
          onUpgrade={() => { setShowUpgradeSheet(false); router.push('/plans'); }}
        />
      )}
      <View style={[d.topBar, { paddingTop: topBarPadding }]}>
        <Text style={d.topBarBrand}>Zuno</Text>
        
        <View style={{ flex: 1 }} />
<TouchableOpacity
  style={[d.menuBtn, { marginRight: 8 }]}
  onPress={() => setShowMyAds(true)}
  activeOpacity={0.8}
>
  <Ionicons name="megaphone-outline" size={20} color="#fff" />
  {myPromotion?.status === "active" && (
    <View style={{ position: "absolute", top: -2, right: -2, backgroundColor: "#FF6B00", borderRadius: 8, minWidth: 16, height: 16, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}>
      <Text style={{ color: "#fff", fontSize: 9, fontWeight: "bold" }}>1</Text>
    </View>
  )}
</TouchableOpacity>
<TouchableOpacity style={d.menuBtn} onPress={() => setShowDrawer(true)} activeOpacity={0.8}>
  <Ionicons name="menu" size={22} color="#fff" />
</TouchableOpacity>
      </View>
      <NavDrawer
        visible={showDrawer}
        onClose={() => setShowDrawer(false)}
        onNotifications={() => { setShowDrawer(false); setShowBell(true); }}
        onProfile={() => { setShowDrawer(false); router.push("/profile"); }}
        onSupport={() => { setShowDrawer(false); setShowSupportMenu(true); }}
        onPremiumPlan={() => { setShowDrawer(false); router.push("/plans"); }}
        onSettings={() => { setShowDrawer(false); setShowSettings(true); }}
        onLogout={() => { setShowDrawer(false); /* TODO: wire to your real logout, e.g. logoutArtisan() from useAuth() */ }}
      />
      <MessagesScreen
        visible={showMessages}
        onClose={() => { setShowMessages(false); setMessagesAutoRoom(null); }}
        injectedConversation={activeJobConversation}
        autoOpenRoom={messagesAutoRoom}
      />
      <SettingsScreen
        visible={showSettings}
        onClose={() => setShowSettings(false)}
        onLogout={() => { setShowSettings(false); /* TODO: wire to your real logout, e.g. logoutArtisan() from useAuth() */ }}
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
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FF6B00" />}>
        {acceptedInfo && (
          <AcceptedJobCard
            clientName={acceptedInfo.clientName}
            phone={acceptedInfo.phone}
            jobTitle={acceptedInfo.jobTitle}
            onDismiss={() => setAcceptedInfo(null)}
            onChat={() => { setMessagesAutoRoom(chatRoom); setShowMessages(true); }}
          />
        )}
        <View style={d.greetCard}>
          <View style={{ flex: 1 }}>
            <Text style={d.greetSmall}>Good day,</Text>
            <Text style={d.greetName}>{artisan?.full_name || artisan?.name || "Artisan"}</Text>
            <Text style={d.greetSkill}>{artisan?.category || artisan?.skill || "Technician"}</Text>
            <Text style={d.greetLga}>📍 {artisan?.lga || "Lagos"}</Text>
          </View>
          <View style={d.avatarLarge}>
            {photoUri
              ? <Image source={{ uri: photoUri }} style={d.avatarLargeImg} />
              : <Ionicons name="person" size={36} color="#fff" />
            }
          </View>
        </View>
        <View style={d.card}>
          <View style={d.cardRow}>
            <Text style={d.cardTitle}>Availability Status</Text>
            <Switch value={online} onValueChange={toggleOnline} trackColor={{ false: "#333", true: "#22c55e" }} thumbColor="#fff" disabled={togglingOnline} />
          </View>
          <View style={[d.statusBadge, { backgroundColor: online ? "rgba(34,197,94,0.12)" : "rgba(100,100,100,0.12)" }]}>
            <View style={[d.statusDot, { backgroundColor: online ? "#22c55e" : "#666" }]} />
            <Text style={[d.statusTxt, { color: online ? "#22c55e" : "#888" }]}>
              {online ? "You are Online — Receiving job alerts actively"
                : activeSnooze ? `Snoozed ${activeSnooze}hr — Auto-resumes`
                : "You are Offline — Toggle ON to receive jobs"}
            </Text>
          </View>
          <View style={d.snoozeRow}>
            {[{ label: "⏸ Snooze 1hr", hrs: 1 }, { label: "⏸ Snooze 3hrs", hrs: 3 }, { label: "⏺ Go Offline", hrs: 0 }].map(({ label, hrs }) => (
              <TouchableOpacity key={hrs} style={[d.snoozeBtn, activeSnooze === hrs && hrs > 0 && d.snoozeBtnActive]} onPress={() => snooze(hrs)}>
                <Text style={[d.snoozeTxt, activeSnooze === hrs && hrs > 0 && d.snoozeTxtActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <View style={d.statsRow}>
          {[
            { num: artisan?.jobs_completed ?? "0",   lbl: "Jobs\nCompleted", color: "#FF6B00" },
            { num: artisan?.rating         ?? "0.0", lbl: "Star Rating",     color: "#FFC107" },
            { num: artisan?.total_reviews  ?? "0",   lbl: "Total\nReviews",  color: "#FFFFFF" },
          ].map((st, i) => (
            <View key={i} style={d.statBox}>
              <Text style={[d.statNum, { color: st.color }]}>{st.num}{i === 1 ? "★" : ""}</Text>
              <Text style={d.statLbl}>{st.lbl}</Text>
            </View>
          ))}
        </View>
        {artisan?.subscription_plan && artisan.subscription_plan !== "basic" ? (
          <View style={d.planBadgeCard}>
            <Text style={d.planBadgeEmoji}>{artisan.subscription_plan === "premium" ? "🌟" : "🏆"}</Text>
            <View style={{ flex: 1 }}>
              <Text style={d.planBadgeTitle}>{artisan.subscription_plan.toUpperCase()} PLAN</Text>
              <Text style={d.planBadgeSub}>Active subscription</Text>
            </View>
          </View>
        ) : (
          <View style={d.premiumCard}>
            <View style={{ flex: 1 }}>
              <Text style={d.premiumTitle}>Basic Plan</Text>
              <Text style={d.premiumSub}>Upgrade to receive priority job alerts</Text>
            </View>
            <TouchableOpacity style={d.upgradeBtn}>
              <Text style={d.upgradeTxt}>Upgrade →</Text>
            </TouchableOpacity>
          </View>
        )}

           <FeaturedArtisanCard
  promotion={myPromotion}
  loading={loadingPromotion}
  onPromote={() => setShowAdvertise(true)}
  onViewPerformance={() => setShowPerformance(true)}
/>

<TouchableOpacity
  style={{
    marginHorizontal: 16, marginTop: 4, marginBottom: 4,
    borderWidth: 1.5, borderColor: "#FF6B00", borderStyle: "dashed",
    borderRadius: 14, padding: 16,
    flexDirection: "row", alignItems: "center", gap: 12,
  }}
  onPress={() => setShowPromoteService(true)}
  activeOpacity={0.85}
>
  <Ionicons name="add-circle" size={22} color="#FF6B00" />
  <View style={{ flex: 1 }}>
    <Text style={{ color: "#FF6B00", fontWeight: "800", fontSize: 14 }}>Promote Another Service</Text>
    <Text style={{ color: "#888", fontSize: 12, marginTop: 2 }}>Promote another skill and get more jobs</Text>
  </View>
  <Ionicons name="chevron-forward" size={18} color="#FF6B00" />
</TouchableOpacity>

        <View style={{ marginHorizontal: 16, marginTop: 20, marginBottom: 4 }}>
          <Text style={{ color: "#fff", fontSize: 17, fontWeight: "900", marginBottom: 12 }}>Quick Access</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
            <TouchableOpacity
              style={qa.card}
              activeOpacity={0.8}
              onPress={() => { setMessagesAutoRoom(null); setShowMessages(true); }}
            >
              <View style={qa.iconWrap}>
                <Ionicons name="chatbubble-ellipses" size={22} color="#FF6B00" />
              </View>
              <Text style={qa.label}>Chats</Text>
              <Text style={qa.sub}>Message your clients</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={qa.card}
              activeOpacity={0.8}
              onPress={() => setShowBell(true)}
            >
              <View style={qa.iconWrap}>
                <Ionicons name="notifications" size={22} color="#FF6B00" />
                {unreadCount > 0 && (
                  <View style={qa.badge}>
                    <Text style={qa.badgeTxt}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
                  </View>
                )}
              </View>
              <Text style={qa.label}>Notifications</Text>
              <Text style={qa.sub}>Jobs & booking alerts</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={qa.card}
              activeOpacity={0.8}
              onPress={() => router.push('/plans')}
            >
              <View style={qa.iconWrap}>
                <Ionicons name="star" size={22} color="#FF6B00" />
              </View>
              <Text style={qa.label}>Premium Plan</Text>
              <Text style={qa.sub}>Upgrade for priority jobs</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={qa.card}
              activeOpacity={0.8}
              onPress={() => setShowSupportMenu(true)}
            >
              <View style={qa.iconWrap}>
                <Ionicons name="help-buoy" size={22} color="#FF6B00" />
              </View>
              <Text style={qa.label}>Support</Text>
              <Text style={qa.sub}>Get help fast</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={d.section}>
          <View style={d.sectionRow}>
            <Text style={d.sectionTitle}>Recent Job Alerts</Text>
            <TouchableOpacity onPress={fetchAlerts}><Text style={d.sectionLink}>Refresh 🔄</Text></TouchableOpacity>
          </View>
          {jobAlertsOnly.length === 0 ? (
            <View style={d.emptyBox}>
              <Text style={d.emptyEmoji}>📋</Text>
              <Text style={d.emptyText}>No alerts yet. Toggle ON to start receiving jobs.</Text>
            </View>
          ) : jobAlertsOnly.slice(0, 5).map((alert: any, i: number) => (
            <View key={alert.id ?? i} style={d.alertRow}>
              <View style={d.alertDot} />
              <View style={{ flex: 1 }}>
                <Text style={d.alertTitle}>{alert.title || alert.category || alert.service || "New Job"}</Text>
                <Text style={d.alertSub}>{alert.description || alert.message || ""}</Text>
                <Text style={d.alertMeta}>📍 {alert.lga || "Lagos"}{alert.budget ? `  ·  ₦${Number(alert.budget).toLocaleString()}` : ""}</Text>
              </View>
              <Text style={d.alertTime}>{alert.time || alert.created_at || "Now"}</Text>
            </View>
          ))}
        </View>

        {/* ── MISSED JOBS SECTION ─────────────────────────────────────────── */}
        <View style={[d.section, { paddingBottom: 20 }]}>
          <View style={d.sectionRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={d.sectionTitle}>Missed Jobs</Text>
              {missedTotal > 0 && (
                <View style={mj.badge}>
                  <Text style={mj.badgeTxt}>{missedTotal}</Text>
                </View>
              )}
            </View>
            <Text style={mj.timeLabel}>Last 24 hours</Text>
          </View>

          {missedTotal > 0 && (
            <View style={mj.counterBanner}>
              <View style={mj.counterTop}>
                <Text style={mj.fireEmoji}>🔥</Text>
                <Text style={mj.counterText}>
                  You missed{' '}
                  <Text style={mj.counterNum}>{missedTotal}</Text>
                  {' '}job{missedTotal !== 1 ? 's' : ''} today
                </Text>
              </View>
              <View style={mj.earningsRow}>
                <Text style={mj.moneyEmoji}>💰</Text>
                <Text style={mj.earningsText}>
                  ₦{missedEarnings.toLocaleString()}+ passed you by
                </Text>
              </View>
              {isBasic && (
                <View style={mj.proLine}>
                  <Text style={mj.proLineEmoji}>⚡</Text>
                  <Text style={mj.proLineTxt}>
                    Pro artisans got paid for all {missedTotal} of these
                  </Text>
                </View>
              )}
            </View>
          )}

          {missedJobs.length === 0 ? (
            <View style={d.emptyBox}>
              <Text style={d.emptyEmoji}>✅</Text>
              <Text style={d.emptyText}>
                No missed jobs in the last 24 hours.{' '}Stay online to keep it that way!
              </Text>
            </View>
          ) : (
            <>
              {missedJobs.slice(0, 5).map((job: any, i: number) => (
                <MissedJobCard
                  key={job.id ?? i}
                  job={job}
                  isBasic={isBasic}
                  onTap={() => { setSelectedMissedJob(job); setShowUpgradeSheet(true); }}
                />
              ))}
              {missedJobs.length > 5 && (
                <Text style={mj.moreTxt}>+ {missedJobs.length - 5} more missed jobs</Text>
              )}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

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
  const params = useLocalSearchParams<{ tab?: string; phone?: string }>();
  const initialTab: "register" | "login" = params.tab === "login" ? "login" : "register";
  const [tab,           setTab]           = useState<"register" | "login">(initialTab);
  const [regStep,       setRegStep]       = useState<1 | 2 | 3>(1);
  const [form,          setForm]          = useState({ name: "", phone: params.phone || "", email: "", skill: "", lga: "", address: "", experience: "", password: "" });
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

  if (artisanToken) {
    return <ArtisanDashboard artisan={artisanData} token={artisanToken} />;
  }

  // ── Step 1 → Step 2 ──────────────────────────────────────────────────────
  const goToStep2 = () => {
    if (!form.name || !form.phone || !form.email || !form.skill || !form.lga || !form.address || !form.experience || !form.password) {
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
        address:           form.address,
        years_experience:  parseInt(form.experience, 10) || 0,
        profile_photo_b64: profilePhoto?.base64 || null,
        profile_photo_ext: profilePhoto?.uri?.split(".").pop()?.toLowerCase() || "jpg",
        work_photos_b64:   workPhotos.map(p => ({
          data: p.base64 || "",
          ext:  p.uri?.split(".").pop()?.toLowerCase() || "jpg",
        })),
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
        setForm({ name: "", phone: "", email: "", skill: "", lga: "", address: "", experience: "", password: "" });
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
            <SkillPickerModal visible={showSkill} categories={zunoCategories} onSelect={(v: string) => setForm({ ...form, skill: v })} onClose={() => setShowSkill(false)} />
      <PickerModal visible={showLga}   items={zunoCities}   onSelect={(v: string) => setForm({ ...form, lga: v })}   onClose={() => setShowLga(false)} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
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
                      <Text style={s.fieldLabel}>YOUR LGA</Text>
                      <TouchableOpacity style={s.dropdown} onPress={() => setShowLga(true)}>
                        <Text style={form.lga ? s.dropVal : s.dropPh}>{form.lga || "Select LGA"}</Text>
                        <Ionicons name="chevron-down" size={18} color="#888" />
                      </TouchableOpacity>
                    </View>
                  </View>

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
                  <TextInput style={s.input} placeholder="Password (min 6 characters)" placeholderTextColor="#aaa" secureTextEntry value={form.password} onChangeText={v => setForm({ ...form, password: v })} />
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
              <TextInput style={s.input} placeholder="Your password" placeholderTextColor="#aaa" secureTextEntry value={loginForm.password} onChangeText={v => setLoginForm({ ...loginForm, password: v })} />
              {!!message && <Text style={[s.msg, { color: msgOk ? "#22c55e" : "#ef4444" }]}>{message}</Text>}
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
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const ac = StyleSheet.create({
  card:       { margin: 16, marginBottom: 0, backgroundColor: "#0d1f0d", borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: "#22c55e" },
  cardTop:    { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  iconBox:    { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(34,197,94,0.15)", alignItems: "center", justifyContent: "center" },
  cardTitle:  { color: "#22c55e", fontWeight: "bold", fontSize: 15 },
  cardSub:    { color: "#888", fontSize: 12 },
  closeBtn:   { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  clientName: { color: "#fff", fontWeight: "bold", fontSize: 14, marginBottom: 10 },
  phoneRow:   { flexDirection: "row", alignItems: "center", backgroundColor: "#0a2a0a", borderRadius: 12, padding: 14, marginBottom: 8, gap: 10 },
  phoneNum:   { color: "#22c55e", fontWeight: "bold", fontSize: 16, flex: 1 },
  tapHint:    { color: "#555", fontSize: 11 },
  waRow:      { flexDirection: "row", alignItems: "center", backgroundColor: "#0a2a14", borderRadius: 12, padding: 14, marginBottom: 10, gap: 10 },
  waEmoji:    { fontSize: 18 },
 waTxt:      { color: "#25D366", fontWeight: "bold", fontSize: 14, flex: 1 },
  chatBtn:    { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: "#FF6B00", borderRadius: 12, padding: 14, marginBottom: 10, gap: 8 },
  chatBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 15 },
  timerRow:   { flexDirection: "row", alignItems: "center" },
  timerTxt:   { color: "#555", fontSize: 11 },
});

const fa = StyleSheet.create({
  card:            { backgroundColor: '#1a0f2e', margin: 16, marginTop: 10, borderRadius: 16, padding: 18, borderWidth: 1.5, borderColor: '#8B5CF6' },
  row:             { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  iconCircle:      { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(139,92,246,0.18)', alignItems: 'center', justifyContent: 'center' },
  title:           { color: '#A78BFA', fontWeight: '900', fontSize: 14, letterSpacing: 0.5 },
  sub:             { color: '#888', fontSize: 12, marginTop: 4, lineHeight: 17 },
  statusRow:       { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  dotRed:          { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ef4444' },
  statusTxtRed:    { color: '#ef4444', fontSize: 12, fontWeight: '700' },
  dotYellow:       { width: 8, height: 8, borderRadius: 4, backgroundColor: '#eab308' },
  statusTxtYellow: { color: '#eab308', fontSize: 12, fontWeight: '700' },
  dotGreen:        { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22c55e' },
  statusTxtGreen:  { color: '#22c55e', fontSize: 12, fontWeight: '700' },
  dotGrey:         { width: 8, height: 8, borderRadius: 4, backgroundColor: '#666' },
  statusTxtGrey:   { color: '#888', fontSize: 12, fontWeight: '700' },
  pendingTxt:      { color: '#888', fontSize: 12, lineHeight: 18 },
  metaTxt:         { color: '#ccc', fontSize: 13, fontWeight: '600', marginBottom: 2 },
  expiresTxt:      { color: '#888', fontSize: 11, marginBottom: 12 },
  daysBadge:       { backgroundColor: 'rgba(139,92,246,0.15)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, alignItems: 'center', borderWidth: 1, borderColor: '#8B5CF6' },
  daysBadgeTxt:    { color: '#A78BFA', fontWeight: '900', fontSize: 15 },
  daysBadgeLbl:    { color: '#888', fontSize: 9 },
  statsRow:        { flexDirection: 'row', gap: 8, marginBottom: 14 },
  statBox:         { flex: 1, backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: 10, padding: 10, alignItems: 'center' },
  statNum:         { color: '#fff', fontWeight: '900', fontSize: 16 },
  statLbl:         { color: '#777', fontSize: 9, marginTop: 2, textAlign: 'center' },
  btnRow:          { flexDirection: 'row', gap: 10 },
  ghostBtn:        { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: '#8B5CF6' },
  ghostBtnTxt:     { color: '#A78BFA', fontWeight: '700', fontSize: 13 },
  promoteBtn:      { backgroundColor: '#8B5CF6', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  promoteBtnSm:    { flex: 1, backgroundColor: '#8B5CF6', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  promoteBtnTxt:   { color: '#fff', fontWeight: '800', fontSize: 13 },
});

const pp = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", alignItems: "center", padding: 20 },
  card:         { backgroundColor: "#1a1a1a", borderRadius: 20, width: "100%", borderWidth: 2, borderColor: "#FF6B00", overflow: "hidden" },
  header:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#111", padding: 16 },
  headerLeft:   { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  bellIcon:     { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,107,0,0.15)", alignItems: "center", justifyContent: "center" },
  headerTitle:  { color: "#FF6B00", fontWeight: "bold", fontSize: 14, letterSpacing: 0.5 },
  headerSub:    { color: "#888", fontSize: 11, marginTop: 1 },
  closeBtn:     { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  grid:         { flexDirection: "row", flexWrap: "wrap", padding: 16, gap: 12 },
  gridCell:     { width: "47%", backgroundColor: "#111", borderRadius: 12, padding: 14 },
  gridLabel:    { color: "#666", fontSize: 10, fontWeight: "bold", letterSpacing: 0.8, marginBottom: 6 },
  gridValue:    { color: "#fff", fontWeight: "bold", fontSize: 15 },
  budgetText:   { color: "#22c55e" },
  timerRow:     { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingBottom: 14 },
  timerText:    { fontWeight: "bold", fontSize: 13 },
  btnRow:       { flexDirection: "row", padding: 16, paddingTop: 4, gap: 10 },
  acceptBtn:    { flex: 1, backgroundColor: "#22c55e", borderRadius: 12, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  acceptBtnTxt: { color: "#fff", fontWeight: "bold", fontSize: 15 },
  declineBtn:   { flex: 1, backgroundColor: "rgba(239,68,68,0.1)", borderRadius: 12, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#ef4444" },
  declineBtnTxt:{ color: "#ef4444", fontWeight: "bold", fontSize: 15 },
});

const nb = StyleSheet.create({
  overlay:    { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  dropdown:   { position: "absolute", top: 96, right: 16, width: 300, backgroundColor: "#1a1a1a", borderRadius: 16, borderWidth: 1, borderColor: "#333", overflow: "hidden", shadowColor: "#000", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.4, shadowRadius: 16, elevation: 10 },
  header:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, borderBottomWidth: 1, borderBottomColor: "#2a2a2a" },
  headerTxt:  { color: "#fff", fontWeight: "bold", fontSize: 15 },
  empty:      { alignItems: "center", padding: 28, gap: 8 },
  emptyEmoji: { fontSize: 32 },
  emptyTxt:   { color: "#888", fontSize: 13 },
  item:       { flexDirection: "row", padding: 14, borderBottomWidth: 1, borderBottomColor: "#222", gap: 10, alignItems: "flex-start" },
  itemDot:    { width: 8, height: 8, borderRadius: 4, backgroundColor: "#FF6B00", marginTop: 5 },
  itemTitle:  { color: "#fff", fontWeight: "bold", fontSize: 13, marginBottom: 2 },
  itemSub:    { color: "#22c55e", fontSize: 12 },
  itemTime:   { color: "#555", fontSize: 11, marginTop: 2 },
  itemTapHint:{ color: "#FF6B00", fontSize: 11, fontWeight: "700", marginTop: 4 },
});

const bm = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "flex-end" },
  sheet:        { backgroundColor: "#0f0f0f", borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingBottom: 40, paddingTop: 8, borderWidth: 1, borderColor: "#1e1e1e" },
  handle:       { width: 40, height: 4, backgroundColor: "#2a2a2a", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  headerRow:    { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 20 },
  headerIcon:   { width: 56, height: 56, borderRadius: 28, backgroundColor: "rgba(255,107,0,0.15)", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,107,0,0.3)" },
  headerTitle:  { color: "#fff", fontSize: 18, fontWeight: "900" },
  headerSub:    { color: "#888", fontSize: 12, marginTop: 2 },
  closeBtn:     { width: 34, height: 34, borderRadius: 17, backgroundColor: "#1a1a1a", alignItems: "center", justifyContent: "center" },
  detailBox:    { backgroundColor: "#1a1a1a", borderRadius: 16, marginBottom: 14, borderWidth: 1, borderColor: "#2a2a2a" },
  detailRow:    { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 0.5, borderBottomColor: "#2a2a2a" },
  detailLabel:  { color: "#555", fontSize: 11, fontWeight: "800", letterSpacing: 0.8 },
  detailValue:  { color: "#fff", fontSize: 14, fontWeight: "700" },
  privacyNote:  { flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,107,0,0.08)", borderRadius: 10, padding: 12, marginBottom: 16, borderWidth: 1, borderColor: "rgba(255,107,0,0.2)" },
  privacyTxt:   { color: "#FF6B00", fontSize: 12, fontWeight: "600" },
  acceptBtn:    { backgroundColor: "#25D366", borderRadius: 14, paddingVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", marginBottom: 10 },
  acceptBtnTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
  declineBtn:   { borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: "#2a2a2a", marginBottom: 12 },
  declineBtnTxt:{ color: "#ef4444", fontWeight: "700", fontSize: 15 },
  note:         { color: "#444", fontSize: 11, textAlign: "center" },
});

const aw = StyleSheet.create({
  overlay:      { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", justifyContent: "center", alignItems: "center", padding: 24 },
  sheet:        { backgroundColor: "#1a1a1a", borderRadius: 24, padding: 28, width: "100%", borderWidth: 1.5, borderColor: "#FF6B00", alignItems: "center" },
  emoji:        { fontSize: 52, marginBottom: 14 },
  title:        { color: "#fff", fontSize: 20, fontWeight: "800", marginBottom: 10, textAlign: "center" },
  sub:          { color: "#888", fontSize: 14, lineHeight: 22, textAlign: "center", marginBottom: 24 },
  onlineBtn:    { width: "100%", backgroundColor: "rgba(255,107,0,0.15)", borderRadius: 14, paddingVertical: 16, alignItems: "center", marginBottom: 10, borderWidth: 1.5, borderColor: "#FF6B00" },
  onlineBtnTxt: { color: "#FF6B00", fontWeight: "800", fontSize: 16 },
  offlineBtn:   { width: "100%", backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 14, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: "#333" },
  offlineBtnTxt:{ color: "#888", fontWeight: "600", fontSize: 15 },
});

const d = StyleSheet.create({
  root:           { flex: 1, backgroundColor: "#0a0a0a" },
  topBar:         { backgroundColor: "#FF6B00", flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 16, gap: 10 },
  topBarBrand:    { color: "#fff", fontSize: 22, fontWeight: "900", letterSpacing: -0.5, flexShrink: 0 },
  chatBtnWrap:    { shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4, elevation: 4, flexShrink: 0 },
  chatBtn:        { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#181818", paddingVertical: 8, paddingHorizontal: 14, borderRadius: 24, borderWidth: 1.5, borderColor: "#FF6B00" },
  chatBtnTxt:     { color: "#fff", fontWeight: "700", fontSize: 14 },
  chatBadge:      { backgroundColor: "#FF6B00", borderRadius: 10, minWidth: 20, height: 20, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", marginLeft: 2, borderWidth: 1, borderColor: "rgba(255,255,255,0.85)" },
  chatBadgeTxt:   { color: "#fff", fontSize: 11, fontWeight: "800" },
  menuBtn:        { width: 40, height: 40, borderRadius: 10, backgroundColor: "#111111", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  bellBadge:      { position: "absolute", top: -2, right: -2, backgroundColor: "#FF6B00", borderRadius: 8, minWidth: 16, height: 16, alignItems: "center", justifyContent: "center" },
  bellBadgeTxt:   { color: "#fff", fontSize: 9, fontWeight: "bold" },
  avatarImg:      { width: 40, height: 40 },
  avatarInitial:  { color: "#fff", fontWeight: "bold", fontSize: 18 },
  greetCard:      { flexDirection: "row", alignItems: "center", backgroundColor: "#161616", margin: 16, borderRadius: 16, padding: 20, borderWidth: 1, borderColor: "#222" },
  greetSmall:     { color: "#888", fontSize: 13 },
  greetName:      { color: "#fff", fontSize: 22, fontWeight: "bold" },
  greetSkill:     { color: "#FF6B00", fontSize: 13, fontWeight: "600", marginTop: 2 },
  greetLga:       { color: "#888", fontSize: 12, marginTop: 2 },
  avatarLarge:    { width: 64, height: 64, borderRadius: 32, backgroundColor: "#FF6B00", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarLargeImg: { width: 64, height: 64 },
  card:           { backgroundColor: "#161616", margin: 16, marginTop: 0, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#222" },
  cardRow:        { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  cardTitle:      { color: "#fff", fontSize: 16, fontWeight: "bold" },
  statusBadge:    { borderRadius: 10, padding: 12, flexDirection: "row", alignItems: "center" },
  statusDot:      { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  statusTxt:      { fontSize: 13, fontWeight: "600", flex: 1 },
  snoozeRow:      { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
  snoozeBtn:      { backgroundColor: "#222", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: "#333" },
  snoozeBtnActive:{ backgroundColor: "rgba(255,107,0,0.1)", borderColor: "#FF6B00" },
  snoozeTxt:      { color: "#888", fontSize: 12, fontWeight: "bold" },
  snoozeTxtActive:{ color: "#FF6B00" },
  statsRow:       { flexDirection: "row", gap: 10, marginHorizontal: 16, marginTop: 0 },
  statBox:        { flex: 1, backgroundColor: "#161616", borderRadius: 14, padding: 16, alignItems: "center", borderWidth: 1, borderColor: "#222" },
  statNum:        { fontSize: 22, fontWeight: "bold" },
  statLbl:        { color: "#888", fontSize: 10, marginTop: 4, textAlign: "center" },
  planBadgeCard:  { flexDirection: "row", alignItems: "center", backgroundColor: "#1A0F00", margin: 16, marginTop: 10, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#FF6B00", gap: 12 },
  planBadgeEmoji: { fontSize: 28 },
  planBadgeTitle: { color: "#FFC107", fontWeight: "bold", fontSize: 15 },
  planBadgeSub:   { color: "#888", fontSize: 12 },
  premiumCard:    { flexDirection: "row", alignItems: "center", backgroundColor: "#1a0800", margin: 16, marginTop: 10, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#FF6B00" },
  premiumTitle:   { color: "#FF6B00", fontSize: 16, fontWeight: "bold" },
  premiumSub:     { color: "#888", fontSize: 12, marginTop: 2 },
  upgradeBtn:     { backgroundColor: "#FF6B00", borderRadius: 20, paddingHorizontal: 18, paddingVertical: 10 },
  upgradeTxt:     { color: "#fff", fontWeight: "bold", fontSize: 13 },
  section:        { paddingHorizontal: 16, paddingTop: 20 },
  sectionRow:     { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  sectionTitle:   { color: "#fff", fontSize: 17, fontWeight: "bold" },
  sectionLink:    { color: "#FF6B00", fontSize: 13 },
  emptyBox:       { backgroundColor: "#161616", borderRadius: 14, padding: 28, alignItems: "center", borderWidth: 1, borderColor: "#222" },
  emptyEmoji:     { fontSize: 36, marginBottom: 8 },
  emptyText:      { color: "#888", textAlign: "center", fontSize: 13, lineHeight: 20 },
  alertRow:       { flexDirection: "row", alignItems: "flex-start", padding: 14, backgroundColor: "#161616", borderRadius: 12, marginBottom: 8, borderWidth: 1, borderColor: "#222", gap: 10 },
  alertDot:       { width: 8, height: 8, borderRadius: 4, backgroundColor: "#FF6B00", marginTop: 5 },
  alertTitle:     { color: "#fff", fontWeight: "bold", fontSize: 14, marginBottom: 2 },
  alertSub:       { color: "#888", fontSize: 12, lineHeight: 18 },
  alertMeta:      { color: "#22c55e", fontSize: 12, marginTop: 4 },
  alertTime:      { color: "#555", fontSize: 11 },
});

const sm = StyleSheet.create({
  overlay:    { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet:      { backgroundColor: "#1a1a1a", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36, paddingTop: 12 },
  sheetHandle:{ width: 40, height: 4, backgroundColor: "#333", borderRadius: 2, alignSelf: "center", marginBottom: 20 },
  sheetTitle: { color: "#888", fontSize: 11, fontWeight: "800", letterSpacing: 1.5, paddingHorizontal: 20, marginBottom: 8 },
  item:       { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#222", gap: 14 },
  iconBox:    { width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(255,107,0,0.12)", alignItems: "center", justifyContent: "center" },
  itemLabel:  { color: "#fff", fontSize: 15, fontWeight: "700" },
  itemSub:    { color: "#666", fontSize: 12, marginTop: 2 },
});

const nd = StyleSheet.create({
  overlay:        { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.55)" },
  drawer:         { position: "absolute", right: 0, top: 0, bottom: 0, width: "80%", backgroundColor: "#0F1117", paddingTop: 56, paddingHorizontal: 18, borderTopLeftRadius: 20, borderBottomLeftRadius: 20, shadowColor: "#000", shadowOffset: { width: -4, height: 0 }, shadowOpacity: 0.4, shadowRadius: 12, elevation: 16 },
  header:         { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
  title:          { color: "#fff", fontSize: 18, fontWeight: "800" },
  closeBtn:       { width: 32, height: 32, borderRadius: 8, backgroundColor: "#1C1F29", alignItems: "center", justifyContent: "center" },
  item:           { flexDirection: "row", alignItems: "center", paddingVertical: 13 },
  iconWrap:       { width: 34, height: 34, borderRadius: 10, backgroundColor: "rgba(255,107,0,0.12)", alignItems: "center", justifyContent: "center", marginRight: 12 },
  iconWrapDanger: { backgroundColor: "rgba(239,68,68,0.12)" },
  itemLabel:      { flex: 1, color: "#E5E7EB", fontSize: 15, fontWeight: "600" },
  itemLabelDanger:{ color: "#EF4444" },
  divider:        { height: 1, backgroundColor: "rgba(255,255,255,0.08)", marginVertical: 10 },
});

const mj = StyleSheet.create({
  badge:          { backgroundColor: '#FF3B3B', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, minWidth: 24, alignItems: 'center' },
  badgeTxt:       { color: '#fff', fontSize: 11, fontWeight: '800' },
  timeLabel:      { color: '#444', fontSize: 12 },
  counterBanner:  { backgroundColor: '#1a0800', borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: '#FF6B0033' },
  counterTop:     { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  fireEmoji:      { fontSize: 20 },
  counterText:    { color: '#aaa', fontSize: 14 },
  counterNum:     { color: '#FF6B00', fontWeight: '900', fontSize: 22 },
  earningsRow:    { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  moneyEmoji:     { fontSize: 16 },
  earningsText:   { color: '#FFC107', fontWeight: '700', fontSize: 15 },
  proLine:        { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#ffffff08', borderRadius: 8, padding: 10, borderLeftWidth: 3, borderLeftColor: '#FFC107' },
  proLineEmoji:   { fontSize: 14 },
  proLineTxt:     { color: '#FFC107', fontSize: 12, fontWeight: '600', flex: 1 },
  card:           { backgroundColor: '#161616', borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: '#2a2a2a', borderLeftWidth: 3, overflow: 'hidden' },
  cardTop:        { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingBottom: 10 },
  skillIcon:      { width: 36, height: 36, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  skillEmoji:     { fontSize: 18 },
  skillName:      { color: '#fff', fontWeight: '700', fontSize: 14 },
  jobType:        { color: '#666', fontSize: 11, marginTop: 1 },
  missedBadge:    { backgroundColor: '#FF3B3B', borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3 },
  missedBadgeTxt: { color: '#fff', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  cardDetails:    { paddingHorizontal: 14, paddingBottom: 10, gap: 4 },
  detailRow:      { fontSize: 13 },
  detailArea:     { color: '#aaa' },
  detailAddress:  { color: '#777' },
  cardBottom:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 12 },
  budgetPill:     { backgroundColor: '#FF6B0015', borderWidth: 1, borderColor: '#FF6B0033', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  budgetTxt:      { color: '#FF6B00', fontWeight: '800', fontSize: 14 },
  timeTxt:        { color: '#555', fontSize: 12 },
  cardCta:        { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#2a2a2a' },
  ctaHint:        { color: '#666', fontSize: 11 },
  ctaBadge:       { backgroundColor: '#FFC10715', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  ctaBadgeTxt:    { color: '#FFC107', fontSize: 11, fontWeight: '700' },
  moreTxt:        { color: '#555', fontSize: 12, textAlign: 'center', paddingVertical: 12 },
  sheetOverlay:   { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'flex-end' },
  sheet:          { backgroundColor: '#161616', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40, borderWidth: 1, borderColor: '#2a2a2a', borderBottomWidth: 0 },
  sheetHandle:    { width: 40, height: 4, backgroundColor: '#333', borderRadius: 2, alignSelf: 'center', marginBottom: 20 },
  sheetEmoji:     { fontSize: 36, textAlign: 'center', marginBottom: 8 },
  sheetTitle:     { color: '#fff', fontWeight: '800', fontSize: 20, textAlign: 'center', marginBottom: 8 },
  sheetSub:       { color: '#666', fontSize: 13, textAlign: 'center', lineHeight: 20, marginBottom: 20 },
  featureList:    { backgroundColor: '#0d0d0d', borderRadius: 14, padding: 16, marginBottom: 16, gap: 10 },
  featureRow:     { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureCheck:   { width: 20, height: 20, borderRadius: 6, backgroundColor: 'rgba(34,197,94,0.15)', alignItems: 'center', justifyContent: 'center' },
  featureTxt:     { color: '#ccc', fontSize: 13 },
  upgradeBtn:     { backgroundColor: '#FF6B00', borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginBottom: 10, elevation: 8 },
  upgradeBtnTxt:  { color: '#fff', fontWeight: '800', fontSize: 16 },
  laterBtn:       { paddingVertical: 12, alignItems: 'center' },
  laterTxt:       { color: '#555', fontSize: 13 },
});

const qa = StyleSheet.create({
  card:      { width: '48%', backgroundColor: '#161616', borderRadius: 14, borderWidth: 1, borderColor: '#222', padding: 14, marginBottom: 12 },
  iconWrap:  { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,107,0,0.12)', alignItems: 'center', justifyContent: 'center', marginBottom: 10, position: 'relative' },
  label:     { color: '#fff', fontSize: 14, fontWeight: '800', marginBottom: 2 },
  sub:       { color: '#888', fontSize: 11.5 },
  badge:     { position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#ef4444', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 1.5, borderColor: '#161616' },
  badgeTxt:  { color: '#fff', fontSize: 10, fontWeight: '900' },
});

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