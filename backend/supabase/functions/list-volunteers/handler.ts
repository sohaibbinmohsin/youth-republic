import { SupabaseClient } from "@supabase/supabase-js";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";
import { resolveOrgVolunteerIds } from "../_shared/orgVolunteers.ts";
import {
  extractVolunteerProfileFields,
  resolveVolunteerChapterMap,
  type VolunteerProfileFields,
} from "../_shared/volunteerProfile.ts";

export interface ListVolunteersInput {
  organizationId: string;
  search?: string;
  city?: string;
  province?: string;
  institution?: string;
  status?: string;
  limit?: number;
  offset?: number;
}

export interface VolunteerSummary extends VolunteerProfileFields {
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
}

export interface ListVolunteersResult {
  volunteers: VolunteerSummary[];
  total: number;
}

export async function listVolunteers(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: ListVolunteersInput,
): Promise<ListVolunteersResult> {
  if (!staffHasPermission(staffClaims, input.organizationId, "youth-republic", "volunteers:read")) {
    throw new Error("forbidden");
  }

  const volunteerIds = await resolveOrgVolunteerIds(supabase, input.organizationId);
  if (volunteerIds.length === 0) return { volunteers: [], total: 0 };

  const limit = Math.min(input.limit ?? 25, 100);
  const offset = input.offset ?? 0;

  let query = supabase
    .from("volunteers")
    .select(
      "id, volunteer_code, full_name, email, phone, city, province, institution, institution_branch, degree_program, dob, gender, id_doc_type, id_doc_number, emergency_contact, guardian_name, guardian_contact, profile_picture_url, status",
      { count: "exact" },
    )
    .in("id", volunteerIds);

  if (input.city) query = query.eq("city", input.city);
  if (input.province) query = query.eq("province", input.province);
  if (input.institution) query = query.eq("institution", input.institution);
  if (input.status) query = query.eq("status", input.status);
  if (input.search) {
    const term = `%${input.search}%`;
    query = query.or(
      `full_name.ilike.${term},email.ilike.${term},phone.ilike.${term},volunteer_code.ilike.${term},institution.ilike.${term},institution_branch.ilike.${term}`,
    );
  }

  const { data, error, count } = await query.order("full_name", { ascending: true }).range(offset, offset + limit - 1);
  if (error) throw error;

  const pageVolIds = (data ?? []).map((v) => v.id as string);
  const chapterMap = await resolveVolunteerChapterMap(supabase, pageVolIds, input.organizationId);

  return {
    volunteers: (data ?? []).map((v) => ({
      id: v.id as string,
      volunteerCode: v.volunteer_code as string,
      fullName: v.full_name as string,
      email: v.email as string,
      phone: v.phone as string,
      city: v.city as string,
      province: v.province as string,
      institution: v.institution as string,
      institutionBranch: (v.institution_branch ?? null) as string | null,
      status: v.status as string,
      ...extractVolunteerProfileFields(v as Record<string, unknown>, chapterMap.get(v.id as string) ?? null),
    })),
    total: count ?? 0,
  };
}
