import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Tabs, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../services/context";
import { socketService } from "../../services/socketService";
import { useStatusViewerOpen } from "../../services/statusViewerStore";

// Android remote-notification listeners throw immediately in Expo Go
// (SDK 53+ removed that functionality there). Skip registering them when
// running inside Expo Go; a real dev-build/production APK sets this to
// something other than "expo", so both listeners register exactly as before.
const isExpoGo = Constants.appOwnership === "expo";

const COLORS = {
  home:    "#FF6B00",
  browse:  "#FF6B00",
  jobs:    "#FF6B00",
  plans:   "#FF6B00",
  profile: "#FF6B00",
  chat:    "#FF6B00",
  support: "#ffffff",
  artisan: "#FF6B00",
  postJob: "#FF6B00",
  admin:   "#a78bfa",
};

// Bottom-bar look (matches the premium artisan dashboard)
const BAR_BG       = "#0E1116";
const BAR_LINE     = "rgba(255,255,255,0.06)";
const INACTIVE     = "#6B7280";

function TabIcon({ iconName, iconNameOutline, focused, color, inactiveColor = INACTIVE }: {
  iconName: any; iconNameOutline: any; focused: boolean; color: string; inactiveColor?: string;
}) {
  return (
    <View style={[styles.iconWrap, focused && { backgroundColor: `${color}24` }]}>
      <Ionicons
        name={focused ? iconName : iconNameOutline}
        size={24}
        color={focused ? color : inactiveColor}
      />
    </View>
  );
}

function PostJobIcon() {
  return (
    <View style={styles.raisedBtn}>
      <Ionicons name="add" size={30} color="#ffffff" />
    </View>
  );
}

function JobsIcon({ focused }: { focused: boolean }) {
  return (
    <View style={[styles.raisedBtn, focused && styles.raisedBtnFocused]}>
      <Ionicons name="document-text" size={26} color="#ffffff" />
    </View>
  );
}

// Prominent central Chat button — the raised treatment Jobs used to own, now
// on Chat since Chat sits dead-center in the 5-item bar
// (Home → Status → Chat → Jobs → Plans). Carries its own unread badge rather
// than React Navigation's default tabBarBadge, because the default badge
// positions itself relative to a normal (non-raised) icon and looks
// misaligned on a floating circle like this.
function ChatTabIcon({ focused, badge }: { focused: boolean; badge: number }) {
  return (
    <View style={[styles.raisedBtn, focused && styles.raisedBtnFocused]}>
      <Ionicons name="chatbubble-ellipses" size={26} color="#ffffff" />
      {badge > 0 && (
        <View style={styles.chatTabBadge}>
          <Text style={styles.chatTabBadgeTxt}>{badge > 99 ? "99+" : badge}</Text>
        </View>
      )}
    </View>
  );
}

function RaisedLabel({ label, focused }: { label: string; focused: boolean }) {
  return (
    <Text style={[styles.raisedLabel, focused && styles.raisedLabelFocused]}>
      {label}
    </Text>
  );
}

