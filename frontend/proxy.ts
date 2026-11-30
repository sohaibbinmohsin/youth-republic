import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { computeMiddlewareRedirect } from "@/lib/middlewareRedirect";
import {
  VOLUNTEER_VIEW_COOKIE,
  VOLUNTEER_VIEW_QUERY,
  decodeJwtPayload,
  volunteerViewTokenFromRequest,
} from "@/lib/volunteerImpersonation";

const DEFAULT_SUPABASE_URL = "https://kbotpktgojpvkotigrjh.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtib3Rwa3Rnb2pwdmtvdGlncmpoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc0ODk2NzIsImV4cCI6MjEwMzA2NTY3Mn0.RaE7H0eWCNrvAzfiMJdnQ1Nwr1zipUjgqVNdJY-1PZ4";

export async function proxy(request: NextRequest) {
  const response = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;

  const supabase = createServerClient(
    supabaseUrl,
    supabaseKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();
  const viewAsToken = volunteerViewTokenFromRequest({
    searchParams: request.nextUrl.searchParams,
    cookie: readRequestCookie(request, VOLUNTEER_VIEW_COOKIE),
  });

  const redirectTo = computeMiddlewareRedirect({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    redirectToParam: request.nextUrl.searchParams.get("redirectTo"),
    isAuthenticated: Boolean(user) || Boolean(viewAsToken),
  });

  const outgoing = redirectTo
    ? NextResponse.redirect(new URL(redirectTo, request.url))
    : response;

  const queryToken = request.nextUrl.searchParams.get(VOLUNTEER_VIEW_QUERY);
  if (queryToken && viewAsToken === queryToken) {
    const payload = decodeJwtPayload(queryToken);
    const exp = payload && typeof payload.exp === "number" ? payload.exp : 0;
    outgoing.cookies.set(VOLUNTEER_VIEW_COOKIE, queryToken, {
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      maxAge: Math.max(1, exp - Math.floor(Date.now() / 1000)),
    });
  }

  return outgoing;
}

function readRequestCookie(request: NextRequest, name: string): string | null {
  const cookies = request.cookies as { get?: (cookieName: string) => { value: string } | undefined };
  if (typeof cookies?.get !== "function") return null;
  try {
    return cookies.get(name)?.value ?? null;
  } catch {
    return null;
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|assets|favicon.ico).*)"],
};
