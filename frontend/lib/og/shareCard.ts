import { createHash } from "node:crypto";
import type { Metadata } from "next";

export const PUBLIC_SITE_ORIGIN = "https://youthrepublic.themohsinproject.org";

export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

/** Visual limits for the 1200×630 card. Oswald is condensed; these stay inside two lines. */
export const CARD_TITLE_LIMIT = 72;
export const CARD_DESCRIPTION_LIMIT = 140;

export const META_TITLE_LIMIT = 90;
export const META_DESCRIPTION_LIMIT = 200;

const COVER_HOST = "themohsinproject.org";

export interface ShareDrive {
  id: string;
  name: string;
  description: string | null;
  type: string | null;
  coverImageUrl: string | null;
  orgName: string | null;
}

export function getPublicSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || PUBLIC_SITE_ORIGIN;
  return raw.replace(/\/+$/, "");
}

export function opportunityPublicPath(id: string): string {
  return `/opportunities/${id}`;
}

export function toShareDrive(row: {
  id: string;
  name: string;
  description?: string | null;
  type?: string | null;
  cover_image_url?: string | null;
  organizations?: { name?: string | null } | null;
  chapter?: { name?: string | null } | null;
}): ShareDrive {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    type: row.type ?? null,
    coverImageUrl: row.cover_image_url ?? null,
    orgName: row.chapter?.name?.trim() || row.organizations?.name || null,
  };
}

/**
 * Collapse whitespace and cut on a word boundary. The ellipsis is three
 * ASCII dots so it stays inside the latin font subsets used on the card.
 */
export function truncateClean(text: string, max: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (max <= 0) return "";
  if (normalized.length <= max) return normalized;

  const ellipsis = "...";
  if (max <= ellipsis.length) return ellipsis.slice(0, max);

  const room = max - ellipsis.length;
  let slice = normalized.slice(0, room);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace >= Math.floor(room * 0.6)) {
    slice = slice.slice(0, lastSpace);
    // Don't leave a one- or two-letter word sitting in front of the ellipsis.
    const prev = slice.lastIndexOf(" ");
    const lastWord = slice.slice(prev + 1);
    if (lastWord.length <= 2 && prev >= Math.floor(room * 0.45)) {
      slice = slice.slice(0, prev);
    }
  }
  slice = slice.replace(/[\s.,;:!?—–-]+$/u, "");
  if (!slice) slice = normalized.slice(0, room).trim();
  return `${slice}${ellipsis}`;
}

export function shareDescription(drive: Pick<ShareDrive, "name" | "description">, max: number): string {
  const raw = drive.description && drive.description.trim()
    ? drive.description
    : `Volunteer drive: ${drive.name}`;
  return truncateClean(raw, max);
}

/**
 * Changes when the card's inputs change, so an edited drive gets a new
 * image URL. Social apps cache previews by URL; a new path is what makes
 * them fetch the updated card.
 */
export function previewRevision(drive: ShareDrive): string {
  const payload = [
    drive.name.trim(),
    (drive.description ?? "").replace(/\s+/g, " ").trim(),
    (drive.type ?? "").trim().toLowerCase(),
    (drive.coverImageUrl ?? "").trim(),
    (drive.orgName ?? "").trim(),
  ].join("\n");
  return createHash("sha256").update(payload).digest("base64url").slice(0, 16);
}

export function isFetchableCoverUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host === COVER_HOST) return true;
  return host.endsWith(`.${COVER_HOST}`);
}

export function cacheControlForShareImage(expectsCover: boolean, usedCover: boolean): string {
  // A failed cover fetch must not be cached as the permanent card for this revision.
  if (expectsCover && !usedCover) return "public, max-age=120, s-maxage=120";
  return "public, max-age=31536000, immutable";
}

export function buildOpportunityShareMetadata(drive: ShareDrive, siteUrl: string): Metadata {
  const origin = siteUrl.replace(/\/+$/, "");
  const pageUrl = `${origin}${opportunityPublicPath(drive.id)}`;
  const revision = previewRevision(drive);
  const imageUrl = `${pageUrl}/og/${revision}`;
  const title = truncateClean(drive.name, META_TITLE_LIMIT);
  const description = shareDescription(drive, META_DESCRIPTION_LIMIT);

  return {
    title: `${title} | Youth Republic`,
    description,
    alternates: { canonical: pageUrl },
    openGraph: {
      title,
      description,
      url: pageUrl,
      siteName: "Youth Republic",
      type: "website",
      images: [
        {
          url: imageUrl,
          width: OG_IMAGE_WIDTH,
          height: OG_IMAGE_HEIGHT,
          alt: title,
          type: "image/jpeg",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imageUrl],
    },
  };
}
