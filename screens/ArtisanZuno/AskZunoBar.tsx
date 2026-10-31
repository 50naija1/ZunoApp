import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useScale } from "./responsive";

const ORANGE = "#FF6B00";

export default function AskZunoBar() {
  const router = useRouter();
  const sz = useScale();
  const go = (q?: string, focus?: boolean) =>
    router.push({ pathname: "/zuno-learn", params: { q: q || "", focus: focus ? "1" : "" } } as any);

  const chips = [
    { icon: "hardware-chip-outline", label: "Learn AI basics", q: "AI basics" },
    { icon: "phone-portrait-outline", label: "Build an app with AI", q: "app" },
    { icon: "globe-outline", label: "Build a website with AI", q: "website" },
    { icon: "videocam-outline", label: "AI for content", q: "content" },
    { icon: "trending-up-outline", label: "Make money with AI", q: "money" },
  ];

  return (
    <View style={{ marginHorizontal: 16, marginTop: 4 }}>
      <Pressable
        onPress={() => go("", true)}
        style={{
          flexDirection: "row", alignItems: "center",
          backgroundColor: "#11141B", borderRadius: sz(28),
          borderWidth: 2, borderColor: "#E8A33D",
          paddingVertical: sz(12), paddingLeft: sz(16), paddingRight: sz(12),
        }}>
        <Ionicons name="sparkles" size={sz(24)} color="#A78BFA" />
        <View style={{ flex: 1, marginLeft: sz(12) }}>
          <Text style={{ color: "#F5F7FA", fontSize: sz(17), fontWeight: "800" }}>Ask Zuno AI...</Text>
          <Text style={{ color: "#A0A8B7", fontSize: sz(13), marginTop: 2 }} numberOfLines={1}>
            Learn how to use AI to build and earn
          </Text>
        </View>
        <Pressable
          onPress={() => go("", true)}
          hitSlop={8}
          style={{ width: sz(46), height: sz(46), borderRadius: sz(23), backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="mic" size={sz(22)} color="#fff" />
        </Pressable>
      </Pressable>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: sz(12) }} contentContainerStyle={{ gap: 8 }}>
        {chips.map(c => (
          <Pressable
            key={c.label}
            onPress={() => go(c.q)}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#171B24", borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.13)", paddingHorizontal: sz(14), paddingVertical: sz(9) }}>
            <Ionicons name={c.icon as any} size={sz(16)} color="#F5F7FA" />
            <Text style={{ color: "#F5F7FA", fontSize: sz(13), fontWeight: "600" }}>{c.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}