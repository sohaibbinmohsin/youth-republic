import { describe, expect, it } from "vitest";
import { isEmailVerified } from "./emailVerification";

describe("isEmailVerified", () => {
  it("is false until the auth user has a confirmation timestamp", () => {
    expect(isEmailVerified(null)).toBe(false);
    expect(isEmailVerified({})).toBe(false);
    expect(isEmailVerified({ email_confirmed_at: null })).toBe(false);
    expect(isEmailVerified({ email_confirmed_at: "" })).toBe(false);
  });

  it("is true when either confirmation timestamp is set", () => {
    expect(isEmailVerified({ email_confirmed_at: "2026-01-01T00:00:00Z" })).toBe(true);
    expect(isEmailVerified({ confirmed_at: "2026-01-01T00:00:00Z" })).toBe(true);
  });
});
