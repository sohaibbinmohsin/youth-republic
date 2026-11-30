/**
 * @vitest-environment node
 */
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, type ShareDrive } from "./shareCard";
import { renderFallbackShareImage, renderShareImage } from "./renderShareImage";

async function imageSize(bytes: Uint8Array): Promise<{ width: number; height: number; format: string }> {
  const meta = await sharp(Buffer.from(bytes)).metadata();
  return { width: meta.width ?? 0, height: meta.height ?? 0, format: meta.format ?? "" };
}

const base: ShareDrive = {
  id: "drive-1",
  name: "Ramadan Food Drive with a title that runs long enough to need a clean cut",
  description:
    "Pack and distribute ration hampers to families across Lahore throughout Ramadan. Over 400 volunteers reached 12,000 households last year, and this sentence keeps going so the card has to stop on a word.",
  type: "community",
  coverImageUrl: null,
  orgName: "Rizq",
};

describe("renderShareImage", () => {
  it("paints a 1200x630 default-cover card without fetching", async () => {
    const fetchImpl = vi.fn();
    const rendered = await renderShareImage(base, { fetch: fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(rendered.usedCover).toBe(false);
    expect(await imageSize(rendered.bytes)).toEqual({
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      format: "jpeg",
    });
  });

  it("uses a webp cover from the asset host and ignores other hosts", async () => {
    const webp = await sharp({
      create: { width: 32, height: 16, channels: 3, background: { r: 20, g: 140, b: 60 } },
    })
      .webp()
      .toBuffer();
    const fetchImpl = vi.fn(async () => new Response(webp, {
      status: 200,
      headers: { "content-type": "image/webp" },
    }));

    const withCover = await renderShareImage(
      {
        ...base,
        type: "environment",
        coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/a/b.webp",
      },
      { fetch: fetchImpl },
    );
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(withCover.usedCover).toBe(true);
    expect(await imageSize(withCover.bytes)).toMatchObject({
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      format: "jpeg",
    });

    const blocked = await renderShareImage(
      { ...base, coverImageUrl: "https://assets.example.com/cover.webp" },
      { fetch: fetchImpl },
    );
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(blocked.usedCover).toBe(false);
    expect(Buffer.from(withCover.bytes).equals(Buffer.from(blocked.bytes))).toBe(false);
  });

  it("renders a real cover and the default cover as 1200x630 cards", async () => {
    const webp = await sharp({
      create: { width: 640, height: 360, channels: 3, background: { r: 220, g: 40, b: 70 } },
    })
      .webp()
      .toBuffer();
    const fetchImpl = vi.fn(async () => new Response(webp, {
      status: 200,
      headers: { "content-type": "image/webp" },
    }));

    const withCover = await renderShareImage(
      {
        ...base,
        name: "FUNFAIR",
        description: "Volunteers will setup stalls and earn money by fixing specific profit",
        coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/funfair/cover.webp",
      },
      { fetch: fetchImpl },
    );
    const withDefault = await renderShareImage(
      { ...base, coverImageUrl: null, type: "community" },
      { fetch: fetchImpl },
    );

    expect(withCover.usedCover).toBe(true);
    expect(withDefault.usedCover).toBe(false);
    expect(await imageSize(withCover.bytes)).toEqual({
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      format: "jpeg",
    });
    expect(await imageSize(withDefault.bytes)).toEqual({
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      format: "jpeg",
    });
    expect(Buffer.from(withCover.bytes).equals(Buffer.from(withDefault.bytes))).toBe(false);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("renders a default-cover card when asked for the safe fallback", async () => {
    const rendered = await renderFallbackShareImage({
      ...base,
      coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/a/b.webp",
    });
    expect(rendered.fallback).toBe(true);
    expect(rendered.usedCover).toBe(false);
    expect(await imageSize(rendered.bytes)).toEqual({
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      format: "jpeg",
    });
  });

  it("falls back to the default cover when the cover request fails", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 }));
    const rendered = await renderShareImage(
      {
        ...base,
        coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/a/missing.webp",
      },
      { fetch: fetchImpl },
    );
    expect(rendered.usedCover).toBe(false);
    expect((await imageSize(rendered.bytes)).width).toBe(OG_IMAGE_WIDTH);
  });
});
