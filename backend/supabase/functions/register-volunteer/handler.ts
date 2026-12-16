import { SupabaseClient } from "@supabase/supabase-js";
import { resolvePakistanCity } from "../_shared/pakGeo.ts";

export interface RegisterVolunteerInput {
  authUserId: string;
  fullName: string;
  email: string;
  phone: string;
  dob: string;
  gender: string;
  city: string;
  province?: string;
  country?: string;
  institution: string;
  institutionBranch?: string | null;
  degreeProgram: string;
  idDocType?: "cnic" | "b_form" | "passport";
  idDocNumber?: string;
  idDocAttachmentId?: string;
  physicalVerification?: boolean;
  guardianName?: string;
  guardianContact?: string;
  guardianConsent?: boolean;
  emergencyContact?: { name?: string; phone?: string } | null;
  profilePictureUrl?: string | null;
}

function normalizeEmergencyContact(
  contact: RegisterVolunteerInput["emergencyContact"],
): { name: string; phone: string } | null {
  if (!contact || typeof contact !== "object") return null;
  const name = typeof contact.name === "string" ? contact.name.trim() : "";
  const phone = typeof contact.phone === "string" ? contact.phone.trim() : "";
  if (!name && !phone) return null;
  return { name, phone };
}

export interface RegisterVolunteerResult {
  volunteerId: string;
  volunteerCode: string;
}

async function flagNearDuplicatesIfAny(
  supabase: SupabaseClient,
  volunteerId: string,
  fullName: string,
  city: string,
  email: string,
) {
  const { data: matches } = await supabase
    .from("volunteers")
    .select("id, email")
    .eq("full_name", fullName)
    .eq("city", city)
    .neq("id", volunteerId);

  const realMatches = (matches ?? []).filter((m) => m.email !== email);
  if (realMatches.length > 0) {
    await supabase.from("admin_action_log").insert({
      actor_type: "system",
      action: "duplicate_flagged",
      target_type: "volunteer",
      target_id: volunteerId,
      metadata: { matched_volunteer_ids: realMatches.map((m) => m.id) },
    });
  }
}

export async function registerVolunteer(
  supabase: SupabaseClient,
  input: RegisterVolunteerInput,
): Promise<RegisterVolunteerResult> {
  const resolvedLocation = resolvePakistanCity(input.city);
  if (!resolvedLocation) {
    throw new Error("invalid_city");
  }

  const trimmedInstitution = typeof input.institution === "string" ? input.institution.trim() : "";
  if (!trimmedInstitution) {
    throw new Error("invalid_institution");
  }
  const trimmedBranch =
    typeof input.institutionBranch === "string" && input.institutionBranch.trim() !== ""
      ? input.institutionBranch.trim()
      : null;

  const { data: minorCheck, error: minorCheckError } = await supabase
    .rpc("volunteer_is_minor", { v_dob: input.dob });
  if (minorCheckError) throw minorCheckError;

  const isMinor = minorCheck === true;

  if (isMinor) {
    const hasConsent = Boolean(
      input.guardianName?.trim() &&
      input.guardianContact?.trim() &&
      input.guardianConsent,
    );
    if (!hasConsent) {
      throw new Error("minor_consent_required");
    }
  } else {
    if (input.idDocType === "b_form") {
      throw new Error("b_form_not_allowed_for_adult");
    }
  }

  if (input.idDocNumber && input.idDocNumber.trim() !== "") {
    const trimmed = input.idDocNumber.trim();
    const { data: existingDoc } = await supabase
      .from("volunteers")
      .select("id")
      .eq("id_doc_number", trimmed)
      .neq("auth_user_id", input.authUserId)
      .maybeSingle();

    if (existingDoc) {
      throw new Error("id_doc_already_registered");
    }
  }

  if (input.idDocAttachmentId) {
    const { data: attachment, error: attachmentError } = await supabase
      .from("attachments")
      .select("id, domain, owner_type, status, uploaded_by")
      .eq("id", input.idDocAttachmentId)
      .single();
    if (
      attachmentError || !attachment ||
      attachment.domain !== "identity_doc" ||
      attachment.owner_type !== "volunteer" ||
      attachment.status !== "ready" ||
      attachment.uploaded_by !== input.authUserId
    ) {
      throw new Error("id_doc_attachment_required");
    }
  }

  const trimmedAvatar =
    typeof input.profilePictureUrl === "string" && input.profilePictureUrl.trim().startsWith("https://")
      ? input.profilePictureUrl.trim()
      : null;

  const { data, error } = await supabase
    .from("volunteers")
    .insert({
      auth_user_id: input.authUserId,
      full_name: input.fullName,
      email: input.email,
      phone: input.phone,
      dob: input.dob,
      gender: input.gender,
      city: resolvedLocation.city,
      province: resolvedLocation.province,
      country: resolvedLocation.country,
      institution: trimmedInstitution,
      institution_branch: trimmedBranch,
      degree_program: input.degreeProgram,
      id_doc_type: input.idDocType ?? (isMinor ? "b_form" : "cnic"),
      id_doc_number: input.idDocNumber ?? null,
      physical_verification_requested: Boolean(input.physicalVerification && !input.idDocAttachmentId),
      guardian_name: input.guardianName ?? null,
      guardian_contact: input.guardianContact ?? null,
      guardian_consent_at: input.guardianConsent ? new Date().toISOString() : null,
      emergency_contact: normalizeEmergencyContact(input.emergencyContact),
      ...(trimmedAvatar ? { profile_picture_url: trimmedAvatar } : {}),
    })
    .select("id, volunteer_code")
    .single();

  if (error) {
    const haystack = `${error.message ?? ""} ${error.details ?? ""}`;
    if (error.code === "23505") {
      // Check the most specific constraint first; a generic 23505 must not be
      // reported as a duplicate ID document.
      if (haystack.includes("volunteers_phone_key") || haystack.includes("(phone)")) {
        throw new Error("phone_already_registered");
      }
      if (haystack.includes("volunteers_email_key") || haystack.includes("(email)")) {
        throw new Error("email_already_registered");
      }
      if (haystack.includes("auth_user_id")) {
        throw new Error("volunteer_profile_exists");
      }
      if (
        haystack.includes("volunteers_cnic_number_key") ||
        haystack.includes("id_doc_number")
      ) {
        throw new Error("id_doc_already_registered");
      }
    }
    throw error;
  }

  if (input.idDocAttachmentId) {
    await supabase
      .from("attachments")
      .update({ owner_id: data.id })
      .eq("id", input.idDocAttachmentId);
  }

  await flagNearDuplicatesIfAny(supabase, data.id, input.fullName, resolvedLocation.city, input.email);

  return { volunteerId: data.id, volunteerCode: data.volunteer_code };
}
