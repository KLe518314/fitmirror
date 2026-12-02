"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import GarmentArt, { garmentSvgString } from "@/components/GarmentArt";
import {
  OCCASIONS,
  STARTER_CLOSET,
  SUGGESTED_PIECES,
  costPerWear,
  fmtUsd,
  planOutfits,
  type Category,
  type Garment,
  type GarmentKind,
  type Occasion,
  type Outfit,
} from "@/lib/closet";
import { explainOutfit } from "@/lib/stylist";

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

/** Bundled demo model: an original illustration stand-in (public/demo-model.svg). */
const DEMO_MODEL_URL = "/demo-model.svg";

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read file."));
    r.readAsDataURL(file);
  });
}

function dataUrlToFile(dataUrl: string, name: string): File | null {
  const m = dataUrl.match(/^data:(image\/\w+);base64,(.+)$/);
  if (!m) return null;
  const bytes = atob(m[2]);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new File([arr], name, { type: m[1] });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("Could not load image."));
    im.src = src;
  });
}

/**
 * Mock preview compositor (client-side, clearly labelled — NOT a real try-on).
 * Draws the shopper's photo, overlays the hero garment's illustration (or the
 * garment's own uploaded photo) at the right body region, and stamps a
 * MOCK PREVIEW badge on it. The result is visibly different from the input,
 * so mock mode demonstrates the flow instead of looking broken.
 * Live mode never touches this — it shows Clothsy's generated image as-is.
 */
