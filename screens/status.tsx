// screens/status.tsx
// Zuno Status/Updates feature — single-file version with LIKE FUNCTIONALITY
//
// ✨ CHANGES IN THIS VERSION:
// - Added likedStatuses state tracking
// - Added toggleLike() function for like/unlike with API calls
// - Added useEffect to initialize reaction counts
// - Updated heart button to show filled/unfilled based on liked state
// - All changes are isolated and don't affect existing functionality
// ✨ END OF CHANGES
//
// FIX (this merge): the previous drop-in of the like-functionality version
// truncated the file after StatusScreen and never re-appended the
// composers (ComposerShell, MediaComposer, TextComposer, ProductComposer,
// ServiceComposer, Field, etc.) or the final `const styles = StyleSheet.create({...})`
// block. That is what caused "styles is not defined" at runtime — the
// StatusScreen component referenced `styles.root` etc. but the object
// was never declared in this file. This version restores everything.
//
// FIX (this merge #2): applied 3 fixes on top of the reply/heart redesign:
//   1. Fixed a broken Add-Status-sheet style block where `rowLabel` had
//      been overwritten by a stray, unused `ctaRow` entry — option labels
//      (Camera/Gallery/Text/etc.) were losing their color/weight/size.
//   2. Reply now sends a clientEventId (idempotency) and the send button
//      disables itself while a request is in flight, so a double-tap or a
//      slow-network retry can no longer create two identical messages.
//   3. The heart's liked state now comes from item.liked_by_viewer (the
//      backend's real per-viewer flag) instead of always starting empty,
//      so it persists correctly across app restarts. The inline heart
//      button was also enlarged from 44dp to 54dp per spec.
//
// FIX (Spotlight CTA redirect): openExternalUrl() replaces the old
// `Linking.openURL(url).catch(() => {})` — a URL saved without a
// http/https scheme (or any other openURL failure) was being silently
// swallowed, so the CTA tap did nothing and the viewer had already closed,
// landing the user back on Updates with zero feedback. handleSpotlightCta
// now also receives the actual campaign that was open (via SpotlightViewer's
// onCta), instead of reading the `spotlight` state value, which is
// refetched on a timer/focus and can go stale or null while the viewer is
// still showing a live campaign on screen.

import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import { Image } from "expo-image";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import * as VideoThumbnails from "expo-video-thumbnails";
import * as WebBrowser from "expo-web-browser";
import type { ReactNode } from "react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { setStatusViewerOpen } from "../services/statusViewerStore";
import PromotedOnZuno from "./PromotedOnZuno";


// ─────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────

export type StatusType =
  | "photo"
  | "video"
  | "text"
  | "work_showcase"
  | "product"
  | "service_promo"
  | "availability";

export type Visibility = "everyone" | "contacts" | "selected" | "only_me";

export interface StatusAuthor {
  id: number;
  name: string;
  profile_photo: string | null;
  category?: string | null;
  is_online?: boolean;
  rating?: number;
}

export interface ProductDetails {
  product_id?: number;
  name: string;
  price: string;
  location: string;
  condition?: string;
  description?: string;
}

export interface ServiceDetails {
  service_id?: number;
  title: string;
  description: string;
  location: string;
}

export interface StatusItem {
  id: number;
  user: StatusAuthor;
  type: StatusType;
  media_url: string | null;
  media_urls?: string[] | null;
  thumbnail_url: string | null;
  caption: string | null;
  text_background?: string | null;
  category_id?: number | null;
  location?: string | null;
  product?: ProductDetails | null;
  service?: ServiceDetails | null;
  visibility: Visibility;
  is_promoted: boolean;
  view_count: number;
  reaction_count: number;
  viewed: boolean;
  liked_by_viewer?: boolean;
  created_at: string;
  expires_at: string;
}

export interface StatusGroup {
  user: StatusAuthor;
  statuses: StatusItem[];
  all_viewed: boolean;
  latest_at: string;
}

export interface TrendingCardData {
  id: number;
  status_id: number;
  title: string;
  category: string;
  thumbnail_url: string;
  duration_label?: string;
  user_name: string;
  view_count: number;
  is_promoted?: boolean;
  type?: StatusType;
  text_background?: string | null;
}

export interface AvailableArtisan {
  id: number;
  name: string;
  category: string;
  profile_photo: string | null;
  is_online: boolean;
  rating: number | null;
  location: string;
}

export interface ZunoUpdate {
  id: number;
  title: string;
  body: string;
  created_at: string;
}

export interface SpotlightCampaign {
  id: number;
  source: "zuno_official" | "advertiser";
  campaign_type: string;
  sponsor_label: string;
  media_type: "image" | "video";
  media_url: string;
  thumbnail_url: string;
  media_gallery?: { type: "image" | "video"; url: string; thumbnail_url?: string | null }[] | null;
  headline: string;
  description: string | null;
  cta: {
    type: "internal_route" | "external_url";
    text: string;
    route?: string | null;
    params?: Record<string, string> | null;
    external_url?: string | null;
  } | null;
}

export type AddStatusOption =
  | "camera"
  | "gallery"
  | "text"
  | "product"
  | "service";


// ─────────────────────────────────────────────────────────────────────────
// API CLIENT
// ─────────────────────────────────────────────────────────────────────────

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";
const SESSION_KEY = "zuno_guest_session";

export const mediaUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `${ORIGIN}${p}`;

// Turns a stored CTA destination into a safe http/https URL, or null.
// - Already http(s)://...            -> returned as-is (trimmed)
// - Bare domain ("zuno.ng/offer")    -> "https://" is prepended
// - Any other scheme (javascript:, data:, intent:, file:, mailto: ...) -> null
// Deliberately regex-based: React Native's built-in `URL` class does not
// implement `.protocol` (it throws), so `new URL(x).protocol` made EVERY
// link look invalid.
export function normalizeHttpUrl(raw?: string | null): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  // Some other scheme like javascript:, data:, intent: (but allow host:port)
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z0-9.-]+:\d+/i.test(s)) return null;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+([/?#:]\S*)?$/i.test(s)) return `https://${s}`;
  return null;
}

export function isValidHttpUrl(url?: string | null): boolean {
  return normalizeHttpUrl(url) !== null;
}

// Shared CTA-opening utility, used by both StatusScreen and TrendingAll so
// every surface a Spotlight campaign can appear on behaves identically.
// Unlike the previous `Linking.openURL(url).catch(() => {})`, a failure
// here is surfaced to the user with a clear message instead of silently
// doing nothing and leaving them back on the Updates screen.
let inAppBrowserHandler: ((url: string) => void) | null = null;
export function registerInAppBrowser(h: ((url: string) => void) | null) {
  inAppBrowserHandler = h;
}

export async function openExternalUrl(url?: string | null): Promise<void> {
  const clean = normalizeHttpUrl(url);
  if (!clean) {
    Alert.alert("Link unavailable", "This website link is invalid.");
    return;
  }
  try {
    await WebBrowser.openBrowserAsync(clean);
    return;
  } catch (e) {
    console.warn("[ZUNO SPOTLIGHT] Custom Tab failed:", String(e));
  }
  try {
    await Linking.openURL(clean);
    return;
  } catch (e2) {
    console.warn("[ZUNO SPOTLIGHT] Linking failed:", String(e2));
  }
  if (inAppBrowserHandler) {
    inAppBrowserHandler(clean);
    return;
  }
  Alert.alert("Unable to open this link", "Please try again.");
}

let activeTokenOverride: string | null = null;

export function setStatusAuthToken(token: string | null) {
  activeTokenOverride = token;
}

async function getToken(): Promise<string | null> {
  if (activeTokenOverride) return activeTokenOverride;
  try {
    const stored = await AsyncStorage.getItem(SESSION_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    return parsed.token ?? null;
  } catch {
    return null;
  }
}

export async function authedFetch(path: string, options: RequestInit = {}) {
  const token = await getToken();
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
    },
  });

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    const raw = await res.text();
    console.warn(`[authedFetch] ${path} returned non-JSON (${res.status}):`, raw.slice(0, 300));
    throw new Error(`Server error ${res.status}`);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}
// ─── Reads ──────────────────────────────────────────────────────────────

export async function fetchStatusFeed(cursor?: string): Promise<{
  groups: StatusGroup[];
  next_cursor: string | null;
}> {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const data = await authedFetch(`/statuses${q}`);
  return { groups: data.groups || [], next_cursor: data.next_cursor ?? null };
}

export async function fetchTrending(limit = 15, offset = 0): Promise<TrendingCardData[]> {
  const data = await authedFetch(`/statuses/trending?limit=${limit}&offset=${offset}`);
  return data.trending || [];
}

export async function fetchAvailableArtisans(): Promise<AvailableArtisan[]> {
  const data = await authedFetch(`/statuses/available-artisans`);
  return data.artisans || [];
}

export async function fetchRecentWork(): Promise<TrendingCardData[]> {
  const data = await authedFetch(`/statuses?type=work_showcase&limit=10`);
  return data.groups
    ? data.groups.flatMap((g: StatusGroup) =>
        g.statuses.map((s: StatusItem) => ({
          id: s.id,
          status_id: s.id,
          title: s.caption || g.user.category || "Recent work",
          category: g.user.category || "",
          thumbnail_url: s.thumbnail_url || s.media_url || "",
          user_name: g.user.name,
          view_count: s.view_count,
          type: s.type,
          text_background: s.text_background,
        }))
      )
    : [];
}

export async function fetchZunoUpdates(): Promise<ZunoUpdate[]> {
  const data = await authedFetch(`/statuses/zuno-updates`);
  return data.updates || [];
}

export async function fetchEligibleSpotlight(): Promise<SpotlightCampaign | null> {
  try {
    const data = await authedFetch(`/spotlight/eligible`);
    console.log("[Spotlight] eligible response:", JSON.stringify(data).slice(0, 300));
    return data.campaign ?? null;
  } catch (e: any) {
    console.warn("[Spotlight] fetchEligibleSpotlight failed:", e?.message);
    return null;
  }
}

export async function recordSpotlightEvent(
  campaignId: number,
  type: "status_open" | "view_started" | "view_completed" | "cta_click" | "share" | "close"
) {
  try {
    await authedFetch(`/spotlight/${campaignId}/event`, {
      method: "POST",
      body: JSON.stringify({ type }),
    });
  } catch {
    // Non-critical — never block the viewer UI on a tracking failure.
  }
}

export async function fetchStatusById(id: number): Promise<StatusItem> {
  const data = await authedFetch(`/statuses/${id}`);
  return data.status;
}

// ─── Writes ─────────────────────────────────────────────────────────────

export async function recordView(statusId: number) {
  try {
    await authedFetch(`/statuses/${statusId}/view`, { method: "POST" });
  } catch {
    // View tracking failures shouldn't block the viewer UI.
  }
}

export async function sendReaction(statusId: number, reaction: string = "like") {
  return authedFetch(`/statuses/${statusId}/reaction`, {
    method: "POST",
    body: JSON.stringify({ reaction }),
  });
}

