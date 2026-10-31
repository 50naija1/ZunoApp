// app/promoted/[id].tsx
// Full-screen "Promoted" ad page. A real route (not a popup).
// Route: /promoted/123
// Layout: picture takes all free space (shown whole), text sits tight underneath, button pinned at the bottom.

import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { BoostCard, BoostMedia, fetchBoostDetail, recordBoostEvent, setBoostToken } from "../../services/boostApi";
import { useAuth } from "../../services/context";

const C = {
  bg: "#0a0a0a",
  surface: "#141414",
  border: "#242424",
  orange: "#f97316",
  text: "#ffffff",
  body: "#e2e2e2",
  grey1: "#cfcfcf",
  grey2: "#8a8a8a",
};
const ORIGIN = "https://zuno.ng";
const abs = (p?: string | null) => (!p ? null : p.startsWith("http") ? p : ORIGIN + p);

function normalizeHttpUrl(raw?: string | null): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (/^https?:\/\/\S+$/i.test(v)) return v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[a-z0-9.-]+:\d+/i.test(v)) return null;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/?#:]\S*)?$/i.test(v)) return `https://${v}`;
  return null;
}

function VideoSlide({ uri, w, h }: { uri: string; w: number; h: number }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return (
    <View style={{ width: w, height: h, backgroundColor: "#000" }}>
      <VideoView player={player} style={{ width: w, height: h }} contentFit="contain" nativeControls={false} />
    </View>
  );
}

// Shows the WHOLE picture. A soft blurred copy fills any leftover space instead of plain black.
function ImageSlide({ uri, w, h }: { uri: string; w: number; h: number }) {
  return (
    <View style={{ width: w, height: h, backgroundColor: "#000" }}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={30} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.35)" }]} />
      <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
    </View>
  );
}

function Slide({ item, w, h }: { item: BoostMedia; w: number; h: number }) {
  const u = abs(item.url);
  if (!u) return <View style={{ width: w, height: h, backgroundColor: "#111" }} />;
  return item.type === "video" ? <VideoSlide uri={u} w={w} h={h} /> : <ImageSlide uri={u} w={w} h={h} />;
}

