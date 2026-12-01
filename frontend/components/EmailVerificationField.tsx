"use client";

import { useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { signupEmailRedirectUrl } from "@/lib/authRedirect";

export function EmailVerificationField({
  id,
  label,
  email,
  verified,
  onChange,
  error,
  hint,
  confirmNext = "/portfolio",
}: {
  id: string;
  label: string;
  email: string;
  verified: boolean;
  onChange?: (value: string) => void;
  error?: string | null;
  hint?: string;
  confirmNext?: string;
}) {
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent">("idle");
  const [resendError, setResendError] = useState<string | null>(null);

  async function resend() {
    setResendError(null);
    setResendState("sending");
    try {
      const supabase = getBrowserSupabaseClient();
      const nextEmail = email.trim();
      const { data } = await supabase.auth.getSession();
      const sessionEmail = data.session?.user.email ?? "";
      if (data.session && nextEmail && nextEmail.toLowerCase() !== sessionEmail.toLowerCase()) {
        const { error: updateError } = await supabase.auth.updateUser(
          { email: nextEmail },
          { emailRedirectTo: signupEmailRedirectUrl(window.location.origin, confirmNext) },
        );
        if (updateError) {
          setResendError(updateError.message);
          setResendState("idle");
          return;
        }
      } else {
        const { error: resendError } = await supabase.auth.resend({
          type: "signup",
          email: nextEmail,
          options: {
            emailRedirectTo: signupEmailRedirectUrl(window.location.origin, confirmNext),
          },
        });
        if (resendError) {
          setResendError(resendError.message);
          setResendState("idle");
          return;
        }
      }
      setResendState("sent");
    } catch (err) {
      setResendError(err instanceof Error ? err.message : "Could not resend email");
      setResendState("idle");
    }
  }

  return (
    <div className={`field ${error ? "has-error" : ""}`}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <label htmlFor={id} className="mb-0">{label}</label>
        {verified ? (
          <span className="pill pill--pos text-[0.7rem] py-0.5 px-2">Verified</span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="pill pill--pend text-[0.7rem] py-0.5 px-2">Unverified</span>
            <button
              type="button"
              className="pill pill--neu text-[0.7rem] py-0.5 px-2"
              onClick={resend}
              disabled={resendState === "sending" || !email.trim()}
              aria-label="Resend verification email"
            >
              {resendState === "sending" ? "Sending" : "Resend"}
            </button>
          </span>
        )}
      </div>
      <input
        id={id}
        type="email"
        required
        autoComplete="email"
        readOnly={verified}
        aria-readonly={verified || undefined}
        value={email}
        onChange={(event) => {
          if (!verified) onChange?.(event.target.value);
        }}
        className={verified ? "bg-gray-50 cursor-not-allowed" : error ? "input-error" : ""}
      />
      {error && <p className="field__error" role="alert">{error}</p>}
      {resendError && <p className="field__error" role="alert">{resendError}</p>}
      {resendState === "sent" && <p className="hint" role="status">Confirmation email sent again.</p>}
      {hint && resendState !== "sent" && <p className="hint">{hint}</p>}
    </div>
  );
}
