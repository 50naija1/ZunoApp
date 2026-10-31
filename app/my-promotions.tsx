import AsyncStorage from "@react-native-async-storage/async-storage";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import MyPromotionsScreen from "../screens/promotions/MyPromotionsScreen";
import { useAuth } from "../services/context";

const GUEST_SESSION_KEY = "zuno_guest_session";

export default function MyPromotionsRoute() {
  const router = useRouter();
  const { status_id, thumb } = useLocalSearchParams<{ status_id?: string; thumb?: string }>();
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
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <MyPromotionsScreen
        token={artisanToken || guestToken || undefined}
        onClose={() => router.back()}
        selectedStatusId={status_id ? Number(status_id) : undefined}
        selectedThumb={thumb || undefined}
      />
    </>
  );
}