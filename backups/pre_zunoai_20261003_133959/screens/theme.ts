// ─── Zuno Brand Theme ──────────────────────────────────────────────────────
// Single source of truth for brand colors, radius, and shadows across the
// Artisan App. Import from here instead of hardcoding hex values so future
// brand tweaks only need to happen in one place.
//
// Drop this in wherever fits your project layout (e.g. /constants/theme.ts
// or /theme.ts) and adjust the relative import path in each screen to match.

export const COLORS = {
  // Core surfaces
  background:      "#0B0B0B",
  card:            "#181818",
  border:          "#2A2A2A",

  // Text
  text:            "#FFFFFF",
  textSecondary:   "#BDBDBD",

  // Brand
  primary:         "#FF6B00",
  primaryPressed:  "#E65F00", // ~10% darker, for active/pressed states

  // Status
  online:          "#22C55E",
  offline:         "#6B7280",
  completed:       "#22C55E",
  cancelled:       "#EF4444",
  danger:          "#EF4444",
  dangerBg:        "#2A0E0E", // dark red background for Danger buttons

  // Badges / accents
  unreadBadge:     "#FF6B00",
  premiumGold:     "#FFC107",
};

export const RADIUS = {
  card: 20,
  button: 14,
  pill: 24,
};

// Soft orange glow used behind active cards / focused elements
export const SHADOW_ORANGE = {
  shadowColor: COLORS.primary,
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 0.35,
  shadowRadius: 10,
  elevation: 6,
};

// ─── Reusable button style presets ─────────────────────────────────────────
// Spread these into a StyleSheet.create() call, e.g.:
//   btnPrimary: { ...BUTTONS.primary, paddingVertical: 16 }

export const BUTTONS = {
  primary: {
    backgroundColor: COLORS.primary,
  },
  primaryText: {
    color: COLORS.text,
    fontWeight: "800" as const,
  },
  secondary: {
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  secondaryText: {
    color: COLORS.primary,
    fontWeight: "800" as const,
  },
  danger: {
    backgroundColor: COLORS.dangerBg,
  },
  dangerText: {
    color: COLORS.text,
    fontWeight: "800" as const,
  },
};