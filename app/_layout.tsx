import { Ionicons } from "@expo/vector-icons";
import * as Notifications from "expo-notifications";
import { Tabs, useRouter } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "../services/context";

const COLORS = {
  home:    "#f97316",
  browse:  "#f97316",
  jobs:    "#f97316",
  plans:   "#eab308",
  profile: "#3b82f6",
  support: "#ffffff",
  artisan: "#f97316",
  postJob: "#f97316",
};

function TabIcon({ iconName, iconNameOutline, focused, color, inactiveColor = "#4a4a5a" }: {
  iconName: any; iconNameOutline: any; focused: boolean; color: string; inactiveColor?: string;
}) {
  return (
    <View style={styles.iconWrap}>
      <Ionicons
        name={focused ? iconName : iconNameOutline}
        size={26}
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

function RaisedLabel({ label, focused }: { label: string; focused: boolean }) {
  return (
    <Text style={[styles.raisedLabel, focused && styles.raisedLabelFocused]}>
      {label}
    </Text>
  );
}

function Navigation() {
  const { artisanToken, isLoadingAuth } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      if (!artisanToken) return;
      const data = response.notification.request.content.data as Record<string, unknown>;
      const type = data?.type as string;
      if (type === "upgrade_prompt") router.push("/plans");
      else if (type === "job_alert") router.push("/jobs");
      else router.push("/artisan");
    });
    return () => sub.remove();
  }, [artisanToken]);

  const sharedScreenOptions = {
    headerShown: false,
    tabBarStyle: {
      backgroundColor: "#111111",
      borderTopColor: "#222222",
      borderTopWidth: 1,
      height: 62 + insets.bottom,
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
    tabBarInactiveTintColor: "#4a4a5a",
  };

  if (isLoadingAuth) {
    return (
      <View style={styles.loadingScreen}>
        <Text style={styles.loadingBrand}>Zuno</Text>
        <ActivityIndicator size="large" color="#f97316" style={{ marginTop: 24 }} />
      </View>
    );
  }

  // ─── ARTISAN nav ──────────────────────────────────────────────────────────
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
          name="alerts"
          options={{
            title: "Alerts",
            tabBarActiveTintColor: "#f59e0b",
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="notifications" iconNameOutline="notifications-outline" focused={focused} color="#f59e0b" />
            ),
          }}
        />
        <Tabs.Screen
          name="jobs"
          options={{
            tabBarIcon: ({ focused }) => <JobsIcon focused={focused} />,
            tabBarLabel: ({ focused }) => <RaisedLabel label="Jobs" focused={focused} />,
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
        <Tabs.Screen
          name="profile"
          options={{
            title: "Profile",
            tabBarActiveTintColor: COLORS.profile,
            tabBarIcon: ({ focused }) => (
              <TabIcon iconName="person" iconNameOutline="person-outline" focused={focused} color={COLORS.profile} />
            ),
          }}
        />

        <Tabs.Screen name="support"       options={{ href: null }} />
        <Tabs.Screen name="notifications" options={{ href: null }} />
        <Tabs.Screen name="search"        options={{ href: null }} />
        <Tabs.Screen name="post"          options={{ href: null }} />
        <Tabs.Screen name="context"       options={{ href: null }} />
        <Tabs.Screen name="socket"        options={{ href: null }} />
        <Tabs.Screen name="socketService" options={{ href: null }} />
        <Tabs.Screen name="services"      options={{ href: null }} />
      </Tabs>
    );
  }

  // ─── CUSTOMER nav — Home | Browse | Post Job (center) | Artisan | Support ─
  return (
    <Tabs screenOptions={sharedScreenOptions}>

      {/* 1 — Home */}
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarActiveTintColor: COLORS.home,
          tabBarIcon: ({ focused }) => (
            <TabIcon iconName="home" iconNameOutline="home-outline" focused={focused} color={COLORS.home} />
          ),
        }}
      />

      {/* 2 — Browse */}
      <Tabs.Screen
        name="browse"
        options={{
          title: "Browse",
          tabBarActiveTintColor: COLORS.browse,
          tabBarIcon: ({ focused }) => (
            <TabIcon
              iconName="compass"
              iconNameOutline="compass-outline"
              focused={focused}
              color={COLORS.browse}
            />
          ),
        }}
      />

      {/* 3 — Post Job (raised center) */}
      <Tabs.Screen
        name="post"
        options={{
          tabBarIcon: () => <PostJobIcon />,
          tabBarLabel: () => <Text style={styles.raisedLabel}>Post Job</Text>,
        }}
      />

      {/* 4 — Artisan */}
      <Tabs.Screen
        name="artisan"
        options={{
          title: "Artisan",
          tabBarActiveTintColor: COLORS.artisan,
          tabBarIcon: ({ focused }) => (
            <TabIcon iconName="person" iconNameOutline="person-outline" focused={focused} color={COLORS.artisan} />
          ),
        }}
      />

      {/* 5 — Support */}
      <Tabs.Screen
        name="support"
        options={{
          title: "Support",
          tabBarActiveTintColor: COLORS.support,
          tabBarInactiveTintColor: "#ffffff",
          tabBarIcon: ({ focused }) => (
            <TabIcon
              iconName="chatbubble-ellipses"
              iconNameOutline="chatbubble-ellipses-outline"
              focused={focused}
              color={COLORS.support}
              inactiveColor="#ffffff"
            />
          ),
        }}
      />

      {/* Hidden — BrowseAllSheet must be explicitly hidden so Expo Router
          does not auto-register it as a visible tab */}
      <Tabs.Screen name="BrowseAllSheet" options={{ href: null }} />
      <Tabs.Screen name="alerts"         options={{ href: null }} />
      <Tabs.Screen name="search"         options={{ href: null }} />
      <Tabs.Screen name="jobs"           options={{ href: null }} />
      <Tabs.Screen name="plans"          options={{ href: null }} />
      <Tabs.Screen name="profile"        options={{ href: null }} />
      <Tabs.Screen name="notifications"  options={{ href: null }} />
      <Tabs.Screen name="context"        options={{ href: null }} />
      <Tabs.Screen name="socket"         options={{ href: null }} />
      <Tabs.Screen name="socketService"  options={{ href: null }} />
      <Tabs.Screen name="services"       options={{ href: null }} />
    </Tabs>
  );
}

export default function RootLayout() {
  return <AuthProvider><Navigation /></AuthProvider>;
}

const styles = StyleSheet.create({
  loadingScreen:      { flex: 1, backgroundColor: "#0a0a0a", alignItems: "center", justifyContent: "center" },
  loadingBrand:       { color: "#f97316", fontSize: 42, fontWeight: "900", letterSpacing: -1 },
  tabLabel:           { fontSize: 11, fontWeight: "800", letterSpacing: 0.2, marginTop: 2 },
  iconWrap:           { alignItems: "center", justifyContent: "center", width: 44, height: 34 },
  raisedBtn:          { width: 58, height: 58, borderRadius: 29, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center", marginBottom: 24, elevation: 12, shadowColor: "#f97316", shadowOpacity: 0.6, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, borderWidth: 3, borderColor: "#111111" },
  raisedBtnFocused:   { backgroundColor: "#ea6c0a", shadowOpacity: 0.8 },
  raisedLabel:        { color: "#f97316", fontSize: 11, fontWeight: "800", letterSpacing: 0.2 },
  raisedLabelFocused: { color: "#ea6c0a" },
});