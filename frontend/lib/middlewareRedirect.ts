export interface MiddlewareRedirectInput {
  pathname: string;
  search?: string;
  redirectToParam?: string | null;
  isAuthenticated: boolean;
}

const PROTECTED_PREFIXES = ["/profile", "/applications", "/portfolio", "/apply"];
const AUTH_ROUTES = ["/login", "/register"];

export function computeMiddlewareRedirect(input: MiddlewareRedirectInput): string | null {
  const { pathname, search = "", redirectToParam, isAuthenticated } = input;

  const isAuthRoute = AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
  const isProtected = PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  // If already authenticated and trying to access login/register, redirect to destination or portfolio
  if (isAuthenticated && isAuthRoute) {
    if (
      redirectToParam &&
      redirectToParam.startsWith("/") &&
      !redirectToParam.startsWith("//") &&
      !AUTH_ROUTES.some((route) => redirectToParam === route || redirectToParam.startsWith(`${route}/`)) &&
      !redirectToParam.startsWith("/logout")
    ) {
      return redirectToParam;
    }
    return "/portfolio";
  }

  // If not authenticated and trying to access protected route, redirect to login
  if (!isAuthenticated && isProtected) {
    const fullTarget = pathname + (search && search.startsWith("?") ? search : search ? `?${search}` : "");
    return `/login?redirectTo=${encodeURIComponent(fullTarget)}`;
  }

  return null;
}

/**
 * A recovery link that lands on the public site (usually `/`) would otherwise
 * render the opportunity hub. Send it to the confirm route before that page loads.
 */
export function recoveryArrivalRedirect(pathname: string, search: string): string | null {
  if (pathname === "/auth/confirm" || pathname === "/reset-password" || pathname.startsWith("/reset-password/")) {
    return null;
  }
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.get("type") !== "recovery") return null;
  const tokenHash = params.get("token_hash");
  const code = params.get("code");
  if (!tokenHash && !code) return null;

  const next = new URLSearchParams();
  if (tokenHash) next.set("token_hash", tokenHash);
  if (code) next.set("code", code);
  next.set("type", "recovery");
  next.set("next", params.get("next") || "/reset-password");
  return `/auth/confirm?${next.toString()}`;
}
