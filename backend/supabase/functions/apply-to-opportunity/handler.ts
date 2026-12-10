// backend/supabase/functions/apply-to-opportunity/handler.ts
import { SupabaseClient } from "@supabase/supabase-js";
import { validateAnswers, resolveConsent, type FormDefinition } from "../_shared/forms.ts";
import { computeOpportunityStatus } from "../_shared/opportunityStatus.ts";

export interface ChapterAffiliationInput {
  affiliated: boolean;
  chapterId?: string | null;
  otherChapterName?: string | null;
}

export interface ApplyToOpportunityInput {
  volunteerId: string;
  authUserId: string;
  opportunityId: string;
  answers: Record<string, unknown>;
  attachmentIds?: string[];
  emailVerified?: boolean;
  chapterAffiliation?: ChapterAffiliationInput;
}
export interface ApplyToOpportunityResult { applicationId: string; }

function hasEmergencyContact(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const contact = value as { name?: unknown; phone?: unknown };
  return typeof contact.name === "string" && contact.name.trim() !== ""
    && typeof contact.phone === "string" && contact.phone.trim() !== "";
}

type ResolvedChapterAffiliation =
  | { affiliated: false }
  | { affiliated: true; chapterId: string; chapterName: string }
  | { affiliated: true; chapterId: null; otherChapterName: string };

function validateChapterAffiliation(
  input: ChapterAffiliationInput | undefined,
  activeChaptersById: Map<string, string>,
): ResolvedChapterAffiliation | null {
  const hasActiveChapters = activeChaptersById.size > 0;

  if (input === undefined || input === null) {
    if (hasActiveChapters) throw new Error("invalid_chapter");
    return null;
  }

  if (typeof input !== "object" || Array.isArray(input) || typeof input.affiliated !== "boolean") {
    throw new Error("invalid_chapter");
  }

  if (!input.affiliated) {
    return { affiliated: false };
  }

  const chapterId = input.chapterId ?? null;
  if (chapterId !== null) {
    const chapterName = typeof chapterId === "string" ? activeChaptersById.get(chapterId) : undefined;
    if (typeof chapterId !== "string" || chapterId.trim() === "" || chapterName === undefined) {
      throw new Error("invalid_chapter");
    }
    return { affiliated: true, chapterId, chapterName };
  }

  const otherChapterName = typeof input.otherChapterName === "string" ? input.otherChapterName.trim() : "";
  if (!otherChapterName) {
    throw new Error("invalid_chapter");
  }
  return { affiliated: true, chapterId: null, otherChapterName };
}