export default function PromotedDetailRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { artisanToken } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const boostId = Number(id);

  const [boost, setBoost] = useState<BoostCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);
  const [mediaH, setMediaH] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [webUrl, setWebUrl] = useState<string | null>(null);

  useEffect(() => {
    setBoostToken(artisanToken || null);
  }, [artisanToken]);

  useEffect(() => {
    if (!boostId) return;
    (async () => {
      try {
        const b = await fetchBoostDetail(boostId);
        setBoost(b);
        recordBoostEvent(boostId, "open");
      } catch (e: any) {
        setError(e?.message || "This promotion is no longer available.");
      }
    })();
  }, [boostId]);

  // Same ladder Spotlight uses: Custom Tab, then the phone's browser, then an in-app browser window.
  const openLink = async (url: string) => {
    try {
      await WebBrowser.openBrowserAsync(url);
      return;
    } catch (e) {
      console.warn("[promoted] Custom Tab failed:", String(e));
    }
    try {
      await Linking.openURL(url);
      return;
    } catch (e2) {
      console.warn("[promoted] Linking failed:", String(e2));
    }
    setWebUrl(url);
  };

  const onCta = async () => {
    if (!boost) return;
    recordBoostEvent(boost.id, "cta_click");
    const type = boost.cta_type;
    if (type === "call" && boost.destination_phone) {
      Linking.openURL(`tel:${boost.destination_phone}`).catch(() => Alert.alert("Couldn't open the dialer"));
      return;
    }
    const link = normalizeHttpUrl(boost.destination_url);
    if (link && type !== "chat" && type !== "call") {
      await openLink(link);
      return;
    }
    // Chat, or no link given: open the advertiser inside Zuno.
    // TODO (needs app/(tabs)/status.tsx): wire to your existing open-chat / open-artisan-profile routes.
    Alert.alert(boost.owner.name, "Opening the advertiser's Zuno profile is the next step to connect.");
  };

  if (error) {
    return (
      <View style={[s.root, s.center]}>
        <Text style={s.errTitle}>{error}</Text>
        <TouchableOpacity style={s.backPill} onPress={() => router.back()}>
          <Text style={s.backPillTxt}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (!boost) {
    return (
      <View style={[s.root, s.center]}>
        <ActivityIndicator color={C.orange} size="large" />
      </View>
    );
  }

  const gallery = boost.gallery.length ? boost.gallery : boost.cover ? [boost.cover] : [];
  const photo = abs(boost.owner.photo);
  const desc = boost.description || "";
  const longDesc = desc.length > 140;

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      {/* Picture: takes every pixel the text and button don't need */}
      <View style={s.media} onLayout={(e) => setMediaH(e.nativeEvent.layout.height)}>
        {mediaH > 0 && (
          <FlatList
            data={gallery}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(_, i) => String(i)}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            onMomentumScrollEnd={(e) => setIdx(Math.round(e.nativeEvent.contentOffset.x / width))}
            renderItem={({ item }) => <Slide item={item} w={width} h={mediaH} />}
          />
        )}

        <TouchableOpacity style={[s.back, { top: insets.top + 10 }]} onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={[s.label, { top: insets.top + 18 }]} pointerEvents="none">
          <Text style={s.labelTxt}>Promoted</Text>
        </View>

        {gallery.length > 1 && (
          <View style={s.dots} pointerEvents="none">
            {gallery.map((_, i) => (
              <View key={i} style={[s.dot, i === idx && s.dotOn]} />
            ))}
          </View>
        )}
      </View>

      {/* Text: tight under the picture, scrolls only if it is very long */}
      <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.42 }} contentContainerStyle={s.info} bounces={false} showsVerticalScrollIndicator={false}>
        <View style={s.ownerRow}>
          {photo ? (
            <Image source={{ uri: photo }} style={s.avatar} />
          ) : (
            <View style={[s.avatar, { backgroundColor: C.surface, alignItems: "center", justifyContent: "center" }]}>
              <Ionicons name="person" size={20} color="#fff" />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={s.name} numberOfLines={1}>{boost.owner.name}</Text>
              {boost.owner.verified && <Ionicons name="checkmark-circle" size={17} color="#3b82f6" />}
            </View>
            <Text style={s.sub} numberOfLines={1}>
              Promoted{boost.owner.category ? `  ·  ${boost.owner.category}` : ""}
            </Text>
          </View>
          {boost.owner.rating !== null && (
            <View style={s.rating}>
              <Ionicons name="star" size={13} color="#f59e0b" />
              <Text style={s.ratingTxt}>
                {Number(boost.owner.rating).toFixed(1)} ({boost.owner.reviews})
              </Text>
            </View>
          )}
        </View>

        <Text style={s.headline}>{boost.headline}</Text>

        {!!desc && (
          <>
            <Text style={s.desc} numberOfLines={expanded ? undefined : 4}>{desc}</Text>
            {longDesc && (
              <TouchableOpacity onPress={() => setExpanded((v) => !v)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={s.more}>{expanded ? "Show less" : "Read more"}</Text>
              </TouchableOpacity>
            )}
          </>
        )}

        {!!boost.owner.category && (
          <View style={s.chips}>
            <View style={s.chip}>
              <Text style={s.chipTxt}>{boost.owner.category}</Text>
            </View>
          </View>
        )}
      </ScrollView>

      <View style={[s.ctaBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <TouchableOpacity style={s.cta} onPress={onCta} activeOpacity={0.85}>
          <Text style={s.ctaTxt}>{boost.cta_label || "Learn more"}</Text>
          <Ionicons name="arrow-forward" size={18} color="#fff" />
        </TouchableOpacity>
      </View>

      <Modal visible={!!webUrl} animationType="slide" statusBarTranslucent onRequestClose={() => setWebUrl(null)}>
        <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
          <View style={{ flexDirection: "row", alignItems: "center", padding: 12, gap: 12 }}>
            <TouchableOpacity onPress={() => setWebUrl(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={26} color="#ffffff" />
            </TouchableOpacity>
            <Text numberOfLines={1} style={{ color: "#ffffff", flex: 1 }}>{webUrl}</Text>
          </View>
          {!!webUrl && <WebView source={{ uri: webUrl }} style={{ flex: 1 }} startInLoadingState />}
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: "center", justifyContent: "center", padding: 24, gap: 16 },
  errTitle: { color: C.text, fontSize: 15, fontWeight: "800", textAlign: "center" },
  backPill: { backgroundColor: C.orange, borderRadius: 20, paddingHorizontal: 22, paddingVertical: 10 },
  backPillTxt: { color: "#fff", fontWeight: "800" },
  media: { flex: 1, minHeight: 220, backgroundColor: "#000" },
  back: { position: "absolute", left: 14, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  label: { position: "absolute", alignSelf: "center", backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  labelTxt: { color: "#fff", fontSize: 12, fontWeight: "700" },
  dots: { position: "absolute", bottom: 10, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.45)" },
  dotOn: { backgroundColor: "#fff" },
  info: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6 },
  ownerRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  name: { color: C.text, fontSize: 17, fontWeight: "800", flexShrink: 1 },
  sub: { color: C.grey2, fontSize: 13, marginTop: 2 },
  rating: { flexDirection: "row", alignItems: "center", gap: 4 },
  ratingTxt: { color: C.grey1, fontSize: 12.5 },
  headline: { color: C.text, fontSize: 24, fontWeight: "900", lineHeight: 30, marginBottom: 6 },
  desc: { color: C.body, fontSize: 15.5, lineHeight: 23 },
  more: { color: "#a78bfa", fontSize: 15, fontWeight: "700", marginTop: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12, marginBottom: 4 },
  chip: { backgroundColor: "#1a1a22", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  chipTxt: { color: C.grey1, fontSize: 13 },
  ctaBar: { paddingHorizontal: 16, paddingTop: 10, backgroundColor: C.bg },
  cta: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: C.orange, borderRadius: 28, paddingVertical: 16 },
  ctaTxt: { color: "#fff", fontWeight: "900", fontSize: 16 },
});