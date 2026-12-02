// FitMirror — wardrobe data + rule-based outfit engine.
// Placeholder garments are original illustrations (see components/GarmentArt.tsx).
// No brand names, no stock photos, no trademarked images anywhere.

export type Category =
  | "Top"
  | "Bottom"
  | "Outerwear"
  | "Dress"
  | "Shoes"
  | "Accessory";

export type GarmentKind =
  | "tee"
  | "shirt"
  | "blouse"
  | "sweater"
  | "jacket"
  | "coat"
  | "trousers"
  | "jeans"
  | "skirt"
  | "dress"
  | "sneakers"
  | "boots"
  | "scarf";

export interface Garment {
  id: string;
  name: string;
  /** Short descriptive title — sent to Clothsy so the engine knows the garment type. */
  title: string;
  kind: GarmentKind;
  category: Category;
  color: string;
  /** Hex used by the SVG illustration. */
  hex: string;
  priceUsd: number;
  /** Times worn so far (owned pieces only). */
  wears: number;
  /** true = price/wears not recorded yet (real piece, price unknown) — cost-per-wear shows as "—" and is excluded from averages. */
  priceUnknown?: boolean;
  /** true = already in your closet, false = suggested new purchase. */
  owned: boolean;
  /** Data URL of a user-uploaded photo (user-added garments only). */
  imageUrl?: string;
  /** Public URL of a garment photo, when one exists (needed for live try-on). */
  garmentPhotoUrl?: string;
}

export function costPerWear(g: Garment): number {
  if (g.priceUnknown) return 0; // excluded from averages by callers
  if (!g.owned) return g.priceUsd / 30; // amortised over 30 projected wears
  return g.wears > 0 ? g.priceUsd / g.wears : g.priceUsd;
}

export const fmtUsd = (n: number) => `$${n.toFixed(2)}`;

/** The starter closet: 10 owned pieces — 5 original illustrations + 5 real photos (black down jacket, black fleece jacket, white shirt, blue jeans, cream sweatshirt). Swap the rest in as real photos arrive.
    Real pieces carry Muse-estimated prices/wears (typical retail for the type, in USD) — kle said to set them, not ask. */
export const STARTER_CLOSET: Garment[] = [
  { id: "tee-white", name: "White crew-neck tee", title: "White cotton crew-neck T-shirt", kind: "tee", category: "Top", color: "White", hex: "#f1f5f9", priceUsd: 18, wears: 42, owned: true },
  { id: "shirt-white", name: "White dress shirt", title: "White long-sleeve button-down shirt", kind: "shirt", category: "Top", color: "White", hex: "#f8fafc", priceUsd: 38, wears: 10, owned: true, imageUrl: "/closet/white-shirt.jpg", garmentPhotoUrl: "https://fitmirror-teal.vercel.app/closet/white-shirt.jpg" },
  { id: "sweatshirt-cream", name: "Cream sweatshirt", title: "Cream crew-neck sweatshirt with Mount Fuji print", kind: "sweater", category: "Top", color: "Cream", hex: "#f5f0e6", priceUsd: 29, wears: 18, owned: true, imageUrl: "/closet/cream-sweatshirt.jpg", garmentPhotoUrl: "https://fitmirror-teal.vercel.app/closet/cream-sweatshirt.jpg" },
  { id: "jacket-anta-down", name: "Black down jacket", title: "Black puffer down jacket", kind: "jacket", category: "Outerwear", color: "Black", hex: "#1f2937", priceUsd: 89, wears: 15, owned: true, imageUrl: "/closet/anta-down-jacket.jpg", garmentPhotoUrl: "https://fitmirror-teal.vercel.app/closet/anta-down-jacket.jpg" },
  { id: "jacket-fleece-black", name: "Black fleece jacket", title: "Black fleece zip-up jacket", kind: "jacket", category: "Outerwear", color: "Black", hex: "#1f2937", priceUsd: 32, wears: 20, owned: true, imageUrl: "/closet/black-fleece-jacket.jpg", garmentPhotoUrl: "https://fitmirror-teal.vercel.app/closet/black-fleece-jacket.jpg" },
  { id: "trousers-black", name: "Black straight trousers", title: "Black straight-leg trousers", kind: "trousers", category: "Bottom", color: "Black", hex: "#1f2937", priceUsd: 52, wears: 30, owned: true },
  { id: "jeans-blue", name: "Blue jeans", title: "Blue straight-leg jeans", kind: "jeans", category: "Bottom", color: "Blue", hex: "#3b6ea5", priceUsd: 46, wears: 30, owned: true, imageUrl: "/closet/blue-jeans.jpg", garmentPhotoUrl: "https://fitmirror-teal.vercel.app/closet/blue-jeans.jpg" },
  { id: "skirt-midi", name: "Navy pleated midi skirt", title: "Navy pleated midi skirt", kind: "skirt", category: "Bottom", color: "Navy", hex: "#1e3a5f", priceUsd: 48, wears: 7, owned: true },
  { id: "sneakers-white", name: "White leather sneakers", title: "White leather sneakers", kind: "sneakers", category: "Shoes", color: "White", hex: "#e5e7eb", priceUsd: 85, wears: 60, owned: true },
  { id: "boots-brown", name: "Brown ankle boots", title: "Brown leather ankle boots", kind: "boots", category: "Shoes", color: "Brown", hex: "#7c4a21", priceUsd: 110, wears: 15, owned: true },
];

