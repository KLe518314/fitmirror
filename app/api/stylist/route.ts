// FitMirror — POST /api/stylist
// Server-only route. The Gemini API key lives in GEMINI_API_KEY (env) and
// never reaches the browser.
//
// Given an occasion + outfit pieces, asks Google Gemini (free tier) for a
// 2-sentence stylist rationale. Any failure — no key, timeout, bad
// response — falls back to the rule-based reason the client sent, so the
// planner always renders instantly and never breaks.
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 30;

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com";

/** Cache LLM rationales per outfit signature so repeat views are free. */
const cache = new Map<string, string>();
const CACHE_MAX = 200;

interface StylistRequest {
  occasion: string;
  pieces: string[];
  newPiece?: string | null;
  fallbackReason: string;
}

function isValid(body: unknown): body is StylistRequest {
  if (typeof body !== "object" || body === null) return false;
  const b = body as Record<string, unknown>;
  return (
    typeof b.occasion === "string" &&
    b.occasion.length <= 40 &&
    Array.isArray(b.pieces) &&
    b.pieces.length >= 1 &&
    b.pieces.length <= 12 &&
    b.pieces.every((p) => typeof p === "string" && p.length <= 120) &&
    (b.newPiece == null ||
      (typeof b.newPiece === "string" && b.newPiece.length <= 120)) &&
    typeof b.fallbackReason === "string" &&
    b.fallbackReason.length <= 600
  );
}

function buildPrompt(req: StylistRequest): string {
  const buy = req.newPiece
    ? `One suggested purchase: ${req.newPiece}. Say whether it is worth buying.`
    : "Everything is already in the closet, nothing to buy.";
  return [
    "You are a fashion stylist.",
    `Occasion: ${req.occasion}.`,
    `Outfit pieces: ${req.pieces.join(", ")}.`,
    buy,
    "In 2 short sentences, explain why this outfit works for the occasion.",
    "Be specific about the pieces. No bullet points.",
  ].join(" ");
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  if (!isValid(body)) {
    return NextResponse.json({ error: "invalid request" }, { status: 400 });
  }
  const fallback = { reason: body.fallbackReason, source: "rules" as const };
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error("[stylist] GEMINI_API_KEY is not configured");
    return NextResponse.json(fallback);
  }

  const cacheKey = [body.occasion, ...body.pieces, body.newPiece ?? ""].join(
    "|",
  );
  const cached = cache.get(cacheKey);
  if (cached) return NextResponse.json({ reason: cached, source: "llm" });

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const baseUrl = process.env.GEMINI_API_BASE_URL?.trim() || DEFAULT_BASE_URL;
  try {
    const res = await fetch(
      `${baseUrl}/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: buildPrompt(body) }] }],
          generationConfig: { maxOutputTokens: 200, temperature: 0.7 },
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 500);
      console.error(`[stylist] Gemini request failed: HTTP ${res.status} ${detail}`);
      return NextResponse.json(fallback);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("")
      .trim()
      .slice(0, 600);
    if (!text) {
      console.error("[stylist] Gemini response contained no text");
      return NextResponse.json(fallback);
    }
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(cacheKey, text);
    return NextResponse.json({ reason: text, source: "llm" });
  } catch (error) {
    console.error(
      `[stylist] Gemini request error: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return NextResponse.json(fallback);
  }
}
