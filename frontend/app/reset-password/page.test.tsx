import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
  const signOut = vi.fn();
  const unsubscribe = vi.fn();

  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    authStateHandler = null;
    getSession.mockReset();
    updateUser.mockReset();
    signOut.mockReset();
    unsubscribe.mockReset();
    clearReturnUrl();
    getSession.mockResolvedValue({ data: { session: null } });
    updateUser.mockResolvedValue({ error: null });
    signOut.mockResolvedValue({ error: null });
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: {
        getSession,
        updateUser,
        signOut,
        onAuthStateChange: (handler: typeof authStateHandler) => {
          authStateHandler = handler;
          return { data: { subscription: { unsubscribe } } };
        },
      },
    } as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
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
    await waitFor(() => {
      expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    });
  });

  it("does not keep an existing session when the reset link is expired", async () => {
    mockSearchParams = new URLSearchParams("error=invalid");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1", email: "person@example.com" } } },
    });
    render(<ResetPasswordPage />);
    expect(await screen.findByText(/invalid or has expired/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^new password/i)).not.toBeInTheDocument();
    await act(async () => {
      authStateHandler?.("PASSWORD_RECOVERY", { user: { id: "user-1" } });
    });
    expect(screen.queryByLabelText(/^new password/i)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    });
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
    expect(screen.getByText(/at least 8 characters long/i)).toBeInTheDocument();
    expect(screen.getByText(/uppercase and lowercase letters/i)).toBeInTheDocument();
    expect(screen.getByText(/at least one number/i)).toBeInTheDocument();
    expect(screen.getByText(/passwords match/i)).toBeInTheDocument();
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
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    });
    vi.stubGlobal("fetch", fetchMock);
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/auth/recovery-complete", expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ password: "NewPassword123!" }),
      }));
    });
    expect(updateUser).not.toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Password updated" })).toBeInTheDocument();
    const continueLink = screen.getByRole("link", { name: "Continue" });
    expect(continueLink).toHaveAttribute("href", "/opportunities/opp-1");
    expect(continueLink).toHaveClass("btn--block-mobile");
  });

  it("does not send Continue back to the reset page", async () => {
    recordReturnUrl("/reset-password?recovery=1");
    mockSearchParams = new URLSearchParams("recovery=1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText(/^new password/i), "NewPassword123!");
    await user.type(screen.getByLabelText(/^confirm new password/i), "NewPassword123!");
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    expect(await screen.findByRole("link", { name: "Continue" })).toHaveAttribute("href", "/portfolio");
  });

  it("shows the server error when the password update fails", async () => {
    mockSearchParams = new URLSearchParams("recovery=1");
    getSession.mockResolvedValue({
      data: { session: { user: { id: "user-1" } } },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "Password should be different from the old password." }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText(/^new password/i), "NewPassword123!");
    await user.type(screen.getByLabelText(/^confirm new password/i), "NewPassword123!");
    await user.click(screen.getByRole("button", { name: "Set new password" }));

    expect(await screen.findByText(/different from the old password/i)).toBeInTheDocument();
    expect(updateUser).not.toHaveBeenCalled();
  });
});
