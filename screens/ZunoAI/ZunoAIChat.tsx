// screens/zunoai/ZunoAIChat.tsx
//
// Full-screen "Ask Zuno" assistant UI.
//
// ═══════════════════════════════════════════════════════════════════════════
// START OVER (this revision): a solid orange home-icon button at the top
// right of the header now appears once the user has moved past the opening
// screen (after a search, a chat answer, a flow in progress, etc.). Tapping it
// resets EVERYTHING back to the exact opening screen with the four cards
// (Find someone near me / Post a job / AC & appliance help / Find an
// artisan) — same as a fresh open, no need to kill the app. It is hidden
// while the tap-only picker is open (the picker already has the back arrow)
// and on the opening screen itself (nothing to reset).
//
// Safety: handleStartOver() bumps epochRef so any search / reply that is
// still "in flight" (fetch or setTimeout) when the user taps Start over is
// discarded instead of landing late in the fresh conversation. The button
// is also disabled while handingOff is true (opening chat / Post Job).
//
// Nothing else in this file was changed.
//
// ═══════════════════════════════════════════════════════════════════════════
// UI REDESIGN (previous revision): "Find someone near me" and "Find an artisan"
// no longer collect location/service via a typed chat conversation. They
// now open a tap-only picker — category grid -> service grid (same data/
// visual pattern as app/post.tsx's Step 1) -> a location search box with
// live-filtered suggestions as you type. No typing required anywhere in
// this picker except optionally filtering the location list by a few
// letters. Once a location is tapped, the picker closes and the EXACT SAME
// scan/results/Chat-Now pipeline that already worked (runSmartMatchSearch /
// runFindArtisanSearch, addCardsMessage, startDirectChat, etc.) runs
// unchanged — none of that logic was touched.
//
// AC/Appliance Help's "Find Technician" handoff now also opens this picker
// (at the location-only step, since the service is already inferred from
// the appliance problem) for the same reason — no typing needed there
// either. Post a Job is untouched — it already has its own proven,
// separate flow and wasn't part of this request.
//
// The old chat-based Q&A branches for Smart Match / Find Artisan
// (handleSmartMatchAnswer's "need_location" stage, handleFindArtisanAnswer)
// are left in place but are now unreachable from the new picker-only entry
// points — harmless dead code, kept rather than deleted to minimize risk
// to the parts that ARE still reachable (the "search another service in
// the same area" quick-reply-chip follow-up after a successful Smart
// Match, which was already tap-only and needed no changes).
//
// The header's back arrow now steps BACKWARD through the picker's stages
// (location -> service -> category -> closed) instead of closing Ask Zuno
// immediately while a picker is open.
//
// ═══════════════════════════════════════════════════════════════════════════
// PERF: the message list is a FlatList (virtualized), not a ScrollView —
// keeps scrolling smooth as a conversation grows. See inline comments
// near the FlatList below. This was not touched by the picker redesign.
//
// ═══════════════════════════════════════════════════════════════════════════
// UPGRADE: Smart Match & independent action buttons.
//
// Each of the four opening cards has its own independent handler and
// conversation sub-flow:
//
//   - Post a Job        -> UNCHANGED. Still the original processMessage()/
//                           buildJobPayload()/handOffToPostJob() pipeline.
//   - Find someone near me -> Zuno Smart Match: tap-only picker (see above)
//                           collects service + location, then queries the
//                           EXISTING GET /api/artisan/list endpoint (same
//                           one BrowseAllSheet.tsx uses), filters to
//                           ONLINE artisans ONLY, ranks by rating, and
//                           renders result cards inline in the chat with a
//                           "Best Match" badge on the top result, plus a
//                           Refresh pill to re-scan the same area/service
//                           for newly-online artisans. No external AI API
//                           — rule-based, per spec.
//   - AC / appliance help  -> problem-selection + short guided tips, then
//                           optionally hands off into the location-only
//                           picker once the user confirms they want a
//                           technician.
//   - Find an artisan      -> same tap-only picker, then shows ALL matching
//                           artisans (online + offline), no "best match"
//                           framing, no refresh pill (this mode is a
//                           browse/compare list, not a live scan).
//
// "Chat Now" on any result card calls the existing
// POST /api/guest/conversations/direct endpoint and opens the real chat
// screen via the same pushToChat() helper GuestMessagesScreen.tsx uses.
//
// CATEGORY COVERAGE: matchCategory() runs against the live catalog
// (useZunoCatalog's flatServices) once it has loaded, falling back to the
// hand-maintained ZUNO_ALL_SERVICES list only before any live data has
// arrived — live data is the single source of truth for category names,
// since /api/artisan/list expects exactly what /api/service-categories
// returns.
//
// KEYBOARD ARCHITECTURE — unchanged: this is a real Expo Router route (see
// app/ask-zuno.tsx), not a <Modal>, so it participates in normal Activity
// keyboard-resize behavior. A manual Keyboard listener is layered on top
// as a fallback.

import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  FlatList,
  Image,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { pushToChat } from "../GuestMessagesScreen";
import { iconEmoji, useZunoCatalog, ZUNO_ALL_SERVICES } from "../useZunoCatalog";
import {
  buildJobPayload,
  ConversationState,
  createInitialState,
  processMessage,
} from "../zunoAIConversationFlow";
import { matchCategory, matchLocation } from "../zunoAIMatchEngine";

const API = "https://zuno.ng/api";
const SESSION_KEY = "zuno_guest_session";

type ContactStage = "none" | "address" | "name" | "phone" | "done";

// Curated quick-tap chips for "want to check another service here?" after
// a successful Smart Match search. Typing any of the other ~30 categories
// still works via the composer, but this follow-up path was already
// tap-only before this revision and needed no changes.
const POPULAR_SERVICE_CHIPS = [
  "AC Technician", "Electrician", "Plumber", "Cleaner", "Carpenter",
  "Painter", "Tiler", "Fumigation", "Generator", "Auto Mechanic",
];

type ArtisanResult = {
  id: number;
  full_name: string;
  category: string;
  lga: string;
  profile_photo?: string | null;
  is_available?: number;
  rating?: string | number | null;
  subscription_plan?: string | null;
};

type TextMsg = { id: string; from: "user" | "ai"; kind: "text"; text: string; time: string };
type CardsMsg = {
  id: string; from: "ai"; kind: "cards";
  artisans: ArtisanResult[];
  mode: "smart_match" | "find_artisan";
  bestMatchId: number | null;
  time: string;
};
type NoResultsMsg = { id: string; from: "ai"; kind: "no_results"; canExpand: boolean; time: string };
type ChatMessage = TextMsg | CardsMsg | NoResultsMsg;

type PickedService = { name: string; emoji: string };

// Loose shape, deliberately not imported from useZunoCatalog's own type —
// avoids depending on an exact export that file may not (yet) expose,
// while still matching what it actually returns (slug/label/icon/services).
type ZunoCategoryLike = { slug: string; label: string; icon: string; services?: any[] };

