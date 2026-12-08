# FitMirror — Wear what you already own

**HackTheFashion Global'26 · Styling & Wardrobe track · Solo builder: Keke Chen (KLe518314)**

FitMirror is a wardrobe-first AI stylist. Upload one full-body photo, digitise
the clothes you already own, plan complete outfits around them, and try the
look on your real body with the **Clothsy AI try-on API** — so you only buy
the one piece you're actually missing.

## How it works

1. **One photo** — upload a full-body photo (adults only, with consent). It
   becomes your reusable Fit Avatar.
2. **Your closet** — 10 starter pieces with cost-per-wear tracking. Add your
   own garments by photo + category; everything is stored in your browser
   (localStorage), no account needed.
3. **Plan an outfit** — pick an occasion (Commute / Date / Interview /
   Travel) and get 3 complete outfits, each with a reason, a
   "wear-what-you-own" score, and cost-per-wear math.
4. **Try it on** — each outfit renders its hero piece through Clothsy try-on,
   shown before/after with an AI-generated label.
5. **Lookbook** — save favourite looks locally.

## Try-on modes

- **Mock mode (default, no key):** `POST /api/tryon` returns your own photo
  as a clearly labelled mock preview. No external call, no credits spent —
  the whole UX can be built and demoed for free.
- **Live mode (key configured):** the server route uploads person + garment
  via the official `clothsy-ai` SDK (`images.upload` → `tryons.run` with
  `consent: true` and the garment title) and returns the generated image.
  1 credit per finished try-on; failures are refunded by Clothsy.

The API key lives server-side only in `CLOTHSY_API_KEY` and never reaches
the browser. Outfit reasons are upgraded by Google Gemini when
`GEMINI_API_KEY` is set (server-side only, `app/api/stylist/route.ts`);
without it they stay rule-based.

## Run it

```bash
npm install
cp .env.example .env.local   # add CLOTHSY_API_KEY=… for live try-on; leave empty for mock mode
npm run dev                  # http://localhost:3000
npm run build                # production build
```

Deploy: import this repo into Vercel and set `CLOTHSY_API_KEY` (and
optionally `GEMINI_API_KEY` for LLM outfit reasons) under
Settings → Environment Variables.

## Roadmap

- [x] MVP: photo → closet → planner → try-on (mock) → lookbook
- [ ] Chained full-outfit try-on (top → bottom → outerwear) once the live key
      is verified — currently each outfit renders its hero piece
- [ ] LLM outfit reasons via Gemini (see `lib/stylist.ts` hook)
- [ ] Weather input + second-hand / rental alternatives for the suggested piece

## Licence

MIT — see `LICENSE` (to be added on first public push).
