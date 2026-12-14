import { describe, expect, it } from "vitest";
import {
  authConfirmRedirectTarget,
  isDisallowedAuthRedirect,
  oauthRedirectUrl,
  recoveryEmailRedirectUrl,
  safeInternalPath,
  signupEmailRedirectUrl,
} from "./authRedirect";

describe("safeInternalPath", () => {
  it("keeps same-site paths and their query", () => {
    expect(safeInternalPath("/apply/opp-1?shift=morning", "/portfolio")).toBe("/apply/opp-1?shift=morning");
  });

  it("rejects off-site and protocol-relative targets", () => {
    expect(safeInternalPath("https://evil.example/phish", "/portfolio")).toBe("/portfolio");
    expect(safeInternalPath("//evil.example/phish", "/portfolio")).toBe("/portfolio");
    expect(safeInternalPath("/\\evil.example", "/portfolio")).toBe("/portfolio");
  });
});

describe("authConfirmRedirectTarget", () => {
  it("sends a verified signup to the requested in-app path", () => {
    expect(
      authConfirmRedirectTarget({ type: "email", next: "/apply/opp-1", verified: true }),
    ).toBe("/apply/opp-1");
  });

  it("falls back to the portfolio when a verified signup next is missing or off-site", () => {
    expect(authConfirmRedirectTarget({ type: "email", next: null, verified: true })).toBe("/portfolio");
    expect(
      authConfirmRedirectTarget({ type: "signup", next: "https://evil.example", verified: true }),
    ).toBe("/portfolio");
  });

  it("sends a verified recovery to the reset screen", () => {
    expect(
      authConfirmRedirectTarget({ type: "recovery", next: "/reset-password", verified: true }),
    ).toBe("/reset-password?recovery=1");
    expect(
      authConfirmRedirectTarget({ type: null, next: "/reset-password", verified: true }),
    ).toBe("/reset-password?recovery=1");
  });

  it("sends an unverified recovery link to the expired reset screen", () => {
    expect(
      authConfirmRedirectTarget({ type: "recovery", next: "/reset-password", verified: false }),
    ).toBe("/reset-password?error=invalid");
  });

  it("sends an unverified signup link back to registration", () => {
    expect(
      authConfirmRedirectTarget({ type: "email", next: "/portfolio", verified: false }),
    ).toBe("/register?error=confirm");
    expect(
      authConfirmRedirectTarget({ type: "signup", next: "/apply/opp-1", verified: false }),
    ).toBe("/register?error=confirm&redirectTo=%2Fapply%2Fopp-1");
  });

  it("sends a failed PKCE code signup confirmation to login with confirmed=1 and preserves next", () => {
    expect(
      authConfirmRedirectTarget({ type: null, next: "/apply/opp-1", verified: false, hasCode: true }),
    ).toBe("/login?confirmed=1&redirectTo=%2Fapply%2Fopp-1");
    expect(
      authConfirmRedirectTarget({ type: null, next: "/portfolio", verified: false, hasCode: true }),
    ).toBe("/login?confirmed=1");
  });

  it("sends a failed OAuth attempt to login with error=oauth and preserves next", () => {
    expect(
      authConfirmRedirectTarget({ type: null, next: "/apply/opp-1", verified: false, hasCode: false, isOauth: true }),
    ).toBe("/login?error=oauth&redirectTo=%2Fapply%2Fopp-1");
    expect(
      authConfirmRedirectTarget({ type: null, next: "/portfolio", verified: false, hasCode: true, isOauth: true }),
    ).toBe("/login?error=oauth");
  });
});

describe("auth email redirect urls", () => {
  it("builds the signup confirm url from the return path", () => {
    expect(signupEmailRedirectUrl("https://youthrepublic.themohsinproject.org/", "/apply/opp-1")).toBe(
      "https://youthrepublic.themohsinproject.org/auth/confirm?next=%2Fapply%2Fopp-1",
    );
  });

  it("builds the oauth confirm url from the return path", () => {
    expect(oauthRedirectUrl("https://youthrepublic.themohsinproject.org/", "/apply/opp-1")).toBe(
      "https://youthrepublic.themohsinproject.org/auth/confirm?flow=oauth&next=%2Fapply%2Fopp-1",
    );
  });

  it("builds the recovery confirm url", () => {
    expect(recoveryEmailRedirectUrl("http://localhost:3000")).toBe(
      "http://localhost:3000/auth/confirm?next=%2Freset-password",
    );
  });

  it("recognizes an allow-list rejection and ignores other auth errors", () => {
    expect(isDisallowedAuthRedirect("redirect url is not allowed")).toBe(true);
    expect(isDisallowedAuthRedirect("User already registered")).toBe(false);
    expect(isDisallowedAuthRedirect("Email rate limit exceeded")).toBe(false);
  });
});
