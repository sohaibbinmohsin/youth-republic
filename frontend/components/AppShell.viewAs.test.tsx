import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import * as browserClient from "@/lib/supabase/browserClient";
import { endVolunteerImpersonation } from "@/lib/edgeFunctions";
import { VOLUNTEER_VIEW_STORAGE_KEY } from "@/lib/volunteerImpersonation";

vi.mock("next/navigation", () => ({
  usePathname: () => "/portfolio",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/edgeFunctions", () => ({
  endVolunteerImpersonation: vi.fn(),
}));

function token(payload: Record<string, unknown>) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.sig`;
}

describe("AppShell volunteer view-as", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    document.cookie = "yr_view_as=; Path=/; Max-Age=0";
    vi.spyOn(browserClient, "getBrowserSupabaseClient").mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
        signOut: vi.fn().mockResolvedValue({}),
      },
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null }),
            single: vi.fn().mockResolvedValue({ data: null }),
          }),
        }),
      }),
    } as unknown as ReturnType<typeof browserClient.getBrowserSupabaseClient>);
  });

  it("shows Viewing as <name> — Exit and drops the token after the end call", async () => {
    const user = userEvent.setup();
    const value = token({
      volunteer_id: "vol-1",
      volunteer_name: "Amina Khan",
      actor_type: "impersonation",
      writes_blocked: true,
      impersonating: true,
      exp: Math.floor(Date.now() / 1000) + 1800,
    });
    window.sessionStorage.setItem(VOLUNTEER_VIEW_STORAGE_KEY, value);
    vi.mocked(endVolunteerImpersonation).mockResolvedValue({
      ended: true,
      impersonationId: "log-1",
      endedAt: "2026-11-30T08:10:00.000Z",
    });

    render(<AppShell><p>page content</p></AppShell>);

    expect(await screen.findByRole("status")).toHaveTextContent("Viewing as Amina Khan — Exit");
    await user.click(screen.getByRole("button", { name: "Exit" }));

    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(endVolunteerImpersonation).toHaveBeenCalledWith(value);
    expect(window.sessionStorage.getItem(VOLUNTEER_VIEW_STORAGE_KEY)).toBeNull();
  });
});
