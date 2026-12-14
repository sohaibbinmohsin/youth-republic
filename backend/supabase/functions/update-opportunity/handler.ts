import { SupabaseClient } from "@supabase/supabase-js";
import {
  staffCanPublishDrivesDirectly,
  staffHasPermission,
  type StaffClaims,
} from "../_shared/verifyStaffToken.ts";
import { verifyDriveApprovalGrant } from "../_shared/driveApprovalGrant.ts";
import { validateFormDefinition } from "../_shared/forms.ts";
import { normalizeApplicationDeadline } from "../_shared/applicationDeadline.ts";
import {
  normalizeActivityEndAt,
  normalizeActivityStartAt,
  normalizeApplicationOpenAt,
} from "../_shared/driveSchedule.ts";
import { computeOpportunityStatus } from "../list-opportunities/handler.ts";

export interface UpdateOpportunityInput {
  opportunityId: string;
  organizationId: string;
  name?: string;
  chapterId?: string | null;
  description?: string;
  location?: string | null;
  city?: string | null;
  venue?: string | null;
  impactStats?: Record<string, unknown>;
  isOnline?: boolean;
  applicationOpenAt?: string;
  applicationDeadline?: string | null;
  activityStartAt?: string;
  activityEndAt?: string | null;
  about?: string;
  duties?: string[];
  eligibility?: string[];
  whatToBring?: string[];
  applicationForm?: unknown;
  capacity?: number | null;
  statusOverride?: string;
  rejectionReason?: string | null;
  deactivatedAt?: string | null;
  hardDelete?: boolean;
  coverImageUrl?: string | null;
}

export interface UpdateOpportunityOptions {
  driveApprovalGrant?: string | null;
}

function canEditOpportunity(
  staffClaims: StaffClaims,
  opportunity: { organization_id: string; chapter_id?: string | null; created_by?: string | null },
): boolean {
  const targetChapter = opportunity.chapter_id ?? null;
  if (
    staffHasPermission(staffClaims, opportunity.organization_id, "youth-republic", "opportunities:update", targetChapter) ||
    staffHasPermission(staffClaims, opportunity.organization_id, "youth-republic", "opportunities:write", targetChapter)
  ) {
    return true;
  }
  // Match list-opportunities: a chapter-scoped lead can also edit an org-wide
  // (chapter_id = null) drive that they created themselves.
  if (targetChapter === null && opportunity.created_by && opportunity.created_by === staffClaims.staffId) {
    return (
      staffHasPermission(staffClaims, opportunity.organization_id, "youth-republic", "opportunities:update") ||
      staffHasPermission(staffClaims, opportunity.organization_id, "youth-republic", "opportunities:write")
    );
  }
  return false;
}