type ActiveFlow =
  | null
  | { kind: "smart_match"; stage: "need_location" | "need_service" | "no_results"; location: string | null; service: PickedService | null }
  | { kind: "appliance"; stage: "need_problem" | "awaiting_find_technician"; problem: string | null }
  | { kind: "find_artisan"; stage: "need_service" | "need_location"; service: PickedService | null; location: string | null };

// Tap-only picker state for Smart Match / Find Artisan. `categorySlug`
// stays null when entering directly at the "location" stage (the
// Appliance Help handoff, which already knows the service).
type PickerState =
  | null
  | {
      kind: "smart_match" | "find_artisan";
      stage: "category" | "service" | "location";
      categorySlug: string | null;
      service: PickedService | null;
    };

const MENU_CARDS = [
  {
    key: "smart_match" as const,
    title: "Find someone\nnear me",
    badge: "Zuno Smart Match",
    desc: "Tell us your location & service. We'll scan nearby artisans and show you the best matches.",
    chips: ["Nearby", "Online", "Ranked"],
    icon: "location" as const,
    color: "#1d6fe0",
  },
  {
    key: "post_job" as const,
    title: "Post a job",
    badge: "More Reach",
    desc: "Tell us what you need and get more professionals contacting you directly.",
    chips: ["More views", "More responses", "Faster help"],
    icon: "briefcase" as const,
    color: "#ea6c0a",
  },
  {
    key: "appliance_help" as const,
    title: "AC / appliance\nhelp",
    badge: "Diagnose & Find",
    desc: "Tell us what's wrong with your AC or appliance. Get quick diagnosis and matched technicians.",
    chips: ["AC", "Fridge", "Washing Machine"],
    icon: "snow" as const,
    color: "#1ea672",
  },
  {
    key: "find_artisan" as const,
    title: "Find an artisan",
    badge: "Compare & Choose",
    desc: "Browse verified artisans, compare profiles, ratings and reviews.",
    chips: ["Verified", "Rated", "Trusted"],
    icon: "people" as const,
    color: "#6d3fd1",
  },
];

const APPLIANCE_PROBLEMS = [
  "AC not cooling",
  "AC not turning on",
  "AC leaking",
  "AC making noise",
  "Fridge not cooling",
  "Freezer problem",
  "Washing machine problem",
  "Other",
];

const APPLIANCE_TIPS: Record<string, string> = {
  "AC not cooling": "A few quick things to check: the outdoor unit isn't blocked by debris, the filter isn't clogged, and the thermostat is set below room temperature. If it's still not cooling, it likely needs a technician.",
  "AC not turning on": "Check that the unit is plugged in, the circuit breaker hasn't tripped, and the remote batteries are fresh. If it still won't power on, a technician should take a look.",
  "AC leaking": "Leaking is often a blocked drain pipe or a dirty filter. Turning it off and letting it thaw can help temporarily, but a technician should clear the drain properly.",
  "AC making noise": "Rattling or buzzing usually means a loose part or debris in the unit. It's best not to keep running it — a technician can diagnose it safely.",
  "Fridge not cooling": "Check that the vents inside aren't blocked and the door seal is closing properly. If it's still warm after a few hours, it likely needs repair.",
  "Freezer problem": "Check for ice buildup blocking the vents and make sure the door seals tightly. Ongoing issues usually need a technician.",
  "Washing machine problem": "Check the power supply, water inlet, and that it isn't overloaded. Persistent issues are best handled by a technician.",
  "Other": "Tell me a bit more about what's happening and I'll try to point you in the right direction.",
};

function nowLabel() {
  return new Date().toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
}

// The opening greeting. Used for the initial state AND by "Start over" so
// both always produce the exact same opening screen.
function makeSeedMessage(): ChatMessage {
  return {
    id: "seed",
    from: "ai",
    kind: "text",
    text: "Hi! What do you need help with today?\n\nI can help you find the right person for the right service in your area. Just tap what you need or type it below.",
    time: nowLabel(),
  };
}

const photoUrl = (p?: string | null) =>
  !p ? null : p.startsWith("http") ? p : `https://zuno.ng${p}`;

