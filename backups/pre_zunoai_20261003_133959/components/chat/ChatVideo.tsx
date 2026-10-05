// components/chat/ChatVideo.tsx
//
// Native: generates and shows a real thumbnail frame from the video
// (via expo-video-thumbnails) instead of a plain black box, with a
// play button overlay on top — matches WhatsApp/Telegram-style preview.
// Falls back to the old plain placeholder if thumbnail generation fails
// (e.g. unreachable URL, unsupported format).
// Web: unchanged, still uses the inline <video> preview.

import { Ionicons } from "@expo/vector-icons";
import * as VideoThumbnails from "expo-video-thumbnails";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { mediaFullUrl } from "../../services/chat/mediaFullUrl";

export function ChatVideo({ uri, style, onOpen }: { uri: string; style: any; onOpen: () => void }) {
  const fullUrl = useMemo(() => mediaFullUrl(uri), [uri]);

  if (!fullUrl) {
    return (
      <TouchableOpacity style={[style, { alignItems: "center", justifyContent: "center", backgroundColor: "#00000022" }]}>
        <Ionicons name="videocam-outline" size={26} color="#fff" />
        <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700", marginTop: 4 }}>No video URL</Text>
      </TouchableOpacity>
    );
  }

  if (Platform.OS === "web") {
    return <ChatVideoWeb fullUrl={fullUrl} style={style} onOpen={onOpen} />;
  }
  return <ChatVideoNative fullUrl={fullUrl} style={style} onOpen={onOpen} />;
}

function ChatVideoWeb({ fullUrl, style, onOpen }: { fullUrl: string; style: any; onOpen: () => void }) {
  const [, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  return (
    <TouchableOpacity onPress={onOpen} activeOpacity={0.85} style={[style, { alignItems: "center", justifyContent: "center", backgroundColor: "#000" }]}>
      {/* @ts-ignore — plain web <video> tag, web-only branch */}
      <video
        src={fullUrl}
        style={{ width: "100%", height: "100%", borderRadius: 12, objectFit: "cover" }}
        muted
        onLoadedData={() => setStatus("loaded")}
        onError={() => setStatus("error")}
      />
      <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="play" size={22} color="#fff" style={{ marginLeft: 3 }} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

function ChatVideoNative({ fullUrl, style, onOpen }: { fullUrl: string; style: any; onOpen: () => void }) {
  const [thumbUri, setThumbUri] = useState<string | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setThumbUri(null);
    setThumbFailed(false);

    VideoThumbnails.getThumbnailAsync(fullUrl, { time: 1000, quality: 0.6 })
      .then(({ uri }) => { if (!cancelled) setThumbUri(uri); })
      .catch(() => { if (!cancelled) setThumbFailed(true); });

    return () => { cancelled = true; };
  }, [fullUrl]);

  return (
    <TouchableOpacity onPress={onOpen} activeOpacity={0.85} style={[style, { alignItems: "center", justifyContent: "center", backgroundColor: "#000", overflow: "hidden" }]}>
      {thumbUri && (
        <Image source={{ uri: thumbUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      )}
      {!thumbUri && !thumbFailed && (
        <ActivityIndicator color="#fff" />
      )}
      <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" }}>
        <Ionicons name="play" size={22} color="#fff" style={{ marginLeft: 3 }} />
      </View>
    </TouchableOpacity>
  );
}