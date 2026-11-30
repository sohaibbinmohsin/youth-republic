import { SupabaseClient } from "@supabase/supabase-js";
import {
  cleanupIdentityDocuments,
  type IdentityObjectStorage,
} from "../_shared/identityDocCleanup.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

export interface VerifyVolunteerInput {
  volunteerId: string;
  decision: "verify" | "reject";
  reason?: string;
}

export interface VerifyVolunteerResult {
  status: string;
  // Reject only. False when the identity document row or a leftover object
  // could not be removed. The volunteer is still rejected.
  identityDocumentRemoved?: boolean;
}

// Identity verification is a central, org-agnostic function: it is gated only
// by the caller's canVerifyIdentity claim, never by a per-org permission, and
// its audit rows carry a null organization_id.
export async function verifyVolunteer(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: VerifyVolunteerInput,
  storage?: IdentityObjectStorage,
): Promise<VerifyVolunteerResult> {
  if (staffClaims.canVerifyIdentity !== true) throw new Error("forbidden");

  // Validate the enum before any DB read or mutation: without this, an
  // unexpected value ("", a typo, a client bug) would fall through to the
  // reject branch and delete the identity document.
  if (input.decision !== "verify" && input.decision !== "reject") {
    throw new Error("bad_decision");
  }

  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (input.decision === "reject" && !reason) {
    throw new Error("reason_required");
  }

  const { data: volunteer, error: fetchError } = await supabase
    .from("volunteers")
    .select("id, status")
    .eq("id", input.volunteerId)
    .maybeSingle();
  if (fetchError) throw fetchError;
  if (!volunteer) throw new Error("not_found");

  if (input.decision === "verify") {
    const { error: updateError } = await supabase
      .from("volunteers")
      .update({ status: "active", identity_rejection_reason: null })
      .eq("id", input.volunteerId);
    if (updateError) throw updateError;

    const { error: logError } = await supabase.from("admin_action_log").insert({
      staff_id: staffClaims.staffId,
      actor_type: staffClaims.actorType,
      action: "volunteer_identity_verified",
      target_type: "volunteer",
      target_id: input.volunteerId,
      organization_id: null,
      metadata: {},
    });
    if (logError) throw logError;

    return { status: "active" };
  }

  // Reject: the volunteer can see the status and the reason. The identity
  // document object is deleted before its row. A failed object delete keeps
  // the row, so it never points at a missing file. Calling reject again is
  // the idempotent cleanup.
  const { error: updateError } = await supabase
    .from("volunteers")
    .update({ status: "rejected", identity_rejection_reason: reason })
    .eq("id", input.volunteerId);
  if (updateError) throw updateError;

  const { error: logError } = await supabase.from("admin_action_log").insert({
    staff_id: staffClaims.staffId,
    actor_type: staffClaims.actorType,
    action: "volunteer_identity_rejected",
    target_type: "volunteer",
    target_id: input.volunteerId,
    organization_id: null,
    metadata: { reason },
  });
  if (logError) throw logError;

  const cleanup = await cleanupIdentityDocuments(supabase, input.volunteerId, storage);
  return {
    status: "rejected",
    identityDocumentRemoved: cleanup.identityDocumentRemoved,
  };
}
