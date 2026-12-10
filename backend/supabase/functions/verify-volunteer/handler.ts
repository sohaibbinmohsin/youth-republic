import { SupabaseClient } from "@supabase/supabase-js";
import {
  cleanupIdentityDocuments,
  type IdentityObjectStorage,
} from "../_shared/identityDocCleanup.ts";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";

export type VerificationMethod = "online" | "physical";

export interface VerifyVolunteerInput {
  volunteerId: string;
  decision: "verify" | "reject";
  reason?: string;
  method?: VerificationMethod;
  organizationId?: string;
}

export interface VerifyVolunteerResult {
  status: string;
  // Returned on reject and on physical verification (which purges any pending
  // uploaded document). False when an identity document row or leftover object
  // could not be removed.
  identityDocumentRemoved?: boolean;
}

function canPhysicallyVerify(staffClaims: StaffClaims, organizationId?: string): boolean {
  if (staffClaims.canVerifyIdentity === true) return true;
  if (!organizationId) return false;
  return staffHasPermission(
    staffClaims,
    organizationId,
    "youth-republic",
    "identity:verify_physical",
  );
}

// Online identity verification is a central, org-agnostic function gated by
// canVerifyIdentity. Physical (in-person) verification is approve-only and is
// also available to authorized partner leads holding identity:verify_physical
// in the youth-republic module.
export async function verifyVolunteer(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: VerifyVolunteerInput,
  storage?: IdentityObjectStorage,
): Promise<VerifyVolunteerResult> {
  if (staffClaims.writesBlocked || staffClaims.impersonating) {
    throw new Error("forbidden");
  }

  const method: VerificationMethod = input.method ?? "online";
  if (method !== "online" && method !== "physical") {
    throw new Error("bad_method");
  }

  // Validate the enum before any DB read or mutation: without this, an
  // unexpected value ("", a typo, a client bug) would fall through to the
  // reject branch and delete the identity document.
  if (input.decision !== "verify" && input.decision !== "reject") {
    throw new Error("bad_decision");
  }

  if (method === "physical") {
    if (!canPhysicallyVerify(staffClaims, input.organizationId)) {
      throw new Error("forbidden");
    }
    if (input.decision !== "verify") {
      throw new Error("bad_decision");
    }
  } else {
    if (staffClaims.canVerifyIdentity !== true) {
      throw new Error("forbidden");
    }
  }

  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (input.decision === "reject" && !reason) {
    throw new Error("reason_required");
  }

  const { data: volunteer, error: fetchError } = await supabase
    .from("volunteers")
    .select("id, status, volunteer_code")
    .eq("id", input.volunteerId)
    .maybeSingle();
  if (fetchError) throw fetchError;
  if (!volunteer) throw new Error("not_found");

  const volunteerCode = (volunteer.volunteer_code as string | null | undefined) ?? null;

  if (input.decision === "verify") {
    if (method === "physical") {
      if (volunteer.status === "active") throw new Error("already_verified");
      if (volunteer.status === "inactive") throw new Error("volunteer_inactive");
    }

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
      organization_id: method === "physical" ? (input.organizationId ?? null) : null,
      metadata: {
        method,
        volunteer_code: volunteerCode,
      },
    });
    if (logError) throw logError;

    if (method === "physical") {
      // Purge any previously uploaded identity document so no unused ID file
      // stays stored once the volunteer has been verified in person.
      const cleanup = await cleanupIdentityDocuments(supabase, input.volunteerId, storage);
      return {
        status: "active",
        identityDocumentRemoved: cleanup.identityDocumentRemoved,
      };
    }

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
