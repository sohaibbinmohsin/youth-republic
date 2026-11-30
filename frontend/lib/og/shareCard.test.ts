import { describe, expect, it } from "vitest";
import { DEFAULT_COVER_THEMES, buildDefaultCoverSvg, defaultCoverTheme } from "./defaultCover";
import {
  buildOpportunityShareMetadata,
  cacheControlForShareImage,
  isFetchableCoverUrl,
  previewRevision,
  shareDescription,
  truncateClean,
  type ShareDrive,
} from "./shareCard";

const drive: ShareDrive = {
  id: "drive-1",
  name: "Ramadan Food Drive",
  description: "Pack and distribute ration hampers to families across Lahore throughout Ramadan.",
  type: "community",
  coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/staff/cover.webp",
  orgName: "Rizq",
};

describe("truncateClean", () => {
  it("leaves short text unchanged and collapses whitespace", () => {
    expect(truncateClean("  Pack\n\nand   distribute  ", 80)).toBe("Pack and distribute");
  });

  it("cuts on a word boundary and drops a dangling comma", () => {
    expect(truncateClean("Pack and distribute rations tonight", 16)).toBe("Pack and...");
    expect(truncateClean("Alpha, beta gamma", 12)).toBe("Alpha...");
  });

  it("hard-cuts a single long token", () => {
    expect(truncateClean("Supercalifragilistic", 12)).toBe("Supercali...");
  });

  it("does not leave a one-letter word in front of the ellipsis", () => {
    const title = "Ramadan Food Drive with a title that runs long enough to need a clean cut";
    expect(truncateClean(title, 72)).not.toMatch(/ a\.\.\.$/);
  });
});

describe("share preview revision", () => {
  it("is stable and URL-safe", () => {
    expect(previewRevision(drive)).toBe(previewRevision({ ...drive }));
    expect(previewRevision(drive)).toMatch(/^[A-Za-z0-9_-]{16}$/);
  });

  it("changes when the title, description, cover, type, or organization changes", () => {
    const base = previewRevision(drive);
    expect(previewRevision({ ...drive, name: "Winter Kitchen" })).not.toBe(base);
    expect(previewRevision({ ...drive, description: "A different description." })).not.toBe(base);
    expect(previewRevision({ ...drive, coverImageUrl: null })).not.toBe(base);
    expect(previewRevision({ ...drive, type: "health" })).not.toBe(base);
    expect(previewRevision({ ...drive, orgName: "Green Crescent" })).not.toBe(base);
  });

  it("ignores fields that are not drawn on the card", () => {
    const withExtra = previewRevision({ ...drive, capacity: 40 } as ShareDrive);
    expect(withExtra).toBe(previewRevision(drive));
  });
});

describe("cover URL allowlist", () => {
  it("accepts https assets on the Youth Republic host", () => {
    expect(isFetchableCoverUrl(drive.coverImageUrl)).toBe(true);
    expect(isFetchableCoverUrl("https://assets.themohsinproject.org/covers/a.webp")).toBe(true);
  });

  it("rejects other hosts, insecure URLs, and embedded credentials", () => {
    expect(isFetchableCoverUrl("http://yr-assets.themohsinproject.org/a.webp")).toBe(false);
    expect(isFetchableCoverUrl("https://assets.example.com/cover.webp")).toBe(false);
    expect(isFetchableCoverUrl("https://evilthemohsinproject.org/a.webp")).toBe(false);
    expect(isFetchableCoverUrl("https://user:pass@yr-assets.themohsinproject.org/a.webp")).toBe(false);
    expect(isFetchableCoverUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isFetchableCoverUrl(null)).toBe(false);
  });
});

describe("default cover themes", () => {
  it("uses the duotone poster colors from the app stylesheet", () => {
    expect(defaultCoverTheme("environment")).toEqual(DEFAULT_COVER_THEMES.environment);
    expect(defaultCoverTheme("HEALTH").stroke).toBe("#881337");
    expect(defaultCoverTheme("education").stops).toEqual(["#F0F9FF", "#E0F2FE", "#BAE6FD"]);
    expect(defaultCoverTheme("community").stops).toEqual(["#FFF9F0", "#FEEBD4", "#FED7AA"]);
    expect(defaultCoverTheme(null)).toEqual(DEFAULT_COVER_THEMES.default);
    expect(defaultCoverTheme("unknown").stops).toEqual(DEFAULT_COVER_THEMES.community.stops);
  });

  it("draws the same poster motifs the drive page uses when there is no cover", () => {
    expect(buildDefaultCoverSvg("community")).toContain("m14 14 2.5 2.5");
    expect(buildDefaultCoverSvg("environment")).toContain("#14532D");
    expect(buildDefaultCoverSvg("education")).toContain("M12 5v16");
    expect(buildDefaultCoverSvg("health")).toContain("M70 188");
    expect(buildDefaultCoverSvg(null)).toContain("#FFF9F0");
  });
});

describe("buildOpportunityShareMetadata", () => {
  it("emits absolute crawler tags for a summary large image", () => {
    const meta = buildOpportunityShareMetadata(drive, "https://youthrepublic.themohsinproject.org/");
    const imageUrl = `https://youthrepublic.themohsinproject.org/opportunities/drive-1/og/${previewRevision(drive)}`;
    expect(meta.alternates).toMatchObject({
      canonical: "https://youthrepublic.themohsinproject.org/opportunities/drive-1",
    });
    expect(meta.openGraph).toMatchObject({
      title: "Ramadan Food Drive",
      url: "https://youthrepublic.themohsinproject.org/opportunities/drive-1",
      images: [{ url: imageUrl, width: 1200, height: 630, type: "image/jpeg" }],
    });
    expect(meta.twitter).toMatchObject({
      card: "summary_large_image",
      images: [imageUrl],
    });
  });

  it("falls back when a drive has no description", () => {
    expect(shareDescription({ name: "Movie Day", description: "  " }, 80)).toBe("Volunteer drive: Movie Day");
  });

  it("keeps a failed cover fetch on a short cache and a finished card immutable", () => {
    expect(cacheControlForShareImage(true, false)).toBe("public, max-age=120, s-maxage=120");
    expect(cacheControlForShareImage(true, true)).toContain("immutable");
    expect(cacheControlForShareImage(false, false)).toContain("immutable");
  });
});