// Client-generated idempotency key. Only needs to be unlikely to collide
// (protects against double-tap / slow-network retry duplicating a reply)
// — not cryptographically random, so no extra dependency and no React
// Native crypto-polyfill requirement.
function generateClientEventId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export async function sendReply(statusId: number, message: string, clientEventId?: string) {
  return authedFetch(`/statuses/${statusId}/reply`, {
    method: "POST",
    body: JSON.stringify({ message, clientEventId }),
  });
}

export async function reportStatus(statusId: number, reason: string) {
  return authedFetch(`/statuses/${statusId}/report`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function deleteStatus(statusId: number) {
  return authedFetch(`/statuses/${statusId}`, { method: "DELETE" });
}

async function createMediaStatus(params: {
  type: "photo" | "video" | "work_showcase";
  fileUri: string;
  mimeType: string;
  caption?: string;
  visibility?: string;
  location?: string;
}) {
  const form = new FormData();
  form.append("type", params.type);
  const filename = `status.${params.mimeType.includes("video") ? "mp4" : "jpg"}`;
  await appendMediaFile(form, "media", params.fileUri, params.mimeType, filename);
  if (params.caption) form.append("caption", params.caption);
  if (params.visibility) form.append("visibility", params.visibility);
  if (params.location) form.append("location", params.location);
  return authedFetch(`/statuses`, { method: "POST", body: form });
}

export async function createMediaStatusBatch(params: {
  items: { uri: string; mimeType: string; type: "photo" | "video" }[];
  caption?: string;
  visibility?: string;
  location?: string;
}) {
  const results = [];
  for (const item of params.items) {
    const result = await createMediaStatus({
      type: item.type,
      fileUri: item.uri,
      mimeType: item.mimeType,
      caption: params.caption,
      visibility: params.visibility,
      location: params.location,
    });
    results.push(result);
  }
  return results;
}

export async function createTextStatus(params: {
  caption: string;
  text_background: string;
  visibility?: string;
}) {
  return authedFetch(`/statuses`, {
    method: "POST",
    body: JSON.stringify({ type: "text", ...params }),
  });
}

async function appendMediaFile(
  form: FormData,
  fieldName: string,
  uri: string,
  mimeType: string,
  filename: string
) {
  let localUri = uri;
  if (Platform.OS !== "web" && uri.startsWith("content://")) {
    const dest = `${FileSystem.cacheDirectory}${filename}`;
    await FileSystem.copyAsync({ from: uri, to: dest });
    localUri = dest;
  }

   if (!mimeType.includes("video")) {
    try {
      // Read the real size (this also applies EXIF rotation), so we can
      // fit inside 1080x1920 without stretching or enlarging.
      const info = await ImageManipulator.manipulateAsync(localUri, [], {});
      const scale = Math.min(1, 1080 / info.width, 1920 / info.height);
      const actions: ImageManipulator.Action[] =
        scale < 1
          ? [
              {
                resize: {
                  width: Math.round(info.width * scale),
                  height: Math.round(info.height * scale),
                },
              },
            ]
          : [];
      const resized = await ImageManipulator.manipulateAsync(localUri, actions, {
        compress: 0.82,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      localUri = resized.uri;
    } catch (e) {
      console.warn("[Upload] resize failed, using original:", e);
    }
  }

  const response = await fetch(localUri);
  const blob = await response.blob();
  form.append(fieldName, blob, filename);
}

export async function createProductStatus(params: {
  name: string;
  price: string;
  location: string;
  description?: string;
  condition?: string;
  fileUris?: string[];
  mimeType?: string;
}) {
  const form = new FormData();
  form.append("type", "product");
  form.append("product_name", params.name);
  form.append("price", params.price);
  form.append("location", params.location);
  if (params.description) form.append("description", params.description);
  if (params.condition) form.append("condition", params.condition);
  for (let i = 0; i < (params.fileUris || []).length; i++) {
    await appendMediaFile(
      form,
      "media",
      params.fileUris![i],
      params.mimeType || "image/jpeg",
      `product_${i}.jpg`
    );
  }
  return authedFetch(`/statuses/product`, { method: "POST", body: form });
}

export async function createServiceStatus(params: {
  title: string;
  description: string;
  location: string;
  fileUris?: string[];
  mimeType?: string;
}) {
  if (!params.fileUris || params.fileUris.length === 0) {
    return authedFetch(`/statuses/service`, {
      method: "POST",
      body: JSON.stringify(params),
    });
  }
  const form = new FormData();
  form.append("title", params.title);
  form.append("description", params.description);
  form.append("location", params.location);
  for (let i = 0; i < params.fileUris.length; i++) {
    await appendMediaFile(
      form,
      "media",
      params.fileUris[i],
      params.mimeType || "image/jpeg",
      `service_${i}.jpg`
    );
  }
  return authedFetch(`/statuses/service`, { method: "POST", body: form });
}


// ─────────────────────────────────────────────────────────────────────────
// SHARED COMPONENTS
// ─────────────────────────────────────────────────────────────────────────

export const CLR = {
  bg: "#0a0a0a",
  surface: "#141414",
  surface2: "#1c1c1c",
  border: "#242424",
  orange: "#f97316",
  green: "#22c55e",
  text: "#ffffff",
  grey1: "#cfcfcf",
  grey2: "#8a8a8a",
  grey3: "#5a5a5a",
};

export function Section({
  title,
  emoji,
  onSeeAll,
  children,
}: {
  title: string;
  emoji?: string;
  onSeeAll?: () => void;
  children: ReactNode;
}) {
  return (
    <View style={{ marginBottom: 22 }}>
      <View style={sec.header}>
        <Text style={sec.title}>
          {emoji ? `${emoji} ` : ""}
          {title}
        </Text>
        {onSeeAll && (
          <TouchableOpacity
            onPress={onSeeAll}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={sec.seeAll}>See all</Text>
          </TouchableOpacity>
        )}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        decelerationRate="fast"
        removeClippedSubviews
        overScrollMode="never"
      >
        {children}
      </ScrollView>
    </View>
  );
}

const sec = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  title: { color: CLR.text, fontSize: 16, fontWeight: "800" },
  seeAll: { color: CLR.orange, fontSize: 13, fontWeight: "700" },
});

export const AddStatusRing = memo(function AddStatusRing({
  onPress,
}: {
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={ring.wrap} activeOpacity={0.8} onPress={onPress}>
      <View style={ring.addCircle}>
        <Ionicons name="add" size={26} color="#ffffff" />
      </View>
      <Text style={ring.label} numberOfLines={1}>
        Add status
      </Text>
    </TouchableOpacity>
  );
});

export const SpotlightRing = memo(function SpotlightRing({
  campaign,
  onPress,
}: {
  campaign: SpotlightCampaign;
  onPress: () => void;
}) {
  const label = campaign.source === "zuno_official" ? "Official" : (campaign.sponsor_label || "Sponsored");
  return (
    <TouchableOpacity style={ring.wrap} activeOpacity={0.8} onPress={onPress}>
      <View style={[ring.avatarRing, { borderColor: CLR.orange }]}>
        <View style={[ring.avatarImg, spotlightStyles.logoWrap]}>
          <Text style={spotlightStyles.logoTxt}>Z</Text>
        </View>
      </View>
      <Text style={ring.label} numberOfLines={1}>
        Zuno
      </Text>
      <Text style={ring.time} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
});

const spotlightStyles = StyleSheet.create({
  logoWrap: {
    backgroundColor: CLR.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  logoTxt: { color: "#ffffff", fontSize: 22, fontWeight: "900" },
});

export const StoryRing = memo(function StoryRing({
  group,
  onPress,
}: {
  group: StatusGroup;
  onPress: () => void;
}) {
  const uri = mediaUrl(group.user.profile_photo);
  const timeLabel = relativeTime(group.latest_at);
  return (
    <TouchableOpacity style={ring.wrap} activeOpacity={0.8} onPress={onPress}>
      <View
        style={[
          ring.avatarRing,
          { borderColor: group.all_viewed ? CLR.grey3 : CLR.orange },
        ]}
      >
        {uri ? (
          <Image source={{ uri }} style={ring.avatarImg} />
        ) : (
          <View style={[ring.avatarImg, ring.avatarFallback]}>
            <Ionicons name="person" size={20} color="#ffffff" />
          </View>
        )}
        {group.user.is_online && <View style={ring.onlineDot} />}
      </View>
      <Text style={ring.label} numberOfLines={1}>
        {group.user.name}
      </Text>
      <Text style={ring.time} numberOfLines={1}>
        {timeLabel}
      </Text>
    </TouchableOpacity>
  );
});

const ring = StyleSheet.create({
  wrap: { width: 72, alignItems: "center" },
  avatarRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImg: { width: 56, height: 56, borderRadius: 28 },
  avatarFallback: {
    backgroundColor: CLR.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
  addCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: CLR.surface2,
    borderWidth: 2,
    borderColor: CLR.border,
    alignItems: "center",
    justifyContent: "center",
  },
  onlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: CLR.green,
    borderWidth: 2,
    borderColor: CLR.bg,
  },
  label: {
    color: CLR.text,
    fontSize: 11.5,
    fontWeight: "700",
    marginTop: 6,
    maxWidth: 70,
  },
  time: { color: CLR.grey2, fontSize: 10, marginTop: 1 },
});

export const MediaCard = memo(function MediaCard({
  data,
  onPress,
}: {
  data: TrendingCardData;
  onPress: () => void;
}) {
  const uri = mediaUrl(data.thumbnail_url);
  return (
    <TouchableOpacity style={card.wrap} activeOpacity={0.85} onPress={onPress}>
      <View style={card.thumbWrap}>
        {uri ? (
          <Image source={{ uri }} style={card.thumb} />
        ) : data.type === "text" ? (
          <View
            style={[
              card.thumb,
              {
                backgroundColor: data.text_background || CLR.surface2,
                alignItems: "center",
                justifyContent: "center",
                padding: 8,
              },
            ]}
          >
            <Text
              numberOfLines={3}
              style={{
                color: "#ffffff",
                fontSize: 11,
                fontWeight: "700",
                textAlign: "center",
              }}
            >
              {data.title}
            </Text>
          </View>
        ) : (
          <View style={[card.thumb, card.thumbFallback]} />
        )}
        {!!data.duration_label && (
          <View style={card.durationPill}>
            <Ionicons name="play" size={9} color="#ffffff" />
            <Text style={card.durationTxt}>{data.duration_label}</Text>
          </View>
        )}
        {!!data.is_promoted && (
          <View style={card.sponsoredPill}>
            <Text style={card.sponsoredTxt}>Sponsored</Text>
          </View>
        )}
      </View>
      <Text style={card.title} numberOfLines={1}>
        {data.title}
      </Text>
      <Text style={card.sub} numberOfLines={1}>
        {data.user_name}
      </Text>
    </TouchableOpacity>
  );
});

// Zuno Spotlight's card for the "Trending on Zuno" row — same footprint as
// MediaCard (reuses its styles directly) so it sits visually identical in
// the horizontal scroll, just with a Zuno badge instead of a thumbnail
// duration pill, and its own tap target opening SpotlightViewer instead of
// the regular per-status viewer.
export const SpotlightMediaCard = memo(function SpotlightMediaCard({
  campaign,
  onPress,
}: {
  campaign: SpotlightCampaign;
  onPress: () => void;
}) {
  const uri = mediaUrl(campaign.thumbnail_url || campaign.media_url);
  const label =
    campaign.source === "zuno_official" ? "Official" : campaign.sponsor_label || "Sponsored";
  return (
    <TouchableOpacity style={card.wrap} activeOpacity={0.85} onPress={onPress}>
      <View style={card.thumbWrap}>
        {uri ? (
          <Image source={{ uri }} style={card.thumb} />
        ) : (
          <View style={[card.thumb, card.thumbFallback]} />
        )}
        <View style={spotlightCardStyles.badge}>
          <Text style={spotlightCardStyles.badgeTxt}>Z</Text>
        </View>
        <View style={card.sponsoredPill}>
          <Text style={card.sponsoredTxt}>{label}</Text>
        </View>
      </View>
      <Text style={card.title} numberOfLines={1}>
        {campaign.headline}
      </Text>
      <Text style={card.sub} numberOfLines={1}>
        Zuno
      </Text>
    </TouchableOpacity>
  );
});

const spotlightCardStyles = StyleSheet.create({
  badge: {
    position: "absolute",
    left: 6,
    top: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: CLR.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeTxt: { color: "#ffffff", fontSize: 11, fontWeight: "900" },
});

const card = StyleSheet.create({
  wrap: { width: 128 },
  thumbWrap: {
    width: 128,
    height: 96,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: CLR.surface2,
  },
  thumb: { width: "100%", height: "100%" },
  thumbFallback: { backgroundColor: CLR.surface2 },
  durationPill: {
    position: "absolute",
    left: 6,
    bottom: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  durationTxt: { color: "#ffffff", fontSize: 10, fontWeight: "700" },
  sponsoredPill: {
    position: "absolute",
    right: 6,
    top: 6,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  sponsoredTxt: { color: "#ffffff", fontSize: 9, fontWeight: "700" },
  title: { color: CLR.text, fontSize: 12.5, fontWeight: "700", marginTop: 6 },
  sub: { color: CLR.grey2, fontSize: 11, marginTop: 1 },
});

export const ArtisanCard = memo(function ArtisanCard({
  artisan,
  onPress,
}: {
  artisan: AvailableArtisan;
  onPress: () => void;
}) {
  const uri = mediaUrl(artisan.profile_photo);
  return (
    <TouchableOpacity style={ac.wrap} activeOpacity={0.85} onPress={onPress}>
      <View style={ac.avatarWrap}>
        {uri ? (
          <Image source={{ uri }} style={ac.avatar} />
        ) : (
          <View style={[ac.avatar, ac.avatarFallback]}>
            <Ionicons name="person" size={22} color="#ffffff" />
          </View>
        )}
        {!!artisan.is_online && <View style={ac.onlineDot} />}
      </View>
      <Text style={ac.name} numberOfLines={1}>
        {artisan.name}
      </Text>
      <Text style={ac.category} numberOfLines={1}>
        {artisan.category}
      </Text>
      <View style={ac.metaRow}>
        <Ionicons name="star" size={11} color="#f59e0b" />
        <Text style={ac.metaTxt}>
          {typeof artisan.rating === "number"
            ? artisan.rating.toFixed(1)
            : "New"}
        </Text>
        <Text style={ac.metaDot}>·</Text>
        <Text style={ac.metaTxt} numberOfLines={1}>
          {artisan.location}
        </Text>
      </View>
    </TouchableOpacity>
  );
});

const ac = StyleSheet.create({
  wrap: {
    width: 108,
    backgroundColor: CLR.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CLR.border,
    padding: 10,
    alignItems: "center",
  },
  avatarWrap: { marginBottom: 6 },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  avatarFallback: {
    backgroundColor: CLR.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
  onlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: CLR.green,
    borderWidth: 2,
    borderColor: CLR.surface,
  },
  name: { color: CLR.text, fontSize: 12.5, fontWeight: "800" },
  category: { color: CLR.grey2, fontSize: 10.5, marginTop: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 5 },
  metaTxt: { color: CLR.grey1, fontSize: 10 },
  metaDot: { color: CLR.grey3, fontSize: 10 },
});

export const ZunoUpdateCard = memo(function ZunoUpdateCard({
  update,
}: {
  update: ZunoUpdate;
}) {
  return (
    <View style={zu.wrap}>
      <View style={zu.iconWrap}>
        <Ionicons name="megaphone" size={16} color={CLR.orange} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={zu.title} numberOfLines={1}>
          {update.title}
        </Text>
        <Text style={zu.body} numberOfLines={2}>
          {update.body}
        </Text>
      </View>
    </View>
  );
});

const zu = StyleSheet.create({
  wrap: {
    width: 280,
    flexDirection: "row",
    gap: 10,
    backgroundColor: CLR.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CLR.border,
    padding: 14,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "rgba(249,115,22,0.13)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: CLR.text, fontSize: 13, fontWeight: "800", marginBottom: 3 },
  body: { color: CLR.grey2, fontSize: 11.5, lineHeight: 16 },
});

export function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}


// ─────────────────────────────────────────────────────────────────────────
// STATUS VIEWER (full-screen)
// ─────────────────────────────────────────────────────────────────────────

const { width: W, height: H } = Dimensions.get("window");
const PHOTO_DURATION_MS = 7000;

// Shows the WHOLE image (contentFit="contain"). For landscape/square images
// a blurred, dimmed copy of the same image fills the empty space behind it.
function StatusImage({ uri }: { uri: string }) {
  const { width, height } = useWindowDimensions();
  const [ratio, setRatio] = useState<number | null>(null);
  const needsBackdrop =
    ratio === null || Math.abs(ratio - width / height) > 0.08;

  return (
    <View style={{ width, height, backgroundColor: "#000" }}>
      {needsBackdrop && (
        <>
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            blurRadius={30}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: "rgba(0,0,0,0.35)" },
            ]}
          />
        </>
      )}
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        onLoad={(e) => {
          if (e.source?.width && e.source?.height) {
            setRatio(e.source.width / e.source.height);
          }
        }}
      />
    </View>
  );
}

function StatusVideoPlayer({
  uri,
  paused,
  onProgress,
  onEnd,
}: {
  uri: string;
  paused: boolean;
  onProgress: (positionMillis: number, durationMillis: number) => void;
  onEnd: () => void;
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.play();
  });
  const releasedRef = useRef(false);

  useEffect(() => {
    return () => {
      releasedRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (releasedRef.current) return;
    try {
      if (paused) player.pause();
      else player.play();
    } catch {
      // Player released between check and call — safe to ignore.
    }
  }, [paused]);

  useEffect(() => {
    const progressSub = player.addListener("timeUpdate", (payload: any) => {
      if (releasedRef.current) return;
      try {
        if (player.duration) {
          onProgress(payload.currentTime * 1000, player.duration * 1000);
        }
      } catch {}
    });
    const endSub = player.addListener("playToEnd", () => {
      if (releasedRef.current) return;
      onEnd();
    });
    return () => {
      progressSub.remove();
      endSub.remove();
    };
  }, [player]);

  return (
    <VideoView
      style={viewerStyles.media}
      player={player}
      contentFit="cover"
      nativeControls={false}
    />
  );
}

const firstName = (name: string | null | undefined) =>
  name?.trim() ? name.split(" ")[0] : "User";

// Keyboard-aware footer offset — slides the reply box above the keyboard
// exactly like WhatsApp, without depending on windowSoftInputMode.
function useKeyboardOffset() {
  const offset = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const showEvt =
      Platform.OS === "android" ? "keyboardDidShow" : "keyboardWillShow";
    const hideEvt =
      Platform.OS === "android" ? "keyboardDidHide" : "keyboardWillHide";

    const showSub = Keyboard.addListener(showEvt, (e) => {
      Animated.timing(offset, {
        toValue: e.endCoordinates?.height ?? 0,
        duration: Platform.OS === "ios" ? e.duration || 250 : 200,
        useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvt, (e: any) => {
      Animated.timing(offset, {
        toValue: 0,
        duration: Platform.OS === "ios" ? e?.duration || 250 : 200,
        useNativeDriver: true,
      }).start();
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return offset;
}

export function StatusViewer({
  groups,
  startGroupIndex,
  onClose,
  onChat,
  onBook,
  onViewProduct,
  currentUserId,
  isOwner,
  onItemDeleted,
}: {
  groups: StatusGroup[];
  startGroupIndex: number;
  onClose: () => void;
  onChat: (userId: number) => void;
  onBook: (userId: number, statusId: number) => void;
  onViewProduct: (statusId: number) => void;
  currentUserId?: number;
  isOwner?: boolean;
  onItemDeleted?: (statusId: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const [groupIdx, setGroupIdx] = useState(startGroupIndex);
  const [itemIdx, setItemIdx] = useState(0);
  const [galleryIdx, setGalleryIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [copyToast, setCopyToast] = useState(false);
  const [likedStatuses, setLikedStatuses] = useState<number[]>([]);
  // ✨ CHANGE 1: Add state for tracking reaction counts
  const [reactionCounts, setReactionCounts] = useState<{ [key: number]: number }>({});
  // Tracks whether the keyboard is currently up, so the footer's padding
  // can drop the extra nav-bar clearance once the keyboard already fills
  // that space — this closes the gap between the reply box and keyboard.
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const progressAnims = useRef<Animated.Value[]>([]).current;
  const kbOffset = useKeyboardOffset();

  useEffect(() => {
    const showEvt = Platform.OS === "android" ? "keyboardDidShow" : "keyboardWillShow";
    const hideEvt = Platform.OS === "android" ? "keyboardDidHide" : "keyboardWillHide";
    const showSub = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);
  const group = groups[groupIdx];
  const item: StatusItem | undefined = group?.statuses[itemIdx];
  const galleryUrls =
    item?.media_urls && item.media_urls.length > 0 ? item.media_urls : null;

  // Dismiss any open keyboard the moment the viewer opens.
  useEffect(() => {
    Keyboard.dismiss();
  }, []);

  // Reset progress bars whenever we land on a new group.
  useEffect(() => {
    if (!group) return;
    progressAnims.length = 0;
    group.statuses.forEach(() => progressAnims.push(new Animated.Value(0)));
    setItemIdx(0);
    setGalleryIdx(0);
    Keyboard.dismiss();
  }, [groupIdx]);

  useEffect(() => {
    setGalleryIdx(0);
  }, [itemIdx]);

  useEffect(() => {
    if (!item) return;
    recordView(item.id);
  }, [item?.id]);

  // ✨ CHANGE 3: Initialize reaction count when item changes
  useEffect(() => {
    if (!item) return;
    setReactionCounts(prev => ({
      ...prev,
      [item.id]: item.reaction_count || 0
    }));
    // Sync the heart's filled/unfilled state from the server's real
    // per-viewer flag instead of always starting unliked on a fresh
    // viewer session.
    setLikedStatuses(prev => {
      if (item.liked_by_viewer) {
        return prev.includes(item.id) ? prev : [...prev, item.id];
      }
      return prev.filter(id => id !== item.id);
    });
  }, [item?.id, item?.liked_by_viewer]);

  // Drive the progress bar for photos/text. Videos are driven by playback.
  useEffect(() => {
    if (!group || paused) return;
    const anim = progressAnims[itemIdx];
    if (!anim) return;
    anim.setValue(0);
    if (item?.type === "video") return;
    if (galleryUrls && galleryUrls.length > 1) return;
    const timer = Animated.timing(anim, {
      toValue: 1,
      duration: PHOTO_DURATION_MS,
      useNativeDriver: false,
    });
    timer.start(({ finished }) => {
      if (finished) advance(1);
    });
    return () => timer.stop();
  }, [groupIdx, itemIdx, paused]);

  function advance(direction: 1 | -1) {
    if (!group) return;
    const nextItemIdx = itemIdx + direction;
    if (nextItemIdx >= 0 && nextItemIdx < group.statuses.length) {
      progressAnims[itemIdx]?.setValue(direction === 1 ? 1 : 0);
      setItemIdx(nextItemIdx);
      return;
    }
    const nextGroupIdx = groupIdx + direction;
    if (nextGroupIdx >= 0 && nextGroupIdx < groups.length) {
      setGroupIdx(nextGroupIdx);
    } else {
      onClose();
    }
  }

  function tapNext() {
    if (galleryUrls && galleryIdx < galleryUrls.length - 1) {
      setGalleryIdx(galleryIdx + 1);
      return;
    }
    advance(1);
  }

  function tapPrev() {
    if (galleryUrls && galleryIdx > 0) {
      setGalleryIdx(galleryIdx - 1);
      return;
    }
    advance(-1);
  }

  // ✨ CHANGE 2: Add toggleLike function
  async function toggleLike(statusId: number) {
    try {
      const isLiked = likedStatuses.includes(statusId);

      if (isLiked) {
        // Unlike — DELETE request
        await authedFetch(`/statuses/${statusId}/reaction`, {
          method: "DELETE",
          body: JSON.stringify({ reaction: "like" }),
        });
        setLikedStatuses(likedStatuses.filter(id => id !== statusId));
        setReactionCounts(prev => ({
          ...prev,
          [statusId]: Math.max(0, (prev[statusId] || 0) - 1)
        }));
      } else {
        // Like — POST request
        await authedFetch(`/statuses/${statusId}/reaction`, {
          method: "POST",
          body: JSON.stringify({ reaction: "like" }),
        });
        setLikedStatuses([...likedStatuses, statusId]);
        setReactionCounts(prev => ({
          ...prev,
          [statusId]: (prev[statusId] || 0) + 1
        }));
      }
      console.log("✓ Like toggled successfully");
    } catch (error) {
      console.error("Failed to toggle like:", error);
      Alert.alert("Error", "Failed to update like. Please try again.");
    }
  }

  async function handleDirectCopy() {
    if (!item) return;
    const parts: string[] = [];
    if (group.user?.name) parts.push(group.user.name);
    if (group.user?.category) parts.push(group.user.category);
    if (item.type === "product" && item.product) {
      parts.push(item.product.name);
      parts.push(item.product.price);
      if (item.product.location) parts.push(item.product.location);
      if (item.product.description) parts.push(item.product.description);
    }
    if (
      (item.type === "service" || item.type === "service_promo") &&
      item.service
    ) {
      if (item.service.title) parts.push(item.service.title);
      if (item.service.description) parts.push(item.service.description);
      if (item.service.location) parts.push(item.service.location);
    }
    if (item.caption) parts.push(item.caption);
    if (item.location) parts.push(`📍 ${item.location}`);
    parts.push(`\nView on Zuno:\n${ORIGIN}/status/${item.id}`);
    await Clipboard.setStringAsync(parts.filter(Boolean).join("\n"));
    setCopyToast(true);
    setTimeout(() => setCopyToast(false), 2200);
  }

   const isOwnStatus = isOwner === true;

  function handleDelete() {
    if (!item) return;
    setShowMenu(false);
    Alert.alert(
      "Delete status?",
      "This removes it for everyone and can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteStatus(item.id);
              onItemDeleted?.(item.id);
              onClose();
            } catch (e: any) {
              Alert.alert("Couldn't delete", e?.message || "Try again.");
            }
          },
        },
      ]
    );
  }

  function handleReport() {
    if (!item) return;
    setShowMenu(false);
    Alert.alert("Report this status", "Why are you reporting it?", [
      { text: "Cancel", style: "cancel" },
      { text: "Spam", onPress: () => submitReport("spam") },
      { text: "Inappropriate", onPress: () => submitReport("inappropriate") },
      { text: "Misleading", onPress: () => submitReport("misleading") },
    ]);
  }

  async function submitReport(reason: string) {
    if (!item) return;
    try {
      await reportStatus(item.id, reason);
      Alert.alert("Reported", "Thanks — our team will review this.");
    } catch (e: any) {
      Alert.alert("Couldn't report", e?.message || "Try again.");
    }
  }

  async function handleShare() {
    if (!item) return;
    setShowMenu(false);
    try {
      await Share.share({
        message: `Check this out on Zuno: ${ORIGIN}/status/${item.id}`,
      });
    } catch {
      // User dismissed native share sheet — nothing to do.
    }
  }

  async function handleCopyLink() {
    if (!item) return;
    setShowMenu(false);
    await Clipboard.setStringAsync(`${ORIGIN}/status/${item.id}`);
    setCopyToast(true);
    setTimeout(() => setCopyToast(false), 2200);
  }

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        !paused && (Math.abs(g.dx) > 16 || Math.abs(g.dy) > 16),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 90 && Math.abs(g.dy) > Math.abs(g.dx)) {
          onClose();
        } else if (g.dx < -60) {
          advance(1);
        } else if (g.dx > 60) {
          advance(-1);
        }
      },
    })
  ).current;

  if (!group || !item) return null;

  const activeMediaUrl = galleryUrls ? galleryUrls[galleryIdx] : item.media_url;
  const mediaSrc = mediaUrl(activeMediaUrl);
  const thumbSrc = mediaUrl(item.thumbnail_url);

  return (
    <View style={viewerStyles.root} {...pan.panHandlers}>

      {/* ── Media layer ──────────────────────────────────────────────── */}
      {item.type === "video" && mediaSrc ? (
        <StatusVideoPlayer
          key={mediaSrc}
          uri={mediaSrc}
          paused={paused}
          onProgress={(pos, dur) => {
            progressAnims[itemIdx]?.setValue(Math.min(1, pos / dur));
          }}
          onEnd={() => advance(1)}
        />
      ) : item.type === "text" ? (
        <View
          style={[
            viewerStyles.media,
            viewerStyles.textMedia,
            { backgroundColor: item.text_background || "#1c1c1c" },
          ]}
        >
          <Text style={viewerStyles.textStatusBody}>{item.caption}</Text>
        </View>
           ) : mediaSrc ? (
        <StatusImage key={mediaSrc} uri={mediaSrc} />
      ) : thumbSrc ? (
        <StatusImage key={thumbSrc} uri={thumbSrc} />
      ) : (
        <View style={[viewerStyles.media, { backgroundColor: "#111" }]} />
      )}

      {/* ── §18 Tap zones: hold = pause, tap = navigate ──────────────── */}
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <TouchableOpacity
          activeOpacity={1}
          style={viewerStyles.tapZoneLeft}
          onPress={tapPrev}
          onPressIn={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
        />
        <TouchableOpacity
          activeOpacity={1}
          style={viewerStyles.tapZoneRight}
          onPress={tapNext}
          onPressIn={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
        />
      </View>

      {/* ── Gallery dot indicator ─────────────────────────────────────── */}
      {galleryUrls && galleryUrls.length > 1 && (
        <View style={[viewerStyles.galleryDots, { top: insets.top + 22 }]}>
          {galleryUrls.map((_, i) => (
            <View
              key={i}
              style={[
                viewerStyles.galleryDot,
                i === galleryIdx && viewerStyles.galleryDotActive,
              ]}
            />
          ))}
        </View>
      )}

      {/* ── §2 Progress bars — flush to top under system status bar ───── */}
      <View style={[viewerStyles.progressRow, { top: insets.top + 4 }]}>
        {group.statuses.map((_, i) => (
          <View key={i} style={viewerStyles.progressTrack}>
            <Animated.View
              style={[
                viewerStyles.progressFill,
                {
                  width:
                    i < itemIdx
                      ? "100%"
                      : i === itemIdx
                      ? progressAnims[i]?.interpolate({
                          inputRange: [0, 1],
                          outputRange: ["0%", "100%"],
                        }) ?? "0%"
                      : "0%",
                },
              ]}
            />
          </View>
        ))}
      </View>

      {/* ── §3/§4/§17 Header: ← avatar name time ⋮ ─────────────────────
           NO category in the time line.
           NO redundant X button — back arrow is the only exit. */}
      <View style={[viewerStyles.header, { top: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={onClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color="#ffffff" />
        </TouchableOpacity>

        {mediaUrl(group.user?.profile_photo) ? (
          <Image
            source={{ uri: mediaUrl(group.user?.profile_photo)! }}
            style={viewerStyles.headerAvatar}
          />
        ) : (
          <View
            style={[
              viewerStyles.headerAvatar,
              viewerStyles.headerAvatarFallback,
            ]}
          >
            <Ionicons name="person" size={20} color="#ffffff" />
          </View>
        )}

        <View style={{ flex: 1 }}>
          <Text style={viewerStyles.headerName}>
            {group.user?.name || "User"}
          </Text>
          {/* §4: time ONLY — no category appended */}
          <Text style={viewerStyles.headerMeta}>
            {relativeTime(item.created_at)}
          </Text>
        </View>

        {/* §17: ⋮ only — X removed */}
        <TouchableOpacity
          onPress={() => setShowMenu((v) => !v)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="ellipsis-vertical" size={20} color="#ffffff" />
        </TouchableOpacity>
      </View>

      {/* ── Options dropdown ─────────────────────────────────────────── */}
      {showMenu && ( 
        <>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setShowMenu(false)}
          />
          <View style={[viewerStyles.menuPanel, { top: insets.top + 56 }]}>
             {isOwnStatus && (
              <TouchableOpacity
                style={viewerStyles.menuRow}
                onPress={handleDelete}
              >
                <Ionicons name="trash-outline" size={18} color="#f87171" />
                <Text style={[viewerStyles.menuRowTxt, { color: "#f87171" }]}>
                  Delete status
                </Text>
              </TouchableOpacity>
            )}
               {!isOwnStatus && (
              <TouchableOpacity
                style={viewerStyles.menuRow}
                onPress={handleReport}
              >
                <Ionicons name="flag-outline" size={18} color="#ffffff" />
                <Text style={viewerStyles.menuRowTxt}>Report status</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={viewerStyles.menuRow}
              onPress={handleShare}
            >
              <Ionicons
                name="share-social-outline"
                size={18}
                color="#ffffff"
              />
              <Text style={viewerStyles.menuRowTxt}>Share status</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={viewerStyles.menuRow}
              onPress={handleCopyLink}
            >
              <Ionicons name="link-outline" size={18} color="#ffffff" />
              <Text style={viewerStyles.menuRowTxt}>Copy link</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Copy toast — shows briefly after copying from the ⋮ menu */}
      {copyToast && (
        <View style={viewerStyles.copyToast} pointerEvents="none">
          <Text style={viewerStyles.copyToastTxt}>Copied to clipboard</Text>
        </View>
      )}

      {/* ── Bottom scrim — dark gradient behind footer ────────────────── */}
      <View style={viewerStyles.scrimWrap} pointerEvents="none">
        <View
          style={[
            viewerStyles.scrimBand,
            { height: 40, backgroundColor: "rgba(0,0,0,0.05)" },
          ]}
        />
        <View
          style={[
            viewerStyles.scrimBand,
            { height: 40, backgroundColor: "rgba(0,0,0,0.14)" },
          ]}
        />
        <View
          style={[
            viewerStyles.scrimBand,
            { height: 50, backgroundColor: "rgba(0,0,0,0.28)" },
          ]}
        />
        <View
          style={[
            viewerStyles.scrimBand,
            { flex: 1, backgroundColor: "rgba(0,0,0,0.55)" },
          ]}
        />
      </View>

      {/* ── Footer: caption + reply + CTAs — slides above keyboard ────── */}
            <Animated.View
        style={[
          viewerStyles.footer,
          {
          paddingBottom: keyboardVisible ? 37 : Math.max(insets.bottom, 24) + 14,
            transform: [{ translateY: Animated.multiply(kbOffset, -1) }],
          },
        ]}
      >
        {item.type !== "text" && !!item.caption && (
          <Text style={viewerStyles.caption}>{item.caption}</Text>
        )}
        {!!item.location && (
          <View style={viewerStyles.locationRow}>
            <Ionicons name="location" size={13} color="#f97316" />
            <Text style={viewerStyles.locationTxt}>{item.location}</Text>
          </View>
        )}

        {item.type === "product" && item.product && (
          <View style={viewerStyles.productBox}>
            <Text style={viewerStyles.productName}>{item.product.name}</Text>
            <Text style={viewerStyles.productPrice}>{item.product.price}</Text>
          </View>
        )}

                <View style={viewerStyles.replyRow}>
          <TextInput
            value={replyText}
            onChangeText={setReplyText}
            placeholder="Reply..."
            placeholderTextColor="#8a8a8a"
            style={viewerStyles.replyInput}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
          />
          <TouchableOpacity
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={viewerStyles.replySendBtn}
            disabled={sendingReply}
            onPress={async () => {
              if (!replyText.trim() || sendingReply) return;
              const textToSend = replyText.trim();
              const clientEventId = generateClientEventId();
              setSendingReply(true);
              try {
                await sendReply(item.id, textToSend, clientEventId);
                setReplyText("");
                console.log("✓ Reply sent successfully");
                  } catch (error: any) {
                console.error("Failed to send reply:", error);
                Alert.alert("Couldn't send reply", error?.message || "Please try again.");
              } finally {
                setSendingReply(false);
              }
            }}
          >
            <Ionicons
              name={replyText.trim() ? "send" : "mic"}
              size={20}
              color={sendingReply ? "#5a5a5a" : "#ffffff"}
            />
          </TouchableOpacity>

          <TouchableOpacity
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => toggleLike(item.id)}
            style={viewerStyles.heartBtnInline}
            activeOpacity={0.75}
          >
            <Ionicons
              name={likedStatuses.includes(item.id) ? "heart" : "heart-outline"}
              size={30}
              color={likedStatuses.includes(item.id) ? "#ef4444" : "#ffffff"}
            />
          </TouchableOpacity>

        </View>
        {item.type === "product" && item.product && (
          <View style={viewerStyles.ctaRow}>
            <TouchableOpacity
              style={[viewerStyles.ctaBtn, viewerStyles.ctaPrimary]}
              onPress={() => onViewProduct(item.id)}
            >
              <Text style={viewerStyles.ctaPrimaryTxt}>View item</Text>
            </TouchableOpacity>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const viewerStyles = StyleSheet.create({
  root: {
    flex: 1,
    width: "100%",
    height: "100%",
    backgroundColor: "#000000",
  },
  media: { width: W, height: H },
  textMedia: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  textStatusBody: {
    color: "#ffffff",
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
    lineHeight: 32,
  },

  // §18 — tap zones cover left/right thirds; hold pauses, tap navigates
  tapZoneLeft: {
    position: "absolute",
    left: 0,
    top: 100,
    bottom: 160,
    width: W * 0.35,
  },
  tapZoneRight: {
    position: "absolute",
    right: 0,
    top: 100,
    bottom: 160,
    width: W * 0.35,
  },

  galleryDots: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 5,
  },
  galleryDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: "rgba(255,255,255,0.4)",
  },
  galleryDotActive: {
    backgroundColor: "#ffffff",
    width: 6,
    height: 6,
    borderRadius: 3,
  },

  // §2 — progress bar top set via inline { top: insets.top + 4 }
  progressRow: {
    position: "absolute",
    left: 10,
    right: 10,
    flexDirection: "row",
    gap: 4,
  },
  progressTrack: {
    flex: 1,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.3)",
    overflow: "hidden",
  },
  progressFill: { height: "100%", backgroundColor: "#ffffff" },

  // §3 — header top set via inline { top: insets.top + 8 }
  header: {
    position: "absolute",
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  // §3 — 44dp, 2dp white border
  headerAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: "#ffffff",
  },
  headerAvatarFallback: {
    backgroundColor: "#333",
    alignItems: "center",
    justifyContent: "center",
  },
  headerName: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  // §4 — time only, no category
  headerMeta: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 11.5,
    marginTop: 1,
  },

  menuPanel: {
    position: "absolute",
    right: 12,
    minWidth: 200,
    backgroundColor: "rgba(24,24,24,0.97)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    paddingVertical: 6,
    zIndex: 110,
    elevation: 8,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  menuRowTxt: { color: "#ffffff", fontSize: 14, fontWeight: "700" },

  // small non-blocking toast — shown after copy from ⋮ menu
  copyToast: {
    position: "absolute",
    bottom: 160,
    alignSelf: "center",
    backgroundColor: "rgba(30,30,30,0.92)",
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  copyToastTxt: { color: "#ffffff", fontSize: 13, fontWeight: "600" },

  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  scrimWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 280,
    flexDirection: "column",
  },
  scrimBand: { width: "100%" },
  caption: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 21,
    marginBottom: 8,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 12,
  },
  locationTxt: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 12.5,
    fontWeight: "600",
  },
  productBox: {
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  productName: { color: "#ffffff", fontSize: 16, fontWeight: "800" },
  productPrice: {
    color: "#f97316",
    fontSize: 18,
    fontWeight: "900",
    marginTop: 2,
  },
  heartRow: {
    alignItems: "center",
    marginBottom: 14,
  },
  heartBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
  },
   heartBtnInline: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,20,20,0.85)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  replyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 12,
  },
   replyInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(20,20,20,0.85)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    paddingHorizontal: 16,
    color: "#ffffff",
    fontSize: 13.5,
  },
  replySendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#f97316",
    alignItems: "center",
    justifyContent: "center",
   },
  ctaRow: { flexDirection: "row", gap: 10 },
  ctaBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(20,20,20,0.85)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    borderRadius: 24,
    paddingVertical: 12,
  },
  ctaTxt: { color: "#ffffff", fontSize: 13, fontWeight: "800" },
  ctaPrimary: { backgroundColor: "#f97316", borderWidth: 0 },
  ctaPrimaryTxt: { color: "#ffffff", fontSize: 13, fontWeight: "800" },
});


// ─────────────────────────────────────────────────────────────────────────
// SPOTLIGHT VIEWER (full-screen, single external campaign)
// ─────────────────────────────────────────────────────────────────────────
// Deliberately a separate, much simpler component from StatusViewer above,
// rather than shoehorning a campaign into the `groups`/`StatusItem` shape.
// It owns no router — CTA taps are reported up via onCta, same delegation
// pattern the rest of this screen already uses for onOpenProduct etc.

// Falls back to a single-item "gallery" built from the cover fields when
// no media_gallery was set — this way older/simple campaigns and new
// multi-media ones flow through the exact same rendering code below.
type SpotlightMediaItem = { type: "image" | "video"; url: string; thumbnail_url?: string | null };

function getSpotlightGalleryItems(campaign: SpotlightCampaign): SpotlightMediaItem[] {
  if (campaign.media_gallery && campaign.media_gallery.length) return campaign.media_gallery;
  return [{ type: campaign.media_type, url: campaign.media_url, thumbnail_url: campaign.thumbnail_url }];
}

// Spotlight image: shows the WHOLE ad (never cropped or stretched) in the
// space above the caption panel. A blurred copy fills any empty sides.
function SpotlightImage({
  uri,
  topInset,
  bottomInset,
}: {
  uri: string;
  topInset: number;
  bottomInset: number;
}) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        blurRadius={30}
      />
      <View
        style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.45)" }]}
      />
      <Image
        source={{ uri }}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: topInset,
          bottom: bottomInset,
        }}
        contentFit="contain"
      />
    </View>
  );
}

