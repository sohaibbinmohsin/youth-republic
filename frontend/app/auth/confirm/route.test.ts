import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const verifyOtpMock = vi.fn();
const exchangeCodeForSessionMock = vi.fn();
const signOutMock = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      verifyOtp: verifyOtpMock,
      exchangeCodeForSession: exchangeCodeForSessionMock,
      signOut: signOutMock,
    },
  }),
}));

import { GET } from "./route";

describe("GET /auth/confirm", () => {
  beforeEach(() => {
    verifyOtpMock.mockReset();
    exchangeCodeForSessionMock.mockReset();
    signOutMock.mockReset();
    signOutMock.mockResolvedValue({ error: null });
  });

  it("verifies token_hash and redirects to next extracted from redirect_to", async () => {
    verifyOtpMock.mockResolvedValue({ error: null });
    const req = new NextRequest(
      "https://youthrepublic.themohsinproject.org/auth/confirm?token_hash=hash123&type=signup&redirect_to=" +
        encodeURIComponent("https://youthrepublic.themohsinproject.org/auth/confirm?next=%2Fapply%2Fopp-1"),
    );

    const res = await GET(req);
    expect(verifyOtpMock).toHaveBeenCalledWith({ type: "signup", token_hash: "hash123" });
    expect(res.headers.get("location")).toBe("https://youthrepublic.themohsinproject.org/apply/opp-1");
  });

  it("redirects failed PKCE code exchange to /login?confirmed=1 with redirectTo preserved", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({
      error: { message: "invalid request: both auth code and code verifier should be non-empty" },
    });
    const req = new NextRequest(
      "https://youthrepublic.themohsinproject.org/auth/confirm?next=%2Fapply%2Fopp-1&code=pkce-code-123",
    );

    const res = await GET(req);
    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("pkce-code-123");
    expect(res.headers.get("location")).toBe(
      "https://youthrepublic.themohsinproject.org/login?confirmed=1&redirectTo=%2Fapply%2Fopp-1",
    );
  });

  it("exchanges OAuth code and redirects to next", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
    const req = new NextRequest(
      "https://youthrepublic.themohsinproject.org/auth/confirm?flow=oauth&next=%2Fapply%2Fopp-1&code=oauth-code-123",
    );

    const res = await GET(req);
    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("oauth-code-123");
    expect(res.headers.get("location")).toBe("https://youthrepublic.themohsinproject.org/apply/opp-1");
  });

  it("redirects cancelled OAuth callback to /login?error=oauth with redirectTo preserved", async () => {
    const req = new NextRequest(
      "https://youthrepublic.themohsinproject.org/auth/confirm?flow=oauth&next=%2Fapply%2Fopp-1&error=access_denied",
    );

    const res = await GET(req);
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();
    expect(signOutMock).toHaveBeenCalledWith({ scope: "local" });
    expect(res.headers.get("location")).toBe(
      "https://youthrepublic.themohsinproject.org/login?error=oauth&redirectTo=%2Fapply%2Fopp-1",
    );
  });
});