export default function ZunoAIChat({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { categories, flatServices, cities, loading: catalogLoading } = useZunoCatalog();

  // Full category coverage: matchCategory() runs against this everywhere
  // in this file, never raw flatServices. Live catalog data is the single
  // source of truth once loaded; ZUNO_ALL_SERVICES is only a safety net
  // before any live data has arrived (e.g. the very first render).
  const matchServices = useMemo(() => {
    if (flatServices.length > 0) {
      return flatServices.map(s => ({ name: s.name, emoji: s.emoji }));
    }
    return ZUNO_ALL_SERVICES;
  }, [flatServices]);

  const [convState, setConvState] = useState<ConversationState>(createInitialState());
  const [messages, setMessages] = useState<ChatMessage[]>(() => [makeSeedMessage()]);
  const [input, setInput] = useState("");
  const [aiThinking, setAiThinking] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const [pendingQuickReplies, setPendingQuickReplies] = useState<string[] | null>(null);
  const [activeFlow, setActiveFlow] = useState<ActiveFlow>(null);
  const [picker, setPicker] = useState<PickerState>(null);
  const [expandedProfileId, setExpandedProfileId] = useState<number | null>(null);

  // Bumped by "Start over". Any search/reply that started BEFORE a reset
  // compares its captured epoch against this and quietly drops itself, so
  // a slow network response can't drop old results into the fresh screen.
  const epochRef = useRef(0);

  // Retained independently of activeFlow (cleared to null on a successful
  // Smart Match) so the Refresh pill can re-run the exact same scan later.
  const [lastSmartMatchSearch, setLastSmartMatchSearch] = useState<
    { location: string; service: PickedService; expanded: boolean } | null
  >(null);

  const [contactStage, setContactStage] = useState<ContactStage>("none");
  const [streetAddress, setStreetAddress] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);

  const sessionRef = useRef<{ name?: string; phone?: string } | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(SESSION_KEY);
        if (!stored) return;
        const parsed = JSON.parse(stored);
        sessionRef.current = { name: parsed.display_name, phone: parsed.phone };
        if (parsed.phone) setContactPhone(parsed.phone);
        if (parsed.display_name) setContactName(parsed.display_name);
      } catch {}
    })();
  }, []);

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const showEvt = Platform.OS === "android" ? "keyboardDidShow" : "keyboardWillShow";
    const hideEvt = Platform.OS === "android" ? "keyboardDidHide" : "keyboardWillHide";
    const showSub = Keyboard.addListener(showEvt, e => setKeyboardHeight(e.endCoordinates?.height ?? 0));
    const hideSub = Keyboard.addListener(hideEvt, () => setKeyboardHeight(0));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setGpsCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      } catch {}
    })();
  }, []);

  // scrollRef points at the FlatList — its imperative API (scrollToEnd({
  // animated })) matches the ScrollView it replaced, so every call site
  // below is unchanged from before the virtualization fix.
  const scrollRef = useRef<FlatList<ChatMessage>>(null);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [showNewPill, setShowNewPill] = useState(false);

  const scrollToEnd = (animated = true) => {
    scrollRef.current?.scrollToEnd({ animated });
    setShowNewPill(false);
  };

  const onScroll = (e: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const near = distanceFromBottom < 80;
    setIsNearBottom(near);
    if (near) setShowNewPill(false);
  };

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (isNearBottom || last?.from === "user") {
      setTimeout(() => scrollToEnd(true), 60);
    } else if (last?.from === "ai") {
      setShowNewPill(true);
    }
  }, [messages, aiThinking]);

  const addMessage = (from: "user" | "ai", text: string) => {
    setMessages(prev => [...prev, { id: `${Date.now()}_${from}_${Math.random()}`, from, kind: "text", text, time: nowLabel() }]);
  };

  const addCardsMessage = (artisans: ArtisanResult[], mode: "smart_match" | "find_artisan", bestMatch: boolean) => {
    setMessages(prev => [...prev, {
      id: `${Date.now()}_cards_${Math.random()}`,
      from: "ai",
      kind: "cards",
      artisans,
      mode,
      bestMatchId: bestMatch && artisans.length ? artisans[0].id : null,
      time: nowLabel(),
    }]);
  };

  const addNoResultsMessage = (canExpand: boolean) => {
    setMessages(prev => [...prev, {
      id: `${Date.now()}_noresults_${Math.random()}`,
      from: "ai",
      kind: "no_results",
      canExpand,
      time: nowLabel(),
    }]);
  };

  const replyAsAI = (text: string, after = 450, quickReplies?: string[]) => {
    const epoch = epochRef.current;
    setAiThinking(true);
    setPendingQuickReplies(null);
    setTimeout(() => {
      if (epoch !== epochRef.current) return; // user tapped Start over meanwhile
      setAiThinking(false);
      addMessage("ai", text);
      if (quickReplies && quickReplies.length) setPendingQuickReplies(quickReplies);
    }, after);
  };

  const handOffToPostJob = (address: string, name: string, phone: string) => {
    setHandingOff(true);
    setContactPhone(phone);
    const payload: any = buildJobPayload(convState, { name, phone }, gpsCoords, address);
    replyAsAI("Got it — opening Post Job to find artisans near you now...", 350);
    setTimeout(() => {
      router.replace({
        pathname: "/post",
        params: {
          category: payload.service || payload.category || "",
          location: payload.location || address || "",
          lga: payload.lga || "",
          title: payload.title || "",
          description: payload.description || "",
          budget: String(payload.budget ?? ""),
          name: payload.name || payload.client_name || name || "",
          phone: payload.phone || payload.client_phone || phone || "",
          autoPost: "1",
        },
      });
    }, 900);
  };

  // ── Start over: back to the exact opening screen with the 4 cards ──────
  const handleStartOver = () => {
    if (handingOff) return;
    epochRef.current += 1; // invalidate any in-flight search / reply
    Keyboard.dismiss();
    setMessages([makeSeedMessage()]);
    setConvState(createInitialState());
    setInput("");
    setAiThinking(false);
    setPendingQuickReplies(null);
    setActiveFlow(null);
    setPicker(null);
    setExpandedProfileId(null);
    setLastSmartMatchSearch(null);
    setContactStage("none");
    setStreetAddress("");
    setShowNewPill(false);
    setIsNearBottom(true);
    // Back to the very top so the four cards are shown from the start.
    setTimeout(() => scrollRef.current?.scrollToOffset({ offset: 0, animated: false }), 80);
  };

  // ── Header back button: steps back through the picker before closing ───
  const handleHeaderBack = () => {
    if (!picker) { onClose(); return; }
    if (picker.stage === "location") {
      if (picker.categorySlug) { setPicker({ ...picker, stage: "service" }); return; }
      setPicker(null); // entered directly at "location" (Appliance Help handoff) — cancel
      return;
    }
    if (picker.stage === "service") { setPicker({ ...picker, stage: "category", categorySlug: null }); return; }
    setPicker(null);
  };

  const handleCardPress = (key: (typeof MENU_CARDS)[number]["key"]) => {
    if (catalogLoading) {
      replyAsAI("Just a second, still loading services...");
      return;
    }
    setContactStage("none");
    if (key === "post_job") return handlePostJob();
    if (key === "smart_match") return handleFindNearby();
    if (key === "appliance_help") return handleApplianceHelp();
    return handleFindArtisan();
  };

  const handlePostJob = () => {
    addMessage("user", "Post a job");
    setActiveFlow(null);
    setConvState(createInitialState());
    replyAsAI("Tell me what you need help with and I'll help you post the job.");
  };

  // Opens the tap-only category -> service -> location picker instead of
  // asking in chat. No message is added to the chat here — the picker
  // fully replaces the chat body until a location is picked, at which
  // point the scan results appear in the chat as before.
  const handleFindNearby = () => {
    setActiveFlow(null);
    setPicker({ kind: "smart_match", stage: "category", categorySlug: null, service: null });
  };

  const handleApplianceHelp = () => {
    addMessage("user", "AC / appliance help");
    setActiveFlow({ kind: "appliance", stage: "need_problem", problem: null });
    replyAsAI("What seems to be wrong?", 450, APPLIANCE_PROBLEMS);
  };

  const handleFindArtisan = () => {
    setActiveFlow(null);
    setPicker({ kind: "find_artisan", stage: "category", categorySlug: null, service: null });
  };

  // ── Picker selection handlers ───────────────────────────────────────────
  const handlePickerCategory = (slug: string) => {
    if (!picker) return;
    setPicker({ ...picker, stage: "service", categorySlug: slug });
  };

  const handlePickerService = (svc: PickedService) => {
    if (!picker) return;
    setPicker({ ...picker, stage: "location", service: svc });
  };

  const handlePickerLocation = (loc: string) => {
    if (!picker) return;
    const kind = picker.kind;
    const svc = picker.service;
    if (!svc) return;
    setPicker(null);
    if (kind === "smart_match") runSmartMatchSearch(loc, svc, false);
    else runFindArtisanSearch(svc, loc);
  };

  // This chat-based branch is still reachable ONLY via the "want to check
  // another service in the same area?" quick-reply chips after a
  // successful Smart Match (which were already tap-only) and via the
  // no-results fallback. The "need_location" stage below is no longer
  // reachable from any entry point since both Smart Match and the
  // Appliance Help handoff now use the picker — left in place as inert,
  // harmless dead code rather than removed, to avoid any risk to the
  // still-live "need_service"/"no_results" branch.
  const handleSmartMatchAnswer = (text: string) => {
    if (!activeFlow || activeFlow.kind !== "smart_match") return;
    if (activeFlow.stage === "need_location") {
      const loc = matchLocation(text, cities) || text;
      setActiveFlow({ ...activeFlow, stage: "need_service", location: loc });
      replyAsAI(`Got it — ${loc}. What service do you need?`, 450, POPULAR_SERVICE_CHIPS);
      return;
    }
    if (activeFlow.stage === "need_service" || activeFlow.stage === "no_results") {
      const matched = matchCategory(text, matchServices);
      if (!matched) {
        replyAsAI("Sorry, I didn't catch that service — could you name it again? (e.g. \"AC repair\", \"Plumber\")");
        return;
      }
      const service: PickedService = { name: matched.name, emoji: matched.emoji };
      setActiveFlow({ ...activeFlow, service });
      runSmartMatchSearch(activeFlow.location!, service, false);
      return;
    }
  };

  const runSmartMatchSearch = async (location: string, service: PickedService, expanded: boolean) => {
    const epoch = epochRef.current;
    setLastSmartMatchSearch({ location, service, expanded });
    addMessage("ai", `🔎 Scanning ${expanded ? "all of Lagos" : location}...\nFinding available ${service.name.toLowerCase()}s nearby...`);
    try {
      const params = new URLSearchParams({ limit: "20", category: service.name });
      if (!expanded) params.set("lga", location);
      const res = await fetch(`${API}/artisan/list?${params.toString()}`);
      const data = await res.json();
      if (epoch !== epochRef.current) return; // user tapped Start over meanwhile
      const all: ArtisanResult[] = Array.isArray(data.artisans) ? data.artisans : [];
      const online = all
        .filter(a => a.is_available === 1)
        .sort((a, b) => parseFloat(String(b.rating || 0)) - parseFloat(String(a.rating || 0)));

      setTimeout(() => {
        if (epoch !== epochRef.current) return;
        if (!online.length) {
          addMessage("ai", expanded
            ? `I checked wider Lagos, but I still couldn't find an available ${service.name.toLowerCase()} right now.`
            : `I checked ${location}, but I couldn't find an available ${service.name.toLowerCase()} right now.\nNearby technicians may currently be busy.`);
          addNoResultsMessage(!expanded);
          setActiveFlow({ kind: "smart_match", stage: "no_results", location, service });
        } else {
          addMessage("ai", `Found ${online.length} available ${service.name.toLowerCase()}${online.length > 1 ? "s" : ""} near you.`);
          addCardsMessage(online, "smart_match", true);
          // Keep Smart Match context alive instead of resetting to null.
          // The location stays remembered so the NEXT category the user
          // taps/types goes straight into another live scan of the SAME
          // area via the tap-only quick-reply chips below.
          setActiveFlow({ kind: "smart_match", stage: "need_service", location, service: null });
          replyAsAI(`Want to check another service in ${location}?`, 500, POPULAR_SERVICE_CHIPS);
        }
      }, 900);
    } catch {
      setTimeout(() => {
        if (epoch !== epochRef.current) return;
        addMessage("ai", "Sorry, I had trouble searching just now. Please try again.");
        setActiveFlow(null);
      }, 500);
    }
  };

  const handleExpandSearch = () => {
    if (activeFlow?.kind !== "smart_match" || !activeFlow.service || !activeFlow.location) return;
    addMessage("user", "Expand Search");
    runSmartMatchSearch(activeFlow.location, activeFlow.service, true);
  };

  const handleRefreshSmartMatch = () => {
    if (!lastSmartMatchSearch || handingOff) return;
    addMessage("user", "Refresh");
    runSmartMatchSearch(lastSmartMatchSearch.location, lastSmartMatchSearch.service, lastSmartMatchSearch.expanded);
  };

  const handleNoResultsPostJob = () => handlePostJob();

  const handleNotifyMe = () => {
    addMessage("user", "Notify Me");
    setActiveFlow(null);
    replyAsAI("Got it — we'll let you know as soon as someone becomes available in your area.");
  };

  const handleApplianceAnswer = (text: string) => {
    if (!activeFlow || activeFlow.kind !== "appliance") return;
    if (activeFlow.stage === "need_problem") {
      const lower = text.toLowerCase();
      const matched = APPLIANCE_PROBLEMS.find(p => lower.includes(p.toLowerCase())) || "Other";
      setActiveFlow({ kind: "appliance", stage: "awaiting_find_technician", problem: matched });
      const tip = APPLIANCE_TIPS[matched] || APPLIANCE_TIPS.Other;
      replyAsAI(`${tip}\n\nWould you like me to find an available technician near you?`, 500, ["Find Technician", "Not now"]);
      return;
    }
    if (activeFlow.stage === "awaiting_find_technician") {
      if (/find|yes|technician/i.test(text)) {
        return startApplianceTechnicianSearch(activeFlow.problem || "Other");
      }
      setActiveFlow(null);
      replyAsAI("No problem — let me know if you need anything else.");
      return;
    }
  };

  // Hands off into the LOCATION-ONLY picker (service already inferred from
  // the appliance problem, so category/service steps are skipped).
  const startApplianceTechnicianSearch = (problem: string) => {
    const lower = problem.toLowerCase();
    const searchPhrase = lower.includes("ac") ? "AC repair"
      : lower.includes("fridge") || lower.includes("freezer") ? "fridge repair"
      : lower.includes("washing") ? "appliance repair"
      : "appliance repair";
    const matched = matchCategory(searchPhrase, matchServices);
    const service: PickedService = matched ? { name: matched.name, emoji: matched.emoji } : { name: "AC Technician", emoji: "❄️" };
    setActiveFlow(null);
    setPicker({ kind: "smart_match", stage: "location", categorySlug: null, service });
  };

  // No longer reachable from any entry point (Find an Artisan now opens
  // the picker directly) — left in place as inert dead code, same
  // reasoning as handleSmartMatchAnswer's "need_location" stage above.
  const handleFindArtisanAnswer = (text: string) => {
    if (!activeFlow || activeFlow.kind !== "find_artisan") return;
    if (activeFlow.stage === "need_service") {
      const matched = matchCategory(text, matchServices);
      if (!matched) {
        replyAsAI("Sorry, could you name the profession again? (e.g. \"Electrician\", \"Painter\")");
        return;
      }
      const service: PickedService = { name: matched.name, emoji: matched.emoji };
      setActiveFlow({ ...activeFlow, stage: "need_location", service });
      replyAsAI(`Got it — ${service.emoji} ${service.name}. Which area are you in?`);
      return;
    }
    if (activeFlow.stage === "need_location") {
      const loc = matchLocation(text, cities) || text;
      runFindArtisanSearch(activeFlow.service!, loc);
      return;
    }
  };

  const runFindArtisanSearch = async (service: PickedService, location: string) => {
    const epoch = epochRef.current;
    addMessage("ai", `Browsing ${service.name.toLowerCase()}s in ${location}...`);
    try {
      const params = new URLSearchParams({ limit: "20", category: service.name, lga: location });
      const res = await fetch(`${API}/artisan/list?${params.toString()}`);
      const data = await res.json();
      if (epoch !== epochRef.current) return; // user tapped Start over meanwhile
      const all: ArtisanResult[] = Array.isArray(data.artisans) ? data.artisans : [];

      setTimeout(() => {
        if (epoch !== epochRef.current) return;
        if (!all.length) {
          addMessage("ai", `I couldn't find any ${service.name.toLowerCase()}s in ${location} yet.`);
          addNoResultsMessage(false);
        } else {
          addMessage("ai", `Found ${all.length} ${service.name.toLowerCase()}${all.length > 1 ? "s" : ""} in ${location}.`);
          addCardsMessage(all, "find_artisan", false);
        }
        setActiveFlow(null);
      }, 700);
    } catch {
      setTimeout(() => {
        if (epoch !== epochRef.current) return;
        addMessage("ai", "Sorry, I had trouble loading artisans just now. Please try again.");
        setActiveFlow(null);
      }, 500);
    }
  };

  const toggleViewProfile = (id: number) => {
    setExpandedProfileId(prev => (prev === id ? null : id));
  };

  const startDirectChat = async (artisan: ArtisanResult) => {
    if (handingOff) return;
    setHandingOff(true);
    try {
      const stored = await AsyncStorage.getItem(SESSION_KEY);
      if (!stored) {
        replyAsAI("Please verify your phone number first to start chatting.");
        setHandingOff(false);
        return;
      }
      const { token } = JSON.parse(stored);
      const res = await fetch(`${API}/guest/conversations/direct`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ artisan_id: artisan.id }),
      });
      const data = await res.json();
      setHandingOff(false);
      if (data.success && data.conversation) {
        pushToChat(router, {
          public_id: data.conversation.public_id,
          job_id: data.conversation.job_id,
          artisan_name: artisan.full_name,
          profile_photo: artisan.profile_photo,
        });
      } else {
        replyAsAI("Sorry, I couldn't start that chat. Please try again.");
      }
    } catch {
      setHandingOff(false);
      replyAsAI("Sorry, something went wrong connecting you to chat.");
    }
  };

  const sendText = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || catalogLoading || handingOff) return;
    setInput("");
    addMessage("user", trimmed);

    if (contactStage !== "none" && contactStage !== "done") {
      handleContactAnswer(trimmed);
      return;
    }

    if (activeFlow?.kind === "smart_match") return handleSmartMatchAnswer(trimmed);
    if (activeFlow?.kind === "appliance") return handleApplianceAnswer(trimmed);
    if (activeFlow?.kind === "find_artisan") return handleFindArtisanAnswer(trimmed);

    const result = processMessage(convState, trimmed, flatServices, cities);
    setConvState(result.state);
    replyAsAI(result.reply, 450, result.quickReplies);

    if (result.state.stage === "ready_to_post") {
      setTimeout(() => {
        setContactStage("address");
        replyAsAI("What's your exact address or street? (e.g. \"15 Admiralty Way, Lekki Phase 1\")", 700);
      }, 500);
    }
  };

  const send = () => sendText(input);

  const handleContactAnswer = (text: string) => {
    if (contactStage === "address") {
      setStreetAddress(text);
      const session = sessionRef.current;
      if (session?.name && session?.phone) {
        setContactStage("done");
        handOffToPostJob(text, session.name, session.phone);
        return;
      }
      setContactStage("name");
      replyAsAI(session?.name ? "And your phone number?" : "What's your name?");
      if (session?.name) {
        setContactStage("phone");
        setContactName(session.name);
      }
      return;
    }
    if (contactStage === "name") {
      setContactName(text);
      setContactStage("phone");
      replyAsAI("And your phone number?");
      return;
    }
    if (contactStage === "phone") {
      setContactStage("done");
      handOffToPostJob(streetAddress, contactName, text);
      return;
    }
  };

  const showSuggestions = messages.length === 1 && contactStage === "none" && !activeFlow;
  const hasText = input.trim().length > 0;
  const bottomSafe = keyboardHeight > 0 ? 12 : Math.max(insets.bottom, 12);

  // "Start over" is shown only once the user has moved past the opening
  // screen, and never while the tap-only picker is open (the picker has
  // its own back arrow).
  const atStart = messages.length === 1 && !activeFlow && contactStage === "none" && !pendingQuickReplies;
  const showStartOver = !picker && !atStart;

  const openSupport = () => {
    router.push({
      pathname: "/support-chat",
      params: { phone: contactPhone || "", location: convState.location ?? "" },
    });
  };

  const renderMessage = ({ item: m }: { item: ChatMessage }) => {
    if (m.kind === "cards") {
      return (
        <ArtisanCardsBlock
          message={m}
          onChat={startDirectChat}
          onViewProfile={toggleViewProfile}
          expandedId={expandedProfileId}
          disabled={handingOff}
          onRefresh={m.mode === "smart_match" ? handleRefreshSmartMatch : undefined}
        />
      );
    }
    if (m.kind === "no_results") {
      return (
        <NoResultsBlock
          message={m}
          onPostJob={handleNoResultsPostJob}
          onExpand={handleExpandSearch}
          onNotify={handleNotifyMe}
        />
      );
    }
    return <Bubble message={m} />;
  };

  return (
    <View style={st.root}>
      <View style={[st.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={handleHeaderBack} style={st.headerBtn} hitSlop={HIT}>
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </TouchableOpacity>
        <View style={st.headerCenter}>
          <View style={st.aiIcon}>
            <Ionicons name="sparkles" size={16} color="#f97316" />
          </View>
          <View style={{ flexShrink: 1 }}>
            <Text style={st.headerTitle}>Ask Zuno</Text>
            <Text style={st.headerSub} numberOfLines={1}>
              {picker
                ? picker.stage === "category" ? "Select a category"
                  : picker.stage === "service" ? "Select a service"
                  : "Select your area"
                : "Your intelligent service assistant"}
            </Text>
          </View>
        </View>
        <View style={st.headerRight}>
          {showStartOver && (
            <TouchableOpacity
              onPress={handleStartOver}
              style={[st.headerBtn, st.headerBtnAccent]}
              hitSlop={HIT}
              disabled={handingOff}
              accessibilityRole="button"
              accessibilityLabel="Start over and go back to the options"
            >
              <Ionicons name="home" size={21} color="#fff" />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={openSupport} style={st.headerBtn} hitSlop={HIT}>
            <Ionicons name="headset-outline" size={19} color="#999" />
          </TouchableOpacity>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {picker ? (
          <View style={st.pickerScreen}>
            {picker.stage === "category" && (
              <CategoryGrid categories={categories as ZunoCategoryLike[]} onSelect={handlePickerCategory} />
            )}
            {picker.stage === "service" && picker.categorySlug && (
              <ServiceGrid
                category={(categories as ZunoCategoryLike[]).find(c => c.slug === picker.categorySlug) ?? null}
                onSelect={handlePickerService}
              />
            )}
            {picker.stage === "location" && picker.service && (
              <LocationSearchPicker cities={cities} onSelect={handlePickerLocation} />
            )}
          </View>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <FlatList
                ref={scrollRef}
                data={messages}
                keyExtractor={m => m.id}
                renderItem={renderMessage}
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 14, paddingBottom: 20 }}
                onScroll={onScroll}
                scrollEventThrottle={100}
                onContentSizeChange={() => { if (isNearBottom) scrollToEnd(false); }}
                keyboardShouldPersistTaps="handled"
                removeClippedSubviews={Platform.OS === "android"}
                initialNumToRender={15}
                maxToRenderPerBatch={10}
                windowSize={7}
                extraData={`${expandedProfileId}-${handingOff}`}
                ListFooterComponent={
                  <>
                    {(aiThinking || handingOff) && <TypingIndicator />}

                    {showSuggestions && !aiThinking && (
                      <View style={st.menuGrid}>
                        {MENU_CARDS.map(item => (
                          <MenuCard key={item.key} item={item} onPress={() => handleCardPress(item.key)} />
                        ))}
                      </View>
                    )}

                    {pendingQuickReplies && !aiThinking && (
                      <View style={st.suggestWrap}>
                        {pendingQuickReplies.map(q => (
                          <TouchableOpacity key={q} style={st.suggestChip} activeOpacity={0.75} onPress={() => sendText(q)}>
                            <Text style={st.suggestTxt}>{q}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </>
                }
              />

              {showNewPill && (
                <TouchableOpacity style={st.newPill} onPress={() => scrollToEnd(true)} activeOpacity={0.9}>
                  <Ionicons name="arrow-down" size={13} color="#fff" />
                  <Text style={st.newPillTxt}>  New response</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={[st.composerWrap, { paddingBottom: bottomSafe }]}>
              <View style={st.composerPill}>
                <TextInput
                  style={st.input}
                  placeholder={catalogLoading ? "Loading..." : "Type a message..."}
                  placeholderTextColor="#666"
                  value={input}
                  onChangeText={setInput}
                  editable={!catalogLoading && !handingOff}
                  onSubmitEditing={send}
                  returnKeyType="send"
                  multiline
                  maxLength={800}
                />
                <TouchableOpacity
                  style={[st.sendBtn, (!hasText || catalogLoading || handingOff) && st.sendBtnDim]}
                  onPress={hasText ? send : () => {}}
                  disabled={catalogLoading || handingOff}
                  activeOpacity={0.8}
                >
                  <Ionicons name={hasText ? "send" : "mic-outline"} size={18} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const HIT = { top: 10, bottom: 10, left: 10, right: 10 };

const Bubble = memo(function Bubble({ message }: { message: TextMsg }) {
  const isUser = message.from === "user";
  return (
    <View style={[st.bubbleRow, isUser && st.bubbleRowMe]}>
      {!isUser && (
        <View style={st.bubbleAiIcon}>
          <Ionicons name="sparkles" size={12} color="#f97316" />
        </View>
      )}
      <View style={{ maxWidth: "80%" }}>
        <View style={[st.bubble, isUser ? st.bubbleMe : st.bubbleAi]}>
          <Text style={[st.bubbleTxt, isUser && st.bubbleTxtMe]}>{message.text}</Text>
        </View>
        <Text style={[st.bubbleTime, isUser && st.bubbleTimeMe]}>{message.time}</Text>
      </View>
    </View>
  );
});

const TypingIndicator = memo(function TypingIndicator() {
  const dots = [useRef(new Animated.Value(0.3)).current, useRef(new Animated.Value(0.3)).current, useRef(new Animated.Value(0.3)).current];

  useEffect(() => {
    const anims = dots.map((d, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 140),
          Animated.timing(d, { toValue: 1, duration: 340, easing: Easing.ease, useNativeDriver: true }),
          Animated.timing(d, { toValue: 0.3, duration: 340, easing: Easing.ease, useNativeDriver: true }),
        ])
      )
    );
    anims.forEach(a => a.start());
    return () => anims.forEach(a => a.stop());
  }, []);

  return (
    <View style={st.bubbleRow}>
      <View style={st.bubbleAiIcon}>
        <Ionicons name="sparkles" size={12} color="#f97316" />
      </View>
      <View style={[st.bubble, st.bubbleAi, st.typingBubble]}>
        {dots.map((d, i) => (
          <Animated.View key={i} style={[st.typingDot, { opacity: d }]} />
        ))}
      </View>
    </View>
  );
});

const MenuCard = memo(function MenuCard({ item, onPress }: { item: (typeof MENU_CARDS)[number]; onPress: () => void }) {
  return (
    <TouchableOpacity style={[st.menuCard, { backgroundColor: item.color }]} activeOpacity={0.88} onPress={onPress}>
      <View style={st.menuCardTopRow}>
        <View style={st.menuCardIconWrap}>
          <Ionicons name={item.icon} size={20} color="#fff" />
        </View>
        <View style={st.menuCardBadge}>
          <Text style={st.menuCardBadgeTxt} numberOfLines={1}>{item.badge}</Text>
        </View>
      </View>
      <Text style={st.menuCardTitle}>{item.title}</Text>
      <Text style={st.menuCardDesc}>{item.desc}</Text>
      <View style={st.menuCardFooter}>
        <Text style={st.menuCardChipTxt} numberOfLines={1}>{item.chips.join("  •  ")}</Text>
        <View style={st.menuCardArrow}>
          <Ionicons name="arrow-forward" size={14} color={item.color} />
        </View>
      </View>
    </TouchableOpacity>
  );
});

// ── Tap-only picker screens ──────────────────────────────────────────────
// Mirror app/post.tsx's Step 1 visual pattern (icon + label + service
// count cards) so the experience feels consistent across the app.

function CategoryGrid({ categories, onSelect }: { categories: ZunoCategoryLike[]; onSelect: (slug: string) => void }) {
  return (
    <ScrollView contentContainerStyle={st.pkGrid} showsVerticalScrollIndicator={false}>
      <Text style={st.pkTitle}>What do you need?</Text>
      <Text style={st.pkSub}>Select a category to continue.</Text>
      <View style={st.pkGridRow}>
        {categories.map(cat => (
          <TouchableOpacity key={cat.slug} style={st.pkCard} onPress={() => onSelect(cat.slug)} activeOpacity={0.85}>
            <Text style={st.pkCardEmoji}>{iconEmoji(cat.icon)}</Text>
            <Text style={st.pkCardLabel}>{cat.label}</Text>
            <Text style={st.pkCardCount}>{(cat.services || []).length} services</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
}

function ServiceGrid({ category, onSelect }: { category: ZunoCategoryLike | null; onSelect: (svc: PickedService) => void }) {
  if (!category) return null;
  return (
    <ScrollView contentContainerStyle={st.pkGrid} showsVerticalScrollIndicator={false}>
      <Text style={st.pkTitle}>{category.label}</Text>
      <Text style={st.pkSub}>Select the exact service you need.</Text>
      <View style={st.pkGridRow}>
        {(category.services || []).map((svc: any, i: number) => (
          <TouchableOpacity
            key={svc.id ?? i}
            style={st.pkCard}
            onPress={() => onSelect({ name: svc.label, emoji: svc.emoji })}
            activeOpacity={0.85}
          >
            <Text style={st.pkCardEmoji}>{svc.emoji}</Text>
            <Text style={st.pkCardLabel}>{svc.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
}

function LocationSearchPicker({ cities, onSelect }: { cities: string[]; onSelect: (loc: string) => void }) {
  const [q, setQ] = useState("");
  const filtered = q.trim()
    ? cities.filter(c => c.toLowerCase().includes(q.trim().toLowerCase()))
    : cities;
  return (
    <View style={{ flex: 1 }}>
      <Text style={st.pkTitle}>Where do you need this?</Text>
      <View style={st.pkSearchBar}>
        <Ionicons name="search" size={16} color="#666" />
        <TextInput
          style={st.pkSearchInput}
          placeholder='Type your area, e.g. "Lekki"'
          placeholderTextColor="#666"
          value={q}
          onChangeText={setQ}
          autoFocus
        />
      </View>
      <ScrollView showsVerticalScrollIndicator={false}>
        {filtered.map(c => (
          <TouchableOpacity key={c} style={st.pkLocRow} onPress={() => onSelect(c)} activeOpacity={0.75}>
            <Ionicons name="location-outline" size={16} color="#f97316" />
            <Text style={st.pkLocRowTxt}>{c}</Text>
          </TouchableOpacity>
        ))}
        {filtered.length === 0 && <Text style={st.pkNoMatch}>No matching area — try a different spelling.</Text>}
      </ScrollView>
    </View>
  );
}

const ArtisanCardsBlock = memo(function ArtisanCardsBlock({ message, onChat, onViewProfile, expandedId, disabled, onRefresh }: {
  message: CardsMsg;
  onChat: (a: ArtisanResult) => void;
  onViewProfile: (id: number) => void;
  expandedId: number | null;
  disabled: boolean;
  onRefresh?: () => void;
}) {
  return (
    <View style={st.cardsBlock}>
      {message.mode === "smart_match" && onRefresh && (
        <TouchableOpacity style={st.refreshPill} onPress={onRefresh} activeOpacity={0.8} disabled={disabled}>
          <Ionicons name="refresh" size={14} color="#f97316" />
          <Text style={st.refreshPillTxt}>Refresh — check for newly online artisans</Text>
        </TouchableOpacity>
      )}
      {message.artisans.map(a => {
        const isBest = message.bestMatchId === a.id;
        const isExpanded = expandedId === a.id;
        const rating = a.rating && parseFloat(String(a.rating)) > 0 ? parseFloat(String(a.rating)).toFixed(1) : null;
        const uri = photoUrl(a.profile_photo);
        const isFeatured = !!a.subscription_plan && a.subscription_plan !== "basic";
        return (
          <View key={a.id} style={[st.artisanCard, isBest && st.artisanCardBest]}>
            {isBest && (
              <View style={st.bestBadge}>
                <Text style={st.bestBadgeTxt}>🏆 BEST MATCH</Text>
              </View>
            )}
            <View style={st.artisanCardTop}>
              {uri ? (
                <Image source={{ uri }} style={st.artisanAvatar} resizeMethod="resize" />
              ) : (
                <View style={[st.artisanAvatar, st.artisanAvatarFallback]}>
                  <Ionicons name="person" size={20} color="#fff" />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <View style={st.artisanNameRow}>
                  <Text style={st.artisanName} numberOfLines={1}>{a.full_name}</Text>
                  {a.is_available === 1 && <View style={st.onlineDot} />}
                </View>
                <Text style={st.artisanTrade}>{a.category}</Text>
                <View style={st.artisanMetaRow}>
                  {rating && <Text style={st.artisanMeta}>⭐ {rating}</Text>}
                  {!!a.lga && <Text style={st.artisanMeta}>📍 {a.lga}</Text>}
                </View>
              </View>
            </View>

            {isExpanded && (
              <View style={st.artisanExpanded}>
                <Text style={st.artisanExpandedTxt}>
                  {a.is_available === 1 ? "🟢 Online now" : "⚪ Currently offline"}
                  {isFeatured ? " · 🌟 Featured artisan" : ""}
                </Text>
              </View>
            )}

            <View style={st.artisanBtnRow}>
              <TouchableOpacity style={st.artisanBtnSecondary} onPress={() => onViewProfile(a.id)} activeOpacity={0.8}>
                <Text style={st.artisanBtnSecondaryTxt}>{isExpanded ? "Hide" : "View Profile"}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[st.artisanBtnPrimary, disabled && st.artisanBtnPrimaryDim]}
                onPress={() => onChat(a)}
                activeOpacity={0.85}
                disabled={disabled}
              >
                <Ionicons name="chatbubble" size={13} color="#fff" />
                <Text style={st.artisanBtnPrimaryTxt}>  Chat Now</Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );
});

const NoResultsBlock = memo(function NoResultsBlock({ message, onPostJob, onExpand, onNotify }: {
  message: NoResultsMsg;
  onPostJob: () => void;
  onExpand: () => void;
  onNotify: () => void;
}) {
  return (
    <View style={st.noResultsWrap}>
      <TouchableOpacity style={st.noResultsBtnPrimary} onPress={onPostJob} activeOpacity={0.85}>
        <Text style={st.noResultsBtnPrimaryTxt}>Post a Job</Text>
      </TouchableOpacity>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
        {message.canExpand && (
          <TouchableOpacity style={st.noResultsBtnSecondary} onPress={onExpand} activeOpacity={0.8}>
            <Text style={st.noResultsBtnSecondaryTxt}>Expand Search</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={st.noResultsBtnSecondary} onPress={onNotify} activeOpacity={0.8}>
          <Text style={st.noResultsBtnSecondaryTxt}>Notify Me</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
});

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0a0a0a" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#1c1c1c",
    backgroundColor: "#0a0a0a",
  },
  headerBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: "#141414" },
  headerBtnAccent: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#f97316" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerCenter: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  aiIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(249,115,22,0.14)", alignItems: "center", justifyContent: "center" },
  headerTitle: { color: "#fff", fontSize: 15.5, fontWeight: "800" },
  headerSub: { color: "#7a7a7a", fontSize: 11.5, marginTop: 1 },

  bubbleRow: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginBottom: 14 },
  bubbleRowMe: { justifyContent: "flex-end" },
  bubbleAiIcon: { width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(249,115,22,0.14)", alignItems: "center", justifyContent: "center", marginBottom: 16 },
  bubble: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMe: { backgroundColor: "#f97316", borderBottomRightRadius: 4 },
  bubbleAi: { backgroundColor: "#161616", borderWidth: 1, borderColor: "#232323", borderBottomLeftRadius: 4 },
  bubbleTxt: { color: "#e8e8e8", fontSize: 14.5, lineHeight: 21 },
  bubbleTxtMe: { color: "#fff" },
  bubbleTime: { color: "#555", fontSize: 10.5, marginTop: 4, marginLeft: 2 },
  bubbleTimeMe: { textAlign: "right", marginRight: 2 },

  typingBubble: { flexDirection: "row", gap: 4, paddingVertical: 13 },
  typingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#f97316" },

  suggestWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6, marginLeft: 30, marginBottom: 14 },
  suggestChip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424", borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9 },
  suggestTxt: { color: "#ccc", fontSize: 12.5, fontWeight: "600" },

  newPill: { position: "absolute", bottom: 10, alignSelf: "center", flexDirection: "row", alignItems: "center", backgroundColor: "#f97316", borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, elevation: 6, shadowColor: "#f97316", shadowOpacity: 0.4, shadowRadius: 8 },
  newPillTxt: { color: "#fff", fontSize: 12.5, fontWeight: "800" },

  composerWrap: { paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: "#1c1c1c", backgroundColor: "#0a0a0a" },
  composerPill: { flexDirection: "row", alignItems: "flex-end", backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424", borderRadius: 24, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, gap: 8 },
  input: { flex: 1, color: "#fff", fontSize: 14.5, maxHeight: 110, paddingVertical: 8 },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" },
  sendBtnDim: { backgroundColor: "#3a2a1a" },

  menuGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginTop: 6 },
  menuCard: { width: "48.5%", borderRadius: 16, padding: 13, marginBottom: 10, minHeight: 172, justifyContent: "space-between" },
  menuCardTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 },
  menuCardIconWrap: { width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.22)", alignItems: "center", justifyContent: "center" },
  menuCardBadge: { backgroundColor: "rgba(0,0,0,0.24)", borderRadius: 20, paddingHorizontal: 8, paddingVertical: 4, maxWidth: "60%" },
  menuCardBadgeTxt: { color: "#fff", fontSize: 8.5, fontWeight: "800" },
  menuCardTitle: { color: "#fff", fontSize: 15.5, fontWeight: "900", marginBottom: 6, lineHeight: 19 },
  menuCardDesc: { color: "rgba(255,255,255,0.92)", fontSize: 10.5, lineHeight: 14.5, marginBottom: 8, flex: 1 },
  menuCardFooter: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  menuCardChipTxt: { color: "rgba(255,255,255,0.85)", fontSize: 8, fontWeight: "700", flex: 1, marginRight: 6 },
  menuCardArrow: { width: 24, height: 24, borderRadius: 12, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },

  cardsBlock: { marginLeft: 30, marginBottom: 14, gap: 10 },
  refreshPill: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: "rgba(249,115,22,0.1)", borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, marginBottom: 2, borderWidth: 1, borderColor: "rgba(249,115,22,0.25)" },
  refreshPillTxt: { color: "#f97316", fontSize: 11.5, fontWeight: "700" },
  artisanCard: { backgroundColor: "#141414", borderWidth: 1, borderColor: "#242424", borderRadius: 14, padding: 12 },
  artisanCardBest: { borderColor: "#f97316", borderWidth: 1.5 },
  bestBadge: { alignSelf: "flex-start", backgroundColor: "rgba(249,115,22,0.16)", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 8 },
  bestBadgeTxt: { color: "#f97316", fontSize: 10, fontWeight: "800" },
  artisanCardTop: { flexDirection: "row", gap: 10 },
  artisanAvatar: { width: 44, height: 44, borderRadius: 22 },
  artisanAvatarFallback: { backgroundColor: "#333", alignItems: "center", justifyContent: "center" },
  artisanNameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  artisanName: { color: "#fff", fontWeight: "800", fontSize: 13.5, flexShrink: 1 },
  onlineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#22c55e" },
  artisanTrade: { color: "#f97316", fontSize: 11.5, fontWeight: "600", marginTop: 1 },
  artisanMetaRow: { flexDirection: "row", gap: 10, marginTop: 3 },
  artisanMeta: { color: "#999", fontSize: 11 },
  artisanExpanded: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: "#232323" },
  artisanExpandedTxt: { color: "#aaa", fontSize: 11.5 },
  artisanBtnRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  artisanBtnSecondary: { flex: 1, borderWidth: 1, borderColor: "#333", borderRadius: 10, paddingVertical: 9, alignItems: "center" },
  artisanBtnSecondaryTxt: { color: "#ccc", fontSize: 12, fontWeight: "700" },
  artisanBtnPrimary: { flex: 1, flexDirection: "row", backgroundColor: "#f97316", borderRadius: 10, paddingVertical: 9, alignItems: "center", justifyContent: "center" },
  artisanBtnPrimaryDim: { backgroundColor: "#3a2a1a" },
  artisanBtnPrimaryTxt: { color: "#fff", fontSize: 12, fontWeight: "800" },

  noResultsWrap: { marginLeft: 30, marginBottom: 14 },
  noResultsBtnPrimary: { backgroundColor: "#f97316", borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  noResultsBtnPrimaryTxt: { color: "#fff", fontWeight: "800", fontSize: 13.5 },
  noResultsBtnSecondary: { flex: 1, borderWidth: 1, borderColor: "#333", borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  noResultsBtnSecondaryTxt: { color: "#ccc", fontWeight: "700", fontSize: 12.5 },

  // ── Tap-only picker screens ───────────────────────────────────────────
  pickerScreen: { flex: 1, padding: 14 },
  pkGrid: { paddingBottom: 30 },
  pkTitle: { color: "#fff", fontSize: 21, fontWeight: "900", marginBottom: 4 },
  pkSub: { color: "#666", fontSize: 13, marginBottom: 18 },
  pkGridRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  pkCard: { width: "31%", backgroundColor: "#141414", borderRadius: 14, paddingVertical: 18, paddingHorizontal: 6, alignItems: "center", borderWidth: 1, borderColor: "#242424", marginBottom: 10 },
  pkCardEmoji: { fontSize: 28, marginBottom: 8 },
  pkCardLabel: { color: "#fff", fontSize: 12, textAlign: "center", fontWeight: "800" },
  pkCardCount: { color: "#555", fontSize: 10, marginTop: 3 },
  pkSearchBar: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#141414", borderRadius: 12, borderWidth: 1, borderColor: "#242424", paddingHorizontal: 14, paddingVertical: 12, marginBottom: 10 },
  pkSearchInput: { flex: 1, color: "#fff", fontSize: 14.5 },
  pkLocRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#1c1c1c" },
  pkLocRowTxt: { color: "#fff", fontSize: 15, fontWeight: "600" },
  pkNoMatch: { color: "#555", fontSize: 13, textAlign: "center", marginTop: 30 },
});