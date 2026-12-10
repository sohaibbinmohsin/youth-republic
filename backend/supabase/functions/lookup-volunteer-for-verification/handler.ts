import { SupabaseClient } from "@supabase/supabase-js";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";

export interface LookupVolunteerForVerificationInput {
  organizationId?: string;
  query: string;
}

export interface VerificationLookupVolunteer {
  id: string;
  volunteerCode: string;
  fullName: string;
  dob: string;
  idDocType: string | null;
  idDocNumber: string | null;
  city: string;
  institution: string;
  status: string;
  physicalVerificationRequested: boolean;
}

export interface LookupVolunteerForVerificationResult {
  volunteer: VerificationLookupVolunteer | null;
}

function escapeIlikeLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function isAuthorizedForPhysicalLookup(
  staffClaims: StaffClaims,
  organizationId?: string,
): boolean {
  if (staffClaims.writesBlocked || staffClaims.impersonating) return false;
  if (staffClaims.canVerifyIdentity === true) return true;
  if (!organizationId) return false;
  return staffHasPermission(
    staffClaims,
    organizationId,
    "youth-republic",
    "identity:verify_physical",
  );
}

/**
 * Exact-match volunteer lookup for in-person physical identity verification.
 *
 * Accepts only an exact Volunteer ID code (e.g. YR-2026-000001) or an exact
 * email address so leads cannot browse or enumerate unrelated volunteers.
 * Never selects or returns uploaded identity documents or attachment IDs.
 */
export async function lookupVolunteerForVerification(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: LookupVolunteerForVerificationInput,
): Promise<LookupVolunteerForVerificationResult> {
  if (!isAuthorizedForPhysicalLookup(staffClaims, input.organizationId)) {
    throw new Error("forbidden");
  }

  const rawQuery = typeof input.query === "string" ? input.query.trim() : "";
  if (!rawQuery) {
    throw new Error("query_required");
  }

  // Disallow wildcard characters or excessively long queries.
  if (rawQuery.length > 200 || /[%*,()]/.test(rawQuery)) {
    return { volunteer: null };
  }

  const isEmail = rawQuery.includes("@");
  const column = isEmail ? "email" : "volunteer_code";
  if (!isEmail && rawQuery.includes("_")) {
    return { volunteer: null };
  }

  const escaped = escapeIlikeLiteral(rawQuery);
  const { data, error } = await supabase
    .from("volunteers")
    .select("id, volunteer_code, full_name, dob, id_doc_type, id_doc_number, city, institution, status, physical_verification_requested, email")
    .ilike(column, escaped)
    .limit(2);

  if (error) throw error;

  const targetLower = rawQuery.toLowerCase();
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const match = rows.find((row) => {
    const fieldVal = isEmail ? row.email : row.volunteer_code;
    return typeof fieldVal === "string" && fieldVal.trim().toLowerCase() === targetLower;
  });

  if (!match) {
    return { volunteer: null };
  }

  return {
    volunteer: {
      id: match.id as string,
      volunteerCode: (match.volunteer_code as string) ?? "",
      fullName: (match.full_name as string) ?? "",
      dob: (match.dob as string) ?? "",
      idDocType: (match.id_doc_type as string | null) ?? null,
      idDocNumber: (match.id_doc_number as string | null) ?? null,
      city: (match.city as string) ?? "",
      institution: (match.institution as string) ?? "",
      status: (match.status as string) ?? "pending_verification",
      physicalVerificationRequested: Boolean(match.physical_verification_requested),
    },
  };
}