// Styles used ONLY by the Spotlight caption panel (kept separate so the
// regular Status viewer is not affected).
const spotlightPanelStyles = StyleSheet.create({
  panel: {
    backgroundColor: "rgba(12,12,16,0.82)",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    padding: 14,
    marginBottom: 12,
  },
  headline: { color: "#ffffff", fontSize: 15.5, fontWeight: "800", lineHeight: 21 },
  description: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 6,
  },
  readMore: { color: CLR.orange, fontSize: 13, fontWeight: "700", marginTop: 8 },
});

export function SpotlightViewer({
  campaign,
  onClose,
  onCta,
}: {
  campaign: SpotlightCampaign;
  onClose: () => void;
  onCta?: (campaign: SpotlightCampaign) => void;
}) {
  const insets = useSafeAreaInsets();
  const galleryItems = useRef(getSpotlightGalleryItems(campaign)).current;
  const [itemIdx, setItemIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const hasTrackedOpen = useRef(false);
    const [footerH, setFooterH] = useState(230);
  const [expanded, setExpanded] = useState(false);
  const progressAnims = useRef<Animated.Value[]>(
    galleryItems.map(() => new Animated.Value(0))
  ).current;

  useEffect(() => {
    if (hasTrackedOpen.current) return;
    hasTrackedOpen.current = true;
    recordSpotlightEvent(campaign.id, "status_open");
    recordSpotlightEvent(campaign.id, "view_started");
  }, [campaign.id]);

  // Same navigation model as StatusViewer's advance(): moving past the
  // last item completes the whole campaign and closes; moving before the
  // first item is a no-op (there's nowhere to go — no "previous contact"
  // concept here, unlike the regular Status feed).
  function advance(direction: 1 | -1) {
    const next = itemIdx + direction;
    if (next >= 0 && next < galleryItems.length) {
      progressAnims[itemIdx]?.setValue(direction === 1 ? 1 : 0);
      setItemIdx(next);
    } else if (direction === 1) {
      recordSpotlightEvent(campaign.id, "view_completed");
      onClose();
    }
  }

  const currentItem = galleryItems[itemIdx];

  // Same press-and-hold-to-pause pattern as StatusViewer: while paused, the
  // running Animated.timing is stopped (via the cleanup below) and freezes
  // in place; releasing restarts a fresh full-duration run for that item.
  // Videos pause/resume directly via the player and drive progress from
  // real playback position instead of this timer.
  useEffect(() => {
    if (paused) return;
    const anim = progressAnims[itemIdx];
    if (!anim) return;
    anim.setValue(0);
    if (currentItem.type === "video") return;
    const timer = Animated.timing(anim, {
      toValue: 1,
      duration: PHOTO_DURATION_MS,
      useNativeDriver: false,
    });
    timer.start(({ finished }) => {
      if (finished) advance(1);
    });
    return () => timer.stop();
  }, [itemIdx, paused]);

  function handleClose() {
    recordSpotlightEvent(campaign.id, "close");
    onClose();
  }

  function handleCta() {
    if (!campaign.cta) return;
    recordSpotlightEvent(campaign.id, "cta_click");
    onCta?.(campaign);
  }

  async function handleShare() {
    recordSpotlightEvent(campaign.id, "share");
    try {
      await Share.share({ message: campaign.headline });
    } catch {
      // User dismissed native share sheet — nothing to do.
    }
  }

  const mediaSrc = mediaUrl(currentItem.url);

  return (
    <View style={viewerStyles.root}>
      {currentItem.type === "video" && mediaSrc ? (
        <StatusVideoPlayer
          key={mediaSrc}
          uri={mediaSrc}
          paused={paused}
          onProgress={(pos, dur) => {
            if (dur) progressAnims[itemIdx]?.setValue(Math.min(1, pos / dur));
          }}
          onEnd={() => advance(1)}
        />
           ) : mediaSrc ? (
        <SpotlightImage
          key={mediaSrc}
          uri={mediaSrc}
          topInset={insets.top + 64}
          bottomInset={footerH}
        />
      ) : (
        <View style={[viewerStyles.media, { backgroundColor: "#111" }]} />
      )}

      {/* Tap zones: hold pauses, tap left/right navigates between gallery
          items — identical pattern to StatusViewer. For the common
          single-item campaign, tapping right simply closes (same as
          running out the timer) and tapping left is a harmless no-op. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <TouchableOpacity
          activeOpacity={1}
          style={viewerStyles.tapZoneLeft}
          onPress={() => advance(-1)}
          onPressIn={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
        />
        <TouchableOpacity
          activeOpacity={1}
          style={viewerStyles.tapZoneRight}
          onPress={() => advance(1)}
          onPressIn={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
        />
      </View>

      {/* One progress segment per gallery item — same multi-status pattern
          as StatusViewer, collapses to a single bar when there's only
          one item (today's common case). */}
      <View style={[viewerStyles.progressRow, { top: insets.top + 4 }]}>
        {galleryItems.map((_, i) => (
          <View key={i} style={viewerStyles.progressTrack}>
            <Animated.View
              style={[
                viewerStyles.progressFill,
                {
                  width:
                    i < itemIdx
                      ? "100%"
                      : i === itemIdx
                      ? progressAnims[i]?.interpolate({
                          inputRange: [0, 1],
                          outputRange: ["0%", "100%"],
                        }) ?? "0%"
                      : "0%",
                },
              ]}
            />
          </View>
        ))}
      </View>

      <View style={[viewerStyles.header, { top: insets.top + 8 }]}>
        <TouchableOpacity
          onPress={handleClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color="#ffffff" />
        </TouchableOpacity>

        <View
          style={[
            viewerStyles.headerAvatar,
            viewerStyles.headerAvatarFallback,
            { backgroundColor: CLR.orange, borderColor: "#ffffff" },
          ]}
        >
          <Text style={{ color: "#ffffff", fontWeight: "900", fontSize: 16 }}>Z</Text>
        </View>

        <View style={{ flex: 1 }}>
          <Text style={viewerStyles.headerName}>Zuno</Text>
          <Text style={viewerStyles.headerMeta}>
            {campaign.source === "zuno_official" ? "Official" : campaign.sponsor_label}
          </Text>
        </View>

        <TouchableOpacity
          onPress={handleShare}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="share-social-outline" size={20} color="#ffffff" />
        </TouchableOpacity>
      </View>

      <View style={viewerStyles.scrimWrap} pointerEvents="none">
        <View style={[viewerStyles.scrimBand, { height: 40, backgroundColor: "rgba(0,0,0,0.05)" }]} />
        <View style={[viewerStyles.scrimBand, { height: 40, backgroundColor: "rgba(0,0,0,0.14)" }]} />
        <View style={[viewerStyles.scrimBand, { height: 50, backgroundColor: "rgba(0,0,0,0.28)" }]} />
        <View style={[viewerStyles.scrimBand, { flex: 1, backgroundColor: "rgba(0,0,0,0.55)" }]} />
      </View>

      <View
        style={[
          viewerStyles.footer,
          { paddingBottom: Math.max(insets.bottom, 24) + 14 },
        ]}
      >
        <Text style={viewerStyles.caption}>{campaign.headline}</Text>
        {!!campaign.description && (
          <Text style={[viewerStyles.locationTxt, { marginBottom: 14 }]}>
            {campaign.description}
          </Text>
        )}
        {campaign.cta && (
          <View style={viewerStyles.ctaRow}>
            <TouchableOpacity
              style={[viewerStyles.ctaBtn, viewerStyles.ctaPrimary]}
              onPress={handleCta}
            >
              <Text style={viewerStyles.ctaPrimaryTxt}>{campaign.cta.text}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}


// ─────────────────────────────────────────────────────────────────────────
// ADD STATUS SHEET
// ─────────────────────────────────────────────────────────────────────────

const OPTIONS: {
  key: AddStatusOption;
  label: string;
  sub: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: "camera", label: "Camera", sub: "Take a photo or record a video", icon: "camera" },
  { key: "gallery", label: "Gallery", sub: "Select an existing photo or video", icon: "images" },
  { key: "text", label: "Text", sub: "Create a text-based status", icon: "text" },
  { key: "product", label: "Product / item", sub: "List something for sale", icon: "pricetag" },
  { key: "service", label: "Service promotion", sub: "Promote a service you offer", icon: "megaphone" },
];

function AddStatusSheet({
  onSelect,
  onClose,
}: {
  onSelect: (option: AddStatusOption) => void;
  onClose: () => void;
}) {
  return (
    <View style={addSheetStyles.backdrop}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onClose}
      />
      <View style={addSheetStyles.sheet}>
        <View style={addSheetStyles.grabber} />
        <Text style={addSheetStyles.title}>Add status</Text>
        {OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.key}
            style={addSheetStyles.row}
            activeOpacity={0.75}
            onPress={() => onSelect(opt.key)}
          >
            <View style={addSheetStyles.iconWrap}>
              <Ionicons name={opt.icon} size={20} color="#f97316" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={addSheetStyles.rowLabel}>{opt.label}</Text>
              <Text style={addSheetStyles.rowSub}>{opt.sub}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#5a5a5a" />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const addSheetStyles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
    zIndex: 90,
  },
  sheet: {
    backgroundColor: "#141414",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 30,
    borderTopWidth: 1,
    borderColor: "#242424",
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#333",
    alignSelf: "center",
    marginBottom: 14,
  },
  title: { color: "#ffffff", fontSize: 17, fontWeight: "900", marginBottom: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(249,115,22,0.13)",
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: { color: "#ffffff", fontSize: 14.5, fontWeight: "800" },
  rowSub: { color: "#8a8a8a", fontSize: 11.5, marginTop: 2 },
});


// ─────────────────────────────────────────────────────────────────────────
// MAIN SCREEN
// ─────────────────────────────────────────────────────────────────────────

function InAppBrowserModal({ url, onClose }: { url: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!url} animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: CLR.bg, paddingTop: insets.top }}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 12, gap: 12 }}>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="close" size={26} color="#ffffff" />
          </TouchableOpacity>
          <Text numberOfLines={1} style={{ color: "#ffffff", flex: 1 }}>{url}</Text>
        </View>
        {!!url && <WebView source={{ uri: url }} style={{ flex: 1 }} startInLoadingState />}
      </View>
    </Modal>
  );
}

