export const VOLUNTEER_VIEW_COOKIE = "yr_view_as";
export const VOLUNTEER_VIEW_QUERY = "yr_view_as";
export const VOLUNTEER_VIEW_STORAGE_KEY = "youth-republic.volunteer-impersonation";

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const segment = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = segment + "=".repeat((4 - (segment.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as unknown;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Same three claims the Edge Functions reject on a mutation. */
export function tokenClaimsBlockWrites(payload: Record<string, unknown> | null | undefined): boolean {
  if (!payload) return false;
  return payload.writes_blocked === true
    || payload.impersonating === true
    || payload.actor_type === "impersonation";
}

/**
 * A live volunteer view-as token. A missing or past exp is not live.
 * This does not check the signature; the Edge Functions do.
 */
export function isVolunteerViewToken(
  payload: Record<string, unknown> | null | undefined,
  now = Date.now(),
): boolean {
  if (!payload) return false;
  if (typeof payload.volunteer_id !== "string" || payload.volunteer_id.length === 0) return false;
  if (!tokenClaimsBlockWrites(payload)) return false;
  const times: number[] = [];
  if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) times.push(payload.exp * 1000);
  if (typeof payload.impersonation_expires_at === "string") {
    const parsed = Date.parse(payload.impersonation_expires_at);
    if (Number.isFinite(parsed)) times.push(parsed);
  }
  if (times.length === 0) return false;
  return now < Math.min(...times);
}

export function volunteerViewName(payload: Record<string, unknown>): string {
  const name = payload.volunteer_name;
  if (typeof name === "string" && name.trim()) return name.trim();
  return "Volunteer";
}

export function volunteerViewTokenFromRequest(
  input: { searchParams: { get(name: string): string | null }; cookie?: string | null },
  now = Date.now(),
): string | null {
  const query = input.searchParams.get(VOLUNTEER_VIEW_QUERY);
  if (query && isVolunteerViewToken(decodeJwtPayload(query), now)) return query;
  if (input.cookie && isVolunteerViewToken(decodeJwtPayload(input.cookie), now)) return input.cookie;
  return null;
}

type VolunteerView = { token: string; name: string };

let volunteerViewSnapshot: VolunteerView | null = null;
const volunteerViewListeners = new Set<() => void>();

function publishVolunteerView(): void {
  const next = readActiveVolunteerView();
  if (volunteerViewSnapshot?.token === next?.token && volunteerViewSnapshot?.name === next?.name) {
    for (const listener of volunteerViewListeners) listener();
    return;
  }
  if (volunteerViewSnapshot === null && next === null) {
    for (const listener of volunteerViewListeners) listener();
    return;
  }
  volunteerViewSnapshot = next;
  for (const listener of volunteerViewListeners) listener();
}

/** Subscribe to the stored view-as token. The snapshot identity is stable until it changes. */
export function subscribeVolunteerView(listener: () => void): () => void {
  volunteerViewListeners.add(listener);
  return () => {
    volunteerViewListeners.delete(listener);
  };
}

export function getVolunteerViewSnapshot(): VolunteerView | null {
  const next = readActiveVolunteerView();
  if (volunteerViewSnapshot?.token === next?.token && volunteerViewSnapshot?.name === next?.name) {
    return volunteerViewSnapshot;
  }
  if (volunteerViewSnapshot === null && next === null) return volunteerViewSnapshot;
  volunteerViewSnapshot = next;
  return volunteerViewSnapshot;
}

export function getVolunteerViewServerSnapshot(): null {
  return null;
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

export function peekVolunteerViewToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(VOLUNTEER_VIEW_STORAGE_KEY) || readCookie(VOLUNTEER_VIEW_COOKIE);
  } catch {
    return readCookie(VOLUNTEER_VIEW_COOKIE);
  }
}

function eraseVolunteerView(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(VOLUNTEER_VIEW_STORAGE_KEY);
  } catch {
    // sessionStorage can throw in private-mode fixtures
  }
  document.cookie = `${VOLUNTEER_VIEW_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function clearVolunteerView(): void {
  eraseVolunteerView();
  publishVolunteerView();
}

export function readActiveVolunteerView(now = Date.now()): { token: string; name: string } | null {
  const token = peekVolunteerViewToken();
  if (!token) return null;
  const payload = decodeJwtPayload(token);
  if (!payload || !isVolunteerViewToken(payload, now)) {
    eraseVolunteerView();
    return null;
  }
  return { token, name: volunteerViewName(payload) };
}

export function persistVolunteerView(token: string, now = Date.now()): boolean {
  const payload = decodeJwtPayload(token);
  if (!payload || !isVolunteerViewToken(payload, now) || typeof window === "undefined") return false;
  const exp = typeof payload.exp === "number" ? payload.exp : Math.floor(now / 1000) + 60;
  const maxAge = Math.max(1, exp - Math.floor(now / 1000));
  try {
    window.sessionStorage.setItem(VOLUNTEER_VIEW_STORAGE_KEY, token);
  } catch {
    // The cookie still lets the next full page load show the banner.
  }
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${VOLUNTEER_VIEW_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  publishVolunteerView();
  return true;
}
