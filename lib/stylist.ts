// FitMirror — outfit reasoning.
// Rule-based reasons render instantly (lib/closet.ts). When the server has
// GEMINI_API_KEY configured, /api/stylist upgrades each reason with a
// Google Gemini stylist rationale; any failure keeps the rule-based text.
// The key stays server-side — the browser only ever sees the finished text.
import type { Outfit } from "./closet";

export interface OutfitExplanation {
  reason: string;
  source: "rules" | "llm";
}

/** Instant rule-based explanation (also the fallback). */
export function explainOutfit(outfit: Outfit): OutfitExplanation {
  return { reason: outfit.reason, source: "rules" };
}

/** Stable key for an outfit's current pieces, for caching LLM reasons. */
export function outfitKey(outfit: Outfit): string {
  return [
    outfit.id,
    ...outfit.items.map((g) => g.id),
    outfit.newPiece?.id ?? "",
  ].join("|");
}

/** Ask the server for an LLM rationale; falls back to rules on any error. */
export async function fetchLlmExplanation(
  outfit: Outfit,
): Promise<OutfitExplanation> {
  try {
    const res = await fetch("/api/stylist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        occasion: outfit.occasion,
        pieces: outfit.items.map((g) => g.name),
        newPiece: outfit.newPiece?.name ?? null,
        fallbackReason: outfit.reason,
      }),
    });
    if (!res.ok) return explainOutfit(outfit);
    const data = await res.json();
    if (typeof data?.reason === "string" && data.reason) {
      return {
        reason: data.reason,
        source: data.source === "llm" ? "llm" : "rules",
      };
    }
    return explainOutfit(outfit);
  } catch {
    return explainOutfit(outfit);
  }
}