const TEXT_BACKGROUNDS = [
  "#f97316",
  "#0f6e56",
  "#185fa5",
  "#993556",
  "#27500a",
];

export default function StatusScreen({
  token,
  onClose,
  onOpenChat,
  onOpenBooking,
  onOpenProduct,
  onOpenArtisanProfile,
  onOpenTrending,
}: {
  token?: string;
  onClose: () => void;
  onOpenChat: (userId: number) => void;
  onOpenBooking: (userId: number, statusId: number) => void;
  onOpenProduct: (statusId: number) => void;
  onOpenArtisanProfile: (artisanId: number) => void;
  onOpenTrending?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  useEffect(() => {
    setStatusAuthToken(token || null);
    return () => {
      setStatusAuthToken(null);
    };
  }, [token]);

  const [groups, setGroups] = useState<StatusGroup[]>([]);
  const [trending, setTrending] = useState<TrendingCardData[]>([]);
  const [artisans, setArtisans] = useState<AvailableArtisan[]>([]);
  const [updates, setUpdates] = useState<ZunoUpdate[]>([]);
  const [recentWork, setRecentWork] = useState<TrendingCardData[]>([]);
  const [spotlight, setSpotlight] = useState<SpotlightCampaign | null>(null);
  const [showSpotlightViewer, setShowSpotlightViewer] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [viewerGroupIndex, setViewerGroupIndex] = useState<number | null>(null);
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [composer, setComposer] = useState<AddStatusOption | null>(null);
   const [posting, setPosting] = useState(false);
   const [webUrl, setWebUrl] = useState<string | null>(null);
  useEffect(() => {
    registerInAppBrowser(setWebUrl);
    return () => registerInAppBrowser(null);
  }, []);

  // Opened from My Status -> "Create Status": show the EXISTING Add Status sheet
  const { add } = useLocalSearchParams<{ add?: string }>();
  useEffect(() => {
    if (add === "1") {
      setShowAddSheet(true);
      router.setParams({ add: undefined });
    }
  }, [add]);

  useEffect(() => {
    setStatusViewerOpen(viewerGroupIndex !== null || showSpotlightViewer);
    if (viewerGroupIndex !== null || showSpotlightViewer) {
      StatusBar.setHidden(true, "fade");
    } else {
      StatusBar.setHidden(false, "fade");
    }
  }, [viewerGroupIndex, showSpotlightViewer]);

  useEffect(() => {
    return () => { setStatusViewerOpen(false); StatusBar.setHidden(false, "fade"); };
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [feed, trend, avail, upd, work, spot] = await Promise.all([
        fetchStatusFeed(),
        fetchTrending(),
        fetchAvailableArtisans(),
        fetchZunoUpdates(),
        fetchRecentWork(),
        fetchEligibleSpotlight(),
      ]);
      setGroups(feed.groups);
      setTrending(trend);
      setArtisans(avail);
      setUpdates(upd);
      setRecentWork(work);
      setSpotlight(spot);
    } catch (e: any) {
      console.warn("[Status] load failed", e?.message);
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await loadAll();
      setLoading(false);
    })();
  }, [loadAll]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  };

  // Spotlight, specifically, needs to stay live without the user ever
  // manually refreshing — WhatsApp-style. Two cases loadAll() alone can't
  // cover: (1) this screen is a persistent tab (the artisan side), so
  // switching away and back never remounts it and never re-fetches; (2) a
  // campaign can flip from "scheduled" to "live" up to 60s after the admin
  // schedules it, while the user is already sitting on this screen. Both
  // are handled by re-checking eligibility on focus and on a light timer —
  // deliberately just this one lightweight call, not the full loadAll().
  const refreshSpotlight = useCallback(async () => {
    const spot = await fetchEligibleSpotlight();
    setSpotlight(spot);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshSpotlight();
    }, [refreshSpotlight])
  );

  useEffect(() => {
    const iv = setInterval(refreshSpotlight, 30000);
    return () => clearInterval(iv);
  }, [refreshSpotlight]);

  const openViewerForGroup = (index: number) => setViewerGroupIndex(index);
  const openViewerForStatusId = (statusId: number) => {
    const idx = groups.findIndex((g) =>
      g.statuses.some((s) => s.id === statusId)
    );
    if (idx >= 0) setViewerGroupIndex(idx);
  };

  // Takes the campaign that was actually rendered (passed up from
  // SpotlightViewer's onCta), not the `spotlight` state value — that state
  // is silently refetched every 30s and on every focus, so reading it here
  // could act on a stale or null campaign even while the viewer still shows
  // a live one on screen.
  const handleSpotlightCta = (campaign: SpotlightCampaign) => {
    setShowSpotlightViewer(false);
    if (!campaign.cta) return;
    if (campaign.cta.type === "internal_route" && campaign.cta.route) {
      router.push({
        pathname: campaign.cta.route as any,
        params: campaign.cta.params || undefined,
      });
    } else if (campaign.cta.type === "external_url") {
      openExternalUrl(campaign.cta.external_url);
    }
  };

  const handleAddOption = (option: AddStatusOption) => {
    setShowAddSheet(false);
    setComposer(option);
  };

  const closeComposer = () => setComposer(null);

  const afterPost = async () => {
    setComposer(false as any);
    setComposer(null);
    await loadAll();
  };

  if (loading) {
    return (
      <View
        style={[
          styles.root,
          { alignItems: "center", justifyContent: "center" },
        ]}
      >
        <StatusBar barStyle="light-content" backgroundColor={CLR.bg} />
        <ActivityIndicator color={CLR.orange} size="large" />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={CLR.bg} />

      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={() => {
            Keyboard.dismiss();
            onClose();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color="#ffffff" />
        </TouchableOpacity>
               <Text style={styles.headerTitle}>Updates</Text>
        <TouchableOpacity
          onPress={() => router.push("/my-status")}
          style={{ marginLeft: 12, backgroundColor: CLR.orange, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 }}
        >
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 12 }}>My status</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          style={styles.headerIconBtn}
          onPress={() => setShowAddSheet(true)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="camera-outline" size={21} color={CLR.text} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerIconBtn}
          onPress={() => Alert.alert("Search", "Status search coming soon.")}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="search-outline" size={20} color={CLR.text} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerIconBtn}
          onPress={() => Alert.alert("More", "More options coming soon.")}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="ellipsis-vertical" size={19} color={CLR.text} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingTop: 8, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={CLR.orange}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* ── Status story ring ────────────────────────────────────── */}
        <View style={{ marginBottom: 22 }}>
          <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
            <Text style={{ color: CLR.text, fontSize: 16, fontWeight: "800" }}>
              Status
            </Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 14 }}
            decelerationRate="fast"
            removeClippedSubviews
            overScrollMode="never"
          >
            <AddStatusRing onPress={() => setShowAddSheet(true)} />
            {spotlight && (
              <SpotlightRing
                campaign={spotlight}
                onPress={() => setShowSpotlightViewer(true)}
              />
            )}
            {groups.map((g, i) => (
               <StoryRing
                key={`${g.user.id}-${i}`}
                group={g}
                onPress={() => openViewerForGroup(i)}
              />
            ))}
          </ScrollView>
        </View>

        {(trending.length > 0 || !!spotlight) && (
          <Section
            title="Trending on Zuno"
            emoji="🔥"
            onSeeAll={
              onOpenTrending ?? (() => router.push("/trending"))
            }
          >
            {spotlight && (
              <SpotlightMediaCard
                campaign={spotlight}
                onPress={() => setShowSpotlightViewer(true)}
              />
            )}
            {trending.map((t) => (
              <MediaCard
                key={t.id}
                data={t}
                onPress={() => openViewerForStatusId(t.status_id)}
              />
            ))}
          </Section>
        )}

        <PromotedOnZuno token={token} />

        {artisans.length > 0 && (
          <Section title="Artisans available now" emoji="🟢">
            {artisans.map((a) => (
              <ArtisanCard
                key={a.id}
                artisan={a}
                onPress={() => onOpenArtisanProfile(a.id)}
              />
            ))}
          </Section>
        )}

        {updates.length > 0 && (
          <Section title="Zuno Updates" emoji="📢">
            {updates.map((u) => (
              <ZunoUpdateCard key={u.id} update={u} />
            ))}
          </Section>
        )}

        {recentWork.length > 0 && (
          <Section title="Recent work" emoji="🛠️">
            {recentWork.map((w) => (
              <MediaCard
                key={w.id}
                data={w}
                onPress={() => openViewerForStatusId(w.status_id)}
              />
            ))}
          </Section>
        )}

        {groups.length === 0 && trending.length === 0 && (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>No updates yet</Text>
            <Text style={styles.emptySub}>
              Artisans and customers near you haven't posted anything yet.
              Check back soon, or be the first to post.
            </Text>
          </View>
        )}
      </ScrollView>

      {/* StatusViewer is rendered inside a Modal so it sits completely
          outside the StatusScreen view hierarchy on Android. This is the
          only reliable way to guarantee the "Updates" header and bottom
          nav are fully hidden on a real device — zIndex + absoluteFill
          only works reliably on web/iOS; on Android the native compositor
          renders siblings in document order and zIndex is often ignored
          across stacking contexts created by elevation/overflow. */}
      <Modal
        visible={viewerGroupIndex !== null}
        transparent={false}
        animationType="fade"
        statusBarTranslucent
        hardwareAccelerated
        onRequestClose={() => setViewerGroupIndex(null)}
      >
        {viewerGroupIndex !== null && (
          <StatusViewer
            groups={groups}
            startGroupIndex={viewerGroupIndex}
            onClose={() => setViewerGroupIndex(null)}
            onChat={onOpenChat}
            onBook={onOpenBooking}
            onViewProduct={onOpenProduct}
          />
        )}
      </Modal>

      {/* Same isolated-Modal treatment as StatusViewer above, for the
          same Android stacking-context reason. */}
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

      {showAddSheet && (
        <AddStatusSheet
          onSelect={handleAddOption}
          onClose={() => setShowAddSheet(false)}
        />
      )}

      {composer === "camera" || composer === "gallery" ? (
        <MediaComposer
          source={composer}
          posting={posting}
          setPosting={setPosting}
          onDone={afterPost}
          onClose={closeComposer}
        />
      ) : composer === "text" ? (
        <TextComposer
          posting={posting}
          setPosting={setPosting}
          onDone={afterPost}
          onClose={closeComposer}
        />
      ) : composer === "product" ? (
        <ProductComposer
          posting={posting}
          setPosting={setPosting}
          onDone={afterPost}
          onClose={closeComposer}
        />
      ) : composer === "service" ? (
        <ServiceComposer
          posting={posting}
          setPosting={setPosting}
          onDone={afterPost}
          onClose={closeComposer}
        />
          ) : null}

      <InAppBrowserModal url={webUrl} onClose={() => setWebUrl(null)} />
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// COMPOSERS
// ─────────────────────────────────────────────────────────────────────────

function ComposerShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.composerRoot, { paddingTop: insets.top + 10 }]}>
      <View style={styles.composerHeader}>
        <TouchableOpacity
          onPress={onClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close" size={24} color={CLR.text} />
        </TouchableOpacity>
        <Text style={styles.composerTitle}>{title}</Text>
        <View style={{ width: 24 }} />
      </View>
      <KeyboardAvoidingView
        style={{ flex: 1, paddingHorizontal: 16 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 56 : 0}
      >
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}

function VideoThumbTile({ uri }: { uri: string }) {
  const [thumb, setThumb] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { uri: thumbUri } = await VideoThumbnails.getThumbnailAsync(uri, {
          time: 500,
        });
        if (!cancelled) setThumb(thumbUri);
      } catch (e) {
        console.warn("[VideoThumb] failed:", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uri]);

  return (
    <View
      style={[
        styles.thumbTile,
        {
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: CLR.surface2,
        },
      ]}
    >
      {thumb && (
        <Image
          source={{ uri: thumb }}
          style={[styles.thumbTile, StyleSheet.absoluteFillObject]}
        />
      )}
      <Ionicons
        name="play-circle"
        size={26}
        color="#ffffff"
        style={{ zIndex: 1 }}
      />
    </View>
  );
}

function MediaComposer({
  source,
  posting,
  setPosting,
  onDone,
  onClose,
}: {
  source: "camera" | "gallery";
  posting: boolean;
  setPosting: (v: boolean) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const [assets, setAssets] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [caption, setCaption] = useState("");
  const [pickerOpen, setPickerOpen] = useState(true);

  const pickFrom = async (src: "camera" | "gallery") => {
    const perm =
      src === "camera"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", "Allow access to continue.");
      return;
    }
    const result =
      src === "camera"
          ? await ImagePicker.launchCameraAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.All,
            quality: 1,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.All,
            quality: 1,
            videoMaxDuration: 60,
            allowsMultipleSelection: true,
            selectionLimit: 20,
          });
    console.log("PICKER RESULT:", result.canceled, result.assets?.length);
    if (result.canceled || !result.assets?.length) return;
    setAssets((prev) => [...prev, ...result.assets]);
  };

  useEffect(() => {
    (async () => {
      await pickFrom(source);
      setPickerOpen(false);
    })();
  }, []);

  useEffect(() => {
    if (!pickerOpen && assets.length === 0) {
      onClose();
    }
  }, [pickerOpen, assets]);

  if (pickerOpen) return null;
  if (assets.length === 0) return null;

  const removeAt = (index: number) =>
    setAssets((prev) => prev.filter((_, i) => i !== index));

  return (
    <ComposerShell
      title={`${assets.length} item${assets.length > 1 ? "s" : ""} selected`}
      onClose={onClose}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: 16 }}
        >
          <View style={{ flexDirection: "row", gap: 10 }}>
            {assets.map((a, i) => {
              const isVideo = a.type === "video";
              return (
                <View key={a.uri + i} style={styles.thumbTileWrap}>
                  {isVideo ? (
                    <VideoThumbTile uri={a.uri} />
                  ) : (
                    <Image source={{ uri: a.uri }} style={styles.thumbTile} />
                  )}
                  <TouchableOpacity
                    style={styles.thumbTileRemove}
                    onPress={() => removeAt(i)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close" size={12} color="#ffffff" />
                  </TouchableOpacity>
                </View>
              );
            })}
            <TouchableOpacity
              style={[styles.thumbTile, styles.thumbTileAdd]}
              activeOpacity={0.8}
              onPress={() => pickFrom(source)}
            >
              <Ionicons name="add" size={26} color={CLR.orange} />
            </TouchableOpacity>
          </View>
        </ScrollView>

        <TextInput
          value={caption}
          onChangeText={setCaption}
          placeholder={
            assets.length > 1
              ? "Add a caption (applies to all)..."
              : "Add a caption..."
          }
          placeholderTextColor={CLR.grey2}
          style={styles.captionInput}
          multiline
        />

        <TouchableOpacity
          style={styles.postBtn}
          disabled={posting}
          onPress={async () => {
            setPosting(true);
            try {
              await createMediaStatusBatch({
                items: assets.map((a) => ({
                  uri: a.uri,
                  mimeType: a.type === "video" ? "video/mp4" : "image/jpeg",
                  type: a.type === "video" ? "video" : "photo",
                })),
                caption: caption.trim() || undefined,
              });
              onDone();
            } catch (e: any) {
              Alert.alert("Couldn't post", e?.message || "Try again.");
            } finally {
              setPosting(false);
            }
          }}
        >
          {posting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.postBtnTxt}>
              Post {assets.length > 1 ? `${assets.length} statuses` : "status"}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </ComposerShell>
  );
}