/** Suggested new pieces — the "one missing item" each outfit may recommend. */
export const SUGGESTED_PIECES: Garment[] = [
  { id: "new-overshirt", name: "Olive utility overshirt", title: "Olive cotton utility overshirt", kind: "shirt", category: "Outerwear", color: "Olive", hex: "#6b7c4a", priceUsd: 56, wears: 0, owned: false },
  { id: "new-blouse", name: "Burgundy silk blouse", title: "Burgundy silk blouse", kind: "blouse", category: "Top", color: "Burgundy", hex: "#7f1d3a", priceUsd: 68, wears: 0, owned: false },
  { id: "new-trousers", name: "Charcoal wide-leg trousers", title: "Charcoal pleated wide-leg trousers", kind: "trousers", category: "Bottom", color: "Charcoal", hex: "#374151", priceUsd: 72, wears: 0, owned: false },
];

export type Occasion = "Commute" | "Date" | "Interview" | "Travel";

export const OCCASIONS: { id: Occasion; blurb: string }[] = [
  { id: "Commute", blurb: "Smart, comfortable, all-day" },
  { id: "Date", blurb: "Polished but relaxed" },
  { id: "Interview", blurb: "Sharp, confident, minimal" },
  { id: "Travel", blurb: "Layers, comfort, one bag" },
];

export interface Outfit {
  id: string;
  name: string;
  occasion: Occasion;
  items: Garment[];
  /** The one piece you don't own yet (may be undefined = fully from your closet). */
  newPiece?: Garment;
  reason: string;
  /** % of pieces already in your closet. */
  ownScore: number;
  /** Average cost per wear across the outfit. */
  costPerWear: number;
}

interface OutfitTemplate {
  name: string;
  pick: { category: Category; kinds: GarmentKind[] }[];
  newPieceId?: string;
  reason: string;
}

