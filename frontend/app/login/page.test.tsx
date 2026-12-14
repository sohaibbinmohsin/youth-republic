import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import LoginPage from "./page";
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

describe("LoginPage", () => {
  const signInWithPassword = vi.fn();
  const signInWithOAuth = vi.fn();

  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    mockSearchParams = new URLSearchParams();
    signInWithPassword.mockReset();
    signInWithOAuth.mockReset();
    signInWithOAuth.mockResolvedValue({ data: { provider: "google", url: "https://accounts.google.com" }, error: null });
    clearReturnUrl();
    vi.mocked(getBrowserSupabaseClient).mockReturnValue({
      auth: { signInWithPassword, signInWithOAuth },
    } as never);
  });

  afterEach(() => {
    clearReturnUrl();
  });

  it("submits credentials and shows an error on failure", async () => {
    signInWithPassword.mockResolvedValue({ data: { session: null }, error: { message: "Invalid credentials" } });
    const user = userEvent.setup();
    render(<LoginPage />);

    await user.type(screen.getByLabelText("Email"), "test@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByText("Invalid credentials")).toBeInTheDocument();
  });

  it("calls signInWithPassword and navigates to redirectTo parameter", async () => {
    mockSearchParams = new URLSearchParams("redirectTo=%2Fapply%2Fffd9cb51-8b8d-4914-9906-4a9dc124c59e");
    signInWithPassword.mockResolvedValue({ data: { session: { access_token: "t" } }, error: null });
    const user = userEvent.setup();
    render(<LoginPage />);

    await user.type(screen.getByLabelText("Email"), "test@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => {
      expect(signInWithPassword).toHaveBeenCalledWith({ email: "test@example.com", password: "correct-password" });
      expect(pushMock).toHaveBeenCalledWith("/apply/ffd9cb51-8b8d-4914-9906-4a9dc124c59e");
    });
  });

  it("navigates to recorded session journey when redirectTo searchParam is absent", async () => {
    recordReturnUrl("/opportunities/123");
    signInWithPassword.mockResolvedValue({ data: { session: { access_token: "t" } }, error: null });
    const user = userEvent.setup();
    render(<LoginPage />);

    await user.type(screen.getByLabelText("Email"), "test@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/opportunities/123");
    });
  });

  it("links to the forgot-password screen", () => {
    render(<LoginPage />);
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/forgot-password");
  });

  it("keeps redirectTo on the forgot-password link", () => {
    mockSearchParams = new URLSearchParams("redirectTo=%2Fapply%2Fopp-1");
    render(<LoginPage />);
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute(
      "href",
      "/forgot-password?redirectTo=%2Fapply%2Fopp-1",
    );
  });

  it("defaults to /portfolio when no return journey exists", async () => {
    signInWithPassword.mockResolvedValue({ data: { session: { access_token: "t" } }, error: null });
    const user = userEvent.setup();
    render(<LoginPage />);

    await user.type(screen.getByLabelText("Email"), "test@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/portfolio");
    });
  });

  it("shows a confirmation banner when confirmed=1 is in the query", () => {
    mockSearchParams = new URLSearchParams("confirmed=1&redirectTo=%2Fapply%2Fopp-1");
    render(<LoginPage />);
    expect(screen.getByRole("status")).toHaveTextContent(/email is confirmed/i);
  });

  it("shows an error banner when error=oauth is in the query", () => {
    mockSearchParams = new URLSearchParams("error=oauth");
    render(<LoginPage />);
    expect(screen.getByRole("alert")).toHaveTextContent(/google sign-in could not be completed/i);
  });

  it("starts Google OAuth with the effective return URL", async () => {
    mockSearchParams = new URLSearchParams("redirectTo=%2Fapply%2Fopp-1");
    const user = userEvent.setup();
    render(<LoginPage />);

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