function TextComposer({ posting, setPosting, onDone, onClose }: any) {
  const [text, setText] = useState("");
  const [bg, setBg] = useState(TEXT_BACKGROUNDS[0]);
  return (
    <ComposerShell title="Text status" onClose={onClose}>
      <View style={[styles.textPreview, { backgroundColor: bg }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Type a status..."
          placeholderTextColor="rgba(255,255,255,0.6)"
          style={styles.textPreviewInput}
          multiline
          autoFocus
        />
      </View>
      <View style={styles.bgRow}>
        {TEXT_BACKGROUNDS.map((c) => (
          <TouchableOpacity
            key={c}
            onPress={() => setBg(c)}
            style={[
              styles.bgSwatch,
              { backgroundColor: c },
              bg === c && styles.bgSwatchActive,
            ]}
          />
        ))}
      </View>
      <TouchableOpacity
        style={[styles.postBtn, !text.trim() && { opacity: 0.5 }]}
        disabled={posting || !text.trim()}
        onPress={async () => {
          setPosting(true);
          try {
            await createTextStatus({ caption: text.trim(), text_background: bg });
            onDone();
          } catch (e: any) {
            Alert.alert("Couldn't post", e?.message || "Try again.");
          } finally {
            setPosting(false);
          }
        }}
      >
        {posting ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.postBtnTxt}>Post status</Text>
        )}
      </TouchableOpacity>
    </ComposerShell>
  );
}

