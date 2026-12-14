import { SupabaseClient } from "@supabase/supabase-js";
import {
  staffCanPublishDrivesDirectly,
  staffHasPermission,
  type StaffClaims,
} from "../_shared/verifyStaffToken.ts";
import { validateFormDefinition } from "../_shared/forms.ts";
import { normalizeApplicationDeadline } from "../_shared/applicationDeadline.ts";
import {
  normalizeActivityEndAt,
  normalizeActivityStartAt,
  normalizeApplicationOpenAt,
} from "../_shared/driveSchedule.ts";

export interface CreateOpportunityInput {
  organizationId: string;
  name: string;
  type: string;
  description?: string;
  location?: string;
  city?: string | null;
  venue?: string | null;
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
  chapterId?: string | null;
  /** e.g. "draft" to create the opportunity hidden from the noticeboard. */
  statusOverride?: string;
  coverImageUrl?: string | null;
}

export async function createOpportunity(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: CreateOpportunityInput,
): Promise<{ opportunityId: string }> {
  if (!staffHasPermission(staffClaims, input.organizationId, "youth-republic", "opportunities:write", input.chapterId ?? null)) {
    throw new Error("forbidden");
  }

  const isOnline = Boolean(input.isOnline);
  const city = isOnline ? null : (input.city?.trim() || (input.location?.trim() ?? null));
  const venue = isOnline ? null : (input.venue?.trim() ?? null);
  const location = isOnline
    ? null
    : (city ? (venue ? `${city} · ${venue}` : city) : (input.location?.trim() ?? null));

  const canPublishDirectly = staffCanPublishDrivesDirectly(staffClaims, input.organizationId);
  const isDraft = input.statusOverride === "draft";

  const row: Record<string, unknown> = {
    organization_id: input.organizationId,
    name: input.name,
    chapter_id: input.chapterId ?? null,
    created_by: staffClaims.staffId,
    type: input.type,
    description: input.description ?? null,
    location,
    city,
    venue,
    is_online: isOnline,
    application_open_at: normalizeApplicationOpenAt(input.applicationOpenAt),
    application_deadline: normalizeApplicationDeadline(input.applicationDeadline),
    activity_start_at: normalizeActivityStartAt(input.activityStartAt),
    activity_end_at: normalizeActivityEndAt(input.activityEndAt),
    about: input.about ?? null,
    duties: input.duties ?? [],
    eligibility: input.eligibility ?? [],
    what_to_bring: input.whatToBring ?? [],
    capacity: input.capacity ?? null,
    ...(isDraft
      ? { status_override: "draft" }
      : !canPublishDirectly
      ? {
        status_override: "pending_approval",
        submitted_by_staff_id: staffClaims.staffId,
        submitted_at: new Date().toISOString(),
        rejection_reason: null,
      }
      : input.statusOverride
      ? { status_override: input.statusOverride }
      : {}),
  };

  if (input.coverImageUrl !== undefined) {
    row.cover_image_url = input.coverImageUrl?.trim() || null;
  }

  // Omit application_form entirely when the caller doesn't send one so the
  // column default ({"version":1,"fields":[]}) applies.
  if (input.applicationForm !== undefined) {
    const v = validateFormDefinition(input.applicationForm);
    if (!v.ok) throw new Error("invalid_form");
    row.application_form = v.def;
  }

  const { data, error } = await supabase
    .from("opportunities")
    .insert(row)
    .select("id")
    .single();
  if (error) throw error;

  await supabase.from("admin_action_log").insert({
    staff_id: staffClaims.staffId,
    actor_type: staffClaims.actorType,
    action: "opportunity_created",
    target_type: "opportunity",
    target_id: data.id,
    organization_id: input.organizationId,
  });

  return { opportunityId: data.id };
}
