"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";

export const SUPPORT_EMAIL = "support@themohsinproject.org";
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;
export const PHYSICAL_VERIFICATION_EMAIL = "youth.republic@rizq.org";
export const PHYSICAL_VERIFICATION_MAILTO = `mailto:${PHYSICAL_VERIFICATION_EMAIL}`;

export function UnverifiedProfileNoticeCard({
  status,
  className = "",
}: {
  status?: string | null;
  className?: string;
}) {
  const isRejected = status === "rejected";

  return (
    <div
      role="status"
      className={`verification-notice-card ${isRejected ? "verification-notice-card--rejected" : ""} ${className}`.trim()}
    >
      <div className="verification-notice-card__head">
        <h3>{isRejected ? "Verification rejected" : "Verification required"}</h3>
      </div>
      <p>
        Unverified profiles are not considered for applications.{" "}
        {isRejected
          ? "Please upload a new identity document or verify in person."
          : "Please complete your profile verification so your applications can be considered."}
      </p>
      <Link
        href="/portfolio?tab=details"
        className="btn btn--ghost btn--sm btn--block text-center verification-notice-card__cta"
      >
        {isRejected ? "Update identity document" : "Verify your profile"}
      </Link>
      <p className="verification-notice-card__support">
        Prefer in-person verification? Email{" "}
        <a href={PHYSICAL_VERIFICATION_MAILTO}>{PHYSICAL_VERIFICATION_EMAIL}</a>. Need help? Contact{" "}
        <a href={SUPPORT_MAILTO}>support</a>.
      </p>
    </div>
  );
}

/**
 * Client island rendered under the Key details card on /opportunities/[id].
 * Keeps the opportunity page statically cacheable while showing the notice
 * only to signed-in volunteers whose profile is not yet verified ("active").
 */
export function OpportunityVerificationNotice() {
  const [unverifiedState, setUnverifiedState] = useState<{ show: boolean; status: string | null }>({
    show: false,
    status: null,
  });

  useEffect(() => {
    const supabase = getBrowserSupabaseClient();
    let active = true;

    async function checkStatus(authUserId: string | null | undefined) {
      if (!authUserId) {
        if (active) setUnverifiedState({ show: false, status: null });
        return;
      }
      try {
        const query = supabase
          .from("volunteers")
          .select("status")
          .eq("auth_user_id", authUserId);
        const result = typeof query.maybeSingle === "function"
          ? await query.maybeSingle()
          : await query.single();
        if (!active) return;
        const status = (result?.data as { status?: string | null } | null)?.status ?? null;
        if (status === "active") {
          setUnverifiedState({ show: false, status });
        } else {
          setUnverifiedState({ show: true, status });
        }
      } catch {
        if (active) setUnverifiedState({ show: false, status: null });
      }
    }

    supabase.auth.getSession().then(({ data }) => {
      void checkStatus(data.session?.user?.id);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void checkStatus(session?.user?.id);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!unverifiedState.show) return null;

  return <UnverifiedProfileNoticeCard status={unverifiedState.status} />;
}
