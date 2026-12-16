import { describe, expect, it } from "vitest";
import { getOAuthAvatarUrl } from "./oauthAvatar";

describe("getOAuthAvatarUrl", () => {
  it("extracts https avatar_url from user_metadata", () => {
    expect(
      getOAuthAvatarUrl({
        user_metadata: { avatar_url: "https://lh3.googleusercontent.com/a/avatar-123" },
      }),
    ).toBe("https://lh3.googleusercontent.com/a/avatar-123");
  });

  it("falls back to picture when avatar_url is missing", () => {
    expect(
      getOAuthAvatarUrl({
        user_metadata: { picture: "https://lh3.googleusercontent.com/a/pic-456" },
      }),
    ).toBe("https://lh3.googleusercontent.com/a/pic-456");
  });

  it("rejects non-https URLs and empty values", () => {
    expect(getOAuthAvatarUrl({ user_metadata: { avatar_url: "http://example.com/a.jpg" } })).toBeNull();
    expect(getOAuthAvatarUrl({ user_metadata: { avatar_url: "   " } })).toBeNull();
    expect(getOAuthAvatarUrl(null)).toBeNull();
  });
});
