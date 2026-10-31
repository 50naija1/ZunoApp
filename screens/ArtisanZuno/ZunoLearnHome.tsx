import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StatusBar, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScale } from "./responsive";
import { useZunoHub } from "./useZunoLearn";

const ORANGE = "#FF6B00";
const TINTS = ["#FF6B00", "#3B82F6", "#22C55E", "#A78BFA", "#FFB800", "#EC4899"];
const icon = (n?: string | null) => ((n && (Feather as any).glyphMap[n]) ? n : "cpu") as any;

export default function ZunoLearnHome() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const sz = useScale();
  const params = useLocalSearchParams<{ q?: string; focus?: string }>();
  const [query, setQuery] = useState((params.q || "").toString());
  const { items, loading, error, refresh } = useZunoHub();

  const term = query.trim().toLowerCase();
  const shown = term
    ? items.filter(i => (i.title + " " + (i.subtitle || "") + " " + (i.short_description || "")).toLowerCase().includes(term))
    : items;

  const featured = !term && shown.length > 0 ? shown[0] : null;
  const rest = featured ? shown.slice(1) : shown;
  const open = (slug: string) => router.push({ pathname: "/zuno-lesson", params: { slug } } as any);

  return (
    <View style={{ flex: 1, backgroundColor: "#090B10" }}>
      <StatusBar barStyle="light-content" backgroundColor="#090B10" />

      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: 12, flexDirection: "row", alignItems: "center" }}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={{ marginRight: 12 }}>
          <Feather name="arrow-left" size={sz(24)} color="#F5F7FA" />
        </Pressable>
        <View>
          <Text style={{ color: "#F5F7FA", fontSize: sz(20), fontWeight: "800" }}>Zuno AI</Text>
          <Text style={{ color: "#A0A8B7", fontSize: sz(13) }}>Learn AI. Build. Grow.</Text>
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 60 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} tintColor={ORANGE} />}>

        <View style={{ marginHorizontal: 16, flexDirection: "row", alignItems: "center", backgroundColor: "#11141B", borderRadius: 16, borderWidth: 1.5, borderColor: "#E8A33D", paddingHorizontal: 14 }}>
          <Feather name="search" size={sz(18)} color="#A0A8B7" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus={params.focus === "1"}
            placeholder="Search AI lessons..."
            placeholderTextColor="#667085"
            style={{ flex: 1, color: "#F5F7FA", fontSize: sz(15), paddingVertical: sz(12), marginLeft: 10 }}
          />
          {!!query && (
            <Pressable onPress={() => setQuery("")} hitSlop={10}>
              <Feather name="x" size={sz(18)} color="#A0A8B7" />
            </Pressable>
          )}
        </View>

        {!term && (
          <View style={{ marginHorizontal: 16, marginTop: 16, backgroundColor: "#130D08", borderRadius: 22, borderWidth: 1, borderColor: "rgba(255,107,0,0.35)", padding: sz(18), overflow: "hidden" }}>
            <View style={{ position: "absolute", right: -50, top: -50, width: 190, height: 190, borderRadius: 95, backgroundColor: "rgba(255,107,0,0.12)" }} />
            <View style={{ position: "absolute", right: -10, top: -10, width: 110, height: 110, borderRadius: 55, backgroundColor: "rgba(255,107,0,0.14)" }} />
            <View style={{ position: "absolute", right: sz(20), bottom: sz(18) }}>
              <Feather name="cpu" size={sz(64)} color="rgba(255,184,0,0.35)" />
            </View>
            <View style={{ flexDirection: "row", alignSelf: "flex-start", alignItems: "center", backgroundColor: "rgba(255,107,0,0.14)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 10 }}>
              <Feather name="trending-up" size={sz(12)} color={ORANGE} />
              <Text style={{ color: ORANGE, fontSize: sz(12), fontWeight: "800", marginLeft: 5 }}>AI is trending</Text>
            </View>
            <Text style={{ color: "#F5F7FA", fontSize: sz(28), fontWeight: "900", lineHeight: sz(32) }}>Learn AI.</Text>
            <Text style={{ color: ORANGE, fontSize: sz(28), fontWeight: "900", lineHeight: sz(32) }}>Build. Grow.</Text>
            <Text style={{ color: "#A0A8B7", fontSize: sz(13), marginTop: 8, maxWidth: "75%", lineHeight: sz(19) }}>
              Step-by-step lessons on using AI to build apps, websites and content.
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
              {["Beginner friendly", "Step by step", "Video lessons"].map(t => (
                <View key={t} style={{ flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.07)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
                  <Feather name="check" size={sz(11)} color="#22C55E" />
                  <Text style={{ color: "#E5E7EB", fontSize: sz(11.5), fontWeight: "600", marginLeft: 4 }}>{t}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {loading ? (
          <ActivityIndicator color={ORANGE} style={{ marginTop: 30 }} />
        ) : (
          <>
            {error && <Text style={{ color: "#EF4444", marginHorizontal: 16, marginTop: 16 }}>Could not load. Pull down to retry.</Text>}

            {featured && (
              <>
                <Text style={{ color: "#F5F7FA", fontSize: sz(17), fontWeight: "800", marginHorizontal: 16, marginTop: 22, marginBottom: 12 }}>Start here</Text>
                <Pressable
                  onPress={() => open(featured.slug)}
                  style={{ marginHorizontal: 16, flexDirection: "row", alignItems: "center", backgroundColor: "#140F24", borderRadius: 20, borderWidth: 1.5, borderColor: "#8B5CF6", padding: sz(16) }}>
                  <View style={{ width: sz(56), height: sz(56), borderRadius: 18, backgroundColor: "rgba(139,92,246,0.2)", alignItems: "center", justifyContent: "center" }}>
                    <Feather name={icon(featured.icon)} size={sz(28)} color="#A78BFA" />
                  </View>
                  <View style={{ flex: 1, marginLeft: sz(14) }}>
                    <Text style={{ color: "#F5F7FA", fontSize: sz(16.5), fontWeight: "900" }} numberOfLines={2}>{featured.title}</Text>
                    {!!(featured.subtitle || featured.short_description) && (
                      <Text style={{ color: "#A0A8B7", fontSize: sz(12.5), marginTop: 3 }} numberOfLines={2}>{featured.subtitle || featured.short_description}</Text>
                    )}
                  </View>
                  <Feather name="chevron-right" size={sz(20)} color="#A78BFA" />
                </Pressable>
              </>
            )}

            <Text style={{ color: "#F5F7FA", fontSize: sz(17), fontWeight: "800", marginHorizontal: 16, marginTop: 22, marginBottom: 12 }}>
              {term ? "Results" : "Browse topics"}
            </Text>

            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingHorizontal: 16 }}>
              {!error && shown.length === 0 && (
                <Text style={{ color: "#A0A8B7", fontSize: sz(14) }}>{term ? "No lessons match your search." : "New AI lessons are coming soon."}</Text>
              )}
              {rest.map((it, idx) => {
                const tint = TINTS[idx % TINTS.length];
                return (
                  <Pressable
                    key={it.id}
                    onPress={() => open(it.slug)}
                    style={{ width: "48.5%", backgroundColor: "#11141B", borderRadius: 20, borderWidth: 1, borderColor: "rgba(255,255,255,0.08)", padding: sz(14), marginBottom: 12, minHeight: sz(138) }}>
                    <View style={{ width: sz(48), height: sz(48), borderRadius: 16, backgroundColor: tint + "26", alignItems: "center", justifyContent: "center" }}>
                      <Feather name={icon(it.icon)} size={sz(24)} color={tint} />
                    </View>
                    <Text style={{ color: "#F5F7FA", fontSize: sz(15), fontWeight: "800", marginTop: 12 }} numberOfLines={2}>{it.title}</Text>
                    {!!it.subtitle && <Text style={{ color: "#A0A8B7", fontSize: sz(12), marginTop: 3 }} numberOfLines={2}>{it.subtitle}</Text>}
                    <View style={{ position: "absolute", right: 12, top: 14 }}>
                      <Feather name="arrow-up-right" size={sz(16)} color="#667085" />
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        <Pressable
          onPress={() => router.push("/support" as any)}
          style={{ marginHorizontal: 16, marginTop: 6, flexDirection: "row", alignItems: "center", backgroundColor: "#11141B", borderRadius: 20, borderWidth: 1, borderColor: "rgba(255,107,0,0.35)", padding: sz(14) }}>
          <View style={{ width: sz(46), height: sz(46), borderRadius: sz(23), backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" }}>
            <Feather name="message-circle" size={sz(22)} color="#fff" />
          </View>
          <View style={{ flex: 1, marginLeft: sz(12) }}>
            <Text style={{ color: "#F5F7FA", fontSize: sz(15), fontWeight: "800" }}>Talk to a Zuno mentor</Text>
            <Text style={{ color: "#A0A8B7", fontSize: sz(12.5), marginTop: 2 }}>Get one-on-one help with AI from our team</Text>
          </View>
          <Feather name="chevron-right" size={sz(18)} color={ORANGE} />
        </Pressable>
      </ScrollView>
    </View>
  );
}