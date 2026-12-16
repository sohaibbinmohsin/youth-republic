import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { computeMiddlewareRedirect, recoveryArrivalRedirect } from "@/lib/middlewareRedirect";
import {
  RECOVERY_PENDING_COOKIE,
  expiredAuthRedirect,
  isExpiredAuthCallback,
  recoveryPendingClearOptions,
} from "@/lib/recoveryGate";

const DEFAULT_SUPABASE_URL = "https://kbotpktgojpvkotigrjh.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtib3Rwa3Rnb2pwdmtvdGlncmpoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc0ODk2NzIsImV4cCI6MjEwMzA2NTY3Mn0.RaE7H0eWCNrvAzfiMJdnQ1Nwr1zipUjgqVNdJY-1PZ4";

type PendingCookie = { name: string; value: string; options?: Parameters<NextResponse["cookies"]["set"]>[2] };

function clearRecoveryCookie(response: NextResponse) {
  response.cookies.set(RECOVERY_PENDING_COOKIE, "", recoveryPendingClearOptions());
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;

  const expiredRedirect = expiredAuthRedirect(pathname, search);
  if (expiredRedirect) {
    return clearAuthAndRedirect(request, expiredRedirect, supabaseUrl, supabaseKey);
  }

  const recoveryRedirect = recoveryArrivalRedirect(pathname, search);
  if (recoveryRedirect) {
    return NextResponse.redirect(new URL(recoveryRedirect, request.url));
  }

  const rootOAuthCode = pathname === "/" ? request.nextUrl.searchParams.get("code") : null;
  if (rootOAuthCode) {
    const confirmUrl = new URL("/auth/confirm", request.url);
    confirmUrl.searchParams.set("flow", "oauth");
    confirmUrl.searchParams.set("next", request.nextUrl.searchParams.get("next") || "/");
    confirmUrl.searchParams.set("code", rootOAuthCode);
    return NextResponse.redirect(confirmUrl);
  }

  const pendingCookies: PendingCookie[] = [];
  const response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        pendingCookies.splice(0, pendingCookies.length, ...cookiesToSet);
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const linkFailedHere = pathname === "/reset-password" && request.nextUrl.searchParams.get("error") === "invalid";
  if (linkFailedHere || isExpiredAuthCallback(search)) {
    await supabase.auth.signOut({ scope: "local" });
    clearRecoveryCookie(response);
    return response;
  }

  const { data: { user } } = await supabase.auth.getUser();
  const pending = request.cookies.getAll().some((cookie) => cookie.name === RECOVERY_PENDING_COOKIE && cookie.value === "1");
  if (pending && !user) {
    clearRecoveryCookie(response);
  }

  const redirectTo = computeMiddlewareRedirect({
    pathname,
    search,
    redirectToParam: request.nextUrl.searchParams.get("redirectTo"),
    isAuthenticated: Boolean(user),
  });

  if (redirectTo) {
    const redirect = NextResponse.redirect(new URL(redirectTo, request.url));
    pendingCookies.forEach(({ name, value, options }) => redirect.cookies.set(name, value, options));
    return redirect;
  }

  return response;
}

async function clearAuthAndRedirect(request: NextRequest, location: string, supabaseUrl: string, supabaseKey: string) {
  const redirect = NextResponse.redirect(new URL(location, request.url));
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => redirect.cookies.set(name, value, options));
      },
    },
  });
  await supabase.auth.signOut({ scope: "local" });
  clearRecoveryCookie(redirect);
  return redirect;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|assets|favicon.ico).*)"],
};