function Navigation() {
  const { artisanToken, isLoadingAuth, adminToken } = useAuth();
  const statusViewerOpen = useStatusViewerOpen();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [chatBadge, setChatBadge] = useState(0);

  // Real, backend-sourced unread count — used for both the admin-chat tab's
  // badge (unchanged) and the artisan Chat tab's badge below. No mock data:
  // this hits the same live endpoint MessagesScreen itself uses.
  const fetchUnread = useCallback(async () => {
    if (!artisanToken) return;
    try {
      const res = await fetch("https://zuno.ng/api/artisan/conversations", {
        headers: { Authorization: `Bearer ${artisanToken}` },
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.conversations)) {
        const count = data.conversations.filter((c: any) => (c.unread_count || 0) > 0).length;
        setChatBadge(count);
      }
    } catch {}
  }, [artisanToken]);

  useEffect(() => {
    if (!artisanToken) return;
    fetchUnread();
    const interval = setInterval(fetchUnread, 10000);
    return () => clearInterval(interval);
  }, [artisanToken, fetchUnread]);

  // Live update: refresh the badge the instant a chat message event comes in
  // over Socket.IO, instead of waiting up to 10s for the next poll. Falls back
  // cleanly to the interval above if the socket is ever disconnected.
  useEffect(() => {
    if (!artisanToken) return;
    const unsub = socketService.onChatMessage(() => {
      fetchUnread();
    });
    return () => { unsub?.(); };
  }, [artisanToken, fetchUnread]);

  useEffect(() => {
    if (isExpoGo) return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      if (!artisanToken) return;
      const data = response.notification.request.content.data as Record<string, unknown>;
      const type = data?.type as string;
      if (type === "status_activity" && data?.status_id) {
       router.push({ pathname: "/status-insights", params: { id: String(data.status_id) } });
   } else if (type === "upgrade_prompt" || type === "upgrade_nudge") router.push("/plans");
      else if (type === "job_alert" || type === "job_alert_reminder") router.push("/jobs");
      else router.push("/artisan");
    });
    return () => sub.remove();
  }, [artisanToken]);

  useEffect(() => {
    if (isExpoGo) return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      if (!adminToken) return;
      const data = response.notification.request.content.data as Record<string, unknown>;
      const jobId = data?.job_id as string;
      if (jobId) router.push({ pathname: "/admin-job-details", params: { id: jobId } });
      else router.push("/admin-dashboard");
    });
    return () => sub.remove();
  }, [adminToken]);

  const sharedScreenOptions = {
    headerShown: false,
    tabBarStyle: statusViewerOpen
      ? { display: "none" as const }
      : {
          backgroundColor: BAR_BG,
          borderTopColor: BAR_LINE,
          borderTopWidth: 1,
          height: 64 + insets.bottom,
          paddingBottom: insets.bottom + 6,
          paddingTop: 8,
          elevation: 24,
          shadowColor: "#000",
          shadowOpacity: 0.4,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: -4 },
        },
    tabBarLabelStyle: styles.tabLabel,
    tabBarActiveTintColor: COLORS.home,
    tabBarInactiveTintColor: INACTIVE,
  };

  if (isLoadingAuth) {
    return (
      <View style={styles.loadingScreen}>
        <Text style={styles.loadingBrand}>Zuno</Text>
        <ActivityIndicator size="large" color="#FF6B00" style={{ marginTop: 24 }} />
      </View>
    );
  }

  // ─── ADMIN nav ──────────────────────────────────────────────────────────
  // 🔧 FIX: this tab's underlying file was renamed from "chat.tsx" to
  // "admin-chat.tsx". The old name collided with the root-level
  // app/chat.tsx Stack route — "(tabs)" is a route GROUP and is stripped
  // from the URL, so app/(tabs)/chat.tsx and app/chat.tsx both resolved to
  // the exact same path, "/chat". Worse, the CUSTOMER block below never
  // listed "chat" at all (not even hidden with href:null), so Expo Router
  // auto-registered this tab's route inside the Tabs navigator for every
  // persona — including guests, whose router.push("/chat?role=guest") was
  // being intercepted here instead of reaching the intended Stack screen.
  // Renaming the file + explicitly hiding "admin-chat" (and now
  // "chat-tab" — see the ARTISAN block below) in every other persona's
  // block closes that hole for good.
  if (adminToken) {
    return (
      <Tabs screenOptions={sharedScreenOptions}>
        <Tabs.Screen
          name="admin-chat"
          options={{
            title: "Chat",
            tabBarActiveTintColor: COLORS.home,
            tabBarBadge: chatBadge > 0 ? chatBadge : undefined,
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="chatbubble-ellipses" iconNameOutline="chatbubble-ellipses-outline" focused={focused} color={COLORS.home} />
            ),
          }}
        />
        <Tabs.Screen
          name="admin-alerts"
          options={{
            title: "Alerts",
            tabBarActiveTintColor: "#f59e0b",
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="notifications" iconNameOutline="notifications-outline" focused={focused} color="#f59e0b" />
            ),
          }}
        />

        <Tabs.Screen name="admin-job-details" options={{ href: null }} />
        <Tabs.Screen name="admin-settings"    options={{ href: null }} />
        <Tabs.Screen name="admin-login"       options={{ href: null }} />
        <Tabs.Screen name="admin-spotlight"        options={{ href: null }} />
        <Tabs.Screen name="admin-spotlight-create" options={{ href: null }} />

        <Tabs.Screen name="index"          options={{ href: null }} />
        <Tabs.Screen name="browse"         options={{ href: null }} />
        <Tabs.Screen name="BrowseAllSheet" options={{ href: null }} />
        <Tabs.Screen name="artisan"        options={{ href: null }} />
        <Tabs.Screen name="alerts"         options={{ href: null }} />
        <Tabs.Screen name="status"         options={{ href: null }} />
        <Tabs.Screen name="jobs"           options={{ href: null }} />
        <Tabs.Screen name="plans"          options={{ href: null }} />
        <Tabs.Screen name="profile"        options={{ href: null }} />
        <Tabs.Screen name="support"        options={{ href: null }} />
        <Tabs.Screen name="search"         options={{ href: null }} />
        <Tabs.Screen name="post"           options={{ href: null }} />
        <Tabs.Screen name="trending"       options={{ href: null }} />
        <Tabs.Screen name="dashboard"      options={{ href: null }} />
        <Tabs.Screen name="ask-zuno"       options={{ href: null }} />
        <Tabs.Screen name="support-chat"   options={{ href: null }} />
        <Tabs.Screen name="chat-tab"       options={{ href: null }} />
      </Tabs>
    );
  }

  // ─── ARTISAN nav ──────────────────────────────────────────────────────────
  // Order: Home → Status → Chat → Jobs → Plans. Profile is NOT in the bar
  // (href: null — route stays alive, still reachable from the hamburger menu
  // in ArtisanDashboard exactly as before).
  //
  // "chat-tab" is a distinct route (app/(tabs)/chat-tab.tsx) that renders the
  // real MessagesScreen component directly inside this tab group — NOT a
  // router.push("/chat") to the root Stack screen. /chat lives outside (tabs)
  // on purpose, so pushing there would hide this entire bottom bar. Opening
  // an individual conversation from inside chat-tab still goes through the
  // existing router.push("/chat/[room]") flow — full-screen, as before.
  if (artisanToken) {
    return (
      <Tabs screenOptions={sharedScreenOptions}>
        <Tabs.Screen name="index"          options={{ href: null }} />
        <Tabs.Screen name="browse"         options={{ href: null }} />
        <Tabs.Screen name="BrowseAllSheet" options={{ href: null }} />

        <Tabs.Screen
          name="artisan"
          options={{
            title: "Home",
            tabBarActiveTintColor: COLORS.home,
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="home" iconNameOutline="home-outline" focused={focused} color={COLORS.home} />
            ),
          }}
        />
        <Tabs.Screen
          name="status"
          options={{
            title: "Status",
            tabBarActiveTintColor: COLORS.home,
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="sparkles" iconNameOutline="sparkles-outline" focused={focused} color={COLORS.home} />
            ),
          }}
        />
        <Tabs.Screen
          name="chat-tab"
          options={{
            tabBarIcon: ({ focused }) => <ChatTabIcon focused={focused} badge={chatBadge} />,
            tabBarLabel: ({ focused }) => <RaisedLabel label="Chat" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="jobs"
          options={{
            title: "Jobs",
            tabBarActiveTintColor: COLORS.jobs,
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="document-text" iconNameOutline="document-text-outline" focused={focused} color={COLORS.jobs} />
            ),
          }}
        />
        <Tabs.Screen
          name="plans"
          options={{
            title: "Plans",
            tabBarActiveTintColor: COLORS.plans,
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="star" iconNameOutline="star-outline" focused={focused} color={COLORS.plans} />
            ),
          }}
        />

        <Tabs.Screen name="profile" options={{ href: null }} />

        <Tabs.Screen name="alerts"        options={{ href: null }} />
        <Tabs.Screen name="support"       options={{ href: null }} />
        <Tabs.Screen name="search"        options={{ href: null }} />
        <Tabs.Screen name="post"          options={{ href: null }} />
        <Tabs.Screen name="trending"      options={{ href: null }} />
        <Tabs.Screen name="admin-chat"    options={{ href: null }} />

        <Tabs.Screen name="admin-dashboard"   options={{ href: null }} />
        <Tabs.Screen name="admin-alerts"      options={{ href: null }} />
        <Tabs.Screen name="admin-job-details" options={{ href: null }} />
        <Tabs.Screen name="admin-settings"    options={{ href: null }} />
        <Tabs.Screen name="admin-login"       options={{ href: null }} />
        <Tabs.Screen name="admin-spotlight"        options={{ href: null }} />
        <Tabs.Screen name="admin-spotlight-create" options={{ href: null }} />
        <Tabs.Screen name="dashboard"         options={{ href: null }} />
        <Tabs.Screen name="ask-zuno"          options={{ href: null }} />
        <Tabs.Screen name="support-chat"      options={{ href: null }} />
      </Tabs>
    );
  }

  // ─── CUSTOMER nav — tab bar fully hidden. Dashboard is the sole entry
  // point and draws its own bottom nav (with the Chat button dead center);
  // chat.tsx / chat/[room].tsx are root Stack siblings reached via
  // router.push, never tab entries.
  //
  // 🔧 FIX: this block never listed "chat" (now "admin-chat") at all — not
  // even hidden. That meant Expo Router auto-registered the admin's chat
  // tab file as a route inside THIS navigator too, and it silently won
  // over the root-level app/chat.tsx Stack screen whenever a guest tapped
  // Chat on their dashboard. Explicitly hiding it here closes that gap —
  // "chat-tab" (artisan-only) is hidden here for the same reason.
  return (
 <Tabs backBehavior="history" screenOptions={{ ...sharedScreenOptions, tabBarStyle: { display: "none" } }}>
      <Tabs.Screen name="index"   options={{ href: null }} />
      <Tabs.Screen name="browse"  options={{ href: null }} />
      <Tabs.Screen name="post"    options={{ href: null }} />
      <Tabs.Screen name="artisan" options={{ href: null }} />
      <Tabs.Screen name="support" options={{ href: null }} />

      <Tabs.Screen name="BrowseAllSheet" options={{ href: null }} />
      <Tabs.Screen name="alerts"         options={{ href: null }} />
      <Tabs.Screen name="status"         options={{ href: null }} />
      <Tabs.Screen name="search"         options={{ href: null }} />
      <Tabs.Screen name="jobs"           options={{ href: null }} />
      <Tabs.Screen name="plans"          options={{ href: null }} />
      <Tabs.Screen name="profile"        options={{ href: null }} />
      <Tabs.Screen name="trending"       options={{ href: null }} />
      <Tabs.Screen name="admin-chat"     options={{ href: null }} />
      <Tabs.Screen name="chat-tab"       options={{ href: null }} />

      <Tabs.Screen name="admin-dashboard"   options={{ href: null }} />
      <Tabs.Screen name="admin-alerts"      options={{ href: null }} />
      <Tabs.Screen name="admin-job-details" options={{ href: null }} />
      <Tabs.Screen name="admin-settings"    options={{ href: null }} />
      <Tabs.Screen name="admin-login"       options={{ href: null }} />
      <Tabs.Screen name="admin-spotlight"        options={{ href: null }} />
      <Tabs.Screen name="admin-spotlight-create" options={{ href: null }} />
      <Tabs.Screen name="dashboard"         options={{ href: null }} />
      <Tabs.Screen name="ask-zuno"          options={{ href: null }} />
      <Tabs.Screen name="support-chat"      options={{ href: null }} />
    </Tabs>
  );
}