export async function applyToOpportunity(
  supabase: SupabaseClient,
  input: ApplyToOpportunityInput,
): Promise<ApplyToOpportunityResult> {
  if (input.emailVerified === false) throw new Error("email_unverified");

  const { data: volunteer, error: vErr } = await supabase.from("volunteers")
    .select("id, full_name, email, phone, id_doc_number, emergency_contact").eq("id", input.volunteerId).single();
  if (vErr || !volunteer) throw new Error("not_found");
  if (!volunteer.id_doc_number) throw new Error("id_doc_required");
  if (!hasEmergencyContact(volunteer.emergency_contact)) throw new Error("emergency_contact_required");

  const { data: opp, error: oErr } = await supabase.from("opportunities")
    .select("id, organization_id, deactivated_at, application_form, status_override, application_open_at, application_deadline, activity_start_at, activity_end_at")
    .eq("id", input.opportunityId)
    .single();
  if (oErr || !opp) throw new Error("not_found");

  const status = computeOpportunityStatus({
    statusOverride: opp.status_override ?? null,
    applicationOpenAt: opp.application_open_at ?? null,
    applicationDeadline: opp.application_deadline ?? null,
    activityStartAt: opp.activity_start_at ?? null,
    activityEndAt: opp.activity_end_at ?? null,
    deactivatedAt: opp.deactivated_at ?? null,
  });

  const isDeadlinePassed = opp.application_deadline
    ? new Date(opp.application_deadline).getTime() < Date.now()
    : false;
  const isAcceptingApplications =
    status === "open" || (status === "in_progress" && !isDeadlinePassed);
  if (!isAcceptingApplications) throw new Error("opportunity_unavailable");

  const form = opp.application_form as FormDefinition;
  const result = validateAnswers(form, input.answers);
  if (!result.ok) {
    const e = new Error("validation") as Error & { fieldErrors: Record<string, string> };
    e.fieldErrors = result.fieldErrors;
    throw e;
  }

  const { data: activeChapters, error: chaptersErr } = await supabase
    .from("chapters")
    .select("id, name")
    .eq("organization_id", opp.organization_id)
    .eq("status", "active");
  if (chaptersErr) throw chaptersErr;

  const activeChaptersById = new Map(
    (activeChapters ?? []).map((c) => [c.id as string, (c.name as string) ?? ""]),
  );
  const chapterAffiliation = validateChapterAffiliation(input.chapterAffiliation, activeChaptersById);

  // Verify referenced attachments: ready application_file rows this user uploaded,
  // not yet linked to another application.
  const attachmentIds = input.attachmentIds ?? [];
  if (attachmentIds.length > 0) {
    const { data: atts, error: aErr } = await supabase.from("attachments")
      .select("id, domain, owner_type, status, uploaded_by")
      .in("id", attachmentIds);
    if (aErr) throw aErr;
    const ok = (atts ?? []).length === attachmentIds.length &&
      (atts ?? []).every((a) =>
        a.domain === "application_file" && a.owner_type === "application" &&
        a.status === "ready" && a.uploaded_by === input.authUserId);
    if (!ok) throw new Error("bad_attachment");
  }

  // Check if an existing application or draft exists for this opportunity and volunteer/user
  const query = supabase
    .from("applications")
    .select("id, status")
    .eq("opportunity_id", opp.id)
    .or(`volunteer_id.eq.${volunteer.id},auth_user_id.eq.${input.authUserId}`);
  
  const { data: existingApp } = typeof (query as any).maybeSingle === "function"
    ? await (query as any).maybeSingle()
    : { data: null };

  let applicationId: string;
  if (existingApp) {
    if (existingApp.status !== "draft") {
      if (existingApp.status === "selected") throw new Error("already_selected");
      if (existingApp.status === "rejected") throw new Error("already_rejected");
      if (existingApp.status === "withdrawn") throw new Error("already_withdrawn");
      if (existingApp.status === "waitlisted") throw new Error("already_waitlisted");
      throw new Error("already_applied");
    }
    const { data: updatedApp, error: uErr } = await supabase.from("applications").update({
      volunteer_id: volunteer.id,
      auth_user_id: input.authUserId,
      status: "pending_review",
      applied_at: new Date().toISOString(),
      answers: input.answers,
      form_snapshot: form,
      applicant_name: volunteer.full_name,
      applicant_email: volunteer.email,
      applicant_phone: volunteer.phone,
      consent_accepted: resolveConsent(form, input.answers),
      chapter_affiliation: chapterAffiliation,
      draft_profile: {},
    }).eq("id", existingApp.id).select("id").single();
    if (uErr) throw uErr;
    applicationId = updatedApp.id;
  } else {
    const { data: app, error: iErr } = await supabase.from("applications").insert({
      volunteer_id: volunteer.id,
      auth_user_id: input.authUserId,
      opportunity_id: opp.id,
      organization_id: opp.organization_id,
      status: "pending_review",
      answers: input.answers,
      form_snapshot: form,
      applicant_name: volunteer.full_name,
      applicant_email: volunteer.email,
      applicant_phone: volunteer.phone,
      consent_accepted: resolveConsent(form, input.answers),
      chapter_affiliation: chapterAffiliation,
      draft_profile: {},
    }).select("id").single();
    if (iErr) {
      if (iErr.code === "23505") throw new Error("already_applied");
      throw iErr;
    }
    applicationId = app.id;
  }

  if (chapterAffiliation !== null) {
    const { error: delErr } = await supabase
      .from("volunteer_chapter_link")
      .delete()
      .eq("volunteer_id", volunteer.id)
      .eq("organization_id", opp.organization_id);
    if (delErr) throw delErr;

    if (chapterAffiliation.affiliated && chapterAffiliation.chapterId) {
      const { error: upsertErr } = await supabase
        .from("volunteer_chapter_link")
        .upsert(
          {
            volunteer_id: volunteer.id,
            chapter_id: chapterAffiliation.chapterId,
            organization_id: opp.organization_id,
          },
          { onConflict: "volunteer_id,chapter_id" },
        );
      if (upsertErr) throw upsertErr;
    }
  }

  if (attachmentIds.length > 0) {
    await supabase.from("attachments")
      .update({ owner_id: applicationId, organization_id: opp.organization_id })
      .in("id", attachmentIds);
  }

  await supabase.rpc("touch_org_volunteer_index", {
    p_org_id: opp.organization_id,
    p_volunteer_id: volunteer.id,
  });

  return { applicationId };
}