async function pickMorePhotos(): Promise<string[]> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert("Permission needed", "Allow photo access to add pictures.");
    return [];
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 1,
    allowsMultipleSelection: true,
    selectionLimit: 10,
  });
  if (result.canceled || !result.assets?.length) return [];
  return result.assets.map((a) => a.uri);
}

function GalleryField({
  uris,
  onAdd,
  onRemove,
}: {
  uris: string[];
  onAdd: () => void;
  onRemove: (i: number) => void;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.fieldLabel}>
        Photos {uris.length > 0 ? `(${uris.length})` : "(optional)"}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 10 }}>
          {uris.map((uri, i) => (
            <View key={uri + i} style={styles.thumbTileWrap}>
              <Image source={{ uri }} style={styles.thumbTile} />
              <TouchableOpacity
                style={styles.thumbTileRemove}
                onPress={() => onRemove(i)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={12} color="#ffffff" />
              </TouchableOpacity>
            </View>
          ))}
          <TouchableOpacity
            style={[styles.thumbTile, styles.thumbTileAdd]}
            activeOpacity={0.8}
            onPress={onAdd}
          >
            <Ionicons name="camera-outline" size={22} color={CLR.orange} />
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

function ProductComposer({ posting, setPosting, onDone, onClose }: any) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const valid = name.trim() && price.trim() && location.trim();

  return (
    <ComposerShell title="Sell an item" onClose={onClose}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <GalleryField
          uris={photoUris}
          onAdd={async () => {
            const more = await pickMorePhotos();
            setPhotoUris((prev) => [...prev, ...more]);
          }}
          onRemove={(i) =>
            setPhotoUris((prev) => prev.filter((_, idx) => idx !== i))
          }
        />
        <Field
          label="Item name"
          value={name}
          onChangeText={setName}
          placeholder="e.g. iPhone 13 Pro"
        />
        <Field
          label="Price"
          value={price}
          onChangeText={setPrice}
          placeholder="₦650,000"
          keyboardType="numeric"
        />
        <Field
          label="Location"
          value={location}
          onChangeText={setLocation}
          placeholder="e.g. Lekki, Lagos"
        />
        <Field
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          placeholder="Condition, details..."
          multiline
        />

        <TouchableOpacity
          style={[styles.postBtn, !valid && { opacity: 0.5 }]}
          disabled={posting || !valid}
          onPress={async () => {
            setPosting(true);
            try {
              await createProductStatus({
                name: name.trim(),
                price: price.trim(),
                location: location.trim(),
                description: description.trim() || undefined,
                fileUris: photoUris.length > 0 ? photoUris : undefined,
              });
              onDone();
            } catch (e: any) {
              Alert.alert("Couldn't post", e?.message || "Try again.");
            } finally {
              setPosting(false);
            }
          }}
        >
          {posting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.postBtnTxt}>Post item</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </ComposerShell>
  );
}

