// app/(tabs)/admin-spotlight-create.tsx
//
// Create a new Zuno Spotlight campaign. Pick one or more images/videos,
// write a headline/CTA, choose how long it runs, and post.
//
// Media flow: each selected file is uploaded individually to the already
// -tested POST /api/admin/spotlight/media (one file per call — the same
// endpoint, unchanged), collecting the returned URLs into a media_gallery
// array. The campaign itself is then created in one POST with that array;
// the backend derives the single-media "cover" fields from item [0]
// automatically (see apply_spotlight_media_gallery.py).
//
// Scheduling: kept deliberately simple for v1 — the campaign starts
// immediately and runs until the end date you choose (Africa/Lagos, no
// DST, so local time = UTC+1 always). A full custom start-time picker can
// be added later without changing anything here.
//
// Audience/geo: Worldwide only for v1, matching the spec's own guidance
// that Worldwide ships first and granular targeting is introduced
// progressively.
//
// FIX (this pass): removeAsset() now also deletes the file from the
// server when the asset had already finished uploading — previously it
// only cleared the on-screen thumbnail, leaving the uploaded file
// orphaned on disk forever. Calls the new DELETE /admin/spotlight/media
// endpoint (see controllers/spotlightAdminController.js deleteMedia).
// Best-effort: if the delete call fails (e.g. offline), the local
// thumbnail still disappears immediately — the admin isn't blocked, the
// file just won't be cleaned up until retried or garbage-collected
// separately.
//
// FIX (Spotlight CTA redirect): an external_url saved without a scheme
// (e.g. "example.com" instead of "https://example.com") made
// Linking.openURL() throw on the viewer side, which was being silently
// swallowed there — the CTA tap did nothing. normalizeAndValidateExternalUrl()
// now runs at submit time: it auto-prepends "https://" when no scheme is
// present and rejects the submission with a clear message if the result
// still isn't a valid http/https URL, so a broken CTA link can no longer
// be saved in the first place.

import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../services/context";

const API = "https://zuno.ng/api";

const C = {
  bg: "#0f0f12",
  surface: "#161619",
  surface2: "#1f1f26",
  border: "#2a2a32",
  primary: "#8b5cf6",
  primaryDim: "rgba(139,92,246,0.1)",
  success: "#10b981",
  danger: "#ef4444",
  white: "#ffffff",
  grey1: "#e5e7eb",
  grey2: "#9ca3af",
  grey3: "#6b7280",
};

type PickedAsset = {
  uri: string;
  type: "image" | "video";
  mimeType: string;
  uploadedUrl?: string;
  uploading?: boolean;
  error?: boolean;
};

const CAMPAIGN_TYPES: { value: string; label: string }[] = [
  { value: "announcement", label: "Announcement" },
  { value: "feature_launch", label: "Feature Launch" },
  { value: "artisan_promo", label: "Artisan Promotion" },
  { value: "business_ad", label: "Business Ad" },
  { value: "product_promo", label: "Product Promotion" },
  { value: "service_promo", label: "Service Promotion" },
  { value: "event", label: "Event" },
  { value: "special_offer", label: "Special Offer" },
  { value: "brand_campaign", label: "Brand Campaign" },
  { value: "sponsored_content", label: "Sponsored Content" },
  { value: "marketplace", label: "Marketplace" },
  { value: "seasonal", label: "Seasonal" },
  { value: "local_promo", label: "Local Promotion" },
];

const PRIORITIES: { value: "high" | "normal" | "low"; label: string }[] = [
  { value: "high", label: "High" },
  { value: "normal", label: "Normal" },
  { value: "low", label: "Low" },
];

// Lagos has no DST — local wall-clock time is always UTC+1. Converts a
// "YYYY-MM-DD" date (interpreted as end-of-day Lagos time) into the UTC
// ISO string the backend expects.
function lagosEndOfDayToUtcIso(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  // 23:59:59 Lagos time = 22:59:59 UTC
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 22, 59, 59)).toISOString().slice(0, 19).replace("T", " ");
}

function nowMinusOneMinuteUtc(): string {
  const d = new Date(Date.now() - 60000);
  return d.toISOString().slice(0, 19).replace("T", " ");
}

