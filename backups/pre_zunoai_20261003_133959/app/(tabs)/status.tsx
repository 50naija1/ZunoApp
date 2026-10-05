import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import CustomerBottomNav from "../../components/CustomerBottomNav";
import StatusScreen from "../../screens/status";
import { useAuth } from "../../services/context";
import { useStatusViewerOpen } from "../../services/statusViewerStore";

const GUEST_SESSION_KEY = "zuno_guest_session";

export default function StatusTabScreen() {
  const router = useRouter();
  const { artisanToken } = useAuth();
   const statusViewerOpen = useStatusViewerOpen();

  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [checkedGuest, setCheckedGuest] = useState(false);

  useEffect(() => {
    if (artisanToken) {
      setCheckedGuest(true);
      return;
    }
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(GUEST_SESSION_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          setGuestToken(parsed.token ?? null);
        }
      } catch {}
      setCheckedGuest(true);
    })();
  }, [artisanToken]);

  if (!checkedGuest) {
    return (
      <View style={{ flex: 1, backgroundColor: "#0a0a0a", alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color="#f97316" />
      </View>
    );
  }

  const isCustomer = !artisanToken;

  return (
    <View style={{ flex: 1 }}>
      <StatusScreen
        token={artisanToken || guestToken || undefined}
        onClose={() => (isCustomer ? router.push("/dashboard") : router.push("/artisan"))}
        onOpenChat={() => router.push("/chat")}
        onOpenBooking={() => {}}
        onOpenProduct={() => {}}
        onOpenArtisanProfile={() => {}}
        onOpenTrending={() => router.push("/trending")}
      />
           {isCustomer && !statusViewerOpen && <CustomerBottomNav />}
    </View>
  );
}