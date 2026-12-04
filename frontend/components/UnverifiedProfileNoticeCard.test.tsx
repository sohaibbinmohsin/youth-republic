import { render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  OpportunityVerificationNotice,
  SUPPORT_MAILTO,
  UnverifiedProfileNoticeCard,
} from "./UnverifiedProfileNoticeCard";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";

vi.mock("@/lib/supabase/browserClient");

function mockSupabase(sessionUserId: string | null, volunteerStatus: string | null = null) {
  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: sessionUserId ? { user: { id: sessionUserId } } : null },
      }),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: volunteerStatus ? { status: volunteerStatus } : null,
            error: null,
          }),
        })),
      })),
    })),
  };
}

describe("UnverifiedProfileNoticeCard", () => {
  it("explains unverified profiles are not considered and links to verify, physical verification email, and support mailto", () => {
    render(<UnverifiedProfileNoticeCard status="pending_verification" />);

    expect(screen.getByText(/unverified profiles are not considered for applications/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Verify your profile" })).toHaveAttribute(
      "href",
      "/portfolio?tab=details",
    );
    expect(screen.getByRole("link", { name: "youth.republic@rizq.org" })).toHaveAttribute(
      "href",
      "mailto:youth.republic@rizq.org",
    );
    expect(screen.getByRole("link", { name: "support" })).toHaveAttribute("href", SUPPORT_MAILTO);
  });

  it("shows rejected copy when identity verification was rejected", () => {
    render(<UnverifiedProfileNoticeCard status="rejected" />);

    expect(screen.getByText("Verification rejected")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Update identity document" })).toHaveAttribute(
      "href",
      "/portfolio?tab=details",
    );
    expect(screen.getByRole("link", { name: "support" })).toHaveAttribute("href", SUPPORT_MAILTO);
  });
});

describe("OpportunityVerificationNotice", () => {
  beforeEach(() => {
    vi.mocked(getBrowserSupabaseClient).mockReset();
  });

  it("renders nothing for signed-out visitors", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(mockSupabase(null) as never);
    const { container } = render(<OpportunityVerificationNotice />);
    await waitFor(() => expect(getBrowserSupabaseClient).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing for verified (active) volunteers", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(mockSupabase("user-1", "active") as never);
    const { container } = render(<OpportunityVerificationNotice />);
    await waitFor(() => expect(getBrowserSupabaseClient).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });

  it("renders the notice card for signed-in unverified volunteers", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(
      mockSupabase("user-2", "pending_verification") as never,
    );
    render(<OpportunityVerificationNotice />);

    expect(
      await screen.findByText(/unverified profiles are not considered for applications/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "support" })).toHaveAttribute("href", SUPPORT_MAILTO);
  });

  it("renders the notice card for signed-in users without a volunteer row yet", async () => {
    vi.mocked(getBrowserSupabaseClient).mockReturnValue(mockSupabase("user-3", null) as never);
    render(<OpportunityVerificationNotice />);

    expect(
      await screen.findByText(/unverified profiles are not considered for applications/i),
    ).toBeInTheDocument();
  });
});