function ServiceComposer({ posting, setPosting, onDone, onClose }: any) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const valid = title.trim() && description.trim() && location.trim();

  return (
    <ComposerShell title="Promote a service" onClose={onClose}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <GalleryField
          uris={photoUris}
          onAdd={async () => {
            const more = await pickMorePhotos();
            setPhotoUris((prev) => [...prev, ...more]);
          }}
          onRemove={(i) =>
            setPhotoUris((prev) => prev.filter((_, idx) => idx !== i))
          }
        />
        <Field
          label="Title"
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. AC servicing available"
        />
        <Field
          label="Details"
          value={description}
          onChangeText={setDescription}
          placeholder="What you're offering, pricing, today's availability..."
          multiline
        />
        <Field
          label="Location"
          value={location}
          onChangeText={setLocation}
          placeholder="e.g. Lekki, Ajah & Ikoyi"
        />

        <TouchableOpacity
          style={[styles.postBtn, !valid && { opacity: 0.5 }]}
          disabled={posting || !valid}
          onPress={async () => {
            setPosting(true);
            try {
              await createServiceStatus({
                title: title.trim(),
                description: description.trim(),
                location: location.trim(),
                fileUris: photoUris.length > 0 ? photoUris : undefined,
              });
              onDone();
            } catch (e: any) {
              Alert.alert("Couldn't post", e?.message || "Try again.");
            } finally {
              setPosting(false);
            }
          }}
        >
          {posting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.postBtnTxt}>Post service</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </ComposerShell>
  );
}

function Field({ label, ...inputProps }: any) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...inputProps}
        placeholderTextColor={CLR.grey2}
        style={[
          styles.fieldInput,
          inputProps.multiline && {
            height: 90,
            textAlignVertical: "top",
            paddingTop: 10,
          },
        ]}
      />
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
    gap: 4,
  },
  headerBackBtn: { marginRight: 8 },
  headerTitle: { color: CLR.text, fontSize: 22, fontWeight: "900" },
  headerIconBtn: { marginLeft: 14 },
  emptyBox: {
    alignItems: "center",
    paddingHorizontal: 32,
    paddingTop: 50,
    gap: 8,
  },
  emptyTitle: { color: CLR.text, fontSize: 16, fontWeight: "800" },
  emptySub: {
    color: CLR.grey2,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
  },
  composerRoot: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    height: "100%",
    width: "100%",
    backgroundColor: CLR.bg,
    zIndex: 999,
    elevation: 999,
  },
  composerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  composerTitle: { color: CLR.text, fontSize: 16, fontWeight: "800" },
  captionInput: {
    color: CLR.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: CLR.border,
    borderRadius: 14,
    padding: 14,
    minHeight: 70,
    marginBottom: 16,
  },
  postBtn: {
    backgroundColor: CLR.orange,
    borderRadius: 26,
    paddingVertical: 15,
    alignItems: "center",
    marginBottom: 20,
  },
  postBtnTxt: { color: "#ffffff", fontWeight: "900", fontSize: 15 },
  textPreview: {
    flex: 1,
    borderRadius: 18,
    marginVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  textPreviewInput: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
  },
  bgRow: {
    flexDirection: "row",
    gap: 12,
    justifyContent: "center",
    marginBottom: 20,
  },
  bgSwatch: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: "transparent",
  },
  bgSwatchActive: { borderColor: "#ffffff" },
  fieldLabel: {
    color: CLR.grey1,
    fontSize: 12.5,
    fontWeight: "700",
    marginBottom: 6,
  },
  fieldInput: {
    color: CLR.text,
    fontSize: 14.5,
    borderWidth: 1,
    borderColor: CLR.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  thumbTileWrap: { position: "relative", width: 92, height: 92 },
  thumbTile: {
    width: 92,
    height: 92,
    borderRadius: 14,
    backgroundColor: CLR.surface2,
  },
  thumbTileAdd: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: CLR.border,
    borderStyle: "dashed",
  },
  thumbTileRemove: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.65)",
    alignItems: "center",
    justifyContent: "center",
  },
});