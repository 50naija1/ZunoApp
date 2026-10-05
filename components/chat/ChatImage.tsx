// components/chat/ChatImage.tsx
// Previously duplicated in GuestMessagesScreen.tsx and MessagesScreen.tsx
// (with the artisan-side copy missing several fixes the guest side had).
// Both screens now import this single implementation.
//
// Note: this only handles the image *failing to load* (404/CORS/etc, shown
// as "Tap to retry"). Upload-in-progress / upload-failed states are handled
// separately by <UploadOverlay> / <FailedRetryChip>, rendered by the caller
// around this component — those are a different failure point (the network
// POST) from this one (the <Image> element itself failing to render).

import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { mediaFullUrl } from "../../services/chat/mediaFullUrl";

export const ChatImage = React.memo(function ChatImageComponent({
  uri,
  style,
  onOpen,
}: {
  uri: string;
  style: any;
  onOpen: () => void;
}) {
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(uri ? "loading" : "error");
  const [retryCount, setRetryCount] = useState(0);
  const imageRef = useRef<Image>(null);

  const fullUrl = useMemo(() => mediaFullUrl(uri), [uri]);

  const handleRetry = useCallback(() => {
    setRetryCount(c => c + 1);
    setStatus("loading");
  }, []);

  if (!fullUrl) {
    return (
      <TouchableOpacity style={[style, { alignItems: "center", justifyContent: "center", backgroundColor: "#00000022" }]}>
        <Ionicons name="image-outline" size={26} color="#fff" />
        <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700", marginTop: 4 }}>No image URL</Text>
      </TouchableOpacity>
    );
  }

  if (status === "error") {
    return (
      <TouchableOpacity
        style={[style, { alignItems: "center", justifyContent: "center", backgroundColor: "#00000022" }]}
        onPress={handleRetry}
      >
        <Ionicons name="image-outline" size={26} color="#fff" />
        <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700", marginTop: 4 }}>Tap to retry</Text>
        <Text style={{ color: "#666", fontSize: 9, marginTop: 2 }}>(Attempt {retryCount})</Text>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity onPress={onOpen} disabled={status !== "loaded"} activeOpacity={0.8}>
      <Image
        ref={imageRef}
        source={{ uri: fullUrl, cache: "force-cache" }}
        style={style}
        resizeMode="cover"
        onLoad={() => setStatus("loaded")}
        onError={() => setStatus("error")}
      />
      {status === "loading" && (
        <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.3)" }]}>
          <ActivityIndicator color="#fff" size="small" />
        </View>
      )}
    </TouchableOpacity>
  );
},
(prevProps, nextProps) => prevProps.uri === nextProps.uri);