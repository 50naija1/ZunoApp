// screens/zunoAIMatchEngine.ts
//
// Pure matching functions for the Zuno AI conversational assistant.
// No React Native imports, no network calls — just text in, structured
// data out. This makes it easy to test standalone and easy to swap for a
// real LLM later without touching the conversation flow or UI.

export type MatchedService = {
  name: string;
  emoji: string;
  categorySlug: string;
  confidence: number; // 0–1, higher = more certain
};

// ─── Text normalization ────────────────────────────────────────────────────
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ") // strip punctuation
    .replace(/\s+/g, " ")
    .trim();
}

function words(text: string): string[] {
  return normalize(text).split(" ").filter(Boolean);
}

// ─── Common Nigerian/informal synonyms → canonical service keywords ───────
// Keeps the matcher from missing very common ways people actually phrase
// requests. Not exhaustive — extend as real usage reveals gaps.
const SERVICE_SYNONYMS: Record<string, string[]> = {
  "ac technician": ["ac", "aircon", "air condition", "air conditioner", "a c"],
  "refrigerator repair": ["fridge", "freezer not working", "fridge repair"],
  electrician: ["nepa", "current", "light", "wiring", "power"],
  plumber: ["pipe", "tap", "leak", "leaking", "toilet", "sink"],
  "washing machine repair": ["washing machine", "washer"],
  "generator repair": ["gen", "generator", "plant"],
  "cleaner": ["cleaning", "clean my house", "clean my apartment"],
  "cctv / security": ["cctv", "camera", "security camera"],
  "inverter / solar": ["inverter", "solar", "solar panel"],
};

// ─── Category / service matching ───────────────────────────────────────────
// Scores every service in the real catalog (flatServices, from
// useZunoCatalog) against the user's text, using exact-phrase matches,
// word overlap, and the synonym table above. Returns the best match above
// a confidence threshold, or null if nothing is confident enough — the
// caller should treat null as "couldn't determine, ask or fall back to
// Other" rather than guessing.
export function matchCategory(
  input: string,
  flatServices: { name: string; emoji: string; categorySlug: string }[]
): MatchedService | null {
  const normInput = normalize(input);
  const inputWords = new Set(words(input));

  let best: MatchedService | null = null;

  for (const svc of flatServices) {
    const svcNameNorm = normalize(svc.name);
    let score = 0;

    // Exact phrase match — strongest signal
    if (normInput.includes(svcNameNorm)) {
      score += 1.0;
    } else {
      // Word overlap — count how many of the service name's words appear
      const svcWords = words(svc.name);
      const overlap = svcWords.filter(w => inputWords.has(w)).length;
      if (svcWords.length > 0) {
        score += (overlap / svcWords.length) * 0.6;
      }
    }

    // Synonym match
    const synonyms = SERVICE_SYNONYMS[svcNameNorm];
    if (synonyms) {
      for (const syn of synonyms) {
        if (normInput.includes(syn)) {
          score += 0.5;
          break;
        }
      }
    }

    if (score > 0 && (!best || score > best.confidence)) {
      best = {
        name: svc.name,
        emoji: svc.emoji,
        categorySlug: svc.categorySlug,
        confidence: Math.min(score, 1),
      };
    }
  }

  // Threshold: below this, we're not confident enough to claim a match.
  const CONFIDENCE_THRESHOLD = 0.4;
  if (!best || best.confidence < CONFIDENCE_THRESHOLD) return null;

  return best;
}

// ─── Location matching ─────────────────────────────────────────────────────
const LOCATION_SYNONYMS: Record<string, string[]> = {
  "victoria island": ["vi", "v.i", "v i"],
  "lekki": ["lekki phase 1", "lekki phase 2", "chevron"],
};

export function matchLocation(input: string, cities: string[]): string | null {
  const normInput = normalize(input);

  let best: { city: string; score: number } | null = null;

  for (const city of cities) {
    if (city === "Other") continue;
    const cityNorm = normalize(city);
    let score = 0;

    if (normInput.includes(cityNorm)) score += 1.0;

    const synonyms = LOCATION_SYNONYMS[cityNorm];
    if (synonyms) {
      for (const syn of synonyms) {
        if (normInput.includes(syn)) { score += 0.8; break; }
      }
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { city, score };
    }
  }

  return best ? best.city : null;
}

// ─── Budget extraction ──────────────────────────────────────────────────────
// Handles "15k", "15,000", "₦15000", "20000 naira" etc. Returns null if no
// budget is mentioned — the caller should treat that as "customer wants to
// leave it open", not as zero.
export function extractBudget(input: string): number | null {
  const cleaned = input.replace(/,/g, "");
  const kMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k\b/i);
  if (kMatch) return Math.round(parseFloat(kMatch[1]) * 1000);

  const plainMatch = cleaned.match(/(?:₦|naira)?\s*(\d{3,7})\s*(?:naira)?/i);
  if (plainMatch) return parseInt(plainMatch[1], 10);

  return null;
}

// ─── Service mode detection (home visit vs. business location) ────────────
export function detectServiceMode(input: string): "home_service" | "provider_location" | null {
  const norm = normalize(input);
  const homeHints = ["my house", "my home", "my place", "my apartment", "come to", "come over", "home service"];
  const businessHints = ["their shop", "visit the", "go to the", "their place", "their office", "visit them"];

  if (homeHints.some(h => norm.includes(h))) return "home_service";
  if (businessHints.some(h => norm.includes(h))) return "provider_location";
  return null;
}

// ─── Urgency detection ──────────────────────────────────────────────────────
export function detectUrgency(input: string): "urgent" | "normal" {
  const norm = normalize(input);
  const urgentHints = ["now", "urgent", "asap", "today", "immediately", "emergency"];
  return urgentHints.some(h => norm.includes(h)) ? "urgent" : "normal";
}