function defaultEndDate(): string {
  const d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

// Normalizes a CTA destination URL and validates it's http/https before
// it's ever saved. An admin typing "example.com" instead of
// "https://example.com" is the exact case that made the viewer-side
// Linking.openURL() throw silently — reject/auto-fix it here instead so
// a broken CTA link can't be published.
function normalizeAndValidateExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return withScheme;
  } catch {
    return null;
  }
}

export default function AdminSpotlightCreateScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { adminToken } = useAuth();

  const [assets, setAssets] = useState<PickedAsset[]>([]);
  const [headline, setHeadline] = useState("");
  const [description, setDescription] = useState("");
  const [sponsorLabel, setSponsorLabel] = useState("");
  const [campaignType, setCampaignType] = useState("announcement");
  const [showTypePicker, setShowTypePicker] = useState(false);
  const [priority, setPriority] = useState<"high" | "normal" | "low">("normal");
  const [ctaType, setCtaType] = useState<"none" | "internal_route" | "external_url">("none");
  const [ctaText, setCtaText] = useState("Learn More");
  const [destinationRoute, setDestinationRoute] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [endDate, setEndDate] = useState(defaultEndDate());
  const [submitting, setSubmitting] = useState(false);

  const pickMedia = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", "Allow photo/video access to add media.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      // Modern API: array of media type strings. (MediaTypeOptions.All is
      // deprecated and was logging a warning on every pick.)
      mediaTypes: ["images", "videos"],
      allowsMultipleSelection: true,
      quality: 0.7,
      videoMaxDuration: 60,
      selectionLimit: 10,
    });
    if (result.canceled || !result.assets?.length) return;

    const newAssets: PickedAsset[] = result.assets.map((a) => ({
      uri: a.uri,
      type: a.type === "video" ? "video" : "image",
      mimeType: a.type === "video" ? "video/mp4" : "image/jpeg",
    }));
    setAssets((prev) => [...prev, ...newAssets]);

    // Upload each newly-picked file immediately, one at a time, against
    // the already-tested single-file endpoint — no change needed there.
    for (const asset of newAssets) {
      await uploadOne(asset);
    }
  };

  const uploadOne = async (asset: PickedAsset) => {
    setAssets((prev) =>
      prev.map((a) => (a.uri === asset.uri ? { ...a, uploading: true, error: false } : a))
    );
    try {
      const filename = `spotlight_${Date.now()}.${asset.type === "video" ? "mp4" : "jpg"}`;

      // Same defensive pattern as status.tsx's appendMediaFile(): copy
      // content:// gallery URIs to a real local file first so they're
      // reliably readable.
      let localUri = asset.uri;
      if (Platform.OS !== "web" && asset.uri.startsWith("content://")) {
        const dest = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.copyAsync({ from: asset.uri, to: dest });
        localUri = dest;
      }

      // Use expo-file-system's native multipart upload instead of
      // fetch(uri).blob(). The blob path takes a different internal
      // route for large files (videos) on Android and was crashing with
      // "Cannot read property 'MULTIPART' of undefined" — images stayed
      // small enough to avoid it, which is why only video uploads failed.
      // uploadAsync streams straight from disk, so it also avoids
      // loading a whole video into memory.
      const uploadResult = await FileSystem.uploadAsync(
        `${API}/admin/spotlight/media`,
        localUri,
        {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.MULTIPART,
          fieldName: "media",
          mimeType: asset.mimeType,
          parameters: {},
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );

      const contentType =
        uploadResult.headers?.["content-type"] ||
        uploadResult.headers?.["Content-Type"] ||
        "";

      if (
        uploadResult.status < 200 ||
        uploadResult.status >= 300 ||
        !contentType.includes("application/json")
      ) {
        console.warn(
          "[Spotlight upload] raw server response:",
          (uploadResult.body || "").slice(0, 300)
        );
        throw new Error(
          `Server error ${uploadResult.status}: ${(uploadResult.body || "").slice(0, 100)}`
        );
      }

      const data = JSON.parse(uploadResult.body);
      if (!data.success) throw new Error(data.message || "Upload failed");

      setAssets((prev) =>
        prev.map((a) =>
          a.uri === asset.uri ? { ...a, uploading: false, uploadedUrl: data.url, error: false } : a
        )
      );
    } catch (e: any) {
      console.warn("[Spotlight upload] failed:", e?.message || e);
      setAssets((prev) =>
        prev.map((a) => (a.uri === asset.uri ? { ...a, uploading: false, error: true } : a))
      );
    }
  };

  // Removes a thumbnail from the picker. If it had already finished
  // uploading, this also tells the server to delete the underlying file
  // from disk — otherwise every removed-before-posting file would sit on
  // the server forever, wasting space. The local UI update happens first
  // and unconditionally, so the admin never waits on a network call just
  // to remove a thumbnail; the server delete happens in the background.
  const removeAsset = (uri: string) => {
    const asset = assets.find((a) => a.uri === uri);
    setAssets((prev) => prev.filter((a) => a.uri !== uri));

    if (asset?.uploadedUrl) {
      fetch(`${API}/admin/spotlight/media`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ url: asset.uploadedUrl }),
      }).catch((e) => {
        console.warn("[Spotlight] failed to delete media file:", e?.message || e);
      });
    }
  };

  const isUploading = assets.some((a) => a.uploading);
  const hasFailedUpload = assets.some((a) => a.error);
  const readyAssets = assets.filter((a) => a.uploadedUrl);

  const canSubmit =
    headline.trim().length > 0 &&
    readyAssets.length > 0 &&
    !isUploading &&
    !submitting &&
    (ctaType !== "internal_route" || destinationRoute.trim().length > 0) &&
    (ctaType !== "external_url" || externalUrl.trim().length > 0);

  const handleSubmit = async () => {
    if (!canSubmit) return;

    // Validate/normalize the external URL before anything else — this is
    // the one field that silently breaks the viewer-side redirect if it's
    // wrong, so it's worth rejecting here rather than saving a broken CTA.
    let normalizedExternalUrl: string | null = null;
    if (ctaType === "external_url") {
      normalizedExternalUrl = normalizeAndValidateExternalUrl(externalUrl);
      if (!normalizedExternalUrl) {
        Alert.alert(
          "Invalid link",
          "Enter a valid website address for the CTA link, e.g. https://example.com/offer"
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const mediaGallery = readyAssets.map((a) => ({
        type: a.type,
        url: a.uploadedUrl,
      }));

      const body: any = {
        source: "zuno_official",
        campaign_type: campaignType,
        name: headline.trim().slice(0, 140) || "Untitled Spotlight",
        sponsor_label: sponsorLabel.trim() || null,
        media_gallery: mediaGallery,
        cta_type: ctaType,
        priority,
        status: "scheduled",
        start_at: nowMinusOneMinuteUtc(),
        end_at: lagosEndOfDayToUtcIso(endDate),
        timezone: "Africa/Lagos",
        localizations: [
          {
            language_code: "en",
            headline: headline.trim(),
            description: description.trim() || null,
          },
        ],
        geo_targets: [{ scope: "worldwide" }],
        audience_rules: [{ audience_type: "all" }],
      };

      if (ctaType === "internal_route") {
        body.cta_text = ctaText.trim() || "Learn More";
        body.destination_route = destinationRoute.trim();
      } else if (ctaType === "external_url") {
        body.cta_text = ctaText.trim() || "Learn More";
        body.external_url = normalizedExternalUrl;
      }

      const res = await fetch(`${API}/admin/spotlight/campaigns`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!res.ok || !contentType.includes("application/json")) {
        const raw = await res.text();
        console.warn("[Spotlight campaigns] raw server response:", raw.slice(0, 300));
        throw new Error(`Server error ${res.status}: ${raw.slice(0, 100)}`);
      }

      const data = await res.json();
      if (!data.success) throw new Error(data.message || "Could not create campaign.");

      Alert.alert(
        "Spotlight posted",
        "It will go live within about a minute and stay up until the end date you chose.",
        [{ text: "OK", onPress: () => router.back() }]
      );
    } catch (e: any) {
      Alert.alert("Couldn't post", e?.message || "Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedTypeLabel =
    CAMPAIGN_TYPES.find((t) => t.value === campaignType)?.label || "Announcement";

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close" size={24} color={C.white} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>New Spotlight</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Media ─────────────────────────────────────────────────── */}
        <Text style={s.label}>MEDIA (IMAGES OR VIDEOS)</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            {assets.map((a) => (
              <View key={a.uri} style={s.thumbWrap}>
                <Image source={{ uri: a.uri }} style={s.thumb} />
                {a.type === "video" && (
                  <View style={s.videoBadge}>
                    <Ionicons name="videocam" size={12} color="#ffffff" />
                  </View>
                )}
                {a.uploading && (
                  <View style={s.thumbOverlay}>
                    <ActivityIndicator color="#ffffff" size="small" />
                  </View>
                )}
                {a.error && (
                  <TouchableOpacity style={s.thumbOverlay} onPress={() => uploadOne(a)}>
                    <Ionicons name="refresh" size={20} color="#ffffff" />
                  </TouchableOpacity>
                )}
                {a.uploadedUrl && !a.uploading && (
                  <View style={s.thumbCheck}>
                    <Ionicons name="checkmark-circle" size={16} color={C.success} />
                  </View>
                )}
                <TouchableOpacity
                  style={s.thumbRemove}
                  onPress={() => removeAsset(a.uri)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={16} color="#ffffff" />
                </TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity style={[s.thumb, s.thumbAdd]} onPress={pickMedia} activeOpacity={0.8}>
              <Ionicons name="add" size={26} color={C.primary} />
            </TouchableOpacity>
          </View>
        </ScrollView>
        {hasFailedUpload && (
          <Text style={s.errorHint}>One or more files failed to upload — tap the retry icon on it.</Text>
        )}

        {/* ── Headline / description ───────────────────────────────── */}
        <Text style={s.label}>HEADLINE</Text>
        <TextInput
          style={s.input}
          placeholder="Find Trusted AC Technicians Near You"
          placeholderTextColor={C.grey3}
          value={headline}
          onChangeText={setHeadline}
        />

        <Text style={s.label}>DESCRIPTION (OPTIONAL)</Text>
        <TextInput
          style={[s.input, s.textarea]}
          placeholder="Fast, reliable, verified professionals."
          placeholderTextColor={C.grey3}
          value={description}
          onChangeText={setDescription}
          multiline
        />

        <Text style={s.label}>SPONSOR LABEL (OPTIONAL)</Text>
        <TextInput
          style={s.input}
          placeholder="Leave blank to show as 'Official Zuno'"
          placeholderTextColor={C.grey3}
          value={sponsorLabel}
          onChangeText={setSponsorLabel}
        />

        {/* ── Campaign type ─────────────────────────────────────────── */}
        <Text style={s.label}>CAMPAIGN TYPE</Text>
        <TouchableOpacity style={s.dropdown} onPress={() => setShowTypePicker(true)} activeOpacity={0.85}>
          <Text style={s.dropdownTxt}>{selectedTypeLabel}</Text>
          <Ionicons name="chevron-down" size={18} color={C.grey2} />
        </TouchableOpacity>

        {/* ── Priority ──────────────────────────────────────────────── */}
        <Text style={s.label}>PRIORITY</Text>
        <View style={s.pillRow}>
          {PRIORITIES.map((p) => (
            <TouchableOpacity
              key={p.value}
              style={[s.pill, priority === p.value && s.pillActive]}
              onPress={() => setPriority(p.value)}
              activeOpacity={0.8}
            >
              <Text style={[s.pillTxt, priority === p.value && s.pillTxtActive]}>{p.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ── CTA ───────────────────────────────────────────────────── */}
        <Text style={s.label}>CALL TO ACTION</Text>
        <View style={s.pillRow}>
          {(
            [
              { value: "none" as const, label: "None" },
              { value: "internal_route" as const, label: "In-App Page" },
              { value: "external_url" as const, label: "External Link" },
            ]
          ).map((o) => (
            <TouchableOpacity
              key={o.value}
              style={[s.pill, ctaType === o.value && s.pillActive]}
              onPress={() => setCtaType(o.value)}
              activeOpacity={0.8}
            >
              <Text style={[s.pillTxt, ctaType === o.value && s.pillTxtActive]}>{o.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {ctaType !== "none" && (
          <TextInput
            style={[s.input, { marginTop: 10 }]}
            placeholder="Button text, e.g. Find Artisan"
            placeholderTextColor={C.grey3}
            value={ctaText}
            onChangeText={setCtaText}
          />
        )}
        {ctaType === "internal_route" && (
          <TextInput
            style={[s.input, { marginTop: 10 }]}
            placeholder="App route, e.g. /browse"
            placeholderTextColor={C.grey3}
            value={destinationRoute}
            onChangeText={setDestinationRoute}
            autoCapitalize="none"
          />
        )}
        {ctaType === "external_url" && (
          <TextInput
            style={[s.input, { marginTop: 10 }]}
            placeholder="https://..."
            placeholderTextColor={C.grey3}
            value={externalUrl}
            onChangeText={setExternalUrl}
            autoCapitalize="none"
            keyboardType="url"
          />
        )}

        {/* ── Schedule ──────────────────────────────────────────────── */}
        <Text style={s.label}>RUNS UNTIL (NIGERIA TIME)</Text>
        <TextInput
          style={s.input}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={C.grey3}
          value={endDate}
          onChangeText={setEndDate}
        />
        <Text style={s.helperTxt}>
          Starts going live within about a minute of posting, worldwide, and runs until 11:59pm on
          this date (Nigeria time).
        </Text>

        <TouchableOpacity
          style={[s.submitBtn, !canSubmit && { opacity: 0.5 }]}
          disabled={!canSubmit}
          onPress={handleSubmit}
          activeOpacity={0.85}
        >
          {submitting ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <LinearGradient
              colors={[C.primary, "#6d28d9"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={s.submitGradient}
            >
              <Text style={s.submitTxt}>Post Spotlight</Text>
            </LinearGradient>
          )}
        </TouchableOpacity>
      </ScrollView>

      {/* ── Campaign type picker ─────────────────────────────────────── */}
      <Modal visible={showTypePicker} transparent animationType="slide" onRequestClose={() => setShowTypePicker(false)}>
        <View style={s.pickerOverlay}>
          <View style={s.pickerSheet}>
            <View style={s.pickerHdr}>
              <Text style={s.pickerHdrTxt}>Campaign Type</Text>
              <TouchableOpacity onPress={() => setShowTypePicker(false)}>
                <Ionicons name="close" size={22} color={C.grey2} />
              </TouchableOpacity>
            </View>
            <ScrollView>
              {CAMPAIGN_TYPES.map((t) => (
                <TouchableOpacity
                  key={t.value}
                  style={s.pickerItem}
                  onPress={() => {
                    setCampaignType(t.value);
                    setShowTypePicker(false);
                  }}
                >
                  <Text style={s.pickerItemTxt}>{t.label}</Text>
                  {campaignType === t.value && <Ionicons name="checkmark" size={18} color={C.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  headerTitle: { color: C.white, fontSize: 17, fontWeight: "800" },
  label: { color: C.grey2, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginBottom: 8, marginTop: 18 },
  input: {
    backgroundColor: C.surface,
    borderRadius: 12,
    padding: 14,
    color: C.white,
    fontSize: 14.5,
    borderWidth: 1,
    borderColor: C.border,
  },
  textarea: { minHeight: 80, textAlignVertical: "top" },
  helperTxt: { color: C.grey3, fontSize: 11.5, marginTop: 8, lineHeight: 16 },
  errorHint: { color: C.danger, fontSize: 11.5, marginTop: 8 },
  thumbWrap: { position: "relative", width: 84, height: 84 },
  thumb: { width: 84, height: 84, borderRadius: 12, backgroundColor: C.surface2 },
  thumbAdd: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: C.border,
    borderStyle: "dashed",
  },
  thumbOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbCheck: {
    position: "absolute",
    bottom: 4,
    left: 4,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderRadius: 10,
  },
  videoBadge: {
    position: "absolute",
    top: 4,
    left: 4,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderRadius: 8,
    padding: 3,
  },
  thumbRemove: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: C.danger,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: C.bg,
    zIndex: 10,
    elevation: 6,
  },
  dropdown: {
    backgroundColor: C.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dropdownTxt: { color: C.white, fontSize: 14.5 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
  },
  pillActive: { backgroundColor: C.primaryDim, borderColor: C.primary },
  pillTxt: { color: C.grey2, fontSize: 12.5, fontWeight: "700" },
  pillTxtActive: { color: C.primary },
  submitBtn: { marginTop: 28, borderRadius: 26, overflow: "hidden" },
  submitGradient: { paddingVertical: 16, alignItems: "center" },
  submitTxt: { color: "#ffffff", fontWeight: "900", fontSize: 15.5 },
  pickerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.78)", justifyContent: "flex-end" },
  pickerSheet: { backgroundColor: C.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "70%", paddingBottom: 30 },
  pickerHdr: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 20, borderBottomWidth: 1, borderBottomColor: C.border },
  pickerHdrTxt: { color: C.white, fontSize: 16, fontWeight: "bold" },
  pickerItem: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, borderBottomWidth: 1, borderBottomColor: C.surface2 },
  pickerItemTxt: { color: C.white, fontSize: 15 },
});