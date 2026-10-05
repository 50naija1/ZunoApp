import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { useAuth } from "./context";

export function useStatusToken() {
  const { artisanToken } = useAuth();
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (artisanToken) { setReady(true); return; }
    (async () => {
      try {
        const stored = await AsyncStorage.getItem("zuno_guest_session");
        if (stored) setGuestToken(JSON.parse(stored).token ?? null);
      } catch {}
      setReady(true);
    })();
  }, [artisanToken]);

  return { token: artisanToken || guestToken || undefined, ready };
}