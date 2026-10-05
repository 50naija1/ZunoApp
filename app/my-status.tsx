import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import MyStatusScreen from "../screens/myStatus";
import { useAuth } from "../services/context";

const GUEST_SESSION_KEY = "zuno_guest_session";

export default function MyStatusRoute() {
  const router = useRouter();
  const { artisanToken } = useAuth();
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (artisanToken) {
      setChecked(true);
      return;
    }
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(GUEST_SESSION_KEY);
        if (stored) setGuestToken(JSON.parse(stored).token ?? null);
      } catch {}
      setChecked(true);
    })();
  }, [artisanToken]);

  if (!checked) {
    return (
      <View style={{ flex: 1, backgroundColor: "#0a0a0a", alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color="#f97316" />
      </View>
    );
  }

  return (
    <MyStatusScreen
      token={artisanToken || guestToken || undefined}
      onClose={() => router.back()}
      onCreate={() => router.push({ pathname: "/status", params: { add: "1" } })}
    />
  );
}