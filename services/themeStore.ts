import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

const THEME_KEY = "zuno_dashboard_theme";
export type ThemeMode = "dark" | "light";

let mode: ThemeMode = "dark";
const listeners = new Set<(m: ThemeMode) => void>();

export function getThemeMode(): ThemeMode {
  return mode;
}

export function setThemeMode(next: ThemeMode) {
  if (next === mode) return;
  mode = next;
  listeners.forEach((l) => l(next));
}

AsyncStorage.getItem(THEME_KEY)
  .then((v) => {
    if (v === "light" || v === "dark") setThemeMode(v);
  })
  .catch(() => {});

export function useThemeMode(): ThemeMode {
  const [m, setM] = useState<ThemeMode>(mode);
  useEffect(() => {
    const l = (n: ThemeMode) => setM(n);
    listeners.add(l);
    setM(mode);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return m;
}