const INTERNAL_ORIGIN = "http://youthrepublic.local";

/** Relative in-app path only. Rejects protocol-relative and off-site targets. */
export function safeInternalPath(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  if (trimmed.includes("\\") || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return fallback;
  }

  let url: URL;
  try {
    url = new URL(trimmed, INTERNAL_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== INTERNAL_ORIGIN) return fallback;
  if (!url.pathname.startsWith("/") || url.pathname.startsWith("//")) return fallback;
  return `${url.pathname}${url.search}`;
}

export function isRecoveryNext(type: string | null | undefined, next: string | null | undefined): boolean {
  if (type === "recovery") return true;
  const path = next?.trim() ?? "";
  return path === "/reset-password" || path.startsWith("/reset-password?");
}

export function extractAuthConfirmNext(searchParams: URLSearchParams): string | null {
  const direct = searchParams.get("next");
  if (direct) return direct;
  const redirectTo = searchParams.get("redirect_to");
  if (!redirectTo) return null;
  try {
    const parsed = new URL(redirectTo, INTERNAL_ORIGIN);
    return parsed.searchParams.get("next");
  } catch {
    return null;
  }
}

/**
 * Where `/auth/confirm` should send the browser after a signup or recovery link.
 * Unverified links never land on a page that can set a password.
 */
export function authConfirmRedirectTarget(input: {
  type: string | null;
  next: string | null;
  verified: boolean;
  hasCode?: boolean;
  isOauth?: boolean;
}): string {
  const recovery = isRecoveryNext(input.type, input.next);
  if (!input.verified) {
    if (recovery) return "/reset-password?error=invalid";
    const safeNext = safeInternalPath(input.next, "/portfolio");
    if (input.isOauth) {
      return safeNext === "/portfolio"
        ? "/login?error=oauth"
        : `/login?error=oauth&redirectTo=${encodeURIComponent(safeNext)}`;
    }
    if (input.hasCode) {
      return safeNext === "/portfolio"
        ? "/login?confirmed=1"
        : `/login?confirmed=1&redirectTo=${encodeURIComponent(safeNext)}`;
    }
    return safeNext === "/portfolio"
      ? "/register?error=confirm"
      : `/register?error=confirm&redirectTo=${encodeURIComponent(safeNext)}`;
  }

  if (recovery) {
    const requested = input.next?.trim() ?? "";
    const base = safeInternalPath(
      requested.startsWith("/reset-password") ? requested : "/reset-password",
      "/reset-password",
    );
    const path = base.startsWith("/reset-password") ? base : "/reset-password";
    if (/[?&]recovery=1(?:&|$)/.test(path)) return path;
    return path.includes("?") ? `${path}&recovery=1` : `${path}?recovery=1`;
  }

  return safeInternalPath(input.next, "/portfolio");
}

export function signupEmailRedirectUrl(origin: string, nextPath: string): string {
  const next = safeInternalPath(nextPath, "/portfolio");
  return `${origin.replace(/\/+$/, "")}/auth/confirm?next=${encodeURIComponent(next)}`;
}

export function oauthRedirectUrl(origin: string, nextPath: string): string {
  const next = safeInternalPath(nextPath, "/portfolio");
  return `${origin.replace(/\/+$/, "")}/auth/confirm?flow=oauth&next=${encodeURIComponent(next)}`;
}

export function recoveryEmailRedirectUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/auth/confirm?next=${encodeURIComponent("/reset-password")}`;
}

/** GoTrue rejects signUp/reset when emailRedirectTo is outside the allow list. */
export function isDisallowedAuthRedirect(message: string | undefined | null): boolean {
  if (!message) return false;
  return /redirect/i.test(message);
}
