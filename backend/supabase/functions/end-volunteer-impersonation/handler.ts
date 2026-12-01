import { SupabaseClient } from "@supabase/supabase-js";
import { verifyVolunteerImpersonationToken } from "../_shared/volunteerImpersonationToken.ts";

/**
 * Stamp the view-as log row identified by the volunteer token.
 *
 * Accepts an expired token so Exit can still record `ended_at` after the
 * 30-minute exp. Does not mint a replacement token and does not read or
 * write the volunteer credential. The client drops the token after this returns.
 */
export async function endVolunteerImpersonation(
  supabase: SupabaseClient,
  authHeader: string | null,
  input: { impersonationId?: unknown },
  deps: { now?: () => Date } = {},
) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) throw new Error("unauthorized");
  const token = authHeader.slice("Bearer ".length).trim();
  const claims = await verifyVolunteerImpersonationToken(token, { allowExpired: true });

  const requested = typeof input.impersonationId === "string" ? input.impersonationId.trim() : "";
  if (requested && requested !== claims.impersonation_id) throw new Error("forbidden");

  const { data, error } = await supabase
    .from("volunteer_impersonation_log")
    .select("id, actor_staff_id, volunteer_id, ended_at")
    .eq("id", claims.impersonation_id)
    .single();
  if (error || !data) throw new Error("not_found");
  if (data.actor_staff_id !== claims.impersonator_staff_id) throw new Error("forbidden");
  if (data.volunteer_id !== claims.volunteer_id) throw new Error("forbidden");

  if (data.ended_at) {
    return { ended: true, impersonationId: claims.impersonation_id, endedAt: data.ended_at as string };
  }

  const endedAt = (deps.now?.() ?? new Date()).toISOString();
  const { error: updateError } = await supabase
    .from("volunteer_impersonation_log")
    .update({ ended_at: endedAt })
    .eq("id", claims.impersonation_id);
  if (updateError) throw new Error("log_write_failed");
  return { ended: true, impersonationId: claims.impersonation_id, endedAt };
}
