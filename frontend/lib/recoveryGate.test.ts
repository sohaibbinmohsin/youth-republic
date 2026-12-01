import { describe, expect, it } from "vitest";
import {
  authCallbackAction,
  expiredAuthRedirect,
  isExpiredAuthCallback,
  recoveryPendingRedirect,
} from "./recoveryGate";

describe("recovery gate", () => {
  it("keeps a recovery session on the reset page", () => {
    expect(recoveryPendingRedirect("/portfolio", true)).toBe("/reset-password?recovery=1");
    expect(recoveryPendingRedirect("/", true)).toBe("/reset-password?recovery=1");
    expect(recoveryPendingRedirect("/reset-password", true)).toBeNull();
    expect(recoveryPendingRedirect("/auth/confirm", true)).toBeNull();
    expect(recoveryPendingRedirect("/logout", true)).toBeNull();
    expect(recoveryPendingRedirect("/portfolio", false)).toBeNull();
  });

  it("recognises a used or expired Supabase link", () => {
    expect(isExpiredAuthCallback("?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toBe(true);
    expect(isExpiredAuthCallback("?error=access_denied&error_description=Email%20link%20is%20invalid%20or%20has%20expired")).toBe(true);
    expect(isExpiredAuthCallback("?recovery=1")).toBe(false);
    expect(isExpiredAuthCallback("?error=invalid")).toBe(false);
  });

  it("sends an expired recovery link to the reset page once", () => {
    expect(expiredAuthRedirect("/", "?error_code=otp_expired&error=access_denied")).toBe("/reset-password?error=invalid");
    expect(expiredAuthRedirect("/reset-password", "?error=invalid&error_code=otp_expired")).toBeNull();
    expect(expiredAuthRedirect("/", "?error_code=otp_expired&type=signup")).toBe("/register?error=confirm");
  });

  it("treats an expired hash as a sign-out, and a live recovery hash as a reset", () => {
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toBe("expired");
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/reset-password?error=invalid")).toBe("expired");
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/#access_token=token&refresh_token=refresh&type=recovery")).toBe("recovery");
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/portfolio")).toBeNull();
  });
});
