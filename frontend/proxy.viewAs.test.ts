import { beforeEach, describe, expect, it, vi } from "vitest";

function token(payload: Record<string, unknown>) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.sig`;
}

function makeRequest(pathname: string) {
  const url = `http://localhost:3000${pathname}`;
  return {
    url,
    nextUrl: new URL(url),
    cookies: {
      getAll: () => [],
      set: () => {},
    },
  } as unknown as import("next/server").NextRequest;
}

describe("proxy volunteer view-as", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock("@supabase/ssr", () => ({
      createServerClient: () => ({
        auth: { getUser: async () => ({ data: { user: null } }) },
      }),
    }));
  });

  it("lets a live view-as token reach a private page and keeps an expired one signed out", async () => {
    const { proxy } = await import("@/proxy");
    const live = token({
      volunteer_id: "vol-1",
      volunteer_name: "Amina Khan",
      actor_type: "impersonation",
      writes_blocked: true,
      exp: Math.floor(Date.now() / 1000) + 1800,
    });
    const allowed = await proxy(makeRequest(`/portfolio?yr_view_as=${encodeURIComponent(live)}`));
    expect(allowed.status).not.toBe(307);
    expect(allowed.cookies.get("yr_view_as")?.value).toBe(live);

    const expired = token({
      volunteer_id: "vol-1",
      writes_blocked: true,
      exp: Math.floor(Date.now() / 1000) - 30,
    });
    const blocked = await proxy(makeRequest(`/portfolio?yr_view_as=${encodeURIComponent(expired)}`));
    expect(blocked.status).toBe(307);
    expect(blocked.headers.get("location")).toContain("/login");
  });
});
