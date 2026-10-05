// screens/zunoAIConversationFlow.ts
//
// Conversation state machine for the Zuno AI assistant. Tracks which
// question was last asked (pendingQuestion) so short answers — including
// common Nigerian English yes/no variants — are interpreted correctly for
// THAT specific question, instead of relying on generic text extraction.

import {
  detectServiceMode,
  detectUrgency,
  extractBudget,
  matchCategory,
  MatchedService,
  matchLocation,
} from "./zunoAIMatchEngine";

export type ConversationStage =
  | "collecting"
  | "confirming"
  | "ready_to_post"
  | "posted";

export type PendingQuestion =
  | "category"
  | "confirmCategory"
  | "location"
  | "serviceMode"
  | "budget"
  | "budgetAmount"
  | "confirming"
  | null;

export type ConversationState = {
  stage: ConversationStage;
  category: MatchedService | null;
  categoryUncertain: boolean;
  location: string | null;
  serviceMode: "home_service" | "provider_location" | null;
  budget: number | null;
  budgetSkipped: boolean;
  urgency: "urgent" | "normal";
  description: string;
  pendingQuestion: PendingQuestion;
};

export function createInitialState(): ConversationState {
  return {
    stage: "collecting",
    category: null,
    categoryUncertain: false,
    location: null,
    serviceMode: null,
    budget: null,
    budgetSkipped: false,
    urgency: "normal",
    description: "",
    pendingQuestion: null,
  };
}

export type FlatService = { name: string; emoji: string; categorySlug: string };

export type ProcessResult = {
  state: ConversationState;
  reply: string;
  quickReplies?: string[];
};

const BUDGET_SKIP_PATTERN = /\b(no budget|let.*quote|not sure|open to (offers|quote)|skip)\b/i;

// Bare yes/no detector — broadened to cover common Nigerian English short
// answers, not just formal "yes"/"no". Anchored to the start of the
// message so it only fires on short direct answers, not sentences that
// happen to contain these words in the middle.
const YES_WORDS = [
  "y", "yes", "yea", "yeah", "yep", "yup", "sure", "ok", "okay", "k", "kk",
  "correct", "right", "alright", "aight", "ehen", "abi", "oya", "fine", "cool",
  "home service", "i have",
];
const NO_WORDS = [
  "n", "no", "nope", "nah", "never", "not really", "wrong", "no o", "no be that",
  "visit them", "abeg no", "i don't", "i dont",
];

function interpretYesNo(text: string): "yes" | "no" | null {
  const t = text.trim().toLowerCase();
  for (const w of YES_WORDS) if (t === w || t.startsWith(w + " ") || t.startsWith(w + ",")) return "yes";
  for (const w of NO_WORDS) if (t === w || t.startsWith(w + " ") || t.startsWith(w + ",")) return "no";
  return null;
}

// ─── Main entry point — call this with every user message ─────────────────
export function processMessage(
  state: ConversationState,
  userText: string,
  flatServices: FlatService[],
  cities: string[]
): ProcessResult {
  if (state.stage === "confirming") {
    return handleConfirmation(state, userText);
  }

  // ── Question-specific short-answer handling, checked BEFORE general
  // text extraction, so "yes"/"no" (and Nigerian variants) always work
  // correctly regardless of which question is currently pending. ─────────

  if (state.pendingQuestion === "serviceMode") {
    const yn = interpretYesNo(userText);
    if (yn) {
      const next: ConversationState = {
        ...state,
        serviceMode: yn === "yes" ? "home_service" : "provider_location",
        description: `${state.description} ${userText}`.trim(),
      };
      return buildNextStep(next);
    }
  }

  if (state.pendingQuestion === "confirmCategory") {
    const yn = interpretYesNo(userText);
    if (yn === "yes") {
      return buildNextStep({ ...state, categoryUncertain: false });
    }
    if (yn === "no") {
      return {
        state: createInitialState(),
        reply: "No worries — tell me again what you need.",
      };
    }
  }

  if (state.pendingQuestion === "budget") {
    const yn = interpretYesNo(userText);
    if (yn === "no") {
      // "No, I don't have a budget in mind" -> let artisan quote.
      return buildNextStep({ ...state, budgetSkipped: true });
    }
    if (yn === "yes") {
      // "Yes, I have a budget" -> ask for the actual number next,
      // don't repeat the same yes/no question.
      return {
        state: { ...state, pendingQuestion: "budgetAmount" },
        reply: "Great — what's your budget? (e.g. \"15k\" or \"20000\")",
      };
    }
    // Not a yes/no — maybe they gave a number or a skip-phrase directly.
    if (BUDGET_SKIP_PATTERN.test(userText)) {
      return buildNextStep({ ...state, budgetSkipped: true });
    }
    const directBudget = extractBudget(userText);
    if (directBudget !== null) {
      return buildNextStep({ ...state, budget: directBudget });
    }
    // Genuinely unclear — ask once more with a clearer example rather
    // than repeating the exact same question verbatim (which is what
    // felt like a stuck loop before).
    return {
      state,
      reply: "Sorry, just to be clear — do you have a budget, or should the artisan quote you? (e.g. \"yes\", \"no\", or a number like \"15k\")",
      quickReplies: ["Let artisan quote"],
    };
  }

  if (state.pendingQuestion === "budgetAmount") {
    const amount = extractBudget(userText);
    if (amount !== null) {
      return buildNextStep({ ...state, budget: amount });
    }
    if (BUDGET_SKIP_PATTERN.test(userText) || interpretYesNo(userText) === "no") {
      return buildNextStep({ ...state, budgetSkipped: true });
    }
    return {
      state,
      reply: "What's the amount? (e.g. \"15k\" or \"20000\")",
    };
  }

  const next: ConversationState = {
    ...state,
    description: state.description
      ? `${state.description} ${userText}`
      : userText,
  };

  if (!next.category) {
    const match = matchCategory(userText, flatServices);
    if (match) {
      next.category = match;
      next.categoryUncertain = match.confidence < 0.65;
    }
  }

  if (!next.location) {
    const loc = matchLocation(userText, cities);
    if (loc) next.location = loc;
  }

  if (!next.serviceMode) {
    const mode = detectServiceMode(userText);
    if (mode) next.serviceMode = mode;
  }

  if (next.budget === null && !next.budgetSkipped) {
    if (BUDGET_SKIP_PATTERN.test(userText)) {
      next.budgetSkipped = true;
    } else {
      const budget = extractBudget(userText);
      if (budget !== null) next.budget = budget;
    }
  }

  const urgency = detectUrgency(userText);
  if (urgency === "urgent") next.urgency = "urgent";

  return buildNextStep(next);
}

