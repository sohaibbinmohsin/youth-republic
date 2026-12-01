"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { isDisallowedAuthRedirect, recoveryEmailRedirectUrl } from "@/lib/authRedirect";
import { recordReturnUrl } from "@/lib/returnUrl";

const FROM_EMAIL = "youth-republic@themohsinproject.org";

function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirectTo");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (redirectTo) recordReturnUrl(redirectTo);
  }, [redirectTo]);

  const loginHref = redirectTo ? `/login?redirectTo=${encodeURIComponent(redirectTo)}` : "/login";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Please enter your email address");
      return;
    }

    setLoading(true);
    try {
      const supabase = getBrowserSupabaseClient();
      const redirectUrl = recoveryEmailRedirectUrl(window.location.origin);
      let { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: redirectUrl,
      });
      if (resetError && isDisallowedAuthRedirect(resetError.message)) {
        const retry = await supabase.auth.resetPasswordForEmail(trimmed);
        resetError = retry.error;
      }
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setSentTo(trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reset email");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="route-centered">
      <div className="pane">
        <div className="auth-head">
          <h1 className="display">{sentTo ? "Check your email" : "Reset password"}</h1>
          <p>
            {sentTo
              ? "Open the link in that message to choose a new password."
              : "Enter the email on your Youth Republic account and we will send you a reset link."}
          </p>

          {sentTo ? (
            <div className="form-narrow">
              <p>
                We sent a password reset link to <strong>{sentTo}</strong>.
              </p>
              <p className="hint">The message is from Youth Republic ({FROM_EMAIL}).</p>
              <p className="altline" style={{ marginTop: "1.25rem", textAlign: "center" }}>
                <Link href={loginHref}>Back to sign in</Link>
              </p>
              <p className="altline" style={{ marginTop: "0.75rem", textAlign: "center" }}>
                <button
                  type="button"
                  onClick={() => setSentTo(null)}
                  style={{ background: "none", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: "pointer", textDecoration: "underline" }}
                >
                  Use a different email
                </button>
              </p>
            </div>
          ) : (
            <form className="form-narrow" onSubmit={handleSubmit} noValidate>
              {error && (
                <div className="notice" style={{ background: "var(--st-neg-bg)", color: "var(--st-neg-fg)" }} role="alert">
                  {error}
                </div>
              )}

              <div className={`field ${error && !email.trim() ? "has-error" : ""}`}>
                <label htmlFor="reset-email">Email</label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <button type="submit" disabled={loading} className="btn btn--primary btn--block">
                {loading ? "Sending..." : "Send reset link"}
              </button>

              <p className="altline" style={{ marginTop: "1.25rem", textAlign: "center" }}>
                <Link href={loginHref}>Back to sign in</Link>
              </p>
            </form>
          )}
        </div>

        <aside className="pane__aside">
          <h3>Password reset</h3>
          <ul>
            <li>The link expires after a short time and can only be used once.</li>
            <li>The message is from Youth Republic ({FROM_EMAIL}).</li>
            <li>Youth Republic will never ask you to send your password back.</li>
          </ul>
        </aside>
      </div>
    </section>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ForgotPasswordForm />
    </Suspense>
  );
}
