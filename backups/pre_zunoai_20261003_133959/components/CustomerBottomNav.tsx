import { Ionicons } from "@expo/vector-icons";
import { usePathname, useRouter } from "expo-router";
import { memo } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const ORANGE = "#f97316";
const GREY = "#888888";
const BG = "#0d0d0d";
const BORDER = "#242424";

// Shared bottom nav for every real (non-overlay) customer screen.
// Reads the current route via usePathname() instead of local state, so
// it stays correct no matter which screen mounts it — Status, Trending,
// and (later) Browse/Jobs/Profile once those move off the overlay stack.
export default function CustomerBottomNav({ unreadCount = 0 }: { unreadCount?: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const isActive = (path: string) => pathname === path;
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 14) }]}>
      <NavItem
        icon="home" label="Home"
        active={isActive("/dashboard")}
        onPress={() => router.push("/dashboard")}
      />
      <NavItem
        icon={isActive("/status") ? "close-circle" : "sparkles"}
        label={isActive("/status") ? "Close" : "Status"}
        active={isActive("/status")}
        onPress={() => (isActive("/status") ? router.back() : router.push("/status"))}
      />
      <TouchableOpacity style={styles.centerBtn} activeOpacity={0.85} onPress={() => router.push("/chat")}>
        <Ionicons name="chatbubble-ellipses" size={26} color="#ffffff" />
        {unreadCount > 0 && (
          <View style={styles.centerBadge}>
            <Text style={styles.centerBadgeTxt}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
          </View>
        )}
      </TouchableOpacity>
      <NavItem
        icon="pulse" label="Active"
        active={false}
        onPress={() => router.push({ pathname: "/dashboard", params: { tab: "active" } })}
      />
      <NavItem
        icon="person" label="Profile"
        active={false}
        onPress={() => router.push({ pathname: "/dashboard", params: { tab: "profile" } })}
      />
    </View>
  );
}

const NavItem = memo(function NavItem({ icon, label, active, onPress }: any) {
  return (
    <TouchableOpacity style={styles.item} activeOpacity={0.7} onPress={onPress}>
      <Ionicons name={icon} size={22} color={active ? ORANGE : GREY} />
      <Text style={[styles.itemTxt, active && { color: ORANGE }]}>{label}</Text>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row", alignItems: "flex-end", justifyContent: "space-around",
    position: "absolute", left: 0, right: 0, bottom: 0,
    backgroundColor: BG, borderTopWidth: 1, borderTopColor: BORDER,
    paddingTop: 10, elevation: 20, zIndex: 20,
  },
  item: { alignItems: "center", gap: 3, paddingVertical: 4, width: 64 },
  itemTxt: { color: GREY, fontSize: 11, fontWeight: "700" },
  centerBtn: {
    width: 58, height: 58, borderRadius: 29, backgroundColor: ORANGE,
    alignItems: "center", justifyContent: "center", marginTop: -28,
    borderWidth: 4, borderColor: "#080808", elevation: 6,
  },
  centerBadge: {
    position: "absolute", top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10,
    backgroundColor: "#ef4444", alignItems: "center", justifyContent: "center",
    paddingHorizontal: 4, borderWidth: 2, borderColor: "#080808",
  },
  centerBadgeTxt: { color: "#ffffff", fontSize: 10, fontWeight: "900" },
});