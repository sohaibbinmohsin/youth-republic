import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ForgotPasswordPage from "./page";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { clearReturnUrl } from "@/lib/returnUrl";

let mockSearchParams = new URLSearchParams();

vi.mock("@/lib/supabase/browserClient");
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

describe("ForgotPasswordPage", () => {
  const resetPasswordForEmail = vi.fn();

  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    resetPasswordForEmail.mockReset();
    clearReturnUrl();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: { resetPasswordForEmail },
    } as never);
  });

  it("renders an email form linked back to sign in", () => {
    render(<ForgotPasswordPage />);
    expect(screen.getByRole("heading", { name: "Reset password" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
  });

  it("does not call reset when the email is empty", async () => {
    const user = userEvent.setup();
    render(<ForgotPasswordPage />);
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText("Please enter your email address")).toBeInTheDocument();
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it("calls resetPasswordForEmail and shows the sent state", async () => {
    resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    const user = userEvent.setup();
    render(<ForgotPasswordPage />);

    await user.type(screen.getByLabelText("Email"), "person@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => {
      expect(resetPasswordForEmail).toHaveBeenCalledWith("person@example.com", {
        redirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/reset-password")}`,
      });
    });
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByText("person@example.com")).toBeInTheDocument();
    expect(screen.getAllByText(/youth-republic@themohsinproject.org/).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveClass("btn--primary");
    expect(screen.getByRole("button", { name: "Use a different email" })).toHaveClass("btn--ghost");
  });

  it("retries without a redirect when the allow list rejects it", async () => {
    resetPasswordForEmail
      .mockResolvedValueOnce({ data: {}, error: { message: "redirect url is not allowed" } })
      .mockResolvedValueOnce({ data: {}, error: null });
    const user = userEvent.setup();
    render(<ForgotPasswordPage />);

    await user.type(screen.getByLabelText("Email"), "person@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => {
      expect(resetPasswordForEmail).toHaveBeenNthCalledWith(2, "person@example.com");
    });
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeInTheDocument();
  });

  it("shows the auth error and keeps the form when sending fails", async () => {
    resetPasswordForEmail.mockResolvedValue({
      data: {},
      error: { message: "Email rate limit exceeded" },
    });
    const user = userEvent.setup();
    render(<ForgotPasswordPage />);

    await user.type(screen.getByLabelText("Email"), "person@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByText("Email rate limit exceeded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Check your email" })).not.toBeInTheDocument();
  });
});
