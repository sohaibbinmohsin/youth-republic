import { isRecoveryNext } from "./authRedirect";

/**
 * Marks a browser that opened a recovery link and has not finished choosing a password.
 * It is cleared when the link is expired or the password is saved. It does not block
 * navigation: home stays available so someone can leave and sign in with the old password.
 */
export const RECOVERY_PENDING_COOKIE = "yr-recovery-pending";
export const RECOVERY_PENDING_MAX_AGE = 60 * 60;

export function recoveryPendingSetOptions() {
  return {
    httpOnly: false as const,
    sameSite: "lax" as const,
    path: "/",
    maxAge: RECOVERY_PENDING_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  };
}

export function recoveryPendingClearOptions() {
  return {
    httpOnly: false as const,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };
}

function readParams(input: string | URLSearchParams): URLSearchParams {
  if (typeof input !== "string") return input;
  return new URLSearchParams(input.startsWith("?") ? input.slice(1) : input);
}

/** Supabase redirects a used or expired email link with these parameters. */
export function isExpiredAuthCallback(input: string | URLSearchParams): boolean {
  const params = readParams(input);
  if (params.get("error_code") === "otp_expired") return true;
  const description = params.get("error_description") ?? "";
  return params.get("error") === "access_denied" && /expired|invalid/i.test(description);
}

const CONFIRM_LINK_TYPES = new Set(["signup", "email", "invite", "email_change"]);

/**
 * Signup confirmation and password recovery both come back as otp_expired.
 * GoTrue keeps the redirect query (`next`) and drops `type`, so a confirmation
 * whose next path is the portfolio must not be treated as a password reset.
 */
export function expiredAuthKind(input: string | URLSearchParams, pathname = ""): "confirm" | "recovery" {
  const params = readParams(input);
  if (pathname === "/register" && params.get("error") === "confirm") return "confirm";
  const type = params.get("type");
  if (type && CONFIRM_LINK_TYPES.has(type)) return "confirm";
  if (type === "recovery") return "recovery";
  const next = params.get("next");
  if (next && isRecoveryNext(null, next)) return "recovery";
  if (next) return "confirm";
  return "recovery";
}

export function expiredAuthDestination(input: string | URLSearchParams, pathname = ""): string {
  return expiredAuthKind(input, pathname) === "confirm"
    ? "/register?error=confirm"
    : "/reset-password?error=invalid";
}

export function expiredAuthRedirect(pathname: string, search: string): string | null {
  if (!isExpiredAuthCallback(search)) return null;
  const params = readParams(search);
  const dest = expiredAuthDestination(search, pathname);
  const [destPath, destQuery] = dest.split("?");
  const destParams = new URLSearchParams(destQuery);
  const sameError = [...destParams.keys()].every((key) => params.get(key) === destParams.get(key));
  if (pathname === destPath && sameError) return null;
  return dest;
}

/**
 * Browser landing for an expired link, including the hash GoTrue adds and the
 * server never sees. Null means stay on the current page.
 */
export function clientExpiredAuthRedirect(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const hash = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
  if (!isExpiredAuthCallback(url.searchParams) && !isExpiredAuthCallback(hash)) return null;

  const merged = new URLSearchParams(url.searchParams);
  hash.forEach((value, key) => {
    if (!merged.has(key)) merged.set(key, value);
  });
  const dest = expiredAuthDestination(merged, url.pathname);
  const [destPath, destQuery] = dest.split("?");
  const destParams = new URLSearchParams(destQuery ?? "");
  const same =
    url.pathname === destPath &&
    [...destParams.keys()].every((key) => url.searchParams.get(key) === destParams.get(key));
  if (same) return null;
  return dest;
}

export type AuthCallbackAction = "expired" | "recovery";

/** What the browser should do with an auth redirect, including a hash the server cannot see. */
export function authCallbackAction(href: string): AuthCallbackAction | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const hash = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);
  if (isExpiredAuthCallback(url.searchParams) || isExpiredAuthCallback(hash)) return "expired";
  if (url.pathname === "/reset-password" && url.searchParams.get("error") === "invalid") return "expired";
  const type = hash.get("type") || url.searchParams.get("type");
  const hasCredential = hash.has("access_token") || url.searchParams.has("code") || url.searchParams.has("token_hash");
  if (type === "recovery" && hasCredential) return "recovery";
  return null;
}

export function markRecoveryPendingCookie() {
  if (typeof document === "undefined") return;
  document.cookie = `${RECOVERY_PENDING_COOKIE}=1; Path=/; Max-Age=${RECOVERY_PENDING_MAX_AGE}; SameSite=Lax`;
}

export function clearRecoveryPendingCookie() {
  if (typeof document === "undefined") return;
  document.cookie = `${RECOVERY_PENDING_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}
