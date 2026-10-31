// services/boostApi.ts
// All app-side calls to the Boost server API (/api/boosts and /api/locations).
// Deliberately standalone (does not import screens/status.tsx) so the
// Promoted carousel can later be imported INTO status.tsx without a circular import.

import AsyncStorage from "@react-native-async-storage/async-storage";

const API = "https://zuno.ng/api";
const SESSION_KEY = "zuno_guest_session"; // same key status.tsx uses for guests

let tokenOverride: string | null = null;

/** Artisan screens call this with the artisan JWT. Guests need nothing (session is read from storage). */
export function setBoostToken(token: string | null) {
  tokenOverride = token;
}

async function getToken(): Promise<string | null> {
  if (tokenOverride) return tokenOverride;
  try {
    const stored = await AsyncStorage.getItem(SESSION_KEY);
    if (!stored) return null;
    return JSON.parse(stored).token ?? null;
  } catch {
    return null;
  }
}

export async function call(path: string, options: RequestInit = {}) {
  const token = await getToken();
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  const type = res.headers.get("content-type") || "";
  if (!type.includes("application/json")) throw new Error(`Server error ${res.status}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

// ─── Types ──────────────────────────────────────────────────────────────
export type LocArea = { id: number; slug: string; name: string };
export type LocCity = { id: number; slug: string; name: string; areas: LocArea[] };
export type LocState = { id: number; slug: string; name: string; cities: LocCity[] };

export type BoostCtaType = "buy" | "book" | "call" | "chat" | "learn_more";

export type BoostScope = "nigeria" | "state" | "city";

export type BoostQuote = {
  scope: BoostScope;
  state: { id: number | null; name: string };
  days: number;
  lines: { city_id: number | null; city: string; price: number }[];
  subtotal: number;
  whole_state_cap_applied: boolean;
  minimum_applied: boolean;
  total: number;
};

export type BoostMedia = { type: "image" | "video"; url: string };

export type BoostCard = {
  id: number;
  placement_type: "PROMOTED_ON_ZUNO";
  headline: string;
  description: string | null;
  cta_type: BoostCtaType;
  cta_label: string | null;
  cover: BoostMedia | null;
  gallery: BoostMedia[];
  destination_url?: string | null;
  destination_phone?: string | null;
  owner: {
    type: "artisan" | "guest";
    id: number;
    name: string;
    photo: string | null;
    category: string | null;
    rating: number | null;
    reviews: number | null;
    verified: boolean;
  };
};

export type PaymentDetails = {
  account_name: string;
  account_number: string;
  qr_code_url: string | null;
  instructions: string | null;
  support_contact: string | null;
} | null;

// ─── Calls ──────────────────────────────────────────────────────────────
export async function fetchLocations(): Promise<LocState[]> {
  const data = await call("/locations");
  return data.states || [];
}

export async function getQuote(p: { scope?: BoostScope; state_id: number; city_ids: number[]; days: number }): Promise<BoostQuote> {
  const data = await call("/boosts/quote", { method: "POST", body: JSON.stringify(p) });
  return data.quote;
}

export async function createBoost(p: {
  status_id: number;
  headline: string;
  description?: string;
  cta_type: BoostCtaType;
  cta_label?: string;
  destination_url?: string;
  destination_phone?: string;
  scope?: BoostScope;
  state_id: number;
  city_ids: number[];
  area_ids: number[];
  days: number;
}): Promise<{ id: number; reference: string; status: string; quote: BoostQuote }> {
  const data = await call("/boosts", { method: "POST", body: JSON.stringify(p) });
  return data.boost;
}

export async function getPaymentInfo(reference: string): Promise<{
  boost: { reference: string; amount: number; status: string; payment_status: string; duration_days: number; headline: string };
  payment_details: PaymentDetails;
}> {
  return call(`/boosts/${encodeURIComponent(reference)}/payment`);
}

export async function markPaid(reference: string, payerName?: string) {
  return call(`/boosts/${encodeURIComponent(reference)}/paid`, {
    method: "POST",
    body: JSON.stringify({ payer_name: payerName || "" }),
  });
}

/** Never throws: a failed feed must never break the Status page. */
export async function fetchFeed(limit = 8): Promise<{ needs_location: boolean; boosts: BoostCard[] }> {
  try {
    const data = await call(`/boosts/feed?limit=${limit}`);
    return { needs_location: !!data.needs_location, boosts: data.boosts || [] };
  } catch (e: any) {
    console.warn("[boost] feed failed:", e?.message);
    return { needs_location: false, boosts: [] };
  }
}

export async function fetchBoostDetail(id: number): Promise<BoostCard> {
  const data = await call(`/boosts/${id}/detail`);
  return data.boost;
}

export async function saveMyLocation(p: { state_id: number; city_id: number; area_id?: number | null }) {
  return call("/boosts/location", { method: "POST", body: JSON.stringify(p) });
}

/** Fire-and-forget. The server counts each person once per day per event. */
export async function recordBoostEvent(id: number, type: "impression" | "open" | "cta_click") {
  try {
    await call(`/boosts/${id}/event`, { method: "POST", body: JSON.stringify({ type }) });
  } catch {
    /* tracking must never block the UI */
  }
}