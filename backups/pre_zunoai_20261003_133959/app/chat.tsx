import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import GuestMessagesScreen from "../screens/GuestMessagesScreen";
import MessagesScreen from "../screens/MessagesScreen";
import { useAuth } from "../services/context";

const GUEST_SESSION_KEY = "zuno_guest_session";

export default function ChatRoute() {
  const { artisanToken } = useAuth();
   const { role, userId } = useLocalSearchParams<{ role?: string; userId?: string }>();

  // FIX: previously this screen decided artisan-vs-guest with
  // `role ? role === "artisan" : !!artisanToken` — meaning ANY leftover
  // artisan_token on this device (from earlier testing, or a shared
  // device) made a real guest land on the artisan's MessagesScreen
  // instead of their own chat list, with no way to tell from here. Now,
  // whenever no explicit role is passed, we check for an actual active
  // guest session and let it win over a stale artisan token.
  const [checkedGuestSession, setCheckedGuestSession] = useState(!!role);
  const [hasGuestSession, setHasGuestSession] = useState(false);

  useEffect(() => {
    if (role) return; // explicit role given — nothing to check, use it as-is
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(GUEST_SESSION_KEY);
        setHasGuestSession(!!stored);
      } catch {}
      setCheckedGuestSession(true);
    })();
  }, [role]);

  if (!checkedGuestSession) {
    return (
      <View style={{ flex: 1, backgroundColor: "#0a0a0a", alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color="#f97316" />
      </View>
    );
  }

  const isArtisan = role
    ? role === "artisan"
    : hasGuestSession
      ? false // an active guest session always wins over a stale artisanToken
      : !!artisanToken;

  return isArtisan
    ? <MessagesScreen initialUserId={userId ? Number(userId) : undefined} />
    : <GuestMessagesScreen initialUserId={userId ? Number(userId) : undefined} />;
}