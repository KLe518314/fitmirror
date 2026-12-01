// FitMirror — outfit reasoning.
// TODAY: rule-based reasons from lib/closet.ts (no LLM call, no cost, works offline).
// LLM HOOK (next step, after the Clothsy key lands):
//   Swap `explainOutfit` to call Google Gemini (free tier) or an OpenRouter
//   free model with a prompt like:
//     "You are a stylist. Occasion: {occasion}. Outfit pieces: {titles}.
//      Explain in 2 sentences why this works and what to buy, if anything."
//   and fall back to the rule-based reason when the LLM is unavailable.
//   Keep the key server-side (GEMINI_API_KEY in .env.local) — never in the browser.
import type { Outfit } from "./closet";

export interface OutfitExplanation {
  reason: string;
  source: "rules" | "llm";
}

/** Returns the outfit's reason. LLM-backed once GEMINI_API_KEY is configured. */
export function explainOutfit(outfit: Outfit): OutfitExplanation {
  // TODO(llm): if (process.env.GEMINI_API_KEY) → call Gemini, fallback to rules.
  return { reason: outfit.reason, source: "rules" };
}