export default function TabsLayout() {
  return <Navigation />;
}

const styles = StyleSheet.create({
  loadingScreen:      { flex: 1, backgroundColor: "#090B10", alignItems: "center", justifyContent: "center" },
  loadingBrand:       { color: "#FF6B00", fontSize: 42, fontWeight: "900", letterSpacing: -1 },
  tabLabel:           { fontSize: 11, fontWeight: "700", letterSpacing: 0.2, marginTop: 2 },
  iconWrap:           { alignItems: "center", justifyContent: "center", width: 52, height: 32, borderRadius: 16 },
  raisedBtn:          { width: 58, height: 58, borderRadius: 29, backgroundColor: "#FF6B00", alignItems: "center", justifyContent: "center", marginBottom: 24, elevation: 12, shadowColor: "#FF6B00", shadowOpacity: 0.5, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, borderWidth: 4, borderColor: BAR_BG },
  raisedBtnFocused:   { backgroundColor: "#E65F00", shadowOpacity: 0.7 },
  raisedLabel:        { color: "#FF6B00", fontSize: 11, fontWeight: "700", letterSpacing: 0.2 },
  raisedLabelFocused: { color: "#E65F00" },
  chatTabBadge:       { position: "absolute", top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center", paddingHorizontal: 4, borderWidth: 2, borderColor: BAR_BG },
  chatTabBadgeTxt:    { color: "#fff", fontSize: 10, fontWeight: "900" },
});