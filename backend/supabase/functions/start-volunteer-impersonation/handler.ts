import { SupabaseClient } from "@supabase/supabase-js";
import {
  normalizeImpersonationReason,
  signVolunteerImpersonationToken,
  VOLUNTEER_IMPERSONATION_TTL_SECONDS,
  VOLUNTEER_SELECT_COLUMNS,
} from "../_shared/volunteerImpersonationToken.ts";

export interface VolunteerImpersonationCaller {
  staffId: string;
  platformOwner: boolean;
  impersonating: boolean;
  writesBlocked: boolean;
  actorType: string;
}

export interface StartVolunteerImpersonationInput {
  volunteerId?: unknown;
  reason?: unknown;
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

type Minter = typeof signVolunteerImpersonationToken;

/**
 * Mint a 30-minute read-only volunteer token for `volunteerId`.
 *
 * The caller's staff session is not replaced. The volunteer credential is
 * never read or written. The log row is inserted before the token is minted.
 * If minting fails, that row is closed so it does not stay open.
 */
export async function startVolunteerImpersonation(
  supabase: SupabaseClient,
  caller: VolunteerImpersonationCaller,
  input: StartVolunteerImpersonationInput,
  meta: RequestMeta,
  deps: { mint?: Minter; now?: () => Date } = {},
) {
  if (!caller.platformOwner) throw new Error("forbidden");
  // A staff view-as session cannot open a volunteer view-as session.
  if (caller.impersonating || caller.writesBlocked || caller.actorType === "impersonation") {
    throw new Error("forbidden");
  }

  const reason = normalizeImpersonationReason(input.reason);
  const volunteerId = typeof input.volunteerId === "string" ? input.volunteerId.trim() : "";
  if (!volunteerId) throw new Error("volunteer_required");

  const { data: volunteer, error: volunteerError } = await supabase
    .from("volunteers")
    .select(VOLUNTEER_SELECT_COLUMNS)
    .eq("id", volunteerId)
    .single();
  if (volunteerError || !volunteer?.id || !volunteer.auth_user_id) throw new Error("not_found");

  const now = deps.now?.() ?? new Date();
  const nowIso = now.toISOString();
  const { error: closeError } = await supabase
    .from("volunteer_impersonation_log")
    .update({ ended_at: nowIso })
    .eq("actor_staff_id", caller.staffId)
    .is("ended_at", null);
  if (closeError) throw new Error("log_write_failed");

  const expiresAt = new Date(now.getTime() + VOLUNTEER_IMPERSONATION_TTL_SECONDS * 1000).toISOString();
  const logRow = {
    actor_staff_id: caller.staffId,
    volunteer_id: volunteer.id as string,
    reason,
    started_at: nowIso,
    expires_at: expiresAt,
    ip: meta.ip,
    user_agent: meta.userAgent,
  };

  const { data: inserted, error: insertError } = await supabase
    .from("volunteer_impersonation_log")
    .insert(logRow)
    .select("id")
    .single();
  if (insertError || !inserted?.id) throw new Error("log_write_failed");

  const impersonationId = inserted.id as string;
  const mint = deps.mint ?? signVolunteerImpersonationToken;
  try {
    const minted = await mint({
      volunteerId: volunteer.id as string,
      authUserId: volunteer.auth_user_id as string,
      volunteerName: String(volunteer.full_name ?? ""),
      impersonatorStaffId: caller.staffId,
      impersonationId,
      now,
    });
    return {
      token: minted.token,
      impersonationId,
      expiresAt: minted.expiresAt,
      volunteer: {
        id: volunteer.id as string,
        fullName: String(volunteer.full_name ?? ""),
      },
    };
  } catch (err) {
    await supabase
      .from("volunteer_impersonation_log")
      .update({ ended_at: new Date().toISOString() })
      .eq("id", impersonationId);
    throw err;
  }
}
