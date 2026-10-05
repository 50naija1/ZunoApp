import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";

const API = "https://zuno.ng/api";
const CACHE_KEY = "zuno_catalog_cache_v1";

export type ZunoService = {
  id: number;
  slug: string;
  label: string;
  emoji: string;
  service_type: "home_service" | "provider_location" | "either";
};

export type ZunoCategory = {
  slug: string;
  label: string;
  icon: string;
  services: ZunoService[];
};

export type ZunoCity = { id: number; slug: string; name: string };
export type ZunoState = { id: number; slug: string; name: string; cities: ZunoCity[] };

// Small safety-net fallback in case the network call fails and there's
// nothing cached yet (e.g. very first app launch with no connection).
const FALLBACK_CATEGORIES: ZunoCategory[] = [
  {
    slug: "home_repairs", label: "Home Repairs & Maintenance", icon: "hammer",
    services: [
      { id: 1, slug: "ac-technician-jobs", label: "AC Technician", emoji: "❄️", service_type: "home_service" },
      { id: 2, slug: "electrician-jobs", label: "Electrician", emoji: "🔌", service_type: "home_service" },
      { id: 3, slug: "plumber-jobs", label: "Plumber", emoji: "🔧", service_type: "home_service" },
    ],
  },
];
const FALLBACK_CITIES = ["Lekki", "Victoria Island", "Ikeja", "Surulere", "Yaba", "Ajah", "Ikoyi", "Other"];

// Canonical, hand-maintained full service list (~40 items). This used to be
// duplicated by hand in app/(tabs)/post.tsx (as SERVICES) and in
// screens/ZunoAI/ZunoAIChat.tsx (as ZUNO_ALL_SERVICES) — two copies of the
// same data that could silently drift apart. It lives here now since this
// is the shared catalog module both screens already depend on; both files
// should import ZUNO_ALL_SERVICES from here instead of defining their own.
export const ZUNO_ALL_SERVICES: { emoji: string; name: string }[] = [
  { emoji: "❄️", name: "AC Technician" },
  { emoji: "🔌", name: "Electrician" },
  { emoji: "🔧", name: "Plumber" },
  { emoji: "🧹", name: "Cleaner" },
  { emoji: "🪵", name: "Carpenter" },
  { emoji: "🎨", name: "Painter" },
  { emoji: "🚿", name: "Tiler" },
  { emoji: "🐛", name: "Fumigation" },
  { emoji: "🔒", name: "Locksmith" },
  { emoji: "📺", name: "Electronics" },
  { emoji: "🌿", name: "Gardener" },
  { emoji: "🚗", name: "Auto Mechanic" },
  { emoji: "⚙️", name: "Welder" },
 { emoji: "⚡", name: "Generator Repair" },
  { emoji: "🫧", name: "Washing Machine Repair" },
  { emoji: "🧊", name: "Refrigerator Repair" },
  { emoji: "📡", name: "TV Mounting" },
  { emoji: "📦", name: "Microwave" },
  { emoji: "💧", name: "Borehole / Water" },
  { emoji: "📷", name: "CCTV / Security" },
  { emoji: "🏠", name: "Roof Repair" },
  { emoji: "🔋", name: "Inverter / Solar" },
  { emoji: "🏗️", name: "POP Ceiling" },
  { emoji: "🧱", name: "Masonry" },
  { emoji: "🪟", name: "Aluminium & Glass" },
  { emoji: "🛋️", name: "Interior Decor" },
  { emoji: "📦", name: "Moving & Relocation" },
  { emoji: "📶", name: "Networking / Wi-Fi" },
  { emoji: "🪑", name: "Upholstery" },
  { emoji: "🧵", name: "Tailoring" },
  { emoji: "💄", name: "Makeup Artist" },
  { emoji: "💇", name: "Hair / Barber" },
  { emoji: "🎉", name: "Event Decorator" },
  { emoji: "📸", name: "Photography" },
  { emoji: "🎥", name: "Videography" },
  { emoji: "🍽️", name: "Catering" },
  { emoji: "📚", name: "Tutoring" },
  { emoji: "💻", name: "Computer & Phone" },
  { emoji: "🏢", name: "Office Cleaning" },
  { emoji: "🔌", name: "Appliance Install" },
  { emoji: "🛠️", name: "Other" },
];

const ICON_EMOJI_MAP: Record<string, string> = {
  snowflake: "❄️", hammer: "🔨", droplet: "💧", scissors: "✂️", spa: "💆",
  bolt: "⚡", washer: "🫧", "graduation-cap": "🎓", fridge: "🧊", car: "🚗",
  broom: "🧹", party: "🎉", users: "👥", laptop: "💻", shirt: "👕", home: "🏠",
};
export const iconEmoji = (name: string) => ICON_EMOJI_MAP[name] || "🗂️";

export function useZunoCatalog() {
  const [categories, setCategories] = useState<ZunoCategory[]>(FALLBACK_CATEGORIES);
  const [cities, setCities] = useState<string[]>(FALLBACK_CITIES);
  const [loading, setLoading] = useState(true);
  const [loadedFromCache, setLoadedFromCache] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const cached = await AsyncStorage.getItem(CACHE_KEY);
        if (cached && !cancelled) {
          const parsed = JSON.parse(cached);
          if (parsed.categories?.length) setCategories(parsed.categories);
          if (parsed.cities?.length) setCities(parsed.cities);
          setLoadedFromCache(true);
        }
      } catch {}

      try {
        const [catRes, locRes] = await Promise.all([
          fetch(`${API}/service-categories`),
          fetch(`${API}/locations`),
        ]);
        const catData = await catRes.json();
        const locData = await locRes.json();

        if (cancelled) return;

        let freshCategories = categories;
        let freshCities = cities;

        if (catData.success && Array.isArray(catData.categories)) {
          freshCategories = catData.categories;
          setCategories(freshCategories);
        }
        if (locData.success && Array.isArray(locData.states) && locData.states.length) {
          const lagos = locData.states.find((s: ZunoState) => s.slug === "lagos") || locData.states[0];
          freshCities = (lagos.cities || []).map((c: ZunoCity) => c.name);
          freshCities.push("Other");
          setCities(freshCities);
        }

        AsyncStorage.setItem(CACHE_KEY, JSON.stringify({
          categories: freshCategories, cities: freshCities,
        })).catch(() => {});
      } catch (e) {
        console.warn("[useZunoCatalog] fetch failed, using cache/fallback:", e);
      }
      if (!cancelled) setLoading(false);
    })();

    return () => { cancelled = true; };
  }, []);

  const flatServices = useMemo(
    () => categories.flatMap(c =>
      (c.services || []).map(s => ({ emoji: s.emoji, name: s.label, categorySlug: c.slug }))
    ),
    [categories]
  );

  return { categories, cities, flatServices, loading, loadedFromCache };
}