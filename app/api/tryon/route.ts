// FitMirror — POST /api/tryon
// Server-only route. The Clothsy API key lives in CLOTHSY_API_KEY (env) and
// never reaches the browser.
//
// Two modes:
//  - mock (no key configured): returns the shopper's own photo as the
//    "result" with mode:"mock" so the whole UX can be built and demoed
//    without spending any of the 100 hackathon credits.
//  - live (key configured): uploads person + garment via the official
//    clothsy-ai SDK and waits for the real try-on image.
//
// Chaining (full-outfit try-on): the client calls this route once per
// garment. Step 1 sends the shopper photo as a File; every later step sends
// personImageUrl = the previous step's resultUrl, and the SDK passes it
// straight to Clothsy as person: { url }. That is how a whole outfit is
// rendered on the same body, one credit per garment.
import { NextRequest, NextResponse } from "next/server";
import { Clothsy } from "clothsy-ai";

export const maxDuration = 120;

function hasKey(): boolean {
  return Boolean(process.env.CLOTHSY_API_KEY);
}

function toDataUrl(bytes: ArrayBuffer, type: string): string {
  return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
}

function cleanIdempotencyKey(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 128);
  return cleaned.length >= 8 ? cleaned : undefined;
}

/** GET /api/tryon — tells the client which mode the server is in. */
export async function GET() {
  if (!hasKey()) {
    return NextResponse.json({ mode: "mock", credits: null });
  }
  try {
    const credits = await new Clothsy().account.credits();
    return NextResponse.json({ mode: "live", credits });
  } catch {
    return NextResponse.json({ mode: "live", credits: null });
  }
}

/**
 * POST /api/tryon — multipart form:
 *   photo: File (required unless personImageUrl is given, JPEG/PNG ≤ 4 MB)
 *     — the shopper's full-body photo
 *   personImageUrl: string (optional) — public HTTPS URL of a person photo,
 *     e.g. the previous chain step's resultUrl. Used instead of `photo`
 *     for chained steps, so the client never has to download + re-upload.
 *   title: string — garment title, e.g. "Indigo denim jacket"
 *   garmentPhoto: File (optional) — a photo of the garment
 *   garmentUrl: string (optional) — public HTTPS URL of a garment photo
 *   requestId: string (optional) — idempotency key for safe retries
 *   consent: "true" (required)
 */
export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Could not read the uploaded form." }, { status: 400 });
  }

  const consent = form.get("consent");
  if (consent !== "true") {
    return NextResponse.json(
      { error: "Consent is required: the person in the photo must agree to try-on processing." },
      { status: 400 },
    );
  }

  const photo = form.get("photo");
  const hasPhotoFile = photo instanceof File && photo.size > 0;
  const personImageUrl =
    typeof form.get("personImageUrl") === "string"
      ? (form.get("personImageUrl") as string)
      : "";
  const hasPersonUrl = personImageUrl.startsWith("https://");
  if (!hasPhotoFile && !hasPersonUrl) {
    return NextResponse.json(
      { error: "A shopper photo is required (photo file or personImageUrl)." },
      { status: 400 },
    );
  }
  if (hasPhotoFile) {
    if ((photo as File).size > 4 * 1024 * 1024) {
      return NextResponse.json({ error: "Photo must be under 4 MB." }, { status: 400 });
    }
    if (!["image/jpeg", "image/png"].includes((photo as File).type)) {
      return NextResponse.json({ error: "Photo must be a JPEG or PNG." }, { status: 400 });
    }
  }

  const title = String(form.get("title") ?? "Garment").slice(0, 120) || "Garment";
  const requestId = cleanIdempotencyKey(
    typeof form.get("requestId") === "string" ? (form.get("requestId") as string) : null,
  );

  // ---- Mock mode: no key, no external call, no credits spent. ----
  if (!hasKey()) {
    const resultUrl = hasPhotoFile
      ? toDataUrl(await (photo as File).arrayBuffer(), (photo as File).type || "image/jpeg")
      : personImageUrl;
    return NextResponse.json({
      mode: "mock",
      tryonId: `mock-${requestId ?? Date.now()}`,
      resultUrl,
      message:
        "MOCK PREVIEW — the Clothsy API key is not configured yet. This preview composites the garment illustration onto your photo in your browser; it is not an AI-generated try-on. The real try-on activates as soon as the key arrives.",
    });
  }

  // ---- Live mode: real Clothsy try-on via the official SDK. ----
  const garmentPhoto = form.get("garmentPhoto");
  const garmentUrl = form.get("garmentUrl");
  if (
    !(garmentPhoto instanceof File && garmentPhoto.size > 0) &&
    !(typeof garmentUrl === "string" && garmentUrl.startsWith("https://"))
  ) {
    return NextResponse.json(
      {
        error:
          "Live try-on needs a garment photo: upload a garment image or pass a public HTTPS garment URL.",
      },
      { status: 400 },
    );
  }

  try {
    const clothsy = new Clothsy(); // reads CLOTHSY_API_KEY from env
    // Step 1 of a chain uploads the shopper photo; later steps pass the
    // previous result straight back as a URL (Clothsy accepts either).
    const person = hasPersonUrl
      ? { url: personImageUrl }
      : {
          imageId: (
            await clothsy.images.upload(await (photo as File).arrayBuffer(), {
              contentType: (photo as File).type === "image/png" ? "image/png" : "image/jpeg",
              filename: "shopper.jpg",
            })
          ).id,
        };

    const garment =
      garmentPhoto instanceof File && garmentPhoto.size > 0
        ? {
            imageId: (
              await clothsy.images.upload(await garmentPhoto.arrayBuffer(), {
                contentType:
                  garmentPhoto.type === "image/png" ? "image/png" : "image/jpeg",
                filename: "garment.jpg",
              })
            ).id,
          }
        : { url: garmentUrl as string };

    const done = await clothsy.tryons.run({
      person,
      garment,
      title,
      consent: true,
      ...(requestId ? { idempotencyKey: requestId } : {}),
    });

    return NextResponse.json({
      mode: "live",
      tryonId: done.id,
      resultUrl: done.resultUrl,
      message: "Try-on generated with the Clothsy AI try-on API.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Try-on failed.";
    // Never leak the key or raw SDK internals.
    return NextResponse.json(
      { error: `Clothsy try-on failed: ${message.slice(0, 200)}` },
      { status: 502 },
    );
  }
}