// ─── Decide what to ask next, or move to confirmation ──────────────────────
function buildNextStep(state: ConversationState): ProcessResult {
  if (!state.category) {
    return {
      state: { ...state, pendingQuestion: "category" },
      reply: state.categoryUncertain
        ? "I'm not fully sure what service you need — could you describe it a bit more? (e.g. \"AC repair\", \"plumber\")"
        : "What do you need help with today?",
    };
  }

  if (state.categoryUncertain) {
    return {
      state: { ...state, pendingQuestion: "confirmCategory" },
      reply: `Just to confirm — you need ${state.category.emoji} ${state.category.name}, right?`,
      quickReplies: ["Yes, that's right", "No, let me clarify"],
    };
  }

  if (!state.location) {
    return {
      state: { ...state, pendingQuestion: "location" },
      reply: `Got it — ${state.category.emoji} ${state.category.name}. Which area are you in?`,
    };
  }

  if (!state.serviceMode) {
    return {
      state: { ...state, pendingQuestion: "serviceMode" },
      reply: `Should the artisan come to you, or would you visit them?`,
      quickReplies: ["Home service", "Visit them"],
    };
  }

  if (state.budget === null && !state.budgetSkipped) {
    return {
      state: { ...state, pendingQuestion: "budget" },
      reply: `Do you have a budget in mind, or should I let the artisan quote you first?`,
      quickReplies: ["Let artisan quote"],
    };
  }

  const confirmed: ConversationState = { ...state, stage: "confirming", pendingQuestion: "confirming" };
  return {
    state: confirmed,
    reply: buildSummary(confirmed),
    quickReplies: ["Yes, post it", "No, start over"],
  };
}

// ─── Confirmation-stage handling ────────────────────────────────────────────
function handleConfirmation(state: ConversationState, userText: string): ProcessResult {
  const yn = interpretYesNo(userText);
  const lower = userText.toLowerCase().trim();
  const isYes = yn === "yes" || /^(post it|go ahead)\b/.test(lower);
  const isNo = yn === "no" || /^(cancel|wait|start over)\b/.test(lower);

  if (isYes) {
    return {
      state: { ...state, stage: "ready_to_post" },
      reply: "Posting your request now...",
    };
  }

  if (isNo) {
    return {
      state: createInitialState(),
      reply: "No problem — tell me again what you need.",
    };
  }

  return {
    state,
    reply: `Sorry, just to confirm — should I post this request?\n\n${buildSummary(state)}`,
    quickReplies: ["Yes, post it", "No, start over"],
  };
}

// ─── Human-readable summary shown before posting ────────────────────────────
function buildSummary(state: ConversationState): string {
  const lines = [
    `${state.category?.emoji ?? "🔧"} ${state.category?.name ?? "Service"}`,
    `📍 ${state.location}`,
    state.serviceMode === "home_service" ? "🏠 Home service" : "🏢 Visit provider",
    state.budgetSkipped || state.budget === null
      ? "💰 Budget: Not specified — artisan will quote"
      : `💰 Budget: ₦${state.budget.toLocaleString()}`,
  ];
  return `Here's your request:\n\n${lines.join("\n")}\n\nPost this job?`;
}

// ─── Build the payload for the existing POST /api/jobs/post endpoint ──────
export function buildJobPayload(
  state: ConversationState,
  contact: { name: string; phone: string },
  coords: { lat: number; lng: number } | null,
  locationText: string
) {
  return {
    service: state.category?.name ?? "Other",
    category: state.category?.name ?? "Other",
    location: locationText,
    lga: state.location ?? "Other",
    title: state.category?.name ?? "Service Request",
    description: state.description.trim(),
    budget: state.budget !== null ? String(state.budget) : "0",
    name: contact.name,
    phone: contact.phone,
    client_name: contact.name,
    client_phone: contact.phone,
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
  };
}