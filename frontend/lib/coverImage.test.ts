import { describe, expect, it } from "vitest";
import { coverBackgroundImage, readCoverImageStatus } from "./coverImage";

describe("coverBackgroundImage", () => {
  it("returns null when a drive has no cover", () => {
    expect(coverBackgroundImage(null)).toBeNull();
    expect(coverBackgroundImage(undefined)).toBeNull();
    expect(coverBackgroundImage("")).toBeNull();
    expect(coverBackgroundImage("   ")).toBeNull();
  });

  it("quotes the url so it cannot break out of the CSS value", () => {
    expect(coverBackgroundImage("https://assets.yr.org/covers/a.webp")).toBe(
      'url("https://assets.yr.org/covers/a.webp")',
    );
    expect(coverBackgroundImage('https://assets.yr.org/a");background:red')).toBe(
      'url("https://assets.yr.org/a\\");background:red")',
    );
  });
});

describe("readCoverImageStatus", () => {
  function image(complete: boolean, naturalWidth: number) {
    return { complete, naturalWidth } as HTMLImageElement;
  }

  it("waits while the request is still in flight", () => {
    expect(readCoverImageStatus(image(false, 0))).toBe("pending");
  });

  it("treats a finished image with no pixels as a failed load", () => {
    expect(readCoverImageStatus(image(true, 0))).toBe("failed");
  });

  it("treats a finished image with pixels as loaded", () => {
    expect(readCoverImageStatus(image(true, 1200))).toBe("loaded");
  });
});
