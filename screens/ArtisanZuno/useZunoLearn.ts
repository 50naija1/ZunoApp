import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

export const SITE = "https://zuno.ng";
export const ZUNO_AI_API = `${SITE}/api/zuno-ai`;

export type ZunoItem = {
  id: number; parent_id: number | null; content_type: string;
  title: string; slug: string; subtitle?: string | null;
  short_description?: string | null; description?: string | null;
  steps?: any; safety_notice?: string | null;
  icon?: string | null; icon_url?: string | null;
  banner_url?: string | null; banner_title?: string | null;
  banner_description?: string | null; thumbnail_url?: string | null;
  video_url?: string | null; audio_url?: string | null;
  price: string; currency: string; price_text?: string | null;
  payment_available: number;
  cta_text?: string | null; cta_url?: string | null; cta_open_mode?: string;
  sort_order: number;
};

export function mediaUrl(u?: string | null) {
  if (!u) return null;
  return u.startsWith("/") ? SITE + u : u;
}

export function parseSteps(s: any): string[] {
  if (Array.isArray(s)) return s.map(String);
  if (typeof s === "string") {
    try { const a = JSON.parse(s); return Array.isArray(a) ? a.map(String) : []; } catch { return []; }
  }
  return [];
}

export async function fetchItem(slug: string) {
  const r = await fetch(`${ZUNO_AI_API}/${encodeURIComponent(slug)}`, { headers: { "Cache-Control": "no-cache" } });
  const d = await r.json();
  if (!d.success) throw new Error(d.message || "Not found");
  return { item: d.item as ZunoItem, children: (d.children || []) as ZunoItem[] };
}

export function useZunoHub() {
  const [items, setItems] = useState<ZunoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await fetch(ZUNO_AI_API, { headers: { "Cache-Control": "no-cache" } });
      const d = await r.json();
      if (d.success) { setItems(d.items || []); setError(false); } else setError(true);
    } catch { setError(true); }
    busy.current = false;
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => {
    const sub = AppState.addEventListener("change", s => { if (s === "active") load(); });
    return () => sub.remove();
  }, [load]);

  return { items, loading, error, refresh: load };
}