export async function updateOpportunity(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: UpdateOpportunityInput,
  options?: UpdateOpportunityOptions,
): Promise<{ opportunityId: string }> {
  // Authorize against the opportunity's STORED organization_id, never the
  // client-supplied input.organizationId. This handler runs on the service-role
  // client, which bypasses RLS entirely, so RLS cannot backstop this check.
  const { data: opportunity, error: fetchError } = await supabase
    .from("opportunities")
    .select(
      "id, organization_id, name, chapter_id, created_by, is_online, city, venue, location, status_override, submitted_by_staff_id, " +
        "application_open_at, application_deadline, activity_start_at, activity_end_at, deactivated_at",
    )
    .eq("id", input.opportunityId)
    .single();
  if (fetchError) throw fetchError;

  const isDelete = Boolean(input.hardDelete || input.statusOverride === "deleted");
  if (isDelete) {
    if (!staffHasPermission(staffClaims, opportunity.organization_id, "youth-republic", "opportunities:delete", opportunity.chapter_id ?? null)) {
      throw new Error("forbidden");
    }

    const { error: delError } = await supabase
      .from("opportunities")
      .delete()
      .eq("id", input.opportunityId)
      .eq("organization_id", opportunity.organization_id);
    if (delError) throw delError;

    await supabase.from("admin_action_log").insert({
      staff_id: staffClaims.staffId,
      actor_type: staffClaims.actorType,
      action: "opportunity_deleted",
      target_type: "opportunity",
      target_id: input.opportunityId,
      organization_id: opportunity.organization_id,
      metadata: { name: opportunity.name, hard_delete: true },
    });

    return { opportunityId: input.opportunityId };
  }

  const grant = options?.driveApprovalGrant
    ? await verifyDriveApprovalGrant(
      options.driveApprovalGrant,
      input.opportunityId,
      opportunity.organization_id,
    )
    : null;
  if (grant && grant.reviewerStaffId !== staffClaims.staffId) {
    throw new Error("forbidden");
  }

  // Every field except deactivatedAt stays gated on opportunities:update (or
  // opportunities:write, which Chapter Lead / City Lead / Drive Coordinator
  // hold). deactivatedAt (soft-delete/reactivate) gets its own, stricter
  // permission — opportunities:delete — since deactivating an opportunity
  // conceptually belongs with "delete," not a plain field edit, and the
  // permission catalog already provisions opportunities:delete for exactly
  // this class of action (it's what the now-removed opportunities_staff_delete
  // RLS policy was gated on).
  const touchesContentFields = input.name !== undefined
    || input.chapterId !== undefined
    || input.description !== undefined
    || input.location !== undefined
    || input.city !== undefined
    || input.venue !== undefined
    || input.impactStats !== undefined
    || input.isOnline !== undefined
    || input.applicationOpenAt !== undefined
    || input.applicationDeadline !== undefined
    || input.activityStartAt !== undefined
    || input.activityEndAt !== undefined
    || input.about !== undefined
    || input.duties !== undefined
    || input.eligibility !== undefined
    || input.whatToBring !== undefined
    || input.applicationForm !== undefined
    || input.capacity !== undefined
    || input.coverImageUrl !== undefined;

  const touchesOtherFields = touchesContentFields
    || input.statusOverride !== undefined
    || input.rejectionReason !== undefined;

  const isGrantOnlyReview = Boolean(grant) && !touchesContentFields;
  if (touchesOtherFields && !isGrantOnlyReview && !canEditOpportunity(staffClaims, opportunity)) {
    throw new Error("forbidden");
  }

  // If chapterId is modified, ensure the caller also has opportunities:write
  // in the target chapter (or org-wide if clearing chapterId).
  if (input.chapterId !== undefined && input.chapterId !== opportunity.chapter_id) {
    if (!staffHasPermission(staffClaims, opportunity.organization_id, "youth-republic", "opportunities:write", input.chapterId ?? null)) {
      throw new Error("forbidden");
    }
  }

  if (input.deactivatedAt !== undefined && !staffHasPermission(staffClaims, opportunity.organization_id, "youth-republic", "opportunities:delete", opportunity.chapter_id ?? null)) {
    throw new Error("forbidden");
  }

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.chapterId !== undefined) patch.chapter_id = input.chapterId;
  if (input.description !== undefined) patch.description = input.description;

  const willBeOnline = input.isOnline !== undefined ? Boolean(input.isOnline) : Boolean(opportunity.is_online);
  if (input.isOnline !== undefined) patch.is_online = input.isOnline;

  if (willBeOnline) {
    patch.city = null;
    patch.venue = null;
    patch.location = null;
  } else {
    const finalCity = input.city !== undefined ? (input.city?.trim() || null) : (opportunity.city ?? opportunity.location ?? null);
    const finalVenue = input.venue !== undefined ? (input.venue?.trim() || null) : (opportunity.venue ?? null);
    if (input.city !== undefined) patch.city = finalCity;
    if (input.venue !== undefined) patch.venue = finalVenue;
    if (input.city !== undefined || input.venue !== undefined) {
      patch.location = finalCity ? (finalVenue ? `${finalCity} · ${finalVenue}` : finalCity) : null;
    } else if (input.location !== undefined) {
      patch.location = input.location;
    }
  }

  if (input.impactStats !== undefined) patch.impact_stats = input.impactStats;
  if (input.applicationOpenAt !== undefined) {
    patch.application_open_at = normalizeApplicationOpenAt(input.applicationOpenAt);
  }
  if (input.applicationDeadline !== undefined) {
    patch.application_deadline = normalizeApplicationDeadline(input.applicationDeadline);
  }
  if (input.activityStartAt !== undefined) patch.activity_start_at = normalizeActivityStartAt(input.activityStartAt);
  if (input.activityEndAt !== undefined) patch.activity_end_at = normalizeActivityEndAt(input.activityEndAt);
  if (input.about !== undefined) patch.about = input.about;
  if (input.duties !== undefined) patch.duties = input.duties;
  if (input.eligibility !== undefined) patch.eligibility = input.eligibility;
  if (input.whatToBring !== undefined) patch.what_to_bring = input.whatToBring;
  if (input.applicationForm !== undefined) {
    const v = validateFormDefinition(input.applicationForm);
    if (!v.ok) throw new Error("invalid_form");
    patch.application_form = v.def;
  }
  if (input.capacity !== undefined) patch.capacity = input.capacity;
  if (input.deactivatedAt !== undefined) patch.deactivated_at = input.deactivatedAt;
  if (input.coverImageUrl !== undefined) {
    patch.cover_image_url = input.coverImageUrl?.trim() || null;
  }

  if (touchesOtherFields) {
    const canPublishDirectly = staffCanPublishDrivesDirectly(staffClaims, opportunity.organization_id);
    const currentStatus = (opportunity.status_override as string | null | undefined) ?? null;
    const liveStatuses = new Set<string | null>([null, "open", "coming_soon", "in_progress", "closed"]);
    const nowIso = new Date().toISOString();

    const isImpactStatsOnly = input.impactStats !== undefined
      && input.name === undefined
      && input.chapterId === undefined
      && input.description === undefined
      && input.location === undefined
      && input.city === undefined
      && input.venue === undefined
      && input.isOnline === undefined
      && input.applicationOpenAt === undefined
      && input.applicationDeadline === undefined
      && input.activityStartAt === undefined
      && input.activityEndAt === undefined
      && input.about === undefined
      && input.duties === undefined
      && input.eligibility === undefined
      && input.whatToBring === undefined
      && input.applicationForm === undefined
      && input.capacity === undefined
      && input.statusOverride === undefined
      && input.rejectionReason === undefined
      && input.coverImageUrl === undefined;

    const existingComputedStatus = computeOpportunityStatus({
      statusOverride: currentStatus,
      applicationOpenAt: (opportunity.application_open_at ?? null) as string | null,
      applicationDeadline: (opportunity.application_deadline ?? null) as string | null,
      activityStartAt: (opportunity.activity_start_at ?? null) as string | null,
      activityEndAt: (opportunity.activity_end_at ?? null) as string | null,
      deactivatedAt: (opportunity.deactivated_at ?? null) as string | null,
    });

    if (grant) {
      if (grant.decision === "approved") {
        if (input.statusOverride !== undefined && input.statusOverride !== "open") {
          throw new Error("forbidden");
        }
        patch.status_override = "open";
        patch.reviewed_by_staff_id = grant.reviewerStaffId;
        patch.reviewed_at = nowIso;
        patch.rejection_reason = null;
      } else {
        if (input.statusOverride !== undefined && input.statusOverride !== "rejected") {
          throw new Error("forbidden");
        }
        patch.status_override = "rejected";
        patch.reviewed_by_staff_id = grant.reviewerStaffId;
        patch.reviewed_at = nowIso;
        patch.rejection_reason = input.rejectionReason !== undefined
          ? (input.rejectionReason?.trim() || null)
          : grant.rejectionReason;
      }
    } else if (canPublishDirectly) {
      if (input.statusOverride !== undefined) {
        patch.status_override = input.statusOverride;
        if (input.statusOverride === "open" || input.statusOverride === "rejected") {
          patch.reviewed_by_staff_id = staffClaims.staffId;
          patch.reviewed_at = nowIso;
          patch.rejection_reason = input.statusOverride === "rejected"
            ? (input.rejectionReason?.trim() || null)
            : null;
        }
      } else if (input.rejectionReason !== undefined) {
        patch.rejection_reason = input.rejectionReason?.trim() || null;
      }
    } else {
      if (currentStatus === "pending_approval" && opportunity.submitted_by_staff_id !== staffClaims.staffId) {
        throw new Error("forbidden");
      }
      if (input.statusOverride === "rejected") {
        throw new Error("forbidden");
      }
      const skipApprovalTransition = isImpactStatsOnly
        || (existingComputedStatus === "completed" && input.statusOverride === undefined);
      if (input.statusOverride === "draft") {
        patch.status_override = "draft";
      } else if (!skipApprovalTransition && (input.statusOverride !== undefined || liveStatuses.has(currentStatus))) {
        patch.status_override = "pending_approval";
        patch.submitted_by_staff_id = staffClaims.staffId;
        patch.submitted_at = nowIso;
        patch.rejection_reason = null;
      } else if (!skipApprovalTransition && currentStatus === "pending_approval") {
        patch.submitted_at = nowIso;
        patch.rejection_reason = null;
      }
    }
  }

  const { error } = await supabase
    .from("opportunities")
    .update(patch)
    .eq("id", input.opportunityId)
    .eq("organization_id", opportunity.organization_id);
  if (error) throw error;

  await supabase.from("admin_action_log").insert({
    staff_id: staffClaims.staffId,
    actor_type: staffClaims.actorType,
    action: "opportunity_updated",
    target_type: "opportunity",
    target_id: input.opportunityId,
    organization_id: opportunity.organization_id,
    metadata: patch,
  });

  return { opportunityId: input.opportunityId };
}
