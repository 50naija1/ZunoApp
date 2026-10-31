// screens/PromotedOnZuno.tsx
// "Promoted on Zuno" section for the Status page.
// Self-contained: fetches its own data and can never throw into the Status screen.
// Placement: PROMOTED_ON_ZUNO only (the server enforces it; Spotlight is separate).

import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BoostCard, fetchFeed, fetchLocations, LocState, recordBoostEvent, saveMyLocation, setBoostToken } from "../services/boostApi";

const C = {
  bg: "#0a0a0a",
  surface: "#141414",
  surface2: "#1c1c1c",
  border: "#242424",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.13)",
  text: "#ffffff",
  grey1: "#cfcfcf",
  grey2: "#8a8a8a",
  grey3: "#5a5a5a",
};

const ORIGIN = "https://zuno.ng";
const abs = (p?: string | null) => (!p ? null : p.startsWith("http") ? p : ORIGIN + p);

type Item = BoostCard | { id: -1; promo: true };

export default function PromotedOnZuno({ token }: { token?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<BoostCard[]>([]);
  const [needsLocation, setNeedsLocation] = useState(false);
  const [showLoc, setShowLoc] = useState(false);
  const seen = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (token) setBoostToken(token);
  }, [token]);

  const load = useCallback(async () => {
    const feed = await fetchFeed(8); // never throws
    setCards(feed.boosts);
    setNeedsLocation(feed.needs_location);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Count an impression only when at least half of a card is really on screen (once per card per visit).
  const onViewable = useRef(({ viewableItems }: any) => {
    viewableItems.forEach((v: any) => {
      const c = v.item as BoostCard;
      if (c && c.id > 0 && !seen.current.has(c.id)) {
        seen.current.add(c.id);
        recordBoostEvent(c.id, "impression");
      }
    });
  }).current;
  const viewCfg = useRef({ itemVisiblePercentThreshold: 50 }).current;

  const openCard = (c: BoostCard) => router.push(`/promoted/${c.id}` as any);
  const promoteNow = () => router.push("/my-status" as any);

  const Header = () => (
    <View style={s.headRow}>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>📣 Promoted on Zuno</Text>
        <Text style={s.sub}>Businesses & products getting more visibility</Text>
      </View>
    </View>
  );

  const PromoCard = () => (
    <TouchableOpacity style={s.promoCard} activeOpacity={0.9} onPress={promoteNow}>
      <Ionicons name="megaphone" size={26} color="#fff" />
      <Text style={s.promoTitle}>Want more customers?</Text>
      <Text style={s.promoSub}>Promote your business on Zuno</Text>
      <View style={s.promoBtn}>
        <Text style={s.promoBtnTxt}>Promote now</Text>
      </View>
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={s.wrap}>
        <Header />
        <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={[s.card, { backgroundColor: C.surface2, borderColor: C.border, height: 210 }]} />
          ))}
        </View>
      </View>
    );
  }

  // Location unknown: stay hidden. Customers are never asked to pick a place.
  if (needsLocation) return null;

  // No active promotions: show only a subtle invitation, never an empty block.
  if (cards.length === 0) {
    return (
      <View style={s.wrap}>
        <TouchableOpacity style={s.inviteRow} activeOpacity={0.9} onPress={promoteNow}>
          <Ionicons name="megaphone-outline" size={20} color={C.orange} />
          <View style={{ flex: 1 }}>
            <Text style={s.locTitle}>Promote on Zuno</Text>
            <Text style={s.locSub}>Reach more customers with your business.</Text>
          </View>
          <Text style={s.inviteBtn}>Promote now</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const data: Item[] = [...cards, { id: -1, promo: true }];

  return (
    <View style={s.wrap}>
      <Header />
      <FlatList
        data={data}
        horizontal
        keyExtractor={(i) => String(i.id)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={viewCfg}
        renderItem={({ item }) => {
          if ("promo" in item) return <PromoCard />;
          const cover = abs(item.cover?.url);
          const photo = abs(item.owner.photo);
          return (
            <TouchableOpacity style={s.card} activeOpacity={0.9} onPress={() => openCard(item)}>
              <View style={s.imgWrap}>
                {cover ? <Image source={{ uri: cover }} style={s.img} contentFit="cover" /> : <View style={[s.img, { backgroundColor: C.surface2 }]} />}
                <View style={s.pill}>
                  <Text style={s.pillTxt}>Promoted</Text>
                </View>
              </View>
              <View style={s.body}>
                <View style={s.ownerRow}>
                  {photo ? (
                    <Image source={{ uri: photo }} style={s.avatar} />
                  ) : (
                    <View style={[s.avatar, { backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" }]}>
                      <Ionicons name="person" size={14} color="#fff" />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{item.owner.name}</Text>
                    {!!item.owner.category && <Text style={s.cat} numberOfLines={1}>{item.owner.category}</Text>}
                  </View>
                </View>
                <Text style={s.headline} numberOfLines={2}>{item.headline}</Text>
                {item.owner.rating !== null && (
                  <View style={s.ratingRow}>
                    <Ionicons name="star" size={12} color="#f59e0b" />
                    <Text style={s.ratingTxt}>
                      {Number(item.owner.rating).toFixed(1)} ({item.owner.reviews})
                    </Text>
                  </View>
                )}
                <View style={s.viewBtn}>
                  <Text style={s.viewBtnTxt}>View</Text>
                  <Ionicons name="arrow-forward" size={14} color="#fff" />
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

// ─── "Where are you?" picker (customers) ───────────────────────────────
function LocationModal({ visible, onClose, onSaved, topInset }: { visible: boolean; onClose: () => void; onSaved: () => void; topInset: number }) {
  const [states, setStates] = useState<LocState[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stateId, setStateId] = useState<number | null>(null);
  const [cityId, setCityId] = useState<number | null>(null);
  const [areaId, setAreaId] = useState<number | null>(null);

  useEffect(() => {
    if (!visible || states.length) return;
    setLoading(true);
    fetchLocations()
      .then(setStates)
      .catch(() => Alert.alert("Couldn't load places", "Check your internet and try again."))
      .finally(() => setLoading(false));
  }, [visible]);

  const state = states.find((x) => x.id === stateId) || null;
  const city = state?.cities.find((c) => c.id === cityId) || null;

  const save = async () => {
    if (!stateId || !cityId) return;
    setSaving(true);
    try {
      await saveMyLocation({ state_id: stateId, city_id: cityId, area_id: areaId });
      onSaved();
    } catch (e: any) {
      Alert.alert("Couldn't save", e?.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <TouchableOpacity style={[s.chip, active && s.chipActive]} onPress={onPress}>
      <Text style={[s.chipTxt, active && { color: C.orange }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: topInset + 10 }}>
        <View style={s.modalHead}>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={s.modalTitle}>Where are you?</Text>
          <View style={{ width: 24 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {loading ? (
            <ActivityIndicator color={C.orange} />
          ) : (
            <>
              <Text style={s.lbl}>State</Text>
              <View style={s.wrapRow}>
                {states.map((x) => (
                  <Chip key={x.id} label={x.name} active={stateId === x.id} onPress={() => { setStateId(x.id); setCityId(null); setAreaId(null); }} />
                ))}
              </View>
              {state && (
                <>
                  <Text style={s.lbl}>City</Text>
                  <View style={s.wrapRow}>
                    {state.cities.map((c) => (
                      <Chip key={c.id} label={c.name} active={cityId === c.id} onPress={() => { setCityId(c.id); setAreaId(null); }} />
                    ))}
                  </View>
                </>
              )}
              {city && city.areas.length > 0 && (
                <>
                  <Text style={s.lbl}>Area (optional)</Text>
                  <View style={s.wrapRow}>
                    {city.areas.map((a) => (
                      <Chip key={a.id} label={a.name} active={areaId === a.id} onPress={() => setAreaId(areaId === a.id ? null : a.id)} />
                    ))}
                  </View>
                </>
              )}
              <TouchableOpacity style={[s.saveBtn, (!stateId || !cityId || saving) && { opacity: 0.5 }]} disabled={!stateId || !cityId || saving} onPress={save}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveTxt}>Save my location</Text>}
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const CARD_W = 200;
const s = StyleSheet.create({
  wrap: { marginBottom: 22 },
  headRow: { flexDirection: "row", paddingHorizontal: 16, marginBottom: 12 },
  title: { color: C.text, fontSize: 16, fontWeight: "800" },
  sub: { color: C.grey2, fontSize: 11.5, marginTop: 2 },
  card: { width: CARD_W, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, overflow: "hidden" },
  imgWrap: { width: "100%", height: 118, backgroundColor: C.surface2 },
  img: { width: "100%", height: "100%" },
  pill: { position: "absolute", left: 8, top: 8, backgroundColor: "#ec4899", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  pillTxt: { color: "#fff", fontSize: 10, fontWeight: "800" },
  body: { padding: 10 },
  ownerRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  avatar: { width: 28, height: 28, borderRadius: 14 },
  name: { color: C.text, fontSize: 12.5, fontWeight: "800" },
  cat: { color: C.grey2, fontSize: 10.5 },
  headline: { color: C.grey1, fontSize: 12, lineHeight: 16, minHeight: 32 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  ratingTxt: { color: C.grey1, fontSize: 11 },
  viewBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: C.orange, borderRadius: 12, paddingVertical: 8, marginTop: 8 },
  viewBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 12.5 },
  promoCard: { width: 170, backgroundColor: C.orange, borderRadius: 16, padding: 14, justifyContent: "center", gap: 6 },
  promoTitle: { color: "#fff", fontSize: 15, fontWeight: "900" },
  promoSub: { color: "rgba(255,255,255,0.9)", fontSize: 12 },
  promoBtn: { backgroundColor: "#fff", borderRadius: 18, paddingVertical: 8, alignItems: "center", marginTop: 6 },
  promoBtnTxt: { color: C.orange, fontWeight: "800", fontSize: 12.5 },
  locCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14, marginHorizontal: 16 },
  locTitle: { color: C.text, fontSize: 14, fontWeight: "800" },
  locSub: { color: C.grey2, fontSize: 12, marginTop: 2 },
  inviteRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.surface, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 12, marginHorizontal: 16 },
  inviteBtn: { color: C.orange, fontWeight: "800", fontSize: 12.5 },
  modalHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 },
  modalTitle: { color: C.text, fontSize: 17, fontWeight: "800" },
  lbl: { color: C.grey2, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginTop: 18, marginBottom: 8 },
  wrapRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border },
  chipActive: { backgroundColor: C.orangeDim, borderColor: C.orange },
  chipTxt: { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
  saveBtn: { backgroundColor: C.orange, borderRadius: 26, paddingVertical: 15, alignItems: "center", marginTop: 26 },
  saveTxt: { color: "#fff", fontWeight: "900", fontSize: 15 },
});