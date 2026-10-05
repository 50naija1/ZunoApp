import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { ConversationDetail } from "../../screens/GuestMessagesScreen";
import { ChatDetailModal } from "../../screens/MessagesScreen";
import { useAuth } from "../../services/context";

const GUEST_SESSION_KEY = "zuno_guest_session";

export default function ChatThreadScreen() {
  const router = useRouter();
  const { artisanData, artisanToken } = useAuth();
  const params = useLocalSearchParams<{
    room: string;
    socketRoom?: string;
    publicId: string;
    customerName: string;
    customerPhoto?: string;
    role?: string; // NEW: optional explicit override, same pattern as app/chat.tsx
  }>();

  const effectiveRoom = params.socketRoom || params.room;
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [checkedGuest, setCheckedGuest] = useState(false);

  // FIX: this used to skip the guest-session check entirely whenever
  // artisanToken was truthy (`if (artisanToken) { setCheckedGuest(true);
  // return; }`), so a stale artisan token on this device would silently
  // win even for a real guest tapping a push notification. Now we always
  // check for an active guest session; it's given priority below unless
  // an explicit role param says otherwise.
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(GUEST_SESSION_KEY);
        if (stored) setGuestToken(JSON.parse(stored).token ?? null);
      } catch {}
      setCheckedGuest(true);
    })();
  }, []);

  if (!checkedGuest) {
    return (
      <View style={{ flex: 1, backgroundColor: "#0a0a0a", alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color="#f97316" />
      </View>
    );
  }

  const isArtisan = params.role
    ? params.role === "artisan"
    : guestToken
      ? false // an active guest session always wins over a stale artisanToken
      : !!artisanToken;

  if (isArtisan) {
    return (
      <View style={{ flex: 1, backgroundColor: "#0a0a0a" }}>
        <ChatDetailModal
          onClose={() => router.back()}
          room={effectiveRoom}
          jobId={effectiveRoom}
          publicId={params.publicId}
          artisanToken={artisanToken!}
          senderId={artisanData?.id || 0}
          senderName={artisanData?.full_name || "Artisan"}
          otherName={params.customerName}
          otherPhoto={params.customerPhoto}
        />
      </View>
    );
  }

  // Customer / guest side
  return (
    <View style={{ flex: 1, backgroundColor: "#0a0a0a" }}>
      <ConversationDetail
        onClose={() => router.back()}
        sessionToken={guestToken || ""}
        conversation={{
          public_id: params.publicId,
          job_id: effectiveRoom,
          room: effectiveRoom,
          artisan_name: params.customerName,
          profile_photo: params.customerPhoto,
        }}
      />
    </View>
  );
}