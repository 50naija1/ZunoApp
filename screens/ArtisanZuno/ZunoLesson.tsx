import { Feather } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StatusBar, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScale } from "./responsive";
import { fetchItem, mediaUrl, parseSteps, ZunoItem } from "./useZunoLearn";

const ORANGE = "#FF6B00";

export default function ZunoLesson() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const sz = useScale();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [item, setItem] = useState<ZunoItem | null>(null);
  const [children, setChildren] = useState<ZunoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);
  const [videoError, setVideoError] = useState(false);

  useEffect(() => {
    setLoading(true); setFailed(false); setStarted(false); setVideoError(false);
    fetchItem(String(slug))
      .then(r => { setItem(r.item); setChildren(r.children); })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [slug]);

  const videoUrl = mediaUrl(item?.video_url);
  const audioUrl = mediaUrl(item?.audio_url);
  const vPlayer = useVideoPlayer(videoUrl, p => { p.loop = false; });
  const aPlayer = useAudioPlayer(audioUrl);
  const aStatus = useAudioPlayerStatus(aPlayer);

  useEffect(() => {
    const sub = vPlayer.addListener("statusChange", (e: any) => {
      if (e?.status === "error") setVideoError(true);
    });
    return () => sub.remove();
  }, [vPlayer]);

  const playVideo = () => {
    if (aStatus.playing) aPlayer.pause();
    setVideoError(false);
    setStarted(true);
    vPlayer.play();
  };
  const toggleAudio = () => {
    if (aStatus.playing) { aPlayer.pause(); return; }
    vPlayer.pause();
    aPlayer.play();
  };

  const steps = parseSteps(item?.steps);
  const banner = mediaUrl(item?.banner_url || item?.thumbnail_url);
  const price = Number(item?.price || 0);
  const priceLabel = item?.price_text || (price > 0 ? "₦" + price.toLocaleString() : "");
  const heroH = started ? sz(300) : sz(215);

  return (
    <View style={{ flex: 1, backgroundColor: "#090B10" }}>
      <StatusBar barStyle="light-content" backgroundColor="#090B10" />
      {loading ? (
        <ActivityIndicator color={ORANGE} style={{ marginTop: 120 }} />
      ) : failed || !item ? (
        <View style={{ padding: 24, paddingTop: insets.top + 60 }}>
          <Text style={{ color: "#F5F7FA", fontSize: sz(16) }}>This lesson is not available.</Text>
          <Pressable onPress={() => router.back()} style={{ marginTop: 16 }}>
            <Text style={{ color: ORANGE, fontWeight: "800" }}>Go back</Text>
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
          <View style={{ height: heroH, backgroundColor: "#130D08", overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
            {videoUrl && started ? (
              <VideoView
                player={vPlayer}
                style={{ width: "100%", height: "100%", backgroundColor: "#000" }}
                 nativeControls
                allowsFullscreen
                contentFit="contain"
              />
            ) : (
              <>
                {banner
                  ? <Image source={{ uri: banner }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                  : <Feather name="cpu" size={sz(60)} color="rgba(255,107,0,0.5)" />}
                <LinearGradient
                  colors={["rgba(9,11,16,0.1)", "rgba(9,11,16,0.85)"]}
                  style={{ position: "absolute", left: 0, right: 0, bottom: 0, top: 0 }}
                />
                {!!videoUrl && (
                  <Pressable
                    onPress={playVideo}
                    style={{ position: "absolute", width: sz(70), height: sz(70), borderRadius: sz(35), backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" }}>
                    <Feather name="play" size={sz(30)} color="#fff" style={{ marginLeft: 4 }} />
                  </Pressable>
                )}
              </>
            )}
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              style={{ position: "absolute", top: insets.top + 10, left: 16, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}>
              <Feather name="arrow-left" size={22} color="#fff" />
            </Pressable>
          </View>

          {videoError && (
            <Text style={{ color: "#EF4444", fontSize: sz(13), marginHorizontal: 16, marginTop: 10 }}>
              This video could not play. Please try again later.
            </Text>
          )}

          <View style={{ padding: 16 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              <View style={{ backgroundColor: "rgba(255,107,0,0.14)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Text style={{ color: ORANGE, fontSize: sz(11.5), fontWeight: "800" }}>
                  {item.content_type.replace(/_/g, " ").toUpperCase()}
                </Text>
              </View>
              {price === 0 && (
                <View style={{ backgroundColor: "rgba(34,197,94,0.14)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: "#22C55E", fontSize: sz(11.5), fontWeight: "800" }}>FREE</Text>
                </View>
              )}
              {!!videoUrl && (
                <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "rgba(139,92,246,0.16)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Feather name="video" size={sz(11)} color="#A78BFA" />
                  <Text style={{ color: "#A78BFA", fontSize: sz(11.5), fontWeight: "800", marginLeft: 4 }}>VIDEO</Text>
                </View>
              )}
            </View>

            <Text style={{ color: "#F5F7FA", fontSize: sz(24), fontWeight: "900" }}>{item.title}</Text>
            {!!(item.short_description || item.subtitle) && (
              <Text style={{ color: "#A0A8B7", fontSize: sz(14), marginTop: 6, lineHeight: sz(21) }}>
                {item.short_description || item.subtitle}
              </Text>
            )}

            {!!audioUrl && (
              <Pressable
                onPress={toggleAudio}
                style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#11141B", borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)", padding: sz(12), marginTop: 16 }}>
                <View style={{ width: sz(40), height: sz(40), borderRadius: sz(20), backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" }}>
                  <Feather name={aStatus.playing ? "pause" : "headphones"} size={sz(18)} color="#fff" />
                </View>
                <Text style={{ color: "#F5F7FA", fontSize: sz(14.5), fontWeight: "800", marginLeft: 12 }}>
                  {aStatus.playing ? "Pause audio" : "Listen to this lesson"}
                </Text>
              </Pressable>
            )}

            {!!item.safety_notice && (
              <View style={{ flexDirection: "row", backgroundColor: "rgba(239,68,68,0.10)", borderRadius: 14, borderWidth: 1, borderColor: "rgba(239,68,68,0.35)", padding: sz(12), marginTop: 16 }}>
                <Feather name="alert-triangle" size={sz(18)} color="#EF4444" />
                <Text style={{ flex: 1, color: "#F5F7FA", fontSize: sz(13.5), marginLeft: 10, lineHeight: sz(20) }}>{item.safety_notice}</Text>
              </View>
            )}

            {steps.length > 0 && (
              <View style={{ marginTop: 20 }}>
                <Text style={{ color: "#F5F7FA", fontSize: sz(17), fontWeight: "800", marginBottom: 10 }}>Steps</Text>
                {steps.map((s, i) => (
                  <View key={i} style={{ flexDirection: "row", backgroundColor: "#11141B", borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.07)", padding: sz(12), marginBottom: 10 }}>
                    <View style={{ width: sz(26), height: sz(26), borderRadius: sz(13), backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" }}>
                      <Text style={{ color: "#fff", fontSize: sz(12.5), fontWeight: "900" }}>{i + 1}</Text>
                    </View>
                    <Text style={{ flex: 1, color: "#E5E7EB", fontSize: sz(14.5), marginLeft: 12, lineHeight: sz(21) }}>{s}</Text>
                  </View>
                ))}
              </View>
            )}

            {!!item.description && (
              <Text style={{ color: "#C7CDD8", fontSize: sz(14.5), lineHeight: sz(22), marginTop: 12 }}>{item.description}</Text>
            )}

            {children.length > 0 && (
              <View style={{ marginTop: 22 }}>
                <Text style={{ color: "#F5F7FA", fontSize: sz(17), fontWeight: "800", marginBottom: 10 }}>Inside this topic</Text>
                {children.map(c => {
                  const thumb = mediaUrl(c.thumbnail_url);
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => router.push({ pathname: "/zuno-lesson", params: { slug: c.slug } } as any)}
                      style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#11141B", borderRadius: 16, borderWidth: 1, borderColor: "rgba(255,255,255,0.08)", padding: sz(12), marginBottom: 10 }}>
                      <View style={{ width: sz(64), height: sz(48), borderRadius: 10, backgroundColor: "#130D08", overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
                        {thumb
                          ? <Image source={{ uri: thumb }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                          : <Feather name={c.video_url ? "play-circle" : "file-text"} size={sz(22)} color={ORANGE} />}
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={{ color: "#F5F7FA", fontSize: sz(15), fontWeight: "800" }} numberOfLines={2}>{c.title}</Text>
                        {!!c.subtitle && <Text style={{ color: "#A0A8B7", fontSize: sz(12.5), marginTop: 2 }}>{c.subtitle}</Text>}
                      </View>
                      <Feather name="chevron-right" size={sz(18)} color="#667085" />
                    </Pressable>
                  );
                })}
              </View>
            )}

            {price > 0 && (
              <View style={{ marginTop: 20, backgroundColor: "#140F24", borderRadius: 18, borderWidth: 1.5, borderColor: "#8B5CF6", padding: sz(16) }}>
                <Text style={{ color: "#A78BFA", fontSize: sz(12), fontWeight: "900", letterSpacing: 0.6 }}>PREMIUM LESSON</Text>
                <Text style={{ color: "#F5F7FA", fontSize: sz(26), fontWeight: "900", marginTop: 4 }}>{priceLabel}</Text>
                <Pressable
                  onPress={() => router.push("/support" as any)}
                  style={{ backgroundColor: "#8B5CF6", borderRadius: 14, paddingVertical: sz(14), alignItems: "center", marginTop: 12 }}>
                  <Text style={{ color: "#fff", fontSize: sz(15), fontWeight: "800" }}>{item.cta_text || "Unlock"}</Text>
                </Pressable>
              </View>
            )}

            <Pressable
              onPress={() => router.push("/support" as any)}
              style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: 14, borderWidth: 1.5, borderColor: ORANGE, paddingVertical: sz(13), marginTop: 20 }}>
              <Feather name="message-circle" size={sz(18)} color={ORANGE} />
              <Text style={{ color: ORANGE, fontSize: sz(14.5), fontWeight: "800", marginLeft: 8 }}>Talk to a Zuno mentor</Text>
            </Pressable>
          </View>
        </ScrollView>
      )}
    </View>
  );
}