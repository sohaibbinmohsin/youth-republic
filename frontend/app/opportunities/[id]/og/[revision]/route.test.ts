/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { previewRevision, type ShareDrive } from "@/lib/og/shareCard";

const driveRow = {
  id: "drive-1",
  name: "Riverbank Cleanup",
  description: "A half-day cleanup along the Korang stream.",
  type: "environment",
  cover_image_url: null as string | null,
  organizations: { name: "Green Crescent" },
};

const share: ShareDrive = {
  id: driveRow.id,
  name: driveRow.name,
  description: driveRow.description,
  type: driveRow.type,
  coverImageUrl: null,
  orgName: "Green Crescent",
};

vi.mock("@/lib/opportunityDataServer", () => ({
  fetchOpportunityServer: vi.fn(),
}));

vi.mock("@/lib/og/renderShareImage", () => ({
  renderShareImage: vi.fn(async () => ({
    bytes: Uint8Array.from([1, 2, 3, 4]),
    usedCover: false,
  })),
}));

import { fetchOpportunityServer } from "@/lib/opportunityDataServer";
import { renderShareImage } from "@/lib/og/renderShareImage";
import { clearShareImageCache } from "@/lib/og/shareImageCache";
import { GET } from "./route";

function call(id: string, revision: string) {
  return GET(new Request(`http://localhost/opportunities/${id}/og/${revision}`), {
    params: Promise.resolve({ id, revision }),
  });
}

describe("drive share image route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearShareImageCache();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://youthrepublic.themohsinproject.org");
    vi.mocked(fetchOpportunityServer).mockResolvedValue(driveRow as never);
    vi.mocked(renderShareImage).mockResolvedValue({
      bytes: Uint8Array.from([1, 2, 3, 4]),
      usedCover: false,
    });
  });

  it("returns a cached JPEG for the current revision and reuses it", async () => {
    const revision = previewRevision(share);
    const first = await call("drive-1", revision);
    const second = await call("drive-1", revision);

    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("image/jpeg");
    expect(first.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await first.arrayBuffer())).toEqual(Buffer.from([1, 2, 3, 4]));
    expect(second.status).toBe(200);
    expect(renderShareImage).toHaveBeenCalledTimes(1);
  });

  it("redirects a stale revision to the current card", async () => {
    const current = previewRevision(share);
    const response = await call("drive-1", "stale-revision");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      `https://youthrepublic.themohsinproject.org/opportunities/drive-1/og/${current}`,
    );
    expect(renderShareImage).not.toHaveBeenCalled();
  });

  it("does not cache a card whose cover failed to load", async () => {
    const cover = "https://yr-assets.themohsinproject.org/opportunity_covers/a/b.webp";
    vi.mocked(fetchOpportunityServer).mockResolvedValue({
      ...driveRow,
      cover_image_url: cover,
    } as never);
    vi.mocked(renderShareImage).mockResolvedValue({
      bytes: Uint8Array.from([9]),
      usedCover: false,
    });
    const revision = previewRevision({ ...share, coverImageUrl: cover });

    const response = await call("drive-1", revision);
    expect(response.headers.get("cache-control")).toBe("public, max-age=120, s-maxage=120");
    await call("drive-1", revision);
    expect(renderShareImage).toHaveBeenCalledTimes(2);
  });

  it("404s when the drive is not public", async () => {
    vi.mocked(fetchOpportunityServer).mockResolvedValueOnce(null);
    const response = await call("drive-1", previewRevision(share));
    expect(response.status).toBe(404);
    expect(renderShareImage).not.toHaveBeenCalled();
  });

  it("404s on an unsafe id", async () => {
    const response = await call("../secret", previewRevision(share));
    expect(response.status).toBe(404);
    expect(fetchOpportunityServer).not.toHaveBeenCalled();
  });
});
