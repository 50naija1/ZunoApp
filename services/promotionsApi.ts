// services/promotionsApi.ts
// API calls for the "My Promotions" dashboard (owner side of Boost).
// Uses the same login/token handling as boostApi.ts.

import { call } from "./boostApi";

export type PromoFilter = "all" | "active" | "paused" | "completed" | "pending";

export type PromoStatus =
  | "draft"
  | "pending_payment"
  | "pending_verification"
  | "pending"
  | "active"
  | "paused"
  | "completed"
  | "expired"
  | "rejected"
  | "cancelled";

export type MyPromotion = {
  id: number;
  status_id: number;
  reference: string;
  headline: string;
  status: PromoStatus;
  payment_status: string;
  rejection_reason: string | null;
  cover: { type: "image" | "video"; url: string } | null;
  location: string;
  cta_label: string | null;
  duration_days: number;
  amount: number;
  starts_at: string | null;
  expires_at: string | null;
  seconds_left: number | null;
  created_at: string;
  impressions: number; // unique people per day
  views: number; // people who opened the promotion
  clicks: number; // taps on the action button
  ctr: number | null;
};

export type PromoSummary = {
  total: number;
  active: number;
  impressions: number;
  views: number;
  clicks: number;
};

export type PromoPage = {
  filter: PromoFilter;
  page: number;
  has_more: boolean;
  summary: PromoSummary | null;
  boosts: MyPromotion[];
};

export async function fetchMyPromotions(filter: PromoFilter, page: number): Promise<PromoPage> {
  const data = await call(`/boosts/mine?filter=${filter}&page=${page}&limit=10`);
  return {
    filter: data.filter,
    page: data.page,
    has_more: !!data.has_more,
    summary: data.summary ?? null,
    boosts: data.boosts || [],
  };
}

/** "removed" = deleted completely (never paid). "archived" = hidden, payment record kept. */
export async function deletePromotion(id: number): Promise<{ mode: "removed" | "archived" }> {
  const data = await call(`/boosts/${id}`, { method: "DELETE" });
  return { mode: data.mode };
}