const TEMPLATES: Record<Occasion, OutfitTemplate[]> = {
  Commute: [
    {
      name: "Sharp Commute",
      pick: [
        { category: "Top", kinds: ["shirt"] },
        { category: "Bottom", kinds: ["trousers"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["boots"] },
      ],
      reason: "White shirt + straight trousers reads office-ready, the down jacket finishes it, and boots handle the walk to the station.",
    },
    {
      name: "Smart Casual Commute",
      pick: [
        { category: "Top", kinds: ["sweater"] },
        { category: "Bottom", kinds: ["jeans"] },
        { category: "Outerwear", kinds: ["jacket"] },
        { category: "Shoes", kinds: ["sneakers"] },
      ],
      newPieceId: "new-overshirt",
      reason: "Sweatshirt + jeans is your go-to combo. Swap the down jacket for an olive overshirt and the whole outfit gets one new anchor piece.",
    },
    {
      name: "Minimal Monday",
      pick: [
        { category: "Top", kinds: ["tee"] },
        { category: "Bottom", kinds: ["trousers"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["sneakers"] },
      ],
      reason: "A white tee under your down jacket is the lowest-effort smart look you own — everything here already earns its cost per wear.",
    },
  ],
  Date: [
    {
      name: "Evening Ease",
      pick: [
        { category: "Top", kinds: ["sweater"] },
        { category: "Bottom", kinds: ["skirt"] },
        { category: "Shoes", kinds: ["boots"] },
      ],
      reason: "Soft sweatshirt against a pleated midi skirt, boots to ground it — polished without looking like you tried too hard.",
    },
    {
      name: "Denim Date",
      pick: [
        { category: "Top", kinds: ["shirt"] },
        { category: "Bottom", kinds: ["jeans"] },
        { category: "Outerwear", kinds: ["jacket"] },
        { category: "Shoes", kinds: ["sneakers"] },
      ],
      newPieceId: "new-blouse",
      reason: "Your jeans + down jacket base is solid. One burgundy silk blouse lifts it from daytime to evening — the only thing to buy.",
    },
    {
      name: "Classic & Clean",
      pick: [
        { category: "Top", kinds: ["tee"] },
        { category: "Bottom", kinds: ["skirt"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["boots"] },
      ],
      reason: "White tee, navy skirt, black down jacket: three neutrals that always work together, zero new purchases needed.",
    },
  ],
  Interview: [
    {
      name: "Boardroom Ready",
      pick: [
        { category: "Top", kinds: ["shirt"] },
        { category: "Bottom", kinds: ["trousers"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["boots"] },
      ],
      reason: "Crisp white shirt, pressed trousers, down jacket over the arm — the interviewer remembers you, not the outfit. Exactly the point.",
    },
    {
      name: "Modern Professional",
      pick: [
        { category: "Top", kinds: ["sweater"] },
        { category: "Bottom", kinds: ["trousers"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["boots"] },
      ],
      newPieceId: "new-trousers",
      reason: "A cream sweatshirt under your down jacket looks considered and calm. Wide-leg charcoal trousers would modernise the silhouette in one move.",
    },
    {
      name: "Quiet Confidence",
      pick: [
        { category: "Top", kinds: ["shirt"] },
        { category: "Bottom", kinds: ["jeans"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["boots"] },
      ],
      reason: "For a creative-role interview: blue jeans, white shirt, down jacket. Smart, but still you.",
    },
  ],
  Travel: [
    {
      name: "One-Bag Travel",
      pick: [
        { category: "Top", kinds: ["tee"] },
        { category: "Bottom", kinds: ["jeans"] },
        { category: "Outerwear", kinds: ["jacket"] },
        { category: "Shoes", kinds: ["sneakers"] },
      ],
      reason: "Tee, jeans, down jacket, sneakers — every piece earns its place in one bag, and layers handle any arrival weather.",
    },
    {
      name: "Airport Layers",
      pick: [
        { category: "Top", kinds: ["sweater"] },
        { category: "Bottom", kinds: ["trousers"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["sneakers"] },
      ],
      newPieceId: "new-overshirt",
      reason: "Sweatshirt + down jacket for the cold cabin, sneakers for the terminal. An olive overshirt packs flat as a spare layer.",
    },
    {
      name: "City Day Out",
      pick: [
        { category: "Top", kinds: ["shirt"] },
        { category: "Bottom", kinds: ["jeans"] },
        { category: "Outerwear", kinds: ["coat"] },
        { category: "Shoes", kinds: ["boots"] },
      ],
      reason: "White shirt under your down jacket with boots: walk-all-day comfort that still looks right in photos.",
    },
  ],
};

/** Rule-based planner. LLM reasons plug in later via lib/stylist.ts. */
export function planOutfits(occasion: Occasion, closet: Garment[]): Outfit[] {
  const all = [...closet, ...SUGGESTED_PIECES];
  return TEMPLATES[occasion].map((t, i) => {
    const items: Garment[] = [];
    for (const slot of t.pick) {
      const found =
        all.find(
          (g) =>
            g.category === slot.category &&
            slot.kinds.includes(g.kind) &&
            !items.some((x) => x.id === g.id),
        ) ??
        all.find((g) => g.category === slot.category && !items.some((x) => x.id === g.id));
      if (found) items.push(found);
    }
    const newPiece = t.newPieceId
      ? SUGGESTED_PIECES.find((g) => g.id === t.newPieceId)
      : undefined;
    const ownedCount = items.filter((g) => g.owned).length;
    const allPieces = newPiece ? [...items, newPiece] : items;
    const priced = allPieces.filter((g) => !g.priceUnknown);
    const cpw =
      priced.length > 0
        ? priced.reduce((s, g) => s + costPerWear(g), 0) / priced.length
        : 0;
    return {
      id: `${occasion}-${i}`,
      name: t.name,
      occasion,
      items,
      newPiece,
      reason: t.reason,
      ownScore: Math.round((ownedCount / Math.max(items.length, 1)) * 100),
      costPerWear: cpw,
    };
  });
}
