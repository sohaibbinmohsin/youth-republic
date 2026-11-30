import { fetchOpportunityServer } from "@/lib/opportunityDataServer";
import { renderShareImage } from "@/lib/og/renderShareImage";
import {
  cacheControlForShareImage,
  getPublicSiteUrl,
  isFetchableCoverUrl,
  opportunityPublicPath,
  previewRevision,
  toShareDrive,
} from "@/lib/og/shareCard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID_RE = /^[A-Za-z0-9-]{1,80}$/;
const REVISION_RE = /^[A-Za-z0-9_-]{8,32}$/;

const MAX_CACHED = 32;
const imageCache = new Map<string, Uint8Array>();

export function clearShareImageCache(): void {
  imageCache.clear();
}

function remember(key: string, bytes: Uint8Array): void {
  imageCache.delete(key);
  imageCache.set(key, bytes);
  while (imageCache.size > MAX_CACHED) {
    const oldest = imageCache.keys().next().value;
    if (oldest === undefined) break;
    imageCache.delete(oldest);
  }
}

function imageResponse(bytes: Uint8Array, cacheControl: string): Response {
  return new Response(bytes.slice(), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; revision: string }> },
): Promise<Response> {
  const { id, revision } = await context.params;
  if (!ID_RE.test(id) || !REVISION_RE.test(revision)) {
    return new Response("Not found", { status: 404 });
  }

  const row = await fetchOpportunityServer(id);
  if (!row) return new Response("Not found", { status: 404 });

  const drive = toShareDrive(row);
  const current = previewRevision(drive);
  if (revision !== current) {
    const location = `${getPublicSiteUrl()}${opportunityPublicPath(id)}/og/${current}`;
    return new Response(null, {
      status: 307,
      headers: {
        Location: location,
        "Cache-Control": "public, max-age=60",
      },
    });
  }

  const cacheKey = `${id}:${current}`;
  const cached = imageCache.get(cacheKey);
  const expectsCover = isFetchableCoverUrl(drive.coverImageUrl);
  if (cached) {
    imageCache.delete(cacheKey);
    imageCache.set(cacheKey, cached);
    return imageResponse(cached, cacheControlForShareImage(expectsCover, true));
  }

  try {
    const rendered = await renderShareImage(drive);
    const cacheControl = cacheControlForShareImage(expectsCover, rendered.usedCover);
    if (cacheControl.includes("immutable")) remember(cacheKey, rendered.bytes);
    return imageResponse(rendered.bytes, cacheControl);
  } catch (err) {
    console.error("share image failed", err instanceof Error ? err.message : "unknown");
    return new Response("Could not render share image", { status: 500 });
  }
}
