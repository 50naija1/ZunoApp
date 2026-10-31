// screens/promotions/theme.ts
export const C = {
  bg: "#0a0a0a",
  surface: "#141414",
  surface2: "#1c1c1c",
  border: "#242424",
  orange: "#f97316",
  orangeDim: "rgba(249,115,22,0.13)",
  green: "#22c55e",
  red: "#ef4444",
  amber: "#f59e0b",
  blue: "#60a5fa",
  text: "#ffffff",
  grey1: "#cfcfcf",
  grey2: "#8a8a8a",
  grey3: "#5a5a5a",
};

export const ORIGIN = "https://zuno.ng";
export const abs = (p?: string | null) => (!p ? null : p.startsWith("http") ? p : ORIGIN + p);
export const naira = (n: number) => "₦" + Number(n).toLocaleString();

export function formatCount(n: number): string {
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}