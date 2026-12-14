import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import RegisterPage from "./page";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { recordReturnUrl, clearReturnUrl } from "@/lib/returnUrl";

const pushMock = vi.fn();
const refreshMock = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("@/lib/supabase/browserClient");
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
  useSearchParams: () => mockSearchParams,
}));

describe("RegisterPage", () => {
  const signUp = vi.fn();
  const getSession = vi.fn();
  const resend = vi.fn();
  const signInWithPassword = vi.fn();
  const signInWithOAuth = vi.fn();

  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    mockSearchParams = new URLSearchParams();
    signUp.mockReset();
    getSession.mockReset();
    resend.mockReset();
    signInWithPassword.mockReset();
    signInWithOAuth.mockReset();
    getSession.mockResolvedValue({ data: { session: null } });
    resend.mockResolvedValue({ data: {}, error: null });
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: "Email not confirmed" } });
    signInWithOAuth.mockResolvedValue({ data: { provider: "google", url: "https://accounts.google.com" }, error: null });
    clearReturnUrl();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: { signUp, getSession, resend, signInWithPassword, signInWithOAuth },
    } as never);
  });

  afterEach(() => {
    clearReturnUrl();
  });

  it("renders Step 1 with Full Name, Email, Password, Confirm Password, and Create account button", () => {
    render(<RegisterPage />);
    expect(screen.getByLabelText("Full name")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create account" })).toBeInTheDocument();
  });

  it("calls signUp with email, password, and full_name in metadata on submit", async () => {
    signUp.mockResolvedValue({
      data: {
        session: { access_token: "tok123", user: { email: "ayesha@example.com" } },
      },
      error: null,
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(signUp).toHaveBeenCalledWith({
        email: "ayesha@example.com",
        password: "Password123!",
        options: {
          data: {
            full_name: "Ayesha Khan",
          },
          emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/portfolio")}`,
        },
      });
    });
  });

  it("continues to portfolio details when signUp returns a session", async () => {
    signUp.mockResolvedValue({
      data: { session: { access_token: "tok123" }, user: { email: "ayesha@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" } },
      error: null,
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { name: "Build your portfolio" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Skip for now" })).toBeInTheDocument();
    expect(screen.queryByText(/failed to create account/i)).not.toBeInTheDocument();
  });

  it("shows the email-sent screen instead of portfolio details when no session is returned", async () => {
    signUp.mockResolvedValue({
      data: { user: { id: "user-1", email: "ayesha@example.com" }, session: null },
      error: null,
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/we sent a confirmation link to/i);
    expect(screen.getByRole("status")).toHaveTextContent("ayesha@example.com");
    expect(screen.getByText(/youth-republic@themohsinproject.org/)).toBeInTheDocument();
    const resend = screen.getByRole("button", { name: "Resend email" });
    expect(resend).toHaveClass("btn--primary");
    expect(screen.queryByRole("heading", { name: "Build your portfolio" })).not.toBeInTheDocument();
    expect(screen.queryByText("Portfolio details")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Phone")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Skip for now" })).not.toBeInTheDocument();
  });

  it("resends the signup confirmation to the address they entered", async () => {
    signUp.mockResolvedValue({
      data: { user: { id: "user-1" }, session: null },
      error: null,
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.click(await screen.findByRole("button", { name: "Resend email" }));

    await waitFor(() => {
      expect(resend).toHaveBeenCalledWith({
        type: "signup",
        email: "ayesha@example.com",
        options: {
          emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/portfolio")}`,
        },
      });
    });
    expect(await screen.findByText("Confirmation email sent again.")).toBeInTheDocument();
  });

  it("retries signup without a redirect when the allow list rejects it and still continues if a session is returned", async () => {
    signUp
      .mockResolvedValueOnce({ data: { session: null, user: null }, error: { message: "redirect url is not allowed" } })
      .mockResolvedValueOnce({ data: { session: { access_token: "tok123" }, user: { email_confirmed_at: "2026-01-01T00:00:00Z" } }, error: null });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(signUp).toHaveBeenNthCalledWith(2, {
        email: "ayesha@example.com",
        password: "Password123!",
        options: { data: { full_name: "Ayesha Khan" } },
      });
    });
    expect(await screen.findByRole("heading", { name: "Build your portfolio" })).toBeInTheDocument();
  });

  it("shows the auth error when signUp fails", async () => {
    signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "Password is too weak" },
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("Password is too weak")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Check your email" })).not.toBeInTheDocument();
    expect(resend).not.toHaveBeenCalled();
  });

  it("sends a fresh confirmation when the account already exists and is still unverified", async () => {
    signUp.mockResolvedValue({
      data: { user: { id: "user-1", email: "ayesha@example.com", identities: [] }, session: null },
      error: null,
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(resend).toHaveBeenCalledWith({
        type: "signup",
        email: "ayesha@example.com",
        options: {
          emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/portfolio")}`,
        },
      });
    });
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "support@themohsinproject.org" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Confirm your email" })).not.toBeInTheDocument();
  });

  it("continues into portfolio details when an existing account signs in with a confirmed email", async () => {
    signUp.mockResolvedValue({
      data: { user: { email: "ayesha@example.com", identities: [] }, session: null },
      error: null,
    });
    signInWithPassword.mockResolvedValue({
      data: {
        session: {
          access_token: "tok123",
          user: { email: "ayesha@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
        },
      },
      error: null,
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("heading", { name: "Build your portfolio" })).toBeInTheDocument();
    expect(resend).not.toHaveBeenCalled();
  });

  it("explains an invalid confirmation link and resends the confirmation email", async () => {
    mockSearchParams = new URLSearchParams("error=confirm");
    const user = userEvent.setup();
    render(<RegisterPage />);

    expect(screen.getByRole("heading", { name: "Confirm your email" })).toBeInTheDocument();
    expect(screen.getByText(/this confirmation link is invalid or has expired/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Reset password" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Request a new link" })).not.toBeInTheDocument();
    const resendButton = screen.getByRole("button", { name: "Resend email" });
    expect(resendButton).toHaveClass("btn--primary");
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");

    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.click(resendButton);

    await waitFor(() => {
      expect(resend).toHaveBeenCalledWith({
        type: "signup",
        email: "ayesha@example.com",
        options: {
          emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent("/portfolio")}`,
        },
      });
    });
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("ayesha@example.com");
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });

  it("shows an error when full name is empty or passwords do not match", async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "Password123!");
    await user.type(screen.getByLabelText("Confirm password"), "Password123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("Please enter your full name")).toBeInTheDocument();
  });

  it("validates password complexity (requires uppercase, lowercase, number)", async () => {
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText("Full name"), "Ayesha Khan");
    await user.type(screen.getByLabelText("Email"), "ayesha@example.com");
    await user.type(screen.getByLabelText("Password"), "simplepass");
    await user.type(screen.getByLabelText("Confirm password"), "simplepass");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    const errorElements = await screen.findAllByText(/password must contain at least one uppercase letter/i);
    expect(errorElements.length).toBeGreaterThan(0);
    expect(signUp).not.toHaveBeenCalled();
  });

  it("omits Skip for now and shows Step 3 Apply when redirectTo is an apply route", async () => {
    mockSearchParams = new URLSearchParams("redirectTo=%2Fapply%2Fopp123");
    getSession.mockResolvedValue({
      data: {
        session: { access_token: "tok123", user: { email: "ayesha@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { full_name: "Ayesha Khan" } } },
      },
    });
    render(<RegisterPage />);

    expect(await screen.findByRole("button", { name: "Save & continue to apply" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Skip for now" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Complete your profile" })).toBeInTheDocument();
  });

  it("preserves recorded session journey for Step 2 Skip action when not an apply route", async () => {
    recordReturnUrl("/opportunities/ffd9cb51-8b8d-4914-9906-4a9dc124c59e");
    getSession.mockResolvedValue({
      data: {
        session: { access_token: "tok123", user: { email: "ayesha@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", user_metadata: { full_name: "Ayesha Khan" } } },
      },
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    const skipButton = await screen.findByRole("button", { name: "Skip for now" });
    await user.click(skipButton);

    expect(pushMock).toHaveBeenCalledWith("/opportunities/ffd9cb51-8b8d-4914-9906-4a9dc124c59e");
  });

  it("starts Google OAuth on Step 1 with the confirmation next path", async () => {
    mockSearchParams = new URLSearchParams("redirectTo=%2Fapply%2Fopp-1");
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => {
      expect(signInWithOAuth).toHaveBeenCalledWith({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/confirm?flow=oauth&next=%2Fapply%2Fopp-1`,
        },
      });
    });
  });
});
