// services/statusViewerStore.ts
// Tiny external store so the Status screen can tell the root tab layout
// to hide/show Zuno's bottom navigation while the full-screen Status
// Viewer is open — mirrors the module-level pattern already used by
// setStatusAuthToken() in screens/status.tsx, but reactive (subscribable)
// via useSyncExternalStore so app/_layout.tsx re-renders when it flips.
// No new Context/Provider needed, nothing else in the app is touched.

import { useSyncExternalStore } from "react";

let statusViewerOpen = false;
const listeners = new Set<() => void>();

export function setStatusViewerOpen(open: boolean) {
  if (statusViewerOpen === open) return;
  statusViewerOpen = open;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return statusViewerOpen;
}

export function useStatusViewerOpen(): boolean {
  // Third arg (server snapshot) required by the hook's signature; this
  // app has no SSR, so it's just the same false default.
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}