// app/boost.tsx
// Route: /boost?status_id=123&thumb=https://...
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import BoostScreen from "../screens/BoostScreen";
import { setBoostToken } from "../services/boostApi";
import { useAuth } from "../services/context";

export default function BoostRoute() {
  const router = useRouter();
  const { artisanToken } = useAuth();
  const { status_id, thumb } = useLocalSearchParams<{ status_id?: string; thumb?: string }>();
  const id = Number(status_id);

  // Artisans use their JWT. Guests pass null and boostApi reads the guest session itself.
  useEffect(() => {
    setBoostToken(artisanToken || null);
  }, [artisanToken]);

  if (!id) {
    router.back();
    return null;
  }

  return (
    <BoostScreen
      statusId={id}
      thumbUrl={thumb || null}
      token={artisanToken || undefined}
      onClose={() => router.back()}
    />
  );
}