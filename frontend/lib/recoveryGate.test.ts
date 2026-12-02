import { describe, expect, it } from "vitest";
import {
  authCallbackAction,
  clientExpiredAuthRedirect,
  expiredAuthRedirect,
  isExpiredAuthCallback,
} from "./recoveryGate";

describe("recovery gate", () => {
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
    expect(expiredAuthRedirect("/auth/confirm", "?next=%2Freset-password&error=access_denied&error_code=otp_expired")).toBe(
      "/reset-password?error=invalid",
    );
  });

  it("sends an expired confirmation link to registration, even when type was dropped", () => {
    const pkceConfirm =
      "?next=%2Fportfolio&error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
    expect(expiredAuthRedirect("/auth/confirm", pkceConfirm)).toBe("/register?error=confirm");
    expect(expiredAuthRedirect("/", "?error_code=otp_expired&type=email")).toBe("/register?error=confirm");
    expect(expiredAuthRedirect("/register", "?error=confirm&error_code=otp_expired")).toBeNull();
    expect(
      clientExpiredAuthRedirect(
        "https://youthrepublic.themohsinproject.org/auth/confirm?next=%2Fportfolio#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
      ),
    ).toBe("/register?error=confirm");
    expect(
      clientExpiredAuthRedirect(
        "https://youthrepublic.themohsinproject.org/register?error=confirm#error=access_denied&error_code=otp_expired",
      ),
    ).toBeNull();
    expect(
      clientExpiredAuthRedirect(
        "https://youthrepublic.themohsinproject.org/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
      ),
    ).toBe("/reset-password?error=invalid");
  });

  it("treats an expired hash as a sign-out, and a live recovery hash as a reset", () => {
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toBe("expired");
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/reset-password?error=invalid")).toBe("expired");
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/#access_token=token&refresh_token=refresh&type=recovery")).toBe("recovery");
    expect(authCallbackAction("https://youthrepublic.themohsinproject.org/portfolio")).toBeNull();
  });
});
