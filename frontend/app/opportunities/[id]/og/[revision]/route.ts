import { readFile } from "node:fs/promises";
import path from "node:path";
import { fetchOpportunityServer } from "@/lib/opportunityDataServer";
import { renderFallbackShareImage, renderShareImage, type RenderedShareImage } from "@/lib/og/renderShareImage";
import {
  cacheControlForShareImage,
  getPublicSiteUrl,
  isFetchableCoverUrl,
  opportunityPublicPath,
  previewRevision,
  toShareDrive,
} from "@/lib/og/shareCard";
import { readShareImageCache, rememberShareImage } from "@/lib/og/shareImageCache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID_RE = /^[A-Za-z0-9-]{1,80}$/;
const REVISION_RE = /^[A-Za-z0-9_-]{8,32}$/;
const FALLBACK_CACHE = "public, max-age=60, s-maxage=60";

// Valid tiny JPEG used only when both renderers and the traced card file fail.
const TINY_JPEG = Uint8Array.from(
  Buffer.from(
    "/9j/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCxAJG//9k=",
    "base64",
  ),
);

async function lastResortImage(): Promise<RenderedShareImage> {
  try {
    const bytes = await readFile(path.join(process.cwd(), "lib/og/last-resort-card.jpg"));
    return { bytes: new Uint8Array(bytes), usedCover: false, fallback: true };
  } catch (err) {
    try {
      const bytes = await readFile(path.join(process.cwd(), "frontend/lib/og/last-resort-card.jpg"));
      return { bytes: new Uint8Array(bytes), usedCover: false, fallback: true };
    } catch (nested) {
      console.error("share image last-resort file missing", err, nested);
      return { bytes: TINY_JPEG, usedCover: false, fallback: true };
    }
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
  const cached = readShareImageCache(cacheKey);
  const expectsCover = isFetchableCoverUrl(drive.coverImageUrl);
  if (cached) {
    return imageResponse(cached, cacheControlForShareImage(expectsCover, true));
  }

  let rendered: RenderedShareImage;
  try {
    rendered = await renderShareImage(drive);
  } catch (err) {
    console.error("share image failed", err);
    try {
      rendered = await renderFallbackShareImage(drive);
    } catch (fallbackErr) {
      console.error("share image fallback failed", fallbackErr);
      rendered = await lastResortImage();
    }
  }

  const cacheControl = rendered.fallback
    ? FALLBACK_CACHE
    : cacheControlForShareImage(expectsCover, rendered.usedCover);
  if (!rendered.fallback && cacheControl.includes("immutable")) rememberShareImage(cacheKey, rendered.bytes);
  return imageResponse(rendered.bytes, cacheControl);
}