async function mockComposite(personDataUrl: string, garment: Garment): Promise<string> {
  const overlaySrc = garment.imageUrl
    ? garment.imageUrl
    : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        garmentSvgString(garment.kind, garment.hex),
      )}`;
  const [person, art] = await Promise.all([
    loadImage(personDataUrl),
    loadImage(overlaySrc),
  ]);
  const W = 600;
  const H = 800;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return personDataUrl;
  ctx.fillStyle = "#f5f5f4";
  ctx.fillRect(0, 0, W, H);
  const s = Math.max(W / person.width, H / person.height);
  const dw = person.width * s;
  const dh = person.height * s;
  ctx.drawImage(person, (W - dw) / 2, (H - dh) / 2, dw, dh);
  // Placement by garment category (fractions of the 600x800 frame).
  const place: Record<Category, [number, number, number, number]> = {
    Top: [0.28, 0.16, 0.44, 0.44],
    Outerwear: [0.24, 0.12, 0.52, 0.56],
    Bottom: [0.3, 0.48, 0.4, 0.42],
    Dress: [0.26, 0.14, 0.48, 0.62],
    Shoes: [0.3, 0.82, 0.4, 0.14],
    Accessory: [0.32, 0.08, 0.36, 0.2],
  };
  const [fx, fy, fw, fh] = place[garment.category] ?? place.Top;
  ctx.globalAlpha = 0.92;
  ctx.drawImage(art, W * fx, H * fy, W * fw, H * fh);
  ctx.globalAlpha = 1;
  const label = "MOCK PREVIEW — not a real try-on";
  ctx.font = "bold 22px sans-serif";
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = "rgba(0,0,0,0.72)";
  ctx.fillRect(16, 16, tw + 24, 40);
  ctx.fillStyle = "#fbbf24";
  ctx.fillText(label, 28, 43);
  return canvas.toDataURL("image/jpeg", 0.9);
}

interface Look {
  id: string;
  outfitName: string;
  resultUrl: string;
  mode: "mock" | "live";
  date: string;
}

const KIND_LABELS: Record<GarmentKind, string> = {
  tee: "T-shirt",
  shirt: "Shirt",
  blouse: "Blouse",
  sweater: "Sweater",
  jacket: "Jacket",
  coat: "Coat",
  trousers: "Trousers",
  jeans: "Jeans",
  skirt: "Skirt",
  dress: "Dress",
  sneakers: "Sneakers",
  boots: "Boots",
  scarf: "Scarf",
};

export default function Home() {
  const [personFile, setPersonFile] = useState<File | null>(null);
  const [personUrl, setPersonUrl] = useState<string | null>(null);
  const [useDemoModel, setUseDemoModel] = useState(false);
  const [consent, setConsent] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [closet, setCloset] = useState<Garment[]>(STARTER_CLOSET);
  const [closetLoaded, setClosetLoaded] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState<Category>("Top");
  const [newKind, setNewKind] = useState<GarmentKind>("tee");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [newPrice, setNewPrice] = useState("40");

  const [occasion, setOccasion] = useState<Occasion | null>(null);
  const [selectedOutfit, setSelectedOutfit] = useState<Outfit | null>(null);

  const [serverMode, setServerMode] = useState<"mock" | "live">("mock");
  const [serverCredits, setServerCredits] = useState<number | null>(null);
  const [tryonBusy, setTryonBusy] = useState(false);
  const [tryonError, setTryonError] = useState<string | null>(null);
  const [tryonResult, setTryonResult] = useState<{
    url: string;
    mode: "mock" | "live";
    message: string;
  } | null>(null);

  const [lookbook, setLookbook] = useState<Look[]>([]);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const garmentInputRef = useRef<HTMLInputElement>(null);

  // Server mode (mock vs live) + remaining credits.
  useEffect(() => {
    fetch("/api/tryon")
      .then((r) => r.json())
      .then((d) => {
        if (d.mode === "live") setServerMode("live");
        if (typeof d.credits === "number") setServerCredits(d.credits);
      })
      .catch(() => undefined);
  }, []);

  // Persist closet + lookbook locally (no account, no backend yet).
  useEffect(() => {
    try {
      const raw = localStorage.getItem("fitmirror-closet");
      if (raw) setCloset(JSON.parse(raw));
      const looks = localStorage.getItem("fitmirror-lookbook");
      if (looks) setLookbook(JSON.parse(looks));
    } catch {
      /* corrupted storage: keep defaults */
    }
    setClosetLoaded(true);
  }, []);
  useEffect(() => {
    if (closetLoaded) localStorage.setItem("fitmirror-closet", JSON.stringify(closet));
  }, [closet, closetLoaded]);
  useEffect(() => {
    localStorage.setItem("fitmirror-lookbook", JSON.stringify(lookbook));
  }, [lookbook]);

  const outfits = useMemo(
    () => (occasion ? planOutfits(occasion, closet) : []),
    [occasion, closet],
  );

  async function onPhotoChange(file: File | undefined) {
    setPhotoError(null);
    setTryonResult(null);
    setUseDemoModel(false);
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type)) {
      setPhotoError("Please upload a JPEG or PNG photo.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError("Photo must be under 4 MB.");
      return;
    }
    setPersonFile(file);
    setPersonUrl(await fileToDataUrl(file));
  }

  /** Demo model: an original illustration stand-in, not a real person.
      Lets the whole flow run without a photo; mock previews only — a live
      AI try-on still needs the shopper's own full-body photo. */
  function useDemoModelPhoto() {
    setPhotoError(null);
    setTryonResult(null);
    setPersonFile(null);
    setUseDemoModel(true);
    setPersonUrl(DEMO_MODEL_URL);
  }

  function addGarment() {
    if (!newName.trim()) return;
    const g: Garment = {
      id: `user-${Date.now()}`,
      name: newName.trim(),
      title: newName.trim(),
      kind: newKind,
      category: newCategory,
      color: "Custom",
      hex: "#a78bfa",
      priceUsd: Math.max(0, Number(newPrice) || 0),
      wears: 0,
      owned: true,
    };
    if (newFile) {
      fileToDataUrl(newFile).then((url) => {
        setCloset((c) => [...c, { ...g, imageUrl: url }]);
      });
    } else {
      setCloset((c) => [...c, g]);
    }
    setNewName("");
    setNewFile(null);
    setNewPrice("40");
  }

  /** Hero garment = the piece we try on for an outfit (outerwear first, else top). */
  function heroGarment(outfit: Outfit): Garment | undefined {
    return (
      outfit.items.find((g) => g.category === "Outerwear") ??
      outfit.items.find((g) => g.category === "Top") ??
      outfit.items[0]
    );
  }

  async function runTryOn(outfit: Outfit) {
    setTryonError(null);
    setTryonResult(null);
    if (!personFile && !useDemoModel) {
      setTryonError("Upload your full-body photo first (Step 1) — or use the demo model.");
      return;
    }
    if (!consent && !useDemoModel) {
      setTryonError("Please tick the consent box first — try-on needs your agreement.");
      return;
    }
    const hero = heroGarment(outfit);
    if (!hero) {
      setTryonError("This outfit has no garment to try on.");
      return;
    }
    // Demo model: mock preview only, composited client-side — no server
    // call, no credits, no real person involved.
    if (useDemoModel) {
      if (serverMode === "live") {
        setTryonError("The demo model is an illustration — upload your own photo for a live AI try-on.");
        return;
      }
      setTryonBusy(true);
      try {
        const resultUrl = await mockComposite(DEMO_MODEL_URL, hero);
        setTryonResult({
          url: resultUrl,
          mode: "mock",
          message: "MOCK PREVIEW on the demo model — an illustration stand-in, not a real person. Upload your own photo to see the look on you.",
        });
        setSelectedOutfit(outfit);
      } catch {
        setTryonError("Could not render the demo preview. Try again.");
      } finally {
        setTryonBusy(false);
      }
      return;
    }
    if (!personFile) {
      setTryonError("Upload your full-body photo first (Step 1) — or use the demo model.");
      return;
    }
    setTryonBusy(true);
    try {
      const form = new FormData();
      form.append("photo", personFile);
      form.append("title", hero.title);
      form.append("consent", "true");
      form.append("requestId", `fitmirror-${outfit.id}-${Date.now()}`);
      if (hero.imageUrl) {
        const gf = dataUrlToFile(hero.imageUrl, "garment.jpg");
        if (gf) form.append("garmentPhoto", gf);
      } else if (hero.garmentPhotoUrl) {
        form.append("garmentUrl", hero.garmentPhotoUrl);
      }
      const res = await fetch("/api/tryon", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Try-on failed.");
      let resultUrl: string = data.resultUrl;
      if (data.mode === "mock") {
        // Mock mode: composite the garment onto the photo client-side so the
        // preview is visibly different from the input (falls back to the raw
        // photo if compositing fails — still labelled mock either way).
        try {
          resultUrl = await mockComposite(data.resultUrl, hero);
        } catch {
          resultUrl = data.resultUrl;
        }
      }
      setTryonResult({ url: resultUrl, mode: data.mode, message: data.message });
      setSelectedOutfit(outfit);
    } catch (e) {
      setTryonError(e instanceof Error ? e.message : "Try-on failed.");
    } finally {
      setTryonBusy(false);
    }
  }

  function saveLook() {
    if (!tryonResult || !selectedOutfit) return;
    setLookbook((l) => [
      {
        id: `look-${Date.now()}`,
        outfitName: selectedOutfit.name,
        resultUrl: tryonResult.url,
        mode: tryonResult.mode,
        date: new Date().toLocaleString(),
      },
      ...l,
    ]);
  }

  const ownCount = closet.filter((g) => g.owned).length;
  const pricedCloset = closet.filter((g) => !g.priceUnknown);
  const avgCpw =
    pricedCloset.length > 0
      ? pricedCloset.reduce((s, g) => s + costPerWear(g), 0) / pricedCloset.length
      : 0;

  return (
    <div className="min-h-screen bg-stone-50 font-sans text-stone-900">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-600 text-lg font-bold text-white">F</span>
            <span className="text-xl font-bold tracking-tight">FitMirror</span>
            <span className="hidden rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 sm:inline">
              Styling &amp; Wardrobe
            </span>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              serverMode === "live"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-stone-200 text-stone-700"
            }`}
          >
            {serverMode === "live"
              ? `● LIVE try-on${serverCredits !== null ? ` · ${serverCredits} credits left` : ""}`
              : "● MOCK MODE — key not configured yet"}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20">
        {/* Hero */}
        <section className="py-10 text-center sm:py-14">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-700">
            HackTheFashion Global&apos;26 · Built on the Clothsy AI try-on API
          </p>
          <h1 className="mx-auto mt-3 max-w-3xl text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            Wear what you already own — then see it on you.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-stone-600">
            FitMirror digitises your closet, plans complete outfits around the
            clothes you own, and renders them on your real body with AI
            try-on — so you only buy the one piece you&apos;re actually missing.
          </p>
          <div className="mx-auto mt-8 grid max-w-3xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
            {[
              ["1 · One photo", "Upload a full-body photo once — or use the demo model. It becomes your reusable Fit Avatar."],
              ["2 · Your closet", "Add the clothes you own. We track cost per wear, not just price."],
              ["3 · Full outfits", "Pick an occasion, get 3 outfits, try the look on yourself."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="font-bold">{t}</p>
                <p className="mt-1 text-sm text-stone-600">{d}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm text-stone-600">
            <span className="rounded-full bg-white px-3 py-1 ring-1 ring-stone-200">{ownCount} pieces in your closet</span>
            <span className="rounded-full bg-white px-3 py-1 ring-1 ring-stone-200">Avg. {fmtUsd(avgCpw)} per wear</span>
            <span className="rounded-full bg-white px-3 py-1 ring-1 ring-stone-200">Any body, any size — your photo, not a stock model</span>
          </div>
        </section>

        {/* Step 1 — photo */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <h2 className="text-xl font-bold">Step 1 — Your photo</h2>
          <p className="mt-1 text-sm text-stone-600">
            One clear, full-length photo of yourself (adult only). Your photo stays
            in your browser until you run a try-on — it is only sent to Clothsy&apos;s
            servers with your consent, and only to generate your try-on image.
            No photo handy? Use the demo model below — an illustration stand-in,
            not a real person — and the whole flow still works.
          </p>
          <div className="mt-4 flex flex-col gap-4 sm:flex-row">
            <div className="flex-1">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png"
                className="hidden"
                onChange={(e) => onPhotoChange(e.target.files?.[0])}
              />
              <button
                onClick={() => photoInputRef.current?.click()}
                className="w-full rounded-xl bg-stone-900 px-4 py-3 font-semibold text-white hover:bg-stone-700"
              >
                {personUrl && !useDemoModel ? "Change photo" : "Upload a full-body photo"}
              </button>
              <button
                onClick={useDemoModelPhoto}
                className="mt-2 w-full rounded-xl bg-white px-4 py-3 font-semibold text-stone-800 ring-1 ring-stone-300 hover:bg-stone-100"
              >
                {useDemoModel ? "Demo model selected" : "Use the demo model instead"}
              </button>
              {photoError && <p className="mt-2 text-sm font-semibold text-red-600">{photoError}</p>}
              {useDemoModel ? (
                <p className="mt-4 text-sm text-stone-600">
                  The demo model is an illustration, not a real person — no consent
                  needed. Upload your own photo anytime to see looks on you.
                </p>
              ) : (
                <label className="mt-4 flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-amber-600"
                  />
                  <span>
                    I am an adult and I consent to my photo being processed for
                    virtual try-on.
                  </span>
                </label>
              )}
            </div>
            <div className="flex w-full justify-center sm:w-56">
              {personUrl ? (
                <div className="text-center">
                  <img src={personUrl} alt={useDemoModel ? "Demo model — illustration stand-in" : "Your uploaded full-body photo"} className="max-h-72 rounded-xl object-contain ring-1 ring-stone-200" />
                  {useDemoModel && (
                    <p className="mt-2 text-xs font-semibold text-stone-500">Demo model — illustration stand-in</p>
                  )}
                </div>
              ) : (
                <div className="flex h-56 w-56 items-center justify-center rounded-xl bg-stone-100 text-center text-sm text-stone-500 ring-1 ring-stone-200">
                  Your photo appears here
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Step 2 — closet */}
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold">Step 2 — Your closet</h2>
            <p className="text-sm text-stone-500">
              5 real pieces from your closet so far (black down jacket, black
              fleece jacket, white shirt, blue jeans, cream sweatshirt) — the
              rest are original illustrations until your photos arrive.
            </p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {closet.map((g) => (
              <article key={g.id} className="overflow-hidden rounded-xl ring-1 ring-stone-200">
                <div className="flex h-28 items-center justify-center bg-stone-100 p-3">
                  {g.imageUrl ? (
                    <img src={g.imageUrl} alt={g.name} className="h-full w-full object-contain" />
                  ) : (
                    <div className="h-24 w-24">
                      <GarmentArt kind={g.kind} hex={g.hex} label={g.name} />
                    </div>
                  )}
                </div>
                <div className="p-3">
                  <p className="text-sm font-bold leading-tight">{g.name}</p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {KIND_LABELS[g.kind]} · {g.color} · {g.owned ? "Owned" : "Suggested"}
                  </p>
                  <p className="mt-1 text-xs text-stone-600">
                    {g.priceUnknown ? (
                      "Price not set yet"
                    ) : (
                      <>
                        {fmtUsd(g.priceUsd)} · {g.wears} wears ·{" "}
                        <span className="font-semibold text-amber-700">{fmtUsd(costPerWear(g))}/wear</span>
                      </>
                    )}
                  </p>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-5 rounded-xl bg-stone-50 p-4 ring-1 ring-stone-200">
            <p className="font-semibold">Add a piece you own</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Name
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Green linen shirt" className="w-52 rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Category
                <select value={newCategory} onChange={(e) => setNewCategory(e.target.value as Category)} className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal">
                  {(["Top", "Bottom", "Outerwear", "Dress", "Shoes", "Accessory"] as Category[]).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Style
                <select value={newKind} onChange={(e) => setNewKind(e.target.value as GarmentKind)} className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal">
                  {(Object.keys(KIND_LABELS) as GarmentKind[]).map((k) => (
                    <option key={k} value={k}>{KIND_LABELS[k]}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold">
                Price (USD)
                <input value={newPrice} onChange={(e) => setNewPrice(e.target.value)} inputMode="decimal" className="w-24 rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal" />
              </label>
              <input
                ref={garmentInputRef}
                type="file"
                accept="image/jpeg,image/png"
                className="hidden"
                onChange={(e) => setNewFile(e.target.files?.[0] ?? null)}
              />
              <button onClick={() => garmentInputRef.current?.click()} className="rounded-lg bg-white px-3 py-2 text-sm font-semibold ring-1 ring-stone-300 hover:bg-stone-100">
                {newFile ? `Photo: ${newFile.name}` : "Add a photo (optional)"}
              </button>
              <button onClick={addGarment} disabled={!newName.trim()} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 hover:bg-amber-700">
                Add to closet
              </button>
            </div>
            <p className="mt-2 text-xs text-stone-500">
              Tip: a garment photo unlocks a real Clothsy try-on for that piece once the live key arrives. Illustrated pieces render as mock previews.
            </p>
          </div>
        </section>

        {/* Step 3 — planner */}
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <h2 className="text-xl font-bold">Step 3 — Plan an outfit</h2>
          <p className="mt-1 text-sm text-stone-600">
            Pick an occasion. FitMirror builds 3 complete outfits from your closet
            first, and only suggests buying the one piece you&apos;re missing.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {OCCASIONS.map((o) => (
              <button
                key={o.id}
                onClick={() => { setOccasion(o.id); setSelectedOutfit(null); setTryonResult(null); }}
                className={`rounded-full px-4 py-2 text-sm font-semibold ring-1 ${
                  occasion === o.id ? "bg-stone-900 text-white ring-stone-900" : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-100"
                }`}
              >
                {o.id} · {o.blurb}
              </button>
            ))}
          </div>

          {occasion && (
            <div className="mt-5 grid gap-4 lg:grid-cols-3">
              {outfits.map((outfit) => {
                const expl = explainOutfit(outfit);
                const hero = heroGarment(outfit);
                return (
                  <article key={outfit.id} className="flex flex-col rounded-xl ring-1 ring-stone-200">
                    <div className="border-b border-stone-100 p-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-bold">{outfit.name}</h3>
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                          {outfit.ownScore}% yours
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-stone-600">{expl.reason}</p>
                      <p className="mt-1 text-xs text-stone-500">
                        Avg. {fmtUsd(outfit.costPerWear)}/wear · {outfit.items.length} pieces
                        {outfit.newPiece ? ` · Buy: ${outfit.newPiece.name} (${fmtUsd(outfit.newPiece.priceUsd)})` : " · Nothing to buy"}
                      </p>
                    </div>
                    <div className="flex flex-1 flex-wrap gap-2 p-4">
                      {outfit.items.map((g) => (
                        <span key={g.id} className="flex items-center gap-2 rounded-lg bg-stone-50 px-2 py-1 text-xs font-semibold ring-1 ring-stone-200">
                          <span className="h-8 w-8 overflow-hidden rounded">
                            {g.imageUrl ? (
                              <img src={g.imageUrl} alt={g.name} className="h-full w-full object-cover" />
                            ) : (
                              <GarmentArt kind={g.kind} hex={g.hex} label={g.name} />
                            )}
                          </span>
                          {g.name}
                        </span>
                      ))}
                      {outfit.newPiece && (
                        <span className="flex items-center gap-2 rounded-lg bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                          <span className="h-8 w-8"><GarmentArt kind={outfit.newPiece.kind} hex={outfit.newPiece.hex} label={outfit.newPiece.name} /></span>
                          + {outfit.newPiece.name} (new)
                        </span>
                      )}
                    </div>
                    <div className="p-4 pt-0">
                      <button
                        onClick={() => runTryOn(outfit)}
                        disabled={tryonBusy}
                        className="w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 hover:bg-amber-700"
                      >
                        {tryonBusy ? "Trying on…" : `Try this on — ${hero?.name ?? "outfit"}`}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {tryonError && (
            <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{tryonError}</p>
          )}
        </section>

        {/* Try-on result */}
        {(tryonResult || tryonBusy) && (
          <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold">
                Try-on result{selectedOutfit ? ` — ${selectedOutfit.name}` : ""}
              </h2>
              {tryonResult && (
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${tryonResult.mode === "live" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                  {tryonResult.mode === "live" ? "AI-GENERATED · Clothsy live try-on" : "MOCK PREVIEW · not AI-generated"}
                </span>
              )}
            </div>
            {tryonBusy && <p className="mt-3 text-sm text-stone-600">Generating your try-on — usually under 30 seconds…</p>}
            {tryonResult && (
              <>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <figure>
                    <figcaption className="mb-2 text-sm font-semibold text-stone-500">Before — {useDemoModel ? "demo model" : "you"}</figcaption>
                    {personUrl ? (
                      <img src={personUrl} alt="Before try-on" className="max-h-96 w-full rounded-xl object-contain ring-1 ring-stone-200" />
                    ) : (
                      <div className="flex h-64 items-center justify-center rounded-xl bg-stone-100 text-sm text-stone-500">No photo</div>
                    )}
                  </figure>
                  <figure>
                    <figcaption className="mb-2 text-sm font-semibold text-stone-500">After — try-on result</figcaption>
                    <img src={tryonResult.url} alt="Try-on result" className="max-h-96 w-full rounded-xl object-contain ring-1 ring-stone-200" />
                  </figure>
                </div>
                <p className="mt-3 text-sm text-stone-600">{tryonResult.message}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={saveLook} className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700">
                    Save to lookbook
                  </button>
                  {tryonResult.mode === "mock" && (
                    <span className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
                      Chained full-outfit try-on (top → bottom → outerwear) unlocks with the live key — each outfit currently renders its hero piece.
                    </span>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* Lookbook */}
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <h2 className="text-xl font-bold">Your lookbook</h2>
          <p className="mt-1 text-sm text-stone-600">Saved looks live in your browser (localStorage). No account needed.</p>
          {lookbook.length === 0 ? (
            <p className="mt-4 rounded-xl bg-stone-50 px-4 py-6 text-center text-sm text-stone-500 ring-1 ring-stone-200">
              Nothing saved yet — run a try-on and save your favourite look.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {lookbook.map((look) => (
                <figure key={look.id} className="overflow-hidden rounded-xl ring-1 ring-stone-200">
                  <img src={look.resultUrl} alt={look.outfitName} className="h-48 w-full object-cover" />
                  <figcaption className="p-3">
                    <p className="text-sm font-bold">{look.outfitName}</p>
                    <p className="text-xs text-stone-500">{look.date} · {look.mode === "live" ? "Live try-on" : "Mock preview"}</p>
                    <button
                      onClick={() => setLookbook((l) => l.filter((x) => x.id !== look.id))}
                      className="mt-2 text-xs font-semibold text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </section>

        {/* How it works / footer */}
        <section className="mt-6 rounded-2xl bg-stone-900 p-5 text-stone-200 sm:p-6">
          <h2 className="text-lg font-bold text-white">How FitMirror uses the Clothsy AI try-on API</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>Your photo is uploaded from our server only (<code className="text-amber-300">POST /images</code>), then a try-on is started with the garment image, its title, and <code className="text-amber-300">consent: true</code>.</li>
            <li>The API key is held server-side in <code className="text-amber-300">CLOTHSY_API_KEY</code> — it never ships to the browser.</li>
            <li>One credit per finished try-on; failed try-ons are refunded by Clothsy. This demo runs in mock mode until the hackathon key arrives, so no credits are spent while building.</li>
            <li>Every result is labelled AI-generated, and try-ons only run on photos of consenting adults.</li>
            <li>The demo model is an original illustration, not a photo of a person — it only ever renders mock previews, never a live try-on.</li>
          </ul>
          <p className="mt-4 text-xs text-stone-400">
            FitMirror — HackTheFashion Global&apos;26, Styling &amp; Wardrobe track. Solo builder: Keke Chen (KLe518314). Suggested pieces are placeholders; no brands are endorsed.
          </p>
        </section>
      </main>
    </div>
  );
}
