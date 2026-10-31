import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { RatingItem } from "../components/RatingPopup";

const API = "https://zuno.ng/api";
const POLL_MS = 45000;

type Options = { onSubmitted?: () => void };

export function useRatingPrompt(
  role: "guest" | "artisan",
  token: string | null | undefined,
  options: Options = {}
) {
  const [current, setCurrent] = useState<RatingItem | null>(null);
  const [pendingItems, setPendingItems] = useState<RatingItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentRef = useRef<RatingItem | null>(null);
  const queueRef = useRef<RatingItem[]>([]);
  const doneIds = useRef<Set<number>>(new Set());
  const onSubmittedRef = useRef(options.onSubmitted);
  onSubmittedRef.current = options.onSubmitted;

  const show = useCallback((item: RatingItem) => {
    currentRef.current = item;
    setCurrent(item);
    setSubmitting(false);
    setSuccess(false);
    setError(null);
  }, []);

  const showNext = useCallback(() => {
    const next = queueRef.current.shift();
    if (next) show(next);
    else { currentRef.current = null; setCurrent(null); }
  }, [show]);

  // Add to the screen, or to the waiting line if a popup is already open
  const enqueue = useCallback((item: RatingItem) => {
    if (doneIds.current.has(item.request_id)) return;
    if (currentRef.current?.request_id === item.request_id) return;
    if (queueRef.current.some(q => q.request_id === item.request_id)) return;
    if (!currentRef.current) show(item);
    else queueRef.current.push(item);
  }, [show]);

  const check = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API}/ratings/${role}/pending`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data?.success) return;
      const list: RatingItem[] = (data.pending || []).filter(
        (p: RatingItem) => !doneIds.current.has(p.request_id)
      );
      setPendingItems(list);
      list.filter(p => p.show_now).forEach(enqueue);
    } catch {}
  }, [role, token, enqueue]);

  useEffect(() => {
    if (!token) return;
    check();
    const iv = setInterval(check, POLL_MS);
    const sub = AppState.addEventListener("change", s => { if (s === "active") check(); });
    return () => { clearInterval(iv); sub.remove(); };
  }, [token, check]);

  // The X button
  const dismiss = useCallback(() => {
    const item = currentRef.current;
    if (!item) return;
    if (!doneIds.current.has(item.request_id) && token) {
      fetch(`${API}/ratings/${role}/${item.request_id}/dismiss`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    showNext();
  }, [role, token, showNext]);

  const submit = useCallback(async (rating: number, comment: string) => {
    const item = currentRef.current;
    if (!item || !token) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${API}/ratings/${role}/${item.request_id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ rating, comment }),
      });
      const data = await res.json().catch(() => ({}));
      if ((res.ok && data.success) || res.status === 409) {
        doneIds.current.add(item.request_id);
        setPendingItems(p => p.filter(x => x.request_id !== item.request_id));
        setSubmitting(false);
        setSuccess(true);
        onSubmittedRef.current?.();
        setTimeout(() => {
          if (currentRef.current?.request_id === item.request_id) showNext();
        }, 1400);
        return;
      }
      setError(data.message || "Could not send your rating. Please try again.");
    } catch {
      setError("No connection. Check your internet and try again.");
    }
    setSubmitting(false);
  }, [role, token, showNext]);

  // For a card/button on the dashboard that reopens a rating
  const openItem = useCallback((item: RatingItem) => {
    if (!currentRef.current) show(item);
  }, [show]);

  return { current, pendingItems, submitting, success, error, dismiss, submit, openItem, openFromCompletion: enqueue, check };
}