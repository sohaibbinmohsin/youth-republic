import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { authConfirmRedirectTarget, extractAuthConfirmNext, isRecoveryNext } from "@/lib/authRedirect";
import {
  RECOVERY_PENDING_COOKIE,
  expiredAuthDestination,
  expiredAuthKind,
  expiredAuthRedirect,
  isExpiredAuthCallback,
  recoveryPendingClearOptions,
  recoveryPendingSetOptions,
} from "@/lib/recoveryGate";

const DEFAULT_SUPABASE_URL = "https://kbotpktgojpvkotigrjh.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtib3Rwa3Rnb2pwdmtvdGlncmpoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc0ODk2NzIsImV4cCI6MjEwMzA2NTY3Mn0.RaE7H0eWCNrvAzfiMJdnQ1Nwr1zipUjgqVNdJY-1PZ4";

const OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

export const dynamic = "force-dynamic";

function isEmailOtpType(value: string | null): value is EmailOtpType {
  return Boolean(value && OTP_TYPES.has(value as EmailOtpType));
}

/**
 * Landing route for signup confirmation and password recovery.
 * Custom templates call this with token_hash. The default Supabase link
 * arrives with a PKCE code on the same path via emailRedirectTo.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const code = url.searchParams.get("code");
  const flow = url.searchParams.get("flow");
  const oauthError = url.searchParams.get("error");
  const isOauth = flow === "oauth";
  const next = extractAuthConfirmNext(url.searchParams);

  const pendingCookies: { name: string; value: string; options?: Parameters<NextResponse["cookies"]["set"]>[2] }[] =
    [];

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        pendingCookies.length = 0;
        pendingCookies.push(...cookiesToSet);
      },
    },
  });

  const expired = isExpiredAuthCallback(url.search);
  const confirmFailure =
    type === "signup" ||
    type === "email" ||
    type === "invite" ||
    type === "email_change" ||
    (expired && expiredAuthKind(url.searchParams, url.pathname) === "confirm");
  const recovery = !confirmFailure && !isOauth && (isRecoveryNext(type, next) || expired);

  let verified = false;
  try {
    if (!expired && !oauthError && tokenHash && isEmailOtpType(type)) {
      const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
      verified = !error;
    } else if (!expired && !oauthError && code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      verified = !error;
    }
  } catch {
    verified = false;
  }

  if (expired || (!verified && (recovery || confirmFailure || isOauth))) {
    await supabase.auth.signOut({ scope: "local" });
  } else if (!verified) {
    pendingCookies.length = 0;
  }

  const location = expired
    ? expiredAuthRedirect(url.pathname, url.search) ?? expiredAuthDestination(url.search, url.pathname)
    : authConfirmRedirectTarget({ type, next, verified, hasCode: Boolean(code), isOauth });
  const response = NextResponse.redirect(new URL(location, request.url));
  pendingCookies.forEach(({ name, value, options }) => {
    response.cookies.set(name, value, options);
  });
  if (verified && recovery) {
    response.cookies.set(RECOVERY_PENDING_COOKIE, "1", recoveryPendingSetOptions());
  } else if (expired || (!verified && (recovery || confirmFailure))) {
    response.cookies.set(RECOVERY_PENDING_COOKIE, "", recoveryPendingClearOptions());
  }
  return response;
}
