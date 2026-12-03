import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useScale } from "./responsive";

const ORANGE = "#FF6B00";

export default function AskZunoBar() {
  const router = useRouter();
  const sz = useScale();
  const go = () =>
    router.push({ pathname: "/zuno-learn", params: { q: "", focus: "1" } } as any);

  return (
    <View style={{ marginHorizontal: 16, marginTop: 8 }}>
      <Pressable
        onPress={go}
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
          onPress={go}
          hitSlop={8}
          style={{ width: sz(46), height: sz(46), borderRadius: sz(23), backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="mic" size={sz(22)} color="#fff" />
        </Pressable>
      </Pressable>
    </View>
  );
}