import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ResetPasswordPage from "./page";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { clearReturnUrl, recordReturnUrl } from "@/lib/returnUrl";

let mockSearchParams = new URLSearchParams();
let authStateHandler: ((event: string, session: { user?: { id: string } } | null) => void) | null = null;

vi.mock("@/lib/supabase/browserClient");
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

describe("ResetPasswordPage", () => {
  const getSession = vi.fn();
  const updateUser = vi.fn();
  const unsubscribe = vi.fn();

  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    authStateHandler = null;
    getSession.mockReset();
    updateUser.mockReset();
    unsubscribe.mockReset();
    clearReturnUrl();
    getSession.mockResolvedValue({ data: { session: null } });
    updateUser.mockResolvedValue({ error: null });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: {
        getSession,
        updateUser,
        onAuthStateChange: (handler: typeof authStateHandler) => {
          authStateHandler = handler;
          return { data: { subscription: { unsubscribe } } };
        },
      },
    } as never);
  });

  it("asks for the email link when the page is opened directly", async () => {
    render(<ResetPasswordPage />);
    expect(await screen.findByText(/open the password reset link from your email/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
    expect(screen.queryByLabelText(/^new password/i)).not.toBeInTheDocument();
  });

  it("shows an expired link without a password form", async () => {
    mockSearchParams = new URLSearchParams("error=invalid");
    render(<ResetPasswordPage />);
    expect(await screen.findByText(/invalid or has expired/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^new password/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new link" })).toBeInTheDocument();
  });

  it("shows the new-password form for a recovery session", async () => {
    mockSearchParams = new URLSearchParams("recovery=1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1", email: "sohaibbinmohsin@gmail.com" } } },
    });
    render(<ResetPasswordPage />);
    const emailField = await screen.findByLabelText(/^email$/i);
    expect(emailField).toHaveValue("sohaibbinmohsin@gmail.com");
    expect(emailField).toHaveAttribute("readonly");
    expect(screen.getByLabelText(/^new password/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^confirm new password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set new password" })).toBeInTheDocument();
  });

  it("shows the form when a PASSWORD_RECOVERY event arrives", async () => {
    render(<ResetPasswordPage />);
    expect(await screen.findByText(/open the password reset link from your email/i)).toBeInTheDocument();
    await act(async () => {
      authStateHandler?.("PASSWORD_RECOVERY", { user: { id: "user-1" } });
    });
    expect(await screen.findByLabelText(/^new password/i)).toBeInTheDocument();
  });

  it("rejects a password that misses the shared password rules", async () => {
    mockSearchParams = new URLSearchParams("recovery=1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
    const user = userEvent.setup();
    render(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText(/^new password/i), "simplepass");
    await user.type(screen.getByLabelText(/^confirm new password/i), "simplepass");
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/uppercase letter/i);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("rejects a confirmation that does not match", async () => {
    mockSearchParams = new URLSearchParams("recovery=1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
    const user = userEvent.setup();
    render(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText(/^new password/i), "NewPassword123!");
    await user.type(screen.getByLabelText(/^confirm new password/i), "NewPassword123?");
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("sets the new password and offers a way to continue", async () => {
    recordReturnUrl("/opportunities/opp-1");
    mockSearchParams = new URLSearchParams("recovery=1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
    const user = userEvent.setup();
    render(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText(/^new password/i), "NewPassword123!");
    await user.type(screen.getByLabelText(/^confirm new password/i), "NewPassword123!");
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    await waitFor(() => {
      expect(updateUser).toHaveBeenCalledWith({ password: "NewPassword123!" });
    });
    expect(await screen.findByRole("heading", { name: "Password updated" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/opportunities/opp-1");
  });

  it("shows the server error when the password update fails", async () => {
    mockSearchParams = new URLSearchParams("recovery=1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
    updateUser.mockResolvedValue({ error: { message: "Password should be different from the old password." } });
    const user = userEvent.setup();
    render(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText(/^new password/i), "NewPassword123!");
    await user.type(screen.getByLabelText(/^confirm new password/i), "NewPassword123!");
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    expect(await screen.findByText(/different from the old password/i)).toBeInTheDocument();
  });
});
