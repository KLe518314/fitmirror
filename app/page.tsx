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
import {
  explainOutfit,
  fetchLlmExplanation,
  outfitKey,
  type OutfitExplanation,
} from "@/lib/stylist";

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

/** Bundled demo model: an original illustration stand-in (public/demo-model.svg). */
const DEMO_MODEL_URL = "/demo-model.svg";

/** AI-generated stand-in photo (public/demo-standin.jpg): a fictional adult,
    full-body, white tee + jeans, clear face. NOT a real person — it exists
    so visitors can run the live chained try-on without uploading a photo.
    Labelled as AI-generated everywhere it appears. */
const DEMO_STANDIN_URL = "/demo-standin.jpg";

/** Layering order for a chained try-on: innermost first, outermost last,
    so each new garment lands on top of the previous ones. */
const LAYER_ORDER: Category[] = ["Top", "Dress", "Bottom", "Outerwear", "Shoes", "Accessory"];

/** Garments in an outfit that can go through the live chain: only pieces
    with a real photo (a public garment URL, or an uploaded photo).
    Illustrated placeholders stay mock-only and are skipped. */
function chainableItems(outfit: Outfit): Garment[] {
  return outfit.items
    .filter((g) => g.imageUrl || g.garmentPhotoUrl)
    .sort((a, b) => LAYER_ORDER.indexOf(a.category) - LAYER_ORDER.indexOf(b.category));
}

/** Attach a garment to a try-on form: uploaded photo as a File when the
    closet holds a data URL, otherwise the public garment URL. */
function appendGarment(form: FormData, garment: Garment) {
  if (garment.imageUrl) {
    const gf = dataUrlToFile(garment.imageUrl, "garment.jpg");
    if (gf) {
      form.append("garmentPhoto", gf);
      return;
    }
  }
  if (garment.garmentPhotoUrl) form.append("garmentUrl", garment.garmentPhotoUrl);
}

