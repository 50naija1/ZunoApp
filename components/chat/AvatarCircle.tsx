// components/chat/AvatarCircle.tsx
// Was defined only in GuestMessagesScreen.tsx; MessagesScreen.tsx used an
// inline Image + fallback View instead. Both now use this shared version.

import { useState } from "react";
import { Image, Text, View } from "react-native";

export function AvatarCircle({
  uri,
  label,
  size,
  wrapStyle,
  fallbackStyle,
  initialStyle,
}: {
  uri?: string | null;
  label?: string;
  size: number;
  wrapStyle?: any;
  fallbackStyle?: any;
  initialStyle?: any;
}) {
  const [failed, setFailed] = useState(false);
  const showPhoto = !!uri && !failed;
  return (
    <View style={wrapStyle}>
      {showPhoto ? (
        <Image
          source={{ uri: uri!, cache: "force-cache" }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={[{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" }, fallbackStyle]}>
          <Text style={initialStyle}>{(label || "?")[0]?.toUpperCase()}</Text>
        </View>
      )}
    </View>
  );
}