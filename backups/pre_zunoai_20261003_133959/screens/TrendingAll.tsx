// screens/TrendingAll.tsx
//
// Full "See all trending" browse page — every trending status
// nationwide (not just people you follow), shown in rows of 10
// horizontally-scrollable cards. Loads 10 more rows (100 items) at a
// time as the user scrolls down. Tapping a card fetches that single
// status and opens it in the same full-screen StatusViewer used
// everywhere else, wrapped in a one-item group since trending mixes
// posts from many unrelated authors.
//
// Spotlight: shown as its own leading row above the paginated trending
// rows (same footprint/visual treatment as a normal row), so an eligible
// campaign is the first thing seen here too — matching how it's already
// pinned first in the inline "Trending on Zuno" section on the main
// Status screen. Refreshed on a light timer, same reasoning as
// StatusScreen: a campaign can flip live while this page is already open.

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CLR,
  MediaCard,
  SpotlightCampaign,
  SpotlightMediaCard,
  SpotlightViewer,
  StatusGroup,
  StatusItem,
  StatusViewer,
  TrendingCardData,
  fetchEligibleSpotlight,
  fetchStatusById,
  fetchTrending,
  setStatusAuthToken,
} from "./status";

const ROW_SIZE = 10;
const ROWS_PER_PAGE = 10;
const PAGE_SIZE = ROW_SIZE * ROWS_PER_PAGE; // 100 items per fetch

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export default function TrendingAll({
  token,
  onClose,
  onOpenChat,
  onOpenBooking,
  onOpenProduct,
}: {
  token?: string;
  onClose: () => void;
  onOpenChat: (userId: number) => void;
  onOpenBooking: (userId: number, statusId: number) => void;
  onOpenProduct: (statusId: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [items, setItems] = useState<TrendingCardData[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [viewerStatus, setViewerStatus] = useState<StatusItem | null>(null);

  const [spotlight, setSpotlight] = useState<SpotlightCampaign | null>(null);
  const [showSpotlightViewer, setShowSpotlightViewer] = useState(false);

  useEffect(() => {
    setStatusAuthToken(token || null);
    return () => setStatusAuthToken(null);
  }, [token]);

  // Hide system status bar (time/WiFi/battery) when either viewer is open —
  // same imperative approach used in StatusScreen. Must mirror it here
  // because TrendingAll is a separate screen that manages its own viewers.
  useEffect(() => {
    if (viewerStatus !== null || showSpotlightViewer) {
      StatusBar.setHidden(true, "fade");
    } else {
      StatusBar.setHidden(false, "fade");
    }
  }, [viewerStatus, showSpotlightViewer]);

  // Restore status bar if this screen unmounts while a viewer is open.
  useEffect(() => {
    return () => {
      StatusBar.setHidden(false, "fade");
    };
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const batch = await fetchTrending(PAGE_SIZE, offset);
      setItems((prev) => [...prev, ...batch]);
      setOffset((prev) => prev + PAGE_SIZE);
      if (batch.length < PAGE_SIZE) setHasMore(false);
    } catch {
      // Silent — scrolling again retries the load.
    } finally {
      setLoadingMore(false);
    }
  }, [offset, loadingMore, hasMore]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await loadMore();
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Spotlight loads independently of the paginated trending list — a
  // failure or delay here must never block the real trending content.
  const refreshSpotlight = useCallback(async () => {
    const spot = await fetchEligibleSpotlight();
    setSpotlight(spot);
  }, []);

  useEffect(() => {
    refreshSpotlight();
    const iv = setInterval(refreshSpotlight, 30000);
    return () => clearInterval(iv);
  }, [refreshSpotlight]);

  const openStatus = async (statusId: number) => {
    try {
      const status = await fetchStatusById(statusId);
      setViewerStatus(status);
    } catch {
      // Status may have expired between load and tap — ignore.
    }
  };

  const handleSpotlightCta = () => {
    setShowSpotlightViewer(false);
    if (!spotlight?.cta) return;
    if (spotlight.cta.type === "internal_route" && spotlight.cta.route) {
      router.push({
        pathname: spotlight.cta.route as any,
        params: spotlight.cta.params || undefined,
      });
    } else if (spotlight.cta.type === "external_url" && spotlight.cta.external_url) {
      Linking.openURL(spotlight.cta.external_url).catch(() => {});
    }
  };

  const rows = chunk(items, ROW_SIZE);

  const onScroll = (e: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distanceFromBottom =
      contentSize.height - (contentOffset.y + layoutMeasurement.height);
    if (distanceFromBottom < 300) loadMore();
  };

  const viewerGroup: StatusGroup[] = viewerStatus
    ? [
        {
          user: viewerStatus.user,
          statuses: [viewerStatus],
          all_viewed: true,
          latest_at: viewerStatus.created_at,
        },
      ]
    : [];

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={CLR.bg} />

      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={onClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={styles.headerBtn}
        >
          <Ionicons name="arrow-back" size={22} color={CLR.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Trending on Zuno</Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          onPress={onClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          style={styles.headerBtn}
        >
          <Ionicons name="close" size={24} color={CLR.text} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.centerFill}>
          <ActivityIndicator color={CLR.orange} size="large" />
        </View>
      ) : items.length === 0 && !spotlight ? (
        <View style={styles.centerFill}>
          <Text style={styles.emptyTxt}>Nothing trending right now.</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingVertical: 16,
            paddingBottom: insets.bottom + 30,
          }}
          onScroll={onScroll}
          scrollEventThrottle={200}
          showsVerticalScrollIndicator={false}
        >
          {spotlight && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: 16,
                gap: 12,
                marginBottom: 16,
              }}
              decelerationRate="fast"
              removeClippedSubviews
              overScrollMode="never"
            >
              <SpotlightMediaCard
                campaign={spotlight}
                onPress={() => setShowSpotlightViewer(true)}
              />
            </ScrollView>
          )}

          {rows.map((row, i) => (
            <ScrollView
              key={i}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: 16,
                gap: 12,
                marginBottom: 16,
              }}
              decelerationRate="fast"
              removeClippedSubviews
              overScrollMode="never"
            >
              {row.map((t) => (
                <MediaCard
                  key={t.id}
                  data={t}
                  onPress={() => openStatus(t.status_id)}
                />
              ))}
            </ScrollView>
          ))}
          {loadingMore && (
            <View style={{ paddingVertical: 20 }}>
              <ActivityIndicator color={CLR.orange} />
            </View>
          )}
          {!hasMore && items.length > 0 && (
            <Text style={styles.endTxt}>You've reached the end.</Text>
          )}
        </ScrollView>
      )}

      {/* StatusViewer wrapped in Modal — same fix as StatusScreen.
          Without Modal, the viewer renders as a sibling of the Trending
          header and Android's compositor paints the header on top of it
          regardless of zIndex. Modal uses a separate Android window layer
          so the Trending header and bottom nav are completely hidden. */}
      <Modal
        visible={viewerStatus !== null}
        transparent={false}
        animationType="fade"
        statusBarTranslucent
        hardwareAccelerated
        onRequestClose={() => setViewerStatus(null)}
      >
        {viewerStatus !== null && (
          <StatusViewer
            groups={viewerGroup}
            startGroupIndex={0}
            onClose={() => setViewerStatus(null)}
            onChat={onOpenChat}
            onBook={onOpenBooking}
            onViewProduct={onOpenProduct}
          />
        )}
      </Modal>

      {/* Same isolated-Modal treatment for Spotlight, for the same
          Android stacking-context reason. */}
      <Modal
        visible={showSpotlightViewer && !!spotlight}
        transparent={false}
        animationType="fade"
        statusBarTranslucent
        hardwareAccelerated
        onRequestClose={() => setShowSpotlightViewer(false)}
      >
        {spotlight && (
          <SpotlightViewer
            campaign={spotlight}
            onClose={() => setShowSpotlightViewer(false)}
            onCta={handleSpotlightCta}
          />
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: CLR.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 14,
  },
  headerBtn: {},
  headerTitle: { color: CLR.text, fontSize: 19, fontWeight: "900" },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyTxt: { color: CLR.grey2, fontSize: 14 },
  endTxt: {
    color: CLR.grey3,
    fontSize: 12,
    textAlign: "center",
    marginTop: 6,
    marginBottom: 20,
  },
});