/** The stand-in photo as an uploadable File (same-origin fetch, no CORS). */
async function fetchStandinFile(): Promise<File> {
  const res = await fetch(DEMO_STANDIN_URL);
  const blob = await res.blob();
  return new File([blob], "standin.jpg", { type: blob.type || "image/jpeg" });
}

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
  const [useStandin, setUseStandin] = useState(false);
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
  /** Per-step progress of the running / last chained try-on. */
  const [chainSteps, setChainSteps] = useState<
    { name: string; status: "queued" | "running" | "done" | "failed" }[] | null
  >(null);

  const [lookbook, setLookbook] = useState<Look[]>([]);
  /** LLM stylist rationales by outfitKey, filled in as /api/stylist answers. */
  const [llmReasons, setLlmReasons] = useState<
    Record<string, OutfitExplanation>
  >({});
  const llmFetchedRef = useRef<Set<string>>(new Set());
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

  // Upgrade outfit reasons with LLM rationales when the server offers them;
  // rule-based text shows instantly and stays if the LLM is unavailable.
  useEffect(() => {
    outfits.forEach((outfit) => {
      const key = outfitKey(outfit);
      if (llmFetchedRef.current.has(key)) return;
      llmFetchedRef.current.add(key);
      fetchLlmExplanation(outfit).then((expl) => {
        if (expl.source === "llm") {
          setLlmReasons((prev) => ({ ...prev, [key]: expl }));
        }
      });
    });
  }, [outfits]);

  /** The outfit with the most chainable real-photo pieces across all
      occasions — the one the hero "try it on the stand-in" button runs. */
  const standinOutfit = useMemo(() => {
    let best: Outfit | null = null;
    let bestCount = 0;
    (["Commute", "Date", "Interview", "Travel"] as Occasion[]).forEach((o) => {
      planOutfits(o, closet).forEach((outfit) => {
        const n = chainableItems(outfit).length;
        if (n > bestCount) {
          best = outfit;
          bestCount = n;
        }
      });
    });
    return best;
  }, [closet]);

  /** Cost label for a chain: exact credits live, free in mock mode. */
  function chainCostLabel(n: number): string {
    return serverMode === "live"
      ? `${n} credit${n === 1 ? "" : "s"}`
      : "free mock preview";
  }

  async function onPhotoChange(file: File | undefined) {
    setPhotoError(null);
    setTryonResult(null);
    setChainSteps(null);
    setUseDemoModel(false);
    setUseStandin(false);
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
    setChainSteps(null);
    setPersonFile(null);
    setUseStandin(false);
    setUseDemoModel(true);
    setPersonUrl(DEMO_MODEL_URL);
  }

  /** AI-generated stand-in photo: a fictional adult, not a real person, so
      no consent is needed — and unlike the illustration demo model, it CAN
      run live try-ons, including the full chained outfit. */
  function useStandinPhoto() {
    setPhotoError(null);
    setTryonResult(null);
    setChainSteps(null);
    setPersonFile(null);
    setUseDemoModel(false);
    setUseStandin(true);
    setPersonUrl(DEMO_STANDIN_URL);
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
    setChainSteps(null);
    if (!personFile && !useDemoModel && !useStandin) {
      setTryonError("Upload your full-body photo first (Step 1) — or use the demo model or the AI-generated stand-in.");
      return;
    }
    if (!consent && !useDemoModel && !useStandin) {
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
        setTryonError("The demo model is an illustration — upload your own photo, or use the AI-generated stand-in, for a live AI try-on.");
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
    // Photo source: the AI-generated stand-in is fetched as a File; your
    // own upload is used as-is. (The stand-in is a fictional person, so no
    // consent box is needed for it — consent is only for real photos.)
    let startFile: File | null = null;
    if (useStandin) {
      try {
        startFile = await fetchStandinFile();
      } catch {
        setTryonError("Could not load the AI-generated stand-in photo. Try again.");
        return;
      }
    } else if (personFile) {
      startFile = personFile;
    }
    if (!startFile) {
      setTryonError("Upload your full-body photo first (Step 1) — or use the demo model or the AI-generated stand-in.");
      return;
    }
    setTryonBusy(true);
    try {
      const form = new FormData();
      form.append("photo", startFile);
      form.append("title", hero.title);
      form.append("consent", "true");
      form.append("requestId", `fitmirror-${outfit.id}-${Date.now()}`);
      appendGarment(form, hero);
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

  /**
   * Chained full-outfit try-on — the headline feature. Runs the outfit's
   * real-photo garments one after another (top → bottom → outerwear):
   * step 1 uploads the person photo, every later step sends the previous
   * step's resultUrl back as personImageUrl, so the whole outfit lands on
   * the same body. 1 credit per garment in live mode; free mock composites
   * when the key is not configured. A failed step stops the chain, keeps
   * the last good image, and costs nothing (Clothsy refunds failures).
   */
  async function runChain(outfit: Outfit, opts?: { standin?: boolean }) {
    setTryonError(null);
    setTryonResult(null);
    setChainSteps(null);
    const steps = chainableItems(outfit);
    if (steps.length === 0) {
      setTryonError("This outfit has no garment with a real photo yet — add garment photos to unlock the full-outfit try-on.");
      return;
    }
    const standin = opts?.standin ?? useStandin;
    if (standin) {
      setUseStandin(true);
      setUseDemoModel(false);
      setPersonFile(null);
      setPersonUrl(DEMO_STANDIN_URL);
    }
    // Photo source.
    let startFile: File | null = null;
    let startUrl: string | null = null; // mock-mode working image
    if (standin) {
      try {
        startFile = await fetchStandinFile();
      } catch {
        setTryonError("Could not load the AI-generated stand-in photo. Try again.");
        return;
      }
    } else if (useDemoModel) {
      if (serverMode === "live") {
        setTryonError("The demo model is an illustration — upload your own photo, or use the AI-generated stand-in, for a live full-outfit try-on.");
        return;
      }
      startUrl = DEMO_MODEL_URL;
    } else if (personFile) {
      if (!consent) {
        setTryonError("Please tick the consent box first — try-on needs your agreement.");
        return;
      }
      startFile = personFile;
    } else {
      setTryonError("Upload your full-body photo first (Step 1) — or use the demo model or the AI-generated stand-in.");
      return;
    }

    const runId = Date.now();
    const cost = steps.length;
    setChainSteps(steps.map((g) => ({ name: g.name, status: "queued" as const })));
    setSelectedOutfit(outfit);
    setTryonBusy(true);
    // Scroll the progress panel into view.
    setTimeout(() => document.getElementById("tryon-result")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    let currentUrl: string | null = startUrl;
    const currentFile: File | null = startFile;
    let lastGoodUrl: string | null = null;
    let lastGoodMode: "mock" | "live" = serverMode;
    let stepIndex = -1;
    const refreshCredits = () => {
      fetch("/api/tryon")
        .then((r) => r.json())
        .then((d) => {
          if (typeof d.credits === "number") setServerCredits(d.credits);
        })
        .catch(() => undefined);
    };
    try {
      for (let i = 0; i < steps.length; i++) {
        stepIndex = i;
        const g = steps[i];
        setChainSteps((s) => (s ? s.map((x, j) => (j === i ? { ...x, status: "running" } : x)) : s));
        if (serverMode === "mock") {
          // Free client-side mock chain: composite each garment onto the
          // running image. No server call, no credits spent.
          const src = currentUrl ?? (currentFile ? await fileToDataUrl(currentFile) : null);
          if (!src) throw new Error("No photo to start from.");
          currentUrl = await mockComposite(src, g);
          lastGoodUrl = currentUrl;
          lastGoodMode = "mock";
        } else {
          const form = new FormData();
          if (i === 0 && currentFile) form.append("photo", currentFile);
          else if (currentUrl) form.append("personImageUrl", currentUrl);
          else throw new Error("Lost the previous try-on image.");
          form.append("title", g.title);
          form.append("consent", "true");
          form.append("requestId", `fitmirror-chain-${outfit.id}-${i}-${runId}`);
          appendGarment(form, g);
          const res = await fetch("/api/tryon", { method: "POST", body: form });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "Try-on failed.");
          currentUrl = data.resultUrl as string;
          lastGoodUrl = currentUrl;
          lastGoodMode = data.mode;
        }
        setChainSteps((s) => (s ? s.map((x, j) => (j === i ? { ...x, status: "done" } : x)) : s));
        if (serverMode === "live") setServerCredits((c) => (c !== null ? Math.max(0, c - 1) : c));
      }
      setTryonResult({
        url: lastGoodUrl as string,
        mode: lastGoodMode,
        message:
          lastGoodMode === "live"
            ? `Full-outfit try-on complete — ${cost} garment${cost === 1 ? "" : "s"}, ${cost} credit${cost === 1 ? "" : "s"}, chained top → bottom → outerwear on the same body. AI-generated with the Clothsy AI try-on API.`
            : `MOCK PREVIEW of the full outfit — ${cost} piece${cost === 1 ? "" : "s"} composited in your browser, not a real try-on. Run it live on your photo or the AI-generated stand-in to see the real thing.`,
      });
      refreshCredits();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Try-on failed.";
      const failedName = stepIndex >= 0 ? steps[stepIndex].name : "the first step";
      setChainSteps((s) =>
        s ? s.map((x, j) => (j === stepIndex ? { ...x, status: "failed" } : x)) : s,
      );
      if (lastGoodUrl) {
        setTryonResult({
          url: lastGoodUrl,
          mode: lastGoodMode,
          message: `Stopped at “${failedName}” — showing the last good step below. Nothing after it was tried on.`,
        });
      }
      setTryonError(
        `Full-outfit try-on stopped at step ${stepIndex + 1} (${failedName}): ${msg} Clothsy refunds failed try-ons automatically, so that step cost no credit.`,
      );
      refreshCredits();
    } finally {
      setTryonBusy(false);
    }
  }

  /** Hero shortcut: run the best full outfit on the AI-generated stand-in. */
  async function runStandinChain() {
    if (!standinOutfit) {
      setTryonError("No outfit with real garment photos is available yet.");
      return;
    }
    await runChain(standinOutfit, { standin: true });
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
            See the whole outfit on you — not one piece at a time.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-stone-600">
            FitMirror chains Clothsy AI try-ons garment by garment — top, then
            bottom, then outerwear — so the full outfit is rendered on your
            body, not a stock model. One credit per piece, and you see every
            step happen. No photo handy? Run it on our AI-generated stand-in.
          </p>
          <div className="mt-6">
            <button
              onClick={runStandinChain}
              disabled={tryonBusy || !standinOutfit}
              className="rounded-xl bg-amber-600 px-6 py-3 text-base font-bold text-white shadow-sm disabled:opacity-50 hover:bg-amber-700"
            >
              {tryonBusy
                ? "Trying on the full outfit…"
                : standinOutfit
                  ? `Try a full outfit on the AI-generated stand-in — ${chainableItems(standinOutfit).length} pieces · ${chainCostLabel(chainableItems(standinOutfit).length)}`
                  : "Try a full outfit on the AI-generated stand-in"}
            </button>
            <p className="mt-2 text-xs text-stone-500">
              The stand-in is an AI-generated fictional person, not a real photo — labelled everywhere as such. Your own photo works the same way.
            </p>
          </div>
          <div className="mx-auto mt-8 grid max-w-3xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
            {[
              ["1 · One photo", "Upload a full-body photo once — or use the demo model or the AI-generated stand-in. It becomes your reusable Fit Avatar."],
              ["2 · Your closet", "Add the clothes you own. We track cost per wear, not just price."],
              ["3 · Full outfits, chained", "Pick an occasion, get 3 outfits, try the whole look on yourself — one Clothsy call per piece, each result feeding the next."],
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
            not a real person — for mock previews, or the AI-generated stand-in
            to run the live full-outfit try-on with no upload at all.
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
              <button
                onClick={useStandinPhoto}
                className="mt-2 w-full rounded-xl bg-amber-600 px-4 py-3 font-semibold text-white hover:bg-amber-700"
              >
                {useStandin ? "AI-generated stand-in selected" : "Try with our demo model (AI-generated stand-in)"}
              </button>
              {photoError && <p className="mt-2 text-sm font-semibold text-red-600">{photoError}</p>}
              {useDemoModel ? (
                <p className="mt-4 text-sm text-stone-600">
                  The demo model is an illustration, not a real person — no consent
                  needed, mock previews only. Upload your own photo anytime to see looks on you.
                </p>
              ) : useStandin ? (
                <p className="mt-4 text-sm text-stone-600">
                  The stand-in is an AI-generated fictional person — not a real
                  photo, so no consent is needed, and it can run the live
                  full-outfit try-on. Upload your own photo anytime to see
                  looks on you instead.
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
                  <img src={personUrl} alt={useDemoModel ? "Demo model — illustration stand-in" : useStandin ? "AI-generated stand-in — fictional person, not a real photo" : "Your uploaded full-body photo"} className="max-h-72 rounded-xl object-contain ring-1 ring-stone-200" />
                  {useDemoModel && (
                    <p className="mt-2 text-xs font-semibold text-stone-500">Demo model — illustration stand-in</p>
                  )}
                  {useStandin && (
                    <p className="mt-2 text-xs font-semibold text-stone-500">AI-generated stand-in — fictional person, not a real photo</p>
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
              Tip: a garment photo unlocks a real Clothsy try-on for that piece. Illustrated pieces render as mock previews.
            </p>
          </div>
        </section>

        {/* Step 3 — planner */}
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <h2 className="text-xl font-bold">Step 3 — Plan an outfit</h2>
          <p className="mt-1 text-sm text-stone-600">
            Pick an occasion. FitMirror builds 3 complete outfits from your closet
            first, and only suggests buying the one piece you&apos;re missing.
            Then try the whole outfit on yourself — chained garment by garment,
            one credit per piece with a real photo.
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
                const expl =
                  llmReasons[outfitKey(outfit)] ?? explainOutfit(outfit);
                const hero = heroGarment(outfit);
                const chainable = chainableItems(outfit);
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
                      {expl.source === "llm" && (
                        <span className="mt-1 inline-block rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-800">
                          AI stylist
                        </span>
                      )}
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
                    <div className="space-y-2 p-4 pt-0">
                      <button
                        onClick={() => runChain(outfit)}
                        disabled={tryonBusy || chainable.length === 0}
                        className="w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 hover:bg-amber-700"
                      >
                        {tryonBusy
                          ? "Trying on the full outfit…"
                          : chainable.length === 0
                            ? "Whole outfit needs real garment photos"
                            : `Try the whole outfit — ${chainable.length} piece${chainable.length === 1 ? "" : "s"} · ${chainCostLabel(chainable.length)}`}
                      </button>
                      <button
                        onClick={() => runTryOn(outfit)}
                        disabled={tryonBusy}
                        className="w-full rounded-xl bg-white px-4 py-2 text-sm font-semibold text-stone-700 ring-1 ring-stone-300 disabled:opacity-50 hover:bg-stone-100"
                      >
                        {`Try one piece — ${hero?.name ?? "outfit"}`}
                      </button>
                      {chainable.length > 0 && chainable.length < outfit.items.length && (
                        <p className="text-xs text-stone-500">
                          The chain covers {chainable.map((g) => g.name).join(", ")} — the other {outfit.items.length - chainable.length} piece{outfit.items.length - chainable.length === 1 ? " is" : "s are"} illustrations without a real photo yet.
                        </p>
                      )}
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
          <section id="tryon-result" className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold">
                {chainSteps ? "Full-outfit try-on" : "Try-on result"}{selectedOutfit ? ` — ${selectedOutfit.name}` : ""}
              </h2>
              {tryonResult && (
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${tryonResult.mode === "live" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                  {tryonResult.mode === "live" ? "AI-GENERATED · Clothsy live try-on" : "MOCK PREVIEW · not AI-generated"}
                </span>
              )}
            </div>
            {chainSteps && (
              <ol className="mt-4 space-y-1">
                {chainSteps.map((s, i) => (
                  <li key={s.name} className="flex items-center gap-2 text-sm">
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${
                      s.status === "done" ? "bg-emerald-100 text-emerald-800" : s.status === "failed" ? "bg-red-100 text-red-700" : s.status === "running" ? "bg-amber-100 text-amber-800" : "bg-stone-100 text-stone-500"
                    }`}>
                      {s.status === "done" ? "✓" : s.status === "failed" ? "✗" : s.status === "running" ? "…" : i + 1}
                    </span>
                    <span className={s.status === "failed" ? "font-semibold text-red-700" : ""}>
                      Step {i + 1} of {chainSteps.length} — {s.name}
                    </span>
                    <span className="text-stone-500">
                      {s.status === "done" ? "done" : s.status === "running" ? "trying on…" : s.status === "failed" ? "failed — no credit spent" : "waiting"}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {tryonBusy && <p className="mt-3 text-sm text-stone-600">{chainSteps ? "Chaining your outfit — each step takes up to ~30 seconds…" : "Generating your try-on — usually under 30 seconds…"}</p>}
            {tryonResult && (
              <>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <figure>
                    <figcaption className="mb-2 text-sm font-semibold text-stone-500">Before — {useStandin ? "AI-generated stand-in" : useDemoModel ? "demo model" : "you"}</figcaption>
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
                  {useStandin && (
                    <span className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
                      Model shown is the AI-generated stand-in — a fictional person, not a real photo.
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
            <li>One credit per finished try-on; failed try-ons are refunded by Clothsy. Live try-ons run on the real API now — the illustration demo model still renders mock previews only.</li>
            <li>Full-outfit try-on chains one Clothsy call per garment: each step&apos;s result becomes the next step&apos;s person photo (top → bottom → outerwear), so the whole outfit lands on the same body. A failed step stops the chain and costs nothing.</li>
            <li>Every result is labelled AI-generated, and try-ons only run on photos of consenting adults.</li>
            <li>The AI-generated stand-in is a fictional person created for demos — it can run live try-ons and is labelled everywhere as AI-generated, never a real person. The illustration demo model is different: it only ever renders mock previews, never a live try-on.</li>
          </ul>
          <p className="mt-4 text-xs text-stone-400">
            FitMirror — HackTheFashion Global&apos;26, Styling &amp; Wardrobe track. Solo builder: Keke Chen (KLe518314). Suggested pieces are placeholders; no brands are endorsed.
          </p>
        </section>
      </main>
    </div>
  );
}
