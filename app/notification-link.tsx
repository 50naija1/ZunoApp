import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StatusBar, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

export default function NotificationLink() {
  const { url } = useLocalSearchParams<{ url?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const link = typeof url === "string" && url.startsWith("https://") ? url : null;

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <View style={{ flex: 1, backgroundColor: "#ffffff" }}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
      <View style={{ paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", backgroundColor: "#ffffff", borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}>
        <TouchableOpacity onPress={close} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={{ padding: 6 }}>
          <Ionicons name="arrow-back" size={24} color="#111111" />
        </TouchableOpacity>
        <Text style={{ flex: 1, marginLeft: 8, color: "#111111", fontSize: 15, fontWeight: "700" }} numberOfLines={1}>
          {link ? link.replace("https://", "") : "Link unavailable"}
        </Text>
      </View>
      {link ? (
        <>
          <WebView source={{ uri: link }} onLoadEnd={() => setLoading(false)} style={{ flex: 1 }} />
          {loading && (
            <View style={{ position: "absolute", top: insets.top + 60, left: 0, right: 0, alignItems: "center" }}>
              <ActivityIndicator color="#f97316" />
            </View>
          )}
        </>
      ) : (
        <Text style={{ padding: 24, color: "#111111", fontSize: 15 }}>This link is not valid.</Text>
      )}
    </View>
  );
}