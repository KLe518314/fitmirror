// Original flat illustrations for placeholder garments — drawn here, no photos,
// no brand logos, no trademarked imagery.
//
// Single source of truth: GARMENT_INNER holds the SVG markup per kind, used
// both by the <GarmentArt> component and by garmentSvgString(), which the
// mock try-on preview composites onto the shopper's photo (client-side canvas).
import type { GarmentKind } from "@/lib/closet";

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return `rgb(${r},${g},${b})`;
}

type Palette = { main: string; dark: string; line: string };

function inner(kind: GarmentKind, p: Palette): string {
  const { main, dark, line } = p;
  switch (kind) {
    case "tee":
      return `<path d="M38 28 L14 40 L24 62 L36 56 L36 96 L84 96 L84 56 L96 62 L106 40 L82 28 Q60 40 38 28 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M48 30 Q60 40 72 30" fill="none" stroke="${line}" stroke-width="2"/>`;
    case "shirt":
      return `<path d="M40 26 L18 38 L28 60 L38 54 L38 96 L82 96 L82 54 L92 60 L102 38 L80 26 L66 34 L60 46 L54 34 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M60 46 L60 96" stroke="${line}" stroke-width="2"/><circle cx="60" cy="58" r="2" fill="${dark}"/><circle cx="60" cy="72" r="2" fill="${dark}"/><circle cx="60" cy="86" r="2" fill="${dark}"/>`;
    case "blouse":
      return `<path d="M42 26 Q60 18 78 26 L96 44 L86 58 L80 52 L80 96 L40 96 L40 52 L34 58 L24 44 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M52 28 Q60 36 68 28" fill="none" stroke="${line}" stroke-width="2"/>`;
    case "sweater":
      return `<path d="M40 26 L16 40 L26 64 L38 58 L38 98 L82 98 L82 58 L94 64 L104 40 L80 26 Q60 38 40 26 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M38 88 L82 88 M38 94 L82 94" stroke="${line}" stroke-width="2"/><path d="M48 28 Q60 38 72 28" fill="none" stroke="${line}" stroke-width="2"/>`;
    case "jacket":
      return `<path d="M40 24 L16 38 L26 62 L38 56 L38 98 L82 98 L82 56 L94 62 L104 38 L80 24 L68 32 L60 52 L52 32 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M60 52 L60 98" stroke="${line}" stroke-width="2"/><rect x="42" y="66" width="12" height="10" fill="${dark}" opacity="0.5"/><rect x="66" y="66" width="12" height="10" fill="${dark}" opacity="0.5"/>`;
    case "coat":
      return `<path d="M42 20 L20 34 L30 56 L40 50 L40 104 L80 104 L80 50 L90 56 L100 34 L78 20 L68 30 L60 54 L52 30 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M60 54 L60 104" stroke="${line}" stroke-width="2"/><rect x="44" y="72" width="12" height="9" fill="${dark}" opacity="0.5"/><rect x="64" y="72" width="12" height="9" fill="${dark}" opacity="0.5"/>`;
    case "trousers":
      return `<path d="M38 16 L82 16 L84 104 L64 104 L60 52 L56 104 L36 104 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M60 16 L60 52" stroke="${line}" stroke-width="2"/>`;
    case "jeans":
      return `<path d="M38 16 L82 16 L84 104 L64 104 L60 52 L56 104 L36 104 Z" fill="${main}" stroke="#c98f2e" stroke-width="2"/><path d="M38 16 L82 16 L82 26 L38 26 Z" fill="${dark}" opacity="0.6"/>`;
    case "skirt":
      return `<path d="M44 18 L76 18 L92 100 L28 100 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M52 18 L48 100 M60 18 L60 100 M68 18 L72 100" stroke="${line}" stroke-width="1.5"/>`;
    case "dress":
      return `<path d="M46 14 L56 26 L54 48 L88 104 L32 104 L66 48 L64 26 L74 14 Q60 24 46 14 Z" fill="${main}" stroke="${line}" stroke-width="2"/>`;
    case "sneakers":
      return `<path d="M18 78 Q34 66 52 70 L88 70 Q104 70 104 82 L104 88 L18 88 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M18 88 L104 88" stroke="${dark}" stroke-width="4"/><path d="M44 70 L48 78 M58 70 L62 78" stroke="${line}" stroke-width="2"/>`;
    case "boots":
      return `<path d="M44 18 L72 18 L72 66 L100 76 Q106 80 104 88 L104 92 L36 92 L36 76 L44 66 Z" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M36 92 L104 92" stroke="${dark}" stroke-width="4"/>`;
    case "scarf":
      return `<rect x="30" y="26" width="60" height="26" rx="6" fill="${main}" stroke="${line}" stroke-width="2"/><path d="M44 52 L44 96 M62 52 L62 100 M78 52 L78 94" stroke="${main}" stroke-width="14" stroke-linecap="round"/><path d="M44 52 L44 96 M62 52 L62 100 M78 52 L78 94" stroke="${line}" stroke-width="2" stroke-dasharray="4 3"/>`;
  }
}

/** Full standalone SVG string for a garment — used by the mock preview compositor. */
export function garmentSvgString(kind: GarmentKind, hex: string): string {
  const p: Palette = { main: hex, dark: shade(hex, 0.72), line: shade(hex, 0.55) };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${inner(kind, p)}</svg>`;
}

export default function GarmentArt({
  kind,
  hex,
  label,
}: {
  kind: GarmentKind;
  hex: string;
  label: string;
}) {
  const p: Palette = { main: hex, dark: shade(hex, 0.72), line: shade(hex, 0.55) };
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 120 120"
      className="h-full w-full"
      dangerouslySetInnerHTML={{ __html: inner(kind, p) }}
    />
  );
}
