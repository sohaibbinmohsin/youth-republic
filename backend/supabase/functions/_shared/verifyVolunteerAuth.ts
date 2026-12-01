import { SupabaseClient } from "@supabase/supabase-js";
import { tokenClaimsBlockWrites } from "./verifyStaffToken.ts";
import {
  decodeJwtPayload,
  isPlatformAccessToken,
  isVolunteerImpersonationPayload,
  VOLUNTEER_SELECT_COLUMNS,
  verifyVolunteerImpersonationToken,
} from "./volunteerImpersonationToken.ts";

export interface VerifyVolunteerOptions {
  /**
   * Read handlers pass `read: true`. The default rejects a view-as token
   * (`writes_blocked`, `impersonating`, or `actor_type === "impersonation"`).
   */
  read?: boolean;
}

function bearerToken(authHeader: string | null): string {
  if (!authHeader || !authHeader.startsWith("Bearer ")) throw new Error("unauthorized");
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) throw new Error("unauthorized");
  return token;
}

/**
 * A ZahraOS staff JWT or platform access token is not a volunteer session.
 * Returns "impersonation" when the bearer is a volunteer view-as token.
 */
function classifyBearer(token: string): "impersonation" | "platform" | "session" {
  const payload = decodeJwtPayload(token);
  if (isVolunteerImpersonationPayload(payload)) return "impersonation";
  if (isPlatformAccessToken(payload)) return "platform";
  return "session";
}

export async function verifyVolunteerAuthUser(
  supabase: SupabaseClient,
  authHeader: string | null,
): Promise<{ authUserId: string }> {
  const token = bearerToken(authHeader);
  const kind = classifyBearer(token);
  // This entry point is only used by writes (register, and the pre-registration
  // upload fallback). A live volunteer view-as token cannot take that path.
  if (kind === "impersonation") {
    await verifyVolunteerImpersonationToken(token);
    throw new Error("writes_blocked");
  }
  if (kind === "platform") throw new Error("unauthorized");

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Error("unauthorized");
  return { authUserId: data.user.id };
}

export async function verifyVolunteerToken(
  supabase: SupabaseClient,
  authHeader: string | null,
  options?: VerifyVolunteerOptions,
): Promise<{ volunteerId: string; authUserId: string; writesBlocked: boolean }> {
  const token = bearerToken(authHeader);
  const kind = classifyBearer(token);

  if (kind === "platform") throw new Error("unauthorized");

  if (kind === "impersonation") {
    // Signature and exp are checked first. An expired view-as token is
    // unauthorized, including when the caller is a mutation.
    const claims = await verifyVolunteerImpersonationToken(token);
    const { data: volunteer, error } = await supabase
      .from("volunteers")
      .select(VOLUNTEER_SELECT_COLUMNS)
      .eq("id", claims.volunteer_id)
      .single();
    if (error || !volunteer) throw new Error("unauthorized");
    if (volunteer.auth_user_id !== claims.auth_user_id) throw new Error("unauthorized");
    if (!options?.read && tokenClaimsBlockWrites(claims)) throw new Error("writes_blocked");
    return {
      volunteerId: volunteer.id,
      authUserId: volunteer.auth_user_id,
      writesBlocked: true,
    };
  }

  const { authUserId } = await verifyVolunteerAuthUser(supabase, authHeader);
  const { data: volunteer, error } = await supabase
    .from("volunteers")
    .select("id")
    .eq("auth_user_id", authUserId)
    .single();
  if (error || !volunteer) throw new Error("unauthorized");
  return { volunteerId: volunteer.id, authUserId, writesBlocked: false };
}
