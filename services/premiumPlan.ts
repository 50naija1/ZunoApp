import { useCallback, useEffect, useRef, useState } from "react";

const API = "https://zuno.ng/api";

export type PremiumPlan = { price: number; duration_days: number; currency: string };

// Asks the server for the current Premium price and duration.
// Returns null if the request fails (never guesses a price).
export async function fetchPremiumPlan(token: string | null | undefined): Promise<PremiumPlan | null> {
  if (!token) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`${API}/artisan/premium-plan`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.success || !(Number(data.price) > 0)) return null;
    return {
      price: Number(data.price),
      duration_days: Number(data.duration_days) || 30,
      currency: data.currency || "NGN",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 12000 -> "₦12,000"
export function formatNaira(amount: number): string {
  const whole = Math.round(Number(amount) || 0);
  return "₦" + String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

// 30 -> "one month", 60 -> "2 months", 14 -> "14 days"
export function durationText(days: number): string {
  if (days > 0 && days % 30 === 0) {
    const months = days / 30;
    return months === 1 ? "one month" : `${months} months`;
  }
  return `${days} days`;
}

// 30 -> "/ month", 14 -> "/ 14 days"
export function periodShort(days: number): string {
  if (days === 30) return "/ month";
  if (days > 0 && days % 30 === 0) return `/ ${days / 30} months`;
  return `/ ${days} days`;
}

// Loads the plan once, and lets a screen call reload() to refresh it.
export function usePremiumPlan(token: string | null | undefined) {
  const [plan, setPlan] = useState<PremiumPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const reload = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setFailed(false);
    const result = await fetchPremiumPlan(token);
    if (result) setPlan(result);
    else setFailed(true);
    setLoading(false);
    busy.current = false;
  }, [token]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { plan, loading, failed, reload };
}