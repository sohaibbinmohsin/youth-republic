import { SupabaseClient } from "@supabase/supabase-js";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";
import {
  extractVolunteerProfileFields,
  resolveVolunteerChapterMap,
  type VolunteerProfileFields,
} from "../_shared/volunteerProfile.ts";

export interface GetVolunteerDetailInput {
  organizationId: string;
  volunteerId: string;
}

export interface VolunteerDetail extends VolunteerProfileFields {
  id: string;
  volunteerCode: string;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  province: string;
  institution: string;
  institutionBranch: string | null;
  status: string;
  applications: Array<{
    id: string;
    status: string;
    opportunityName: string;
    appliedAt: string;
    answers: Record<string, unknown>;
    formSnapshot: unknown;
  }>;
  participations: Array<{ id: string; status: string; opportunityName: string }>;
  activity: Array<{
    id: string;
    role: string | null;
    activityDate: string;
    hoursSubmitted: number;
    hoursVerified: number | null;
    verificationStatus: string;
    adminNotes: string | null;
    note: string | null;
    adjusted: boolean;
    photoAttachmentIds: string[];
    opportunityName: string;
  }>;
}

export async function getVolunteerDetail(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: GetVolunteerDetailInput,
): Promise<VolunteerDetail> {
  if (!staffHasPermission(staffClaims, input.organizationId, "youth-republic", "volunteers:read")) {
    throw new Error("forbidden");
  }

  const { data: volunteer, error: volunteerError } = await supabase
    .from("volunteers")
    .select(
      "id, volunteer_code, full_name, email, phone, city, province, institution, institution_branch, degree_program, dob, gender, id_doc_type, id_doc_number, emergency_contact, guardian_name, guardian_contact, profile_picture_url, status",
    )
    .eq("id", input.volunteerId)
    .single();
  if (volunteerError) throw volunteerError;

  const chapterMap = await resolveVolunteerChapterMap(supabase, [input.volunteerId], input.organizationId);

  const { data: applicationRows, error: applicationsError } = await supabase
    .from("applications")
    .select("id, status, applied_at, answers, form_snapshot, opportunities(name)")
    .eq("volunteer_id", input.volunteerId)
    .eq("organization_id", input.organizationId);
  if (applicationsError) throw applicationsError;

  const { data: participationRows, error: participationError } = await supabase
    .from("participation")
    .select("id, status, opportunities(name)")
    .eq("volunteer_id", input.volunteerId)
    .eq("organization_id", input.organizationId);
  if (participationError) throw participationError;

  const { data: activityRows, error: activityError } = await supabase
    .from("activity_hours")
    .select("id, role, activity_date, hours_submitted, hours_verified, verification_status, admin_notes, note, opportunities(name)")
    .eq("volunteer_id", input.volunteerId)
    .eq("organization_id", input.organizationId)
    .order("activity_date", { ascending: true });
  if (activityError) throw activityError;

  const activityIds = (activityRows ?? []).map((r) => r.id as string);
  const photosByHour: Record<string, string[]> = {};
  if (activityIds.length > 0) {
    const { data: photoRows, error: photoError } = await supabase
      .from("attachments")
      .select("id, owner_id")
      .eq("owner_type", "activity_hours")
      .in("owner_id", activityIds)
      .eq("domain", "session_photo")
      .eq("status", "ready");
    if (photoError) throw photoError;
    for (const p of photoRows ?? []) {
      const owner = p.owner_id as string;
      (photosByHour[owner] ??= []).push(p.id as string);
    }
  }

  return {
    id: volunteer!.id as string,
    volunteerCode: volunteer!.volunteer_code as string,
    fullName: volunteer!.full_name as string,
    email: volunteer!.email as string,
    phone: volunteer!.phone as string,
    city: volunteer!.city as string,
    province: volunteer!.province as string,
    institution: volunteer!.institution as string,
    institutionBranch: (volunteer!.institution_branch ?? null) as string | null,
    status: volunteer!.status as string,
    ...extractVolunteerProfileFields(
      volunteer as unknown as Record<string, unknown>,
      chapterMap.get(input.volunteerId) ?? null,
    ),
    applications: (applicationRows ?? []).map((r) => ({
      id: r.id as string,
      status: r.status as string,
      opportunityName: (r.opportunities as unknown as { name: string })?.name ?? "",
      appliedAt: r.applied_at as string,
      answers: (r.answers && typeof r.answers === "object" ? r.answers : {}) as Record<string, unknown>,
      formSnapshot: r.form_snapshot ?? null,
    })),
    participations: (participationRows ?? []).map((r) => ({
      id: r.id as string,
      status: r.status as string,
      opportunityName: (r.opportunities as unknown as { name: string })?.name ?? "",
    })),
    activity: (activityRows ?? []).map((r) => {
      const submitted = r.hours_submitted as number;
      const verified = r.hours_verified as number | null;
      return {
        id: r.id as string,
        role: r.role as string | null,
        activityDate: r.activity_date as string,
        hoursSubmitted: submitted,
        hoursVerified: verified,
        verificationStatus: r.verification_status as string,
        adminNotes: r.admin_notes as string | null,
        note: r.note as string | null,
        adjusted: verified != null && Number(verified) !== Number(submitted),
        photoAttachmentIds: photosByHour[r.id as string] ?? [],
        opportunityName: (r.opportunities as unknown as { name: string })?.name ?? "",
      };
    }),
  };
}
