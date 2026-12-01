import { create } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { tokenClaimsBlockWrites } from "./verifyStaffToken.ts";

/** Hard cap and the lifetime every volunteer view-as token is minted with. */
export const VOLUNTEER_IMPERSONATION_TTL_SECONDS = 30 * 60;

export const VOLUNTEER_SELECT_COLUMNS = "id, auth_user_id, full_name";

export interface VolunteerImpersonationClaims {
  actor_type: "impersonation";
  impersonating: true;
  writes_blocked: true;
  volunteer_id: string;
  auth_user_id: string;
  volunteer_name: string;
  impersonator_staff_id: string;
  impersonation_id: string;
  impersonation_expires_at: string;
  exp: number;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const json = new TextDecoder().decode(base64UrlDecode(parts[1]));
    const payload = JSON.parse(json) as unknown;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * A volunteer view-as token. A ZahraOS staff JWT is not one of these: it has
 * `staff_id` and no `volunteer_id`.
 */
export function isVolunteerImpersonationPayload(
  payload: Record<string, unknown> | null | undefined,
): boolean {
  if (!payload) return false;
  if (typeof payload.volunteer_id !== "string" || payload.volunteer_id.length === 0) return false;
  return tokenClaimsBlockWrites(payload);
}

/**
 * A ZahraOS staff JWT or platform access token. These must never be accepted
 * as a volunteer session, even when a caller stub would treat any bearer
 * string as a Supabase user.
 */
export function isPlatformAccessToken(payload: Record<string, unknown> | null | undefined): boolean {
  if (!payload || isVolunteerImpersonationPayload(payload)) return false;
  if (typeof payload.staff_id === "string" && payload.staff_id.length > 0) return true;
  if (payload.actor_type === "staff" || payload.actor_type === "impersonation") return true;
  if (payload.platform_owner === true) return true;
  for (const key of ["app_metadata", "user_metadata"]) {
    const meta = payload[key];
    if (meta && typeof meta === "object" && !Array.isArray(meta)) {
      if ((meta as Record<string, unknown>).platform_owner === true) return true;
    }
  }
  const iss = typeof payload.iss === "string" ? payload.iss : "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  if (iss.includes(".supabase.co/auth") && supabaseUrl) {
    const base = supabaseUrl.replace(/\/$/, "");
    if (!iss.startsWith(base)) return true;
  }
  return false;
}

export function normalizeImpersonationReason(reason: unknown): string {
  if (typeof reason !== "string") throw new Error("reason_required");
  const trimmed = reason.trim();
  if (!trimmed) throw new Error("reason_required");
  if (trimmed.length > 1000) throw new Error("reason_too_long");
  return trimmed;
}

export async function signVolunteerImpersonationToken(input: {
  volunteerId: string;
  authUserId: string;
  volunteerName: string;
  impersonatorStaffId: string;
  impersonationId: string;
  now?: Date;
}): Promise<{ token: string; expiresAt: string }> {
  const secret = Deno.env.get("STAFF_JWT_SECRET");
  if (!secret) throw new Error("token_mint_failed");
  const now = input.now ?? new Date();
  const exp = Math.floor(now.getTime() / 1000) + VOLUNTEER_IMPERSONATION_TTL_SECONDS;
  const expiresAt = new Date(exp * 1000).toISOString();
  const key = await hmacKey(secret, ["sign"]);
  const claims: VolunteerImpersonationClaims = {
    actor_type: "impersonation",
    impersonating: true,
    writes_blocked: true,
    volunteer_id: input.volunteerId,
    auth_user_id: input.authUserId,
    volunteer_name: input.volunteerName,
    impersonator_staff_id: input.impersonatorStaffId,
    impersonation_id: input.impersonationId,
    impersonation_expires_at: expiresAt,
    exp,
  };
  // No staff_id. The volunteer credential is never read or written here.
  const token = await create({ alg: "HS256", typ: "JWT" }, { ...claims }, key);
  return { token, expiresAt };
}

/**
 * Verify the HS256 signature. `allowExpired` is only for ending a session,
 * so Exit can still stamp the log after the 30-minute exp. Every other
 * caller treats a missing or past exp as unauthorized.
 */
export async function verifyVolunteerImpersonationToken(
  token: string,
  options?: { allowExpired?: boolean; now?: Date },
): Promise<VolunteerImpersonationClaims> {
  const secret = Deno.env.get("STAFF_JWT_SECRET");
  if (!secret) throw new Error("unauthorized");
  const payload = await verifyHs256(token, secret);
  if (!isVolunteerImpersonationPayload(payload)) throw new Error("unauthorized");
  if (!options?.allowExpired && impersonationExpired(payload, options?.now ?? new Date())) {
    throw new Error("unauthorized");
  }
  const volunteerId = payload.volunteer_id;
  const authUserId = payload.auth_user_id;
  const impersonator = payload.impersonator_staff_id;
  const impersonationId = payload.impersonation_id;
  const volunteerName = payload.volunteer_name;
  const expiresAt = payload.impersonation_expires_at;
  if (typeof volunteerId !== "string" || typeof authUserId !== "string") throw new Error("unauthorized");
  if (typeof impersonator !== "string" || typeof impersonationId !== "string") throw new Error("unauthorized");
  if (typeof volunteerName !== "string" || typeof expiresAt !== "string") throw new Error("unauthorized");
  return {
    actor_type: "impersonation",
    impersonating: true,
    writes_blocked: true,
    volunteer_id: volunteerId,
    auth_user_id: authUserId,
    volunteer_name: volunteerName,
    impersonator_staff_id: impersonator,
    impersonation_id: impersonationId,
    impersonation_expires_at: expiresAt,
    exp: typeof payload.exp === "number" ? payload.exp : 0,
  };
}

/** A missing expiry is already expired. `impersonation_expires_at` is a second stop. */
export function impersonationExpired(payload: Record<string, unknown>, now: Date): boolean {
  const times: number[] = [];
  if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) times.push(payload.exp * 1000);
  if (typeof payload.impersonation_expires_at === "string") {
    const parsed = Date.parse(payload.impersonation_expires_at);
    if (Number.isFinite(parsed)) times.push(parsed);
  }
  if (times.length === 0) return true;
  return now.getTime() >= Math.min(...times);
}

export function requestClientMeta(headers: { get(name: string): string | null }): {
  ip: string | null;
  userAgent: string | null;
} {
  const forwarded = headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || null;
  const userAgent = headers.get("user-agent")?.trim() || null;
  return { ip: ip || null, userAgent };
}

async function verifyHs256(token: string, secret: string): Promise<Record<string, unknown>> {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) throw new Error("unauthorized");
  let header: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0]))) as Record<string, unknown>;
  } catch {
    throw new Error("unauthorized");
  }
  if (header.alg !== "HS256") throw new Error("unauthorized");
  const key = await hmacKey(secret, ["verify"]);
  const ok = await crypto.subtle.verify(
    "HMAC",
    key,
    base64UrlDecode(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new Error("unauthorized");
  const payload = decodeJwtPayload(token);
  if (!payload) throw new Error("unauthorized");
  return payload;
}

function hmacKey(secret: string, usages: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

function base64UrlDecode(segment: string): Uint8Array<ArrayBuffer> {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (segment.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
