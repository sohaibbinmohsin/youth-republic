import { SupabaseClient } from "@supabase/supabase-js";
import { resolvePakistanCity } from "../_shared/pakGeo.ts";

export type ProfileFieldName =
  | "gender"
  | "city"
  | "institution"
  | "institution_branch"
  | "degree_program"
  | "graduation_year"
  | "availability"
  | "skills"
  | "interests"
  | "profile_picture_url"
  | "physical_verification_requested";

export interface UpdateProfileFieldInput {
  fieldName: ProfileFieldName;
  newValue: string | number | string[] | boolean | null;
  /** Optional companion branch when updating `institution` atomically. */
  institutionBranch?: string | null;
}

export interface UpdateProfileFieldResult {
  volunteerId: string;
  city?: string;
  province?: string;
  country?: string;
}

// Deliberately not the same allowlist as update-sensitive-field: none of
// these are safeguarding-relevant, so none of them write to
// profile_field_changes (whose field_name check constraint doesn't include
// them, and shouldn't — that log stays scoped to what it was built for).
// Province and country are intentionally excluded: they are always derived
// server-side when updating `city` (country is fixed to Pakistan).
const ALLOWED_FIELDS: readonly ProfileFieldName[] = [
  "gender",
  "city",
  "institution",
  "institution_branch",
  "degree_program",
  "graduation_year",
  "availability",
  "skills",
  "interests",
  "profile_picture_url",
  "physical_verification_requested",
];

export async function updateProfileField(
  supabase: SupabaseClient,
  volunteerId: string,
  input: UpdateProfileFieldInput,
): Promise<UpdateProfileFieldResult> {
  if (!ALLOWED_FIELDS.includes(input.fieldName)) {
    throw new Error("invalid_field");
  }
  if (input.fieldName === "physical_verification_requested" && typeof input.newValue !== "boolean") {
    throw new Error("invalid_value");
  }

  if (input.fieldName === "city") {
    const resolved = resolvePakistanCity(input.newValue);
    if (!resolved) {
      throw new Error("invalid_city");
    }
    const { error } = await supabase
      .from("volunteers")
      .update({
        city: resolved.city,
        province: resolved.province,
        country: resolved.country,
      })
      .eq("id", volunteerId);
    if (error) throw error;

    return {
      volunteerId,
      city: resolved.city,
      province: resolved.province,
      country: resolved.country,
    };
  }

  if (input.fieldName === "institution") {
    const trimmed = typeof input.newValue === "string" ? input.newValue.trim() : "";
    if (!trimmed) {
      throw new Error("invalid_institution");
    }
    const updatePayload: Record<string, unknown> = { institution: trimmed };
    if ("institutionBranch" in input) {
      const branch =
        typeof input.institutionBranch === "string" && input.institutionBranch.trim() !== ""
          ? input.institutionBranch.trim()
          : null;
      updatePayload.institution_branch = branch;
    }
    const { error } = await supabase
      .from("volunteers")
      .update(updatePayload)
      .eq("id", volunteerId);
    if (error) throw error;

    return { volunteerId };
  }

  if (input.fieldName === "institution_branch") {
    const branch =
      typeof input.newValue === "string" && input.newValue.trim() !== ""
        ? input.newValue.trim()
        : null;
    const { error } = await supabase
      .from("volunteers")
      .update({ institution_branch: branch })
      .eq("id", volunteerId);
    if (error) throw error;

    return { volunteerId };
  }

  const { error } = await supabase
    .from("volunteers")
    .update({ [input.fieldName]: input.newValue })
    .eq("id", volunteerId);
  if (error) throw error;

  return { volunteerId };
}
