"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { validatePassword } from "@/lib/passwordUtils";
import { clearReturnUrl, getEffectiveReturnUrl, isValidReturnUrl } from "@/lib/returnUrl";
import { usePasswordResetLock } from "@/components/PasswordResetLock";
import { clearRecoveryPendingCookie, markRecoveryPendingCookie } from "@/lib/recoveryGate";

type Mode = "checking" | "form" | "expired" | "needs-link" | "success";

function PasswordChecklist({ password, confirmPassword }: { password: string; confirmPassword: string }) {
  const rules = validatePassword(password);
  const matches = password.length > 0 && password === confirmPassword;
  const items = [
    { ok: rules.hasMinLength, label: "At least 8 characters long" },
    { ok: rules.hasLowercase && rules.hasUppercase, label: "Uppercase and lowercase letters" },
    { ok: rules.hasDigit, label: "At least one number" },
    { ok: matches, label: "Passwords match" },
  ];

  return (
    <ul className="mb-5 space-y-1.5 text-xs text-[#6B6B66]" aria-label="Password requirements">
      {items.map((item) => (
        <li
          key={item.label}
          style={{
            color: item.ok ? "var(--st-pos-fg, #3B6D11)" : "inherit",
            fontWeight: item.ok ? 600 : 400,
          }}
        >
          {item.ok ? "✓" : "•"} {item.label}
        </li>
      ))}
    </ul>
  );
}

export default function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const recoveryRequested = searchParams.get("recovery") === "1";
  const linkFailed = searchParams.get("error") === "invalid";
  const redirectTo = searchParams.get("redirectTo");
  const [mode, setMode] = useState<Mode>("checking");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountEmail, setAccountEmail] = useState("");

  usePasswordResetLock(mode === "form" || (mode === "checking" && recoveryRequested));

  const continueHref = getEffectiveReturnUrl(redirectTo);
  const forgotHref =
    redirectTo && isValidReturnUrl(redirectTo)
      ? `/forgot-password?redirectTo=${encodeURIComponent(redirectTo)}`
      : "/forgot-password";

  useEffect(() => {
    const supabase = getBrowserSupabaseClient();
    let active = true;

    function applySession(session: { user?: { email?: string | null } } | null, fromRecoveryEvent: boolean) {
      if (!active) return;
      const nextEmail = session?.user?.email?.trim() ?? "";
      if (nextEmail) setAccountEmail(nextEmail);
      if (linkFailed) {
        setMode("expired");
        return;
      }
      if (fromRecoveryEvent && session?.user) {
        markRecoveryPendingCookie();
        setMode("form");
        return;
      }
      if (recoveryRequested && session?.user) {
        markRecoveryPendingCookie();
        setMode("form");
        return;
      }
      if (recoveryRequested) {
        setMode("expired");
        return;
      }
      setMode("needs-link");
    }

    supabase.auth.getSession().then(({ data }) => {
      applySession(data.session, false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        applySession(session, true);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [linkFailed, recoveryRequested]);

  useEffect(() => {
    if (!linkFailed) return;
    clearRecoveryPendingCookie();
    const supabase = getBrowserSupabaseClient();
    void supabase.auth.signOut({ scope: "local" });
  }, [linkFailed]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const pwdResult = validatePassword(newPassword);
    if (!pwdResult.isValid) {
      setError(pwdResult.errorMessage || "Password does not meet requirements");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/auth/recovery-complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPassword }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof body.error === "string" ? body.error : "Failed to update password. Please try again.");
        return;
      }
      clearRecoveryPendingCookie();
      setMode("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  }

  if (mode === "checking") {
    return (
      <section className="route-centered">
        <div className="p-8 text-center text-gray-500 font-['Jost']">Checking your reset link…</div>
      </section>
    );
  }

  return (
    <section className="route-centered">
      <div className="pane">
        <div className="auth-head">
          <h1 className="display">{mode === "success" ? "Password updated" : "Reset password"}</h1>
          <p>
            {mode === "success"
              ? "Your password has been updated. You can continue with this account."
              : mode === "form"
                ? "Choose a new password for your Youth Republic account."
                : mode === "expired"
                  ? "This reset link is invalid or has expired."
                  : "Open the password reset link from your email to choose a new password."}
          </p>

          {mode === "success" ? (
            <div className="form-narrow">
              <Link href={continueHref} className="btn btn--primary btn--block-mobile" onClick={() => clearReturnUrl()}>
                Continue
              </Link>
            </div>
          ) : mode === "form" ? (
            <form className="form-narrow" onSubmit={handleSubmit} noValidate>
              {error && (
                <div className="notice" style={{ background: "var(--st-neg-bg)", color: "var(--st-neg-fg)" }} role="alert">
                  {error}
                </div>
              )}

              <div className="field">
                <label htmlFor="reset-email">Email</label>
                <input
                  id="reset-email"
                  type="email"
                  name="email"
                  value={accountEmail}
                  readOnly
                  autoComplete="username"
                  aria-readonly="true"
                />
              </div>

              <div className="field">
                <label htmlFor="new-password">New password</label>
                <div className="pwd">
                  <input
                    id="new-password"
                    type={showNewPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    className="dots-placeholder"
                    placeholder="••••••••"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pwd__toggle"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    aria-label={showNewPassword ? "Hide password" : "Show password"}
                    aria-pressed={showNewPassword}
                  >
                    {showNewPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="confirm-password">Confirm new password</label>
                <div className="pwd">
                  <input
                    id="confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    className="dots-placeholder"
                    placeholder="••••••••"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pwd__toggle"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                    aria-pressed={showConfirmPassword}
                  >
                    {showConfirmPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <PasswordChecklist password={newPassword} confirmPassword={confirmPassword} />

              <button type="submit" disabled={loading} className="btn btn--primary btn--block">
                {loading ? "Updating password..." : "Set new password"}
              </button>
            </form>
          ) : (
            <div className="form-narrow">
              <p className="altline">
                <Link href={forgotHref}>Request a new link</Link>
              </p>
              <p className="altline" style={{ marginTop: "0.75rem" }}>
                <Link href="/login">Back to sign in</Link>
              </p>
            </div>
          )}
        </div>

        <aside className="pane__aside">
          <h3>Password security</h3>
          <ul>
            <li>Use at least 8 characters, with uppercase, lowercase, and a number.</li>
            <li>Choose a password you do not use on another service.</li>
            <li>Youth Republic will never ask you for this password.</li>
          </ul>
        </aside>
      </div>
    </section>
  );
}
