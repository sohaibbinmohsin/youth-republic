"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  applyToOpportunity,
  finalizeAttachment,
  registerVolunteer,
  requestAttachmentUpload,
  updateProfileField,
  updateSensitiveField,
  ValidationError,
  type ChapterAffiliationPayload,
  type SensitiveFieldName,
} from "@/lib/edgeFunctions";
import { type FieldDef, type FormDefinition, validateAnswers } from "@/lib/forms";
import type { OpportunityDetailRow } from "@/lib/opportunityData";
import { CustomSelect } from "@/components/CustomSelect";
import { DateOfBirthInput } from "@/components/DateOfBirthInput";
import { AutocompleteInput } from "@/components/AutocompleteInput";
import {
  InstitutionBranchFields,
  validateInstitutionSelection,
} from "@/components/InstitutionBranchFields";
import { CnicUploadField } from "@/components/CnicUploadField";
import { GuardianConsentFields, type GuardianConsentValue } from "@/components/GuardianConsentFields";
import { isMinor } from "@/lib/ageUtils";
import { formatPhoneNumber } from "@/lib/phoneUtils";
import { formatCnic, isValidCnic } from "@/lib/cnicUtils";
import { OfficialDocumentHint } from "@/components/OfficialDocumentHint";
import {
  CITIES,
  FIXED_COUNTRY,
  findCanonicalCity,
  findInstitutionByLabel,
  getProvinceForCity,
} from "@/lib/formDatasets";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { describeApiError, scrollToFirstFormError } from "@/lib/registrationErrors";
import { UNVERIFIED_APPLY_MESSAGE } from "@/lib/emailVerification";

export interface VolunteerInitialProfile {
  id?: string;
  authUserId?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  dob?: string;
  gender?: string;
  city?: string;
  province?: string;
  country?: string;
  institution?: string;
  institutionBranch?: string;
  degreeProgram?: string;
  idDocType?: "cnic" | "b_form" | "passport" | string;
  idDocNumber?: string;
  idDocAttachmentId?: string;
  idDocFileName?: string | null;
  physicalVerification?: boolean;
  guardianName?: string;
  guardianContact?: string;
  guardianConsent?: boolean;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  status?: string;
  hasPendingDetails?: boolean;
}

export interface ProfileDraftState {
  fullName: string;
  email: string;
  phone: string;
  dob: string;
  gender: string;
  country: string;
  province: string;
  city: string;
  institution: string;
  institutionBranch: string;
  degreeProgram: string;
  idDocType: "cnic" | "b_form" | "passport";
  idDocNumber: string;
  idDocAttachmentId: string;
  physicalVerification: boolean;
  guardianName: string;
  guardianContact: string;
  guardianConsent: boolean;
  emergencyContactName: string;
  emergencyContactPhone: string;
}

export interface ApplyFormHandle {
  saveDraft: () => Promise<boolean>;
  isDirty: boolean;
}

type AnswerValue = string | number | boolean | string[];

const EMPTY_FORM: FormDefinition = { version: 1, fields: [] };

function initialAnswer(field: FieldDef): AnswerValue {
  if (field.type === "checkbox") return false;
  if (field.type === "multiselect" || field.type === "file") return [];
  if (field.type === "number") return "";
  return "";
}

export const ApplyForm = forwardRef<
  ApplyFormHandle,
  {
    opportunityId: string;
    organizationId?: string;
    accessToken: string;
    onSuccess: () => void;
    initialVolunteerProfile?: VolunteerInitialProfile | null;
    opportunity?: OpportunityDetailRow | null;
    orgChapters?: { id: string; name: string }[];
    initialChapterId?: string | null;
    initialAnswers?: Record<string, AnswerValue> | null;
    initialProfileDraft?: Partial<ProfileDraftState> | null;
    onDirtyChange?: (dirty: boolean) => void;
    emailVerified?: boolean;
    children?: React.ReactNode;
    summaryCard?: React.ReactNode;
  }
>(function ApplyForm(
  {
    opportunityId,
    organizationId,
    accessToken,
    onSuccess,
    initialVolunteerProfile,
    opportunity,
    orgChapters,
    initialChapterId,
    initialAnswers,
    initialProfileDraft,
    onDirtyChange,
    emailVerified,
    children,
    summaryCard,
  },
  ref,
) {
  const form: FormDefinition = useMemo(() => {
    const f = opportunity?.application_form;
    return f && Array.isArray(f.fields) ? f : EMPTY_FORM;
  }, [opportunity]);

  const resolvedOrgChapters = useMemo(
    () => orgChapters ?? opportunity?.org_chapters ?? [],
    [orgChapters, opportunity?.org_chapters],
  );
  const hasOrgChapters = resolvedOrgChapters.length > 0;
  const orgName = opportunity?.organizations?.name?.trim();
  const chapterPrompt = orgName
    ? `Are you currently associated with a ${orgName} Chapter?`
    : "Are you currently associated with an organization Chapter?";

  const profile = initialVolunteerProfile ?? {};
  const showPendingDetails = Boolean(profile.hasPendingDetails);

  const authUserId = profile.authUserId || profile.id || "";
  const storageKey = authUserId
    ? `yr_apply_draft_${opportunityId}_${authUserId}`
    : `yr_apply_draft_${opportunityId}`;

  // 1. Initialize form answers
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(() => {
    const seed: Record<string, AnswerValue> = {};
    for (const field of form.fields) seed[field.id] = initialAnswer(field);

    if (initialAnswers && typeof initialAnswers === "object") {
      Object.assign(seed, initialAnswers);
    }
    return seed;
  });

  // 2. Initialize pending profile details draft
  const [profileDraft, setProfileDraft] = useState<ProfileDraftState>(() => {
    const initialCityMatch = findCanonicalCity(initialProfileDraft?.city ?? profile.city);
    const defaults: ProfileDraftState = {
      fullName: profile.fullName || "",
      email: profile.email || "",
      phone: profile.phone || "",
      dob: profile.dob || "",
      gender: profile.gender || "",
      country: FIXED_COUNTRY,
      province: initialCityMatch?.secondary || "",
      city: initialCityMatch?.label || "",
      institution: profile.institution || "",
      institutionBranch: profile.institutionBranch || "",
      degreeProgram: profile.degreeProgram || "",
      idDocType: (profile.idDocType as "cnic" | "b_form" | "passport") || "cnic",
      idDocNumber: profile.idDocNumber || "",
      idDocAttachmentId: profile.idDocAttachmentId || "",
      physicalVerification: Boolean(profile.physicalVerification),
      guardianName: profile.guardianName || "",
      guardianContact: profile.guardianContact || "",
      guardianConsent: Boolean(profile.guardianConsent),
      emergencyContactName: profile.emergencyContactName || "",
      emergencyContactPhone: profile.emergencyContactPhone || "",
    };

    if (initialProfileDraft && typeof initialProfileDraft === "object") {
      Object.assign(defaults, initialProfileDraft);
      const draftCityMatch = findCanonicalCity(defaults.city);
      defaults.country = FIXED_COUNTRY;
      defaults.city = draftCityMatch?.label || defaults.city;
      defaults.province = draftCityMatch?.secondary || "";
    }
    return defaults;
  });

  const [isOtherInstitution, setIsOtherInstitution] = useState(
    Boolean(profileDraft.institution.trim() && !findInstitutionByLabel(profileDraft.institution)),
  );
  const [isOtherBranch, setIsOtherBranch] = useState(false);

  const [filesByField, setFilesByField] = useState<Record<string, File[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const pendingUploadPromiseRef = useRef<Promise<string | null> | null>(null);

  const validInitialChapterId =
    initialChapterId && resolvedOrgChapters.some((c) => c.id === initialChapterId)
      ? initialChapterId
      : "";
  const [chapterAffiliated, setChapterAffiliated] = useState<"" | "yes" | "no">(() =>
    validInitialChapterId ? "yes" : "",
  );
  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => validInitialChapterId);
  const [otherChapterName, setOtherChapterName] = useState<string>("");

  useEffect(() => {
    if (!hasOrgChapters || initialChapterId !== undefined || !profile.id) return;
    const orgId = organizationId || opportunity?.organization_id || opportunity?.organizations?.id;
    if (!orgId) return;

    let cancelled = false;
    (async () => {
      try {
        const supabase = getBrowserSupabaseClient();
        const { data } = await supabase
          .from("volunteer_chapter_link")
          .select("chapter_id")
          .eq("volunteer_id", profile.id!)
          .eq("organization_id", orgId)
          .order("linked_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (cancelled) return;
        const linkedChapterId = (data as { chapter_id?: string | null } | null)?.chapter_id;
        if (linkedChapterId && resolvedOrgChapters.some((c) => c.id === linkedChapterId)) {
          setChapterAffiliated((prev) => (prev === "" ? "yes" : prev));
          setSelectedChapterId((prev) => (prev === "" ? linkedChapterId : prev));
        }
      } catch {
        // ignore lookup failure
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    hasOrgChapters,
    initialChapterId,
    profile.id,
    organizationId,
    opportunity?.organization_id,
    opportunity?.organizations?.id,
    resolvedOrgChapters,
  ]);

  // Load from local storage on mount if newer than initial props
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.answers) {
          setAnswers((prev) => ({ ...prev, ...parsed.answers }));
        }
        if (parsed?.profileDraft) {
          setProfileDraft((prev) => ({ ...prev, ...parsed.profileDraft }));
        }
      }
    } catch {
      // ignore
    }
  }, [storageKey]);

  // Continuous auto-save to localStorage
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const updateDraftLocally = (
    nextAnswers: Record<string, AnswerValue>,
    nextProfile: ProfileDraftState,
  ) => {
    setIsDirty(true);
    onDirtyChange?.(true);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ answers: nextAnswers, profileDraft: nextProfile, updatedAt: Date.now() }),
        );
      } catch {
        // ignore
      }
    }, 400);
  };

  function setAnswer(id: string, value: AnswerValue) {
    setAnswers((prev) => {
      const next = { ...prev, [id]: value };
      updateDraftLocally(next, profileDraft);
      return next;
    });
    setFieldErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function toggleInArray(id: string, value: string) {
    setAnswers((prev) => {
      const cur = Array.isArray(prev[id]) ? (prev[id] as string[]) : [];
      const updated = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
      const next = { ...prev, [id]: updated };
      updateDraftLocally(next, profileDraft);
      return next;
    });
  }

  function setProfileField<K extends keyof ProfileDraftState>(key: K, val: ProfileDraftState[K]) {
    setProfileDraft((prev) => {
      const next = { ...prev, [key]: val };
      updateDraftLocally(answers, next);
      return next;
    });
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  const isMinorApplicant = Boolean(profileDraft.dob && isMinor(profileDraft.dob));

  useEffect(() => {
    if (!isMinorApplicant && profileDraft.idDocType === "b_form") {
      setProfileDraft((prev) => (prev.idDocType === "b_form" ? { ...prev, idDocType: "cnic" } : prev));
    }
  }, [isMinorApplicant, profileDraft.idDocType]);

  async function uploadFilesForField(field: FieldDef): Promise<string[]> {
    const files = filesByField[field.id] ?? [];
    const ids: string[] = [];
    for (const file of files) {
      const meta = await requestAttachmentUpload(
        {
          domain: "application_file",
          ownerType: "application",
          ownerId: crypto.randomUUID(),
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
          originalFilename: file.name,
        },
        accessToken,
      );
      await fetch(meta.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      await finalizeAttachment({ attachmentId: meta.attachmentId }, accessToken);
      ids.push(meta.attachmentId);
    }
    return ids;
  }

  // Explicit Cloud Save
  async function handleSaveDraft(): Promise<boolean> {
    setSavingDraft(true);
    setError(null);
    setSaveNotice(null);

    try {
      const supabase = getBrowserSupabaseClient();
      const { data: userData } = await supabase.auth.getUser();
      const currentUserId = userData.user?.id || authUserId;

      const draftPayload = {
        opportunity_id: opportunityId,
        organization_id: opportunity?.organization_id || opportunity?.organizations?.id || null,
        auth_user_id: currentUserId,
        volunteer_id: profile.id || null,
        status: "draft",
        answers,
        draft_profile: profileDraft,
        applicant_name: profileDraft.fullName || profile.fullName || "",
        applicant_email: profileDraft.email || profile.email || userData.user?.email || "",
        applicant_phone: profileDraft.phone || profile.phone || "",
      };

      let cloudSaved = false;
      const { error: upsertErr } = await supabase
        .from("applications")
        .upsert(draftPayload, { onConflict: "auth_user_id,opportunity_id" });

      if (!upsertErr) {
        cloudSaved = true;
      } else {
        // Fallback: update if exists or insert
        const { data: existing } = await supabase
          .from("applications")
          .select("id")
          .eq("opportunity_id", opportunityId)
          .eq("auth_user_id", currentUserId)
          .maybeSingle();

        if (existing) {
          const { error: updateErr } = await supabase
            .from("applications")
            .update(draftPayload)
            .eq("id", existing.id);
          if (!updateErr) cloudSaved = true;
        } else {
          const { error: insertErr } = await supabase
            .from("applications")
            .insert(draftPayload);
          if (!insertErr) cloudSaved = true;
        }
      }

      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ answers, profileDraft, updatedAt: Date.now() }),
        );
      } catch {
        // ignore
      }

      setIsDirty(false);
      onDirtyChange?.(false);
      if (cloudSaved) {
        setSaveNotice("Draft saved to your portfolio! You can leave and resume anytime.");
      } else {
        setSaveNotice("Draft saved in this browser. You can continue editing.");
      }
      return true;
    } catch (err) {
      setSaveNotice("Draft saved in this browser. You can continue editing.");
      return false;
    } finally {
      setSavingDraft(false);
    }
  }

  useImperativeHandle(ref, () => ({
    saveDraft: handleSaveDraft,
    isDirty,
  }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaveNotice(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      if (emailVerified === false) {
        setError(UNVERIFIED_APPLY_MESSAGE);
        setSubmitting(false);
        scrollToFirstFormError();
        return;
      }

      const currentErrors: Record<string, string> = {};

      // 1. Validate pending profile details if requested
      let resolvedIdDocAttachmentId = profileDraft.idDocAttachmentId.trim();
      if (showPendingDetails) {
        if (!resolvedIdDocAttachmentId && pendingUploadPromiseRef.current) {
          try {
            const uploadedId = await Promise.race([
              pendingUploadPromiseRef.current,
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 15000)),
            ]);
            if (uploadedId) {
              resolvedIdDocAttachmentId = uploadedId;
              setProfileField("idDocAttachmentId", uploadedId);
            }
          } catch {
            // Upload failed; handled by validation below
          }
        }

        if (!profileDraft.fullName.trim()) currentErrors.fullName = "Full name is required";
        if (!profileDraft.phone.trim()) currentErrors.phone = "Phone number is required";
        if (!profileDraft.dob.trim()) currentErrors.dob = "Date of birth is required";
        if (!profileDraft.gender.trim()) currentErrors.gender = "Gender is required";
        if (!profileDraft.city.trim()) {
          currentErrors.city = "City is required";
        } else if (!findCanonicalCity(profileDraft.city)) {
          currentErrors.city = "Please select a city from the list";
        }
        const instCheck = validateInstitutionSelection(
          profileDraft.institution,
          profileDraft.institutionBranch,
          isOtherInstitution,
          isOtherBranch,
        );
        if (instCheck.institutionError) currentErrors.institution = instCheck.institutionError;
        if (instCheck.branchError) currentErrors.institutionBranch = instCheck.branchError;
        if (!profileDraft.degreeProgram.trim()) currentErrors.degreeProgram = "Degree program is required";
        if (!profileDraft.idDocNumber.trim()) {
          currentErrors.idDocNumber = "ID document number is required";
        } else if (
          (profileDraft.idDocType === "cnic" || profileDraft.idDocType === "b_form") &&
          !isValidCnic(profileDraft.idDocNumber)
        ) {
          currentErrors.idDocNumber = "Must be a 13-digit number (XXXXX-XXXXXXX-X)";
        }

        if (
          !resolvedIdDocAttachmentId &&
          !profile.idDocFileName &&
          !profileDraft.physicalVerification
        ) {
          currentErrors.idDocAttachmentId =
            profileDraft.idDocType === "passport"
              ? "Please upload your Passport scan or photo, or select in-person verification"
              : profileDraft.idDocType === "b_form"
              ? "Please upload your B-Form document scan, or select in-person verification"
              : "Please upload your CNIC document scan, or select in-person verification";
        }

        if (isMinorApplicant) {
          if (!profileDraft.guardianName.trim()) currentErrors.guardianName = "Guardian name is required";
          if (!profileDraft.guardianContact.trim()) currentErrors.guardianContact = "Guardian contact is required";
          if (!profileDraft.guardianConsent) {
            currentErrors.guardianConsent = "Guardian consent is required for volunteers under 18";
          }
        } else if (profileDraft.idDocType === "b_form") {
          currentErrors.idDocType = "B-Form is only allowed for volunteers under 18";
        }
      }

      // 2. Upload any application form files
      const finalAnswers: Record<string, unknown> = { ...answers };
      const allAttachmentIds: string[] = [];
      for (const field of form.fields) {
        if (field.type !== "file") continue;
        const ids = await uploadFilesForField(field);
        finalAnswers[field.id] = ids;
        allAttachmentIds.push(...ids);
      }

      for (const field of form.fields) {
        if (field.type === "number" && finalAnswers[field.id] !== "" && finalAnswers[field.id] != null) {
          finalAnswers[field.id] = Number(finalAnswers[field.id]);
        }
      }

      // 3. Client-side validate dynamic questions (skip any legacy 'consent' field from DB — handled by fixed checkbox)
      const filteredForm = { ...form, fields: form.fields.filter((f) => f.id !== "consent") };
      const result = validateAnswers(filteredForm, finalAnswers);
      if (!result.ok) {
        Object.assign(currentErrors, result.fieldErrors);
      }

      // 3b. Validate chapter affiliation when org has active chapters
      let chapterAffiliationPayload: ChapterAffiliationPayload | undefined;
      if (hasOrgChapters) {
        if (!chapterAffiliated) {
          currentErrors.chapterAffiliated = "Please indicate whether you are associated with a chapter.";
        } else if (chapterAffiliated === "no") {
          chapterAffiliationPayload = { affiliated: false };
        } else if (!selectedChapterId) {
          currentErrors.chapterId = "Please select your chapter.";
        } else if (selectedChapterId === "__other__") {
          if (!otherChapterName.trim()) {
            currentErrors.otherChapterName = "Please enter your chapter name.";
          } else {
            chapterAffiliationPayload = {
              affiliated: true,
              chapterId: null,
              otherChapterName: otherChapterName.trim(),
            };
          }
        } else {
          chapterAffiliationPayload = { affiliated: true, chapterId: selectedChapterId };
        }
      }

      // 4. Require the fixed consent checkbox
      if (!confirmed) {
        currentErrors.confirmed = "You must confirm before submitting.";
      }

      const emergencyName = profileDraft.emergencyContactName.trim();
      const emergencyPhone = profileDraft.emergencyContactPhone.trim();
      if (!emergencyName) currentErrors.emergencyContactName = "Emergency contact name is required";
      if (!emergencyPhone) currentErrors.emergencyContactPhone = "Emergency contact phone is required";

      if (Object.keys(currentErrors).length > 0) {
        setFieldErrors(currentErrors);
        setError("Please fix the highlighted fields.");
        setSubmitting(false);
        scrollToFirstFormError();
        return;
      }

      // 4. If user was missing profile details, register or update their volunteer profile
      if (showPendingDetails) {
        const supabase = getBrowserSupabaseClient();
        const { data: authData } = await supabase.auth.getUser();
        const currentUserId = authData.user?.id || authUserId;

        if (!profile.id) {
          const canonicalCity = findCanonicalCity(profileDraft.city);
          const resolvedCity = canonicalCity?.label ?? profileDraft.city.trim();
          const resolvedProvince = canonicalCity?.secondary ?? getProvinceForCity(resolvedCity);
          const trimmedBranch = profileDraft.institutionBranch.trim();

          await registerVolunteer(
            {
              fullName: profileDraft.fullName.trim(),
              email: profileDraft.email.trim(),
              phone: profileDraft.phone.trim(),
              dob: profileDraft.dob,
              gender: profileDraft.gender,
              city: resolvedCity,
              province: resolvedProvince,
              country: FIXED_COUNTRY,
              institution: profileDraft.institution.trim(),
              ...(trimmedBranch ? { institutionBranch: trimmedBranch } : {}),
              degreeProgram: profileDraft.degreeProgram.trim(),
              idDocType: profileDraft.idDocType,
              idDocNumber: profileDraft.idDocNumber.trim(),
              idDocAttachmentId: resolvedIdDocAttachmentId || undefined,
              physicalVerification: Boolean(profileDraft.physicalVerification && !resolvedIdDocAttachmentId),
              guardianName: isMinorApplicant ? profileDraft.guardianName.trim() : undefined,
              guardianContact: isMinorApplicant ? profileDraft.guardianContact.trim() : undefined,
              guardianConsent: isMinorApplicant ? profileDraft.guardianConsent : undefined,
              emergencyContact: { name: emergencyName, phone: emergencyPhone },
            },
            accessToken,
          );
        } else {
          // If already registered but was missing id_doc_number or physical preference
          if (!profile.idDocNumber && profileDraft.idDocNumber) {
            await updateSensitiveField(
              { fieldName: "id_doc_number", newValue: profileDraft.idDocNumber.trim() },
              accessToken,
            );
          }
          if (Boolean(profile.physicalVerification) !== profileDraft.physicalVerification) {
            await updateProfileField(
              {
                fieldName: "physical_verification_requested",
                newValue: profileDraft.physicalVerification,
              },
              accessToken,
            );
          }
        }
      }

      const contactUnchanged =
        (profile.emergencyContactName ?? "").trim() === emergencyName &&
        (profile.emergencyContactPhone ?? "").trim() === emergencyPhone;
      if (!contactUnchanged) {
        await updateSensitiveField(
          { fieldName: "emergency_contact", newValue: { name: emergencyName, phone: emergencyPhone } },
          accessToken,
        );
      }

      // 5. Submit the application
      await applyToOpportunity(
        {
          opportunityId,
          answers: finalAnswers,
          attachmentIds: allAttachmentIds.length > 0 ? allAttachmentIds : undefined,
          ...(chapterAffiliationPayload ? { chapterAffiliation: chapterAffiliationPayload } : {}),
        },
        accessToken,
      );

      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }

      setIsDirty(false);
      onDirtyChange?.(false);
      onSuccess();
    } catch (err) {
      if (err instanceof ValidationError) {
        const code = err.message;
        const friendly = describeApiError(code);
        const fe = Object.keys(err.fieldErrors ?? {}).length > 0 ? err.fieldErrors : friendly.fieldErrors;
        setFieldErrors(fe);
        setError(
          Object.keys(err.fieldErrors ?? {}).length > 0
            ? "Please fix the highlighted fields."
            : friendly.message,
        );
      } else if (err instanceof Error && err.message === "email_unverified") {
        setError(UNVERIFIED_APPLY_MESSAGE);
      } else if (err instanceof Error) {
        const friendly = describeApiError(err.message);
        setFieldErrors(friendly.fieldErrors);
        // Always show the specific reason: the field it maps to may not be
        // rendered (e.g. profile summary view), so never rely on highlights alone.
        setError(friendly.message);
      } else {
        setError("Something went wrong. Please try again.");
      }
      scrollToFirstFormError();
    } finally {
      setSubmitting(false);
    }
  }

  const emergencyContactFields = (
    <div className="grid-2">
      <div className={`field ${fieldErrors.emergencyContactName ? "has-error" : ""}`}>
        <label htmlFor="a-emergency-name">Emergency contact name *</label>
        <input
          id="a-emergency-name"
          value={profileDraft.emergencyContactName}
          onChange={(e) => setProfileField("emergencyContactName", e.target.value)}
          placeholder="Contact name"
          autoComplete="name"
        />
        {fieldErrors.emergencyContactName && <p className="field__error">{fieldErrors.emergencyContactName}</p>}
      </div>
      <div className={`field ${fieldErrors.emergencyContactPhone ? "has-error" : ""}`}>
        <label htmlFor="a-emergency-phone">Emergency contact phone *</label>
        <input
          id="a-emergency-phone"
          value={profileDraft.emergencyContactPhone}
          onChange={(e) => setProfileField("emergencyContactPhone", e.target.value)}
          placeholder="Contact phone"
          autoComplete="tel"
        />
        {fieldErrors.emergencyContactPhone && <p className="field__error">{fieldErrors.emergencyContactPhone}</p>}
      </div>
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="apply-form" id="applyForm" noValidate>
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#FCEBEB] bg-[#FFF8F8] p-3.5 text-sm text-[#A32D2D]"
        >
          {error}
        </div>
      )}

      {saveNotice && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800"
        >
          {saveNotice}
        </div>
      )}

      {/* Profile Details Section */}
      {!showPendingDetails ? (
        /* Completed Profile - Compact Summary */
        <>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="a-name">Full name</label>
              <input id="a-name" value={profile.fullName ?? ""} readOnly />
            </div>
            <div className="field">
              <label htmlFor="a-phone">Phone</label>
              <input id="a-phone" value={profile.phone ?? ""} readOnly />
            </div>
          </div>
          <div className="field">
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="a-email" className="mb-0">Email</label>
              <span className={`pill ${emailVerified !== false ? "pill--pos" : "pill--pend"} text-[0.7rem] py-0.5 px-2`}>
                {emailVerified !== false ? "Verified" : "Unverified"}
              </span>
            </div>
            <input id="a-email" type="email" value={profile.email ?? ""} readOnly />
            <p className="hint">These come from your profile. Update them in Profile if they&rsquo;ve changed.</p>
          </div>
          {emergencyContactFields}
        </>
      ) : (
        /* Incomplete Profile - Collect Missing Details directly in application */
        <div className="mb-6 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] p-4 sm:p-6 space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
              <h3 className="text-base font-semibold text-[var(--ink)] m-0">Your Profile Details</h3>
              <span className="pill pill--pend text-[0.7rem] py-0.5 px-2">Pending Details</span>
            </div>
            <p className="text-xs text-[var(--ink-2)] m-0">
              Please complete your basic profile details so we can issue your verified volunteer credentials and attach them to your application.
            </p>
          </div>

          <div className="grid-2">
            <div className={`field ${fieldErrors.fullName ? "has-error" : ""}`}>
              <label htmlFor="a-name">Full name *</label>
              <input
                id="a-name"
                value={profileDraft.fullName}
                onChange={(e) => setProfileField("fullName", e.target.value)}
                placeholder="e.g. Ayesha Khan"
              />
              <OfficialDocumentHint />
              {fieldErrors.fullName && <p className="field__error">{fieldErrors.fullName}</p>}
            </div>

            <div className={`field ${fieldErrors.phone ? "has-error" : ""}`}>
              <label htmlFor="a-phone">Phone *</label>
              <input
                id="a-phone"
                type="tel"
                value={profileDraft.phone}
                onChange={(e) => setProfileField("phone", formatPhoneNumber(e.target.value))}
                placeholder="e.g. 0300 1234567"
              />
              {fieldErrors.phone && <p className="field__error">{fieldErrors.phone}</p>}
            </div>
          </div>

          <div className={`field ${fieldErrors.email ? "has-error" : ""}`}>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="a-email" className="mb-0">Email</label>
              <span className={`pill ${emailVerified !== false ? "pill--pos" : "pill--pend"} text-[0.7rem] py-0.5 px-2`}>
                {emailVerified !== false ? "Verified" : "Unverified"}
              </span>
            </div>
            <input id="a-email" type="email" value={profileDraft.email} readOnly />
            {fieldErrors.email && <p className="field__error">{fieldErrors.email}</p>}
          </div>

          <div className="grid-2">
            <div className={`field ${fieldErrors.dob ? "has-error" : ""}`}>
              <label htmlFor="a-dob">Date of birth *</label>
              <DateOfBirthInput
                id="a-dob"
                value={profileDraft.dob}
                onChange={(val) => setProfileField("dob", val)}
              />
              <OfficialDocumentHint />
              {fieldErrors.dob && <p className="field__error">{fieldErrors.dob}</p>}
            </div>

            <div className={`field ${fieldErrors.gender ? "has-error" : ""}`}>
              <label htmlFor="a-gender">Gender *</label>
              <CustomSelect
                id="a-gender"
                name="gender"
                required={true}
                placeholder="Select gender…"
                value={profileDraft.gender}
                onChange={(val: string) => setProfileField("gender", val)}
                error={!!fieldErrors.gender}
                options={[
                  { value: "female", label: "Female" },
                  { value: "male", label: "Male" },
                  { value: "other", label: "Other" },
                  { value: "prefer_not_to_say", label: "Prefer not to say" },
                ]}
              />
              {fieldErrors.gender && <p className="field__error">{fieldErrors.gender}</p>}
            </div>
          </div>

          <div className="grid-3">
            <div className={`field ${fieldErrors.city ? "has-error" : ""}`}>
              <label htmlFor="a-city">City *</label>
              <AutocompleteInput
                id="a-city"
                strict
                showDefaultSuggestions
                value={profileDraft.city}
                dataset={CITIES}
                onChange={(val) => {
                  const matched = findCanonicalCity(val);
                  setProfileField("city", val);
                  setProfileField("province", matched ? matched.secondary ?? "" : "");
                  setProfileField("country", FIXED_COUNTRY);
                }}
                onSelectItem={(item) => {
                  setProfileField("city", item.label);
                  setProfileField("province", item.secondary ?? getProvinceForCity(item.label));
                  setProfileField("country", FIXED_COUNTRY);
                }}
                onInvalidBlur={() => {
                  setFieldErrors((prev) => ({
                    ...prev,
                    city: "Please select a city from the list",
                  }));
                }}
                emptyMessage="No matching city found. Please select from the list."
                placeholder="Search and select city…"
                hasError={Boolean(fieldErrors.city)}
              />
              {fieldErrors.city && <p className="field__error">{fieldErrors.city}</p>}
            </div>

            <div className={`field ${fieldErrors.province ? "has-error" : ""}`}>
              <label htmlFor="a-province">Province *</label>
              <input
                id="a-province"
                type="text"
                readOnly
                value={profileDraft.province}
                placeholder="Auto-filled from city"
                className="input-readonly"
              />
              {fieldErrors.province && <p className="field__error">{fieldErrors.province}</p>}
            </div>

            <div className={`field ${fieldErrors.country ? "has-error" : ""}`}>
              <label htmlFor="a-country">Country *</label>
              <input
                id="a-country"
                type="text"
                readOnly
                value={FIXED_COUNTRY}
                className="input-readonly"
              />
              {fieldErrors.country && <p className="field__error">{fieldErrors.country}</p>}
            </div>
          </div>

          <div className="grid-2">
            <InstitutionBranchFields
              id="a-institution"
              institution={profileDraft.institution}
              institutionBranch={profileDraft.institutionBranch}
              institutionLabel="Institution"
              showRequiredAsterisk
              institutionError={fieldErrors.institution}
              branchError={fieldErrors.institutionBranch}
              onClearError={(field) => {
                setFieldErrors((prev) => {
                  if (!prev[field]) return prev;
                  const next = { ...prev };
                  delete next[field];
                  return next;
                });
              }}
              onChange={(next) => {
                setProfileField("institution", next.institution);
                setProfileField("institutionBranch", next.institutionBranch);
                setIsOtherInstitution(next.isOtherInstitution);
                setIsOtherBranch(next.isOtherBranch);
              }}
            />
          </div>

          <div className={`field ${fieldErrors.degreeProgram ? "has-error" : ""}`}>
            <label htmlFor="a-degree">Degree program *</label>
            <input
              id="a-degree"
              value={profileDraft.degreeProgram}
              onChange={(e) => setProfileField("degreeProgram", e.target.value)}
              placeholder="e.g. O-Levels, A-Levels, FSc, BS Computer Science"
            />
            {fieldErrors.degreeProgram && <p className="field__error">{fieldErrors.degreeProgram}</p>}
          </div>

          {emergencyContactFields}

          {/* ID Document Selection & Input */}
          <div className="grid-2 pt-2">
            <div className={`field ${fieldErrors.idDocType ? "has-error" : ""}`}>
              <label htmlFor="a-idDocType">Document type *</label>
              <CustomSelect
                id="a-idDocType"
                name="idDocType"
                required={true}
                ariaLabel="Document type"
                value={profileDraft.idDocType}
                onChange={(val: string) => {
                  const nextType = val as "cnic" | "b_form" | "passport";
                  setProfileField("idDocType", nextType);
                  if (nextType === "cnic" || nextType === "b_form") {
                    setProfileField("idDocNumber", formatCnic(profileDraft.idDocNumber));
                  }
                }}
                error={!!fieldErrors.idDocType}
                options={
                  isMinorApplicant
                    ? [
                        { value: "b_form", label: "B-Form (Child Registration Certificate)" },
                        { value: "cnic", label: "CNIC (National Identity Card)" },
                        { value: "passport", label: "Passport" },
                      ]
                    : [
                        { value: "cnic", label: "CNIC (National Identity Card)" },
                        { value: "passport", label: "Passport" },
                      ]
                }
              />
              {fieldErrors.idDocType && <p className="field__error">{fieldErrors.idDocType}</p>}
            </div>

            <div className={`field ${fieldErrors.idDocNumber ? "has-error" : ""}`}>
              <label htmlFor="a-id-num">
                {profileDraft.idDocType === "passport"
                  ? "Passport number *"
                  : profileDraft.idDocType === "b_form"
                  ? "B-Form number *"
                  : "CNIC number *"}
              </label>
              <input
                id="a-id-num"
                value={profileDraft.idDocNumber}
                onChange={(e) => {
                  const val =
                    profileDraft.idDocType === "passport"
                      ? e.target.value.toUpperCase().trim()
                      : formatCnic(e.target.value);
                  setProfileField("idDocNumber", val);
                }}
                placeholder={
                  profileDraft.idDocType === "passport" ? "e.g. AB1234567" : "35202-1234567-1"
                }
              />
              <OfficialDocumentHint />
              {fieldErrors.idDocNumber && <p className="field__error">{fieldErrors.idDocNumber}</p>}
            </div>
          </div>

          <div className={fieldErrors.idDocAttachmentId ? "field has-error" : ""}>
            <CnicUploadField
              accessToken={accessToken}
              ownerId={profile.id}
              docType={profileDraft.idDocType}
              documentOnFile={profile.idDocFileName ? { filename: profile.idDocFileName } : null}
              verificationStatus={profile.status ?? null}
              physicalVerification={profileDraft.physicalVerification}
              onPhysicalVerificationChange={(checked) => {
                setProfileField("physicalVerification", checked);
                if (checked) {
                  setProfileField("idDocAttachmentId", "");
                }
              }}
              onUploadPromise={(promise) => {
                pendingUploadPromiseRef.current = promise;
              }}
              onUploaded={(attId) => {
                setProfileField("physicalVerification", false);
                setProfileField("idDocAttachmentId", attId);
              }}
            />
            {fieldErrors.idDocAttachmentId && (
              <p className="field__error">{fieldErrors.idDocAttachmentId}</p>
            )}
          </div>

          {/* Minor Guardian Consent Fields */}
          {isMinorApplicant && (
            <GuardianConsentFields
              guardianName={profileDraft.guardianName}
              guardianContact={profileDraft.guardianContact}
              guardianConsent={profileDraft.guardianConsent}
              errors={{
                guardianName: fieldErrors.guardianName,
                guardianContact: fieldErrors.guardianContact,
                guardianConsent: fieldErrors.guardianConsent,
              }}
              onChange={(val: GuardianConsentValue) => {
                setProfileDraft((prev) => {
                  const next = {
                    ...prev,
                    guardianName: val.guardianName,
                    guardianContact: val.guardianContact,
                    guardianConsent: val.guardianConsent,
                  };
                  updateDraftLocally(answers, next);
                  return next;
                });
                if (fieldErrors.guardianName || fieldErrors.guardianContact || fieldErrors.guardianConsent) {
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.guardianName;
                    delete next.guardianContact;
                    delete next.guardianConsent;
                    return next;
                  });
                }
              }}
            />
          )}
        </div>
      )}

      {hasOrgChapters ? (
        <div className="mb-4">
          <fieldset className={fieldErrors.chapterAffiliated || fieldErrors.chapterAffiliation ? "has-error" : undefined}>
            <legend>{chapterPrompt} *</legend>
            <div className="checks">
              <label>
                <input
                  type="radio"
                  name="chapterAffiliated"
                  value="yes"
                  checked={chapterAffiliated === "yes"}
                  onChange={() => {
                    setChapterAffiliated("yes");
                    setFieldErrors((prev) => {
                      if (!prev.chapterAffiliated && !prev.chapterAffiliation) return prev;
                      const next = { ...prev };
                      delete next.chapterAffiliated;
                      delete next.chapterAffiliation;
                      return next;
                    });
                  }}
                />
                <span>Yes</span>
              </label>
              <label>
                <input
                  type="radio"
                  name="chapterAffiliated"
                  value="no"
                  checked={chapterAffiliated === "no"}
                  onChange={() => {
                    setChapterAffiliated("no");
                    setSelectedChapterId("");
                    setOtherChapterName("");
                    setFieldErrors((prev) => {
                      if (!prev.chapterAffiliated && !prev.chapterAffiliation && !prev.chapterId && !prev.otherChapterName) return prev;
                      const next = { ...prev };
                      delete next.chapterAffiliated;
                      delete next.chapterAffiliation;
                      delete next.chapterId;
                      delete next.otherChapterName;
                      return next;
                    });
                  }}
                />
                <span>No</span>
              </label>
            </div>
            {fieldErrors.chapterAffiliated && <p className="field__error">{fieldErrors.chapterAffiliated}</p>}
            {fieldErrors.chapterAffiliation && <p className="field__error">{fieldErrors.chapterAffiliation}</p>}
          </fieldset>

          {chapterAffiliated === "yes" && (
            <div className={`field mt-3 ${fieldErrors.chapterId ? "has-error" : ""}`}>
              <label htmlFor="a-chapter-select">Which chapter? *</label>
              <CustomSelect
                id="a-chapter-select"
                ariaLabel="Which chapter?"
                value={selectedChapterId}
                options={[
                  ...resolvedOrgChapters.map((c) => ({ value: c.id, label: c.name })),
                  { value: "__other__", label: "Other" },
                ]}
                onChange={(val) => {
                  setSelectedChapterId(val);
                  if (val !== "__other__") setOtherChapterName("");
                  setFieldErrors((prev) => {
                    if (!prev.chapterId && !prev.otherChapterName && !prev.chapterAffiliation) return prev;
                    const next = { ...prev };
                    delete next.chapterId;
                    delete next.otherChapterName;
                    delete next.chapterAffiliation;
                    return next;
                  });
                }}
                placeholder="Select chapter…"
                required
                error={Boolean(fieldErrors.chapterId)}
              />
              {fieldErrors.chapterId && <p className="field__error">{fieldErrors.chapterId}</p>}
            </div>
          )}

          {chapterAffiliated === "yes" && selectedChapterId === "__other__" && (
            <div className={`field mt-3 ${fieldErrors.otherChapterName ? "has-error" : ""}`}>
              <label htmlFor="a-chapter-other">Chapter name *</label>
              <input
                id="a-chapter-other"
                type="text"
                value={otherChapterName}
                onChange={(e) => {
                  setOtherChapterName(e.target.value);
                  setFieldErrors((prev) => {
                    if (!prev.otherChapterName && !prev.chapterAffiliation) return prev;
                    const next = { ...prev };
                    delete next.otherChapterName;
                    delete next.chapterAffiliation;
                    return next;
                  });
                }}
                placeholder="Enter your chapter name"
              />
              {fieldErrors.otherChapterName && <p className="field__error">{fieldErrors.otherChapterName}</p>}
            </div>
          )}
        </div>
      ) : fieldErrors.chapterAffiliation ? (
        <div className="mb-4 field has-error">
          <p className="field__error">{fieldErrors.chapterAffiliation}</p>
        </div>
      ) : null}

      {/* Dynamic Opportunity Form Questions — filter out legacy 'consent' checkbox (handled by fixed checkbox below) */}
      {form.fields.filter((f) => f.id !== "consent").length === 0 && (
        <p className="hint">This opportunity has no extra questions — just confirm below and submit.</p>
      )}

      {form.fields.filter((f) => f.id !== "consent").map((field) => (
        <ApplyField
          key={field.id}
          field={field}
          value={answers[field.id]}
          error={fieldErrors[field.id]}
          onChange={(v) => setAnswer(field.id, v)}
          onToggle={(v) => toggleInArray(field.id, v)}
          onFiles={(files) => setFilesByField((p) => ({ ...p, [field.id]: files }))}
          fileNames={(filesByField[field.id] ?? []).map((f) => f.name)}
        />
      ))}

      <div className={fieldErrors.confirmed ? "has-error" : undefined} style={{ margin: "1rem 0" }}>
        <label className="checkline" style={{ cursor: "pointer" }}>
          <input
            type="checkbox"
            required
            checked={confirmed}
            onChange={(e) => {
              setConfirmed(e.target.checked);
              if (fieldErrors.confirmed) {
                setFieldErrors((prev) => {
                  const n = { ...prev };
                  delete n.confirmed;
                  return n;
                });
              }
            }}
            style={{ marginTop: "2px" }}
          />
          <span>I confirm my details are accurate and I meet the eligibility criteria.</span>
        </label>
        {fieldErrors.confirmed && (
          <p className="field__error" style={{ marginTop: "0.25rem" }}>
            {fieldErrors.confirmed}
          </p>
        )}
      </div>

      {summaryCard && (
        <div className="apply-summary-mobile pane__aside" style={{ marginBottom: "1.25rem" }}>
          {summaryCard}
        </div>
      )}

      {children}

      {/* Form Actions: Submit & Save Draft */}
      <div className="flex flex-col sm:flex-row gap-3 pt-3 w-full">
        <button
          type="submit"
          disabled={submitting || savingDraft}
          className="btn btn--primary flex-[2] min-w-[200px] py-3 text-base justify-center font-medium"
          id="applySubmit"
        >
          {submitting ? "Submitting application…" : "Submit application"}
        </button>

        <button
          type="button"
          disabled={submitting || savingDraft}
          onClick={handleSaveDraft}
          className="btn btn--ghost flex-1 sm:min-w-[160px] py-3 text-base justify-center"
          id="applySaveDraft"
        >
          {savingDraft ? "Saving draft…" : "Save draft"}
        </button>
      </div>
    </form>
  );
});

function ApplyField({
  field,
  value,
  error,
  onChange,
  onToggle,
  onFiles,
  fileNames,
}: {
  field: FieldDef;
  value: AnswerValue;
  error?: string;
  onChange: (v: AnswerValue) => void;
  onToggle: (v: string) => void;
  onFiles: (files: File[]) => void;
  fileNames: string[];
}) {
  const labelNode = (
    <>
      {field.label}
      {field.required ? " *" : ""}
    </>
  );
  const help = field.help ? <p className="hint">{field.help}</p> : null;
  const err = error ? <p className="field__error">{error}</p> : null;
  const cls = `field${error ? " has-error" : ""}`;

  switch (field.type) {
    case "long_text":
      return (
        <div className={cls}>
          <label htmlFor={`f-${field.id}`}>{labelNode}</label>
          <textarea
            id={`f-${field.id}`}
            rows={3}
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value)}
          />
          {help}
          {err}
        </div>
      );
    case "select":
      return (
        <div className={cls}>
          <label htmlFor={`f-${field.id}`}>{labelNode}</label>
          <CustomSelect
            id={`f-${field.id}`}
            value={String(value ?? "")}
            options={field.options ?? []}
            onChange={(val) => onChange(val)}
            required={field.required}
            error={Boolean(error)}
            placeholder="Choose one…"
            ariaLabel={field.label}
          />
          {help}
          {err}
        </div>
      );
    case "radio":
      return (
        <fieldset className={error ? "has-error" : undefined}>
          <legend>{labelNode}</legend>
          <div className="checks">
            {(field.options ?? []).map((o) => (
              <label key={o.value}>
                <input
                  type="radio"
                  name={`f-${field.id}`}
                  value={o.value}
                  checked={value === o.value}
                  onChange={() => onChange(o.value)}
                />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
          {help}
          {err}
        </fieldset>
      );
    case "multiselect": {
      const arr = Array.isArray(value) ? value : [];
      return (
        <fieldset className={error ? "has-error" : undefined}>
          <legend>{labelNode}</legend>
          <div className="checks checks--inline">
            {(field.options ?? []).map((o) => (
              <label key={o.value}>
                <input type="checkbox" checked={arr.includes(o.value)} onChange={() => onToggle(o.value)} />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
          {help}
          {err}
        </fieldset>
      );
    }
    case "checkbox":
      return (
        <div>
          <label className="checkline" style={{ margin: ".25rem 0 1rem" }}>
            <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
            <span>{labelNode}</span>
          </label>
          {help}
          {err}
        </div>
      );
    case "file":
      return (
        <div className={cls}>
          <label htmlFor={`f-${field.id}`}>{labelNode}</label>
          <label className="upload">
            <input
              id={`f-${field.id}`}
              type="file"
              multiple={(field.maxFiles ?? 1) > 1}
              accept={(field.accept ?? []).join(",") || undefined}
              onChange={(e) => onFiles(e.target.files ? Array.from(e.target.files) : [])}
            />
            <span className="upload__btn">Choose file{(field.maxFiles ?? 1) > 1 ? "s" : ""}</span>
            <span className="upload__name" data-empty="No file selected">
              {fileNames.length > 0 ? fileNames.join(", ") : "No file selected"}
            </span>
          </label>
          {help ?? (
            <p className="hint">
              {(field.accept ?? ["PDF or image"]).join(", ")}
              {field.maxSizeMB ? ` · up to ${field.maxSizeMB} MB` : ""}
              {(field.maxFiles ?? 1) > 1 ? ` · up to ${field.maxFiles} files` : ""}
            </p>
          )}
          {err}
        </div>
      );
    default: {
      const inputType =
        field.type === "email" ? "email" :
        field.type === "phone" ? "tel" :
        field.type === "url" ? "url" :
        field.type === "number" ? "number" :
        field.type === "date" ? "date" : "text";
      return (
        <div className={cls}>
          <label htmlFor={`f-${field.id}`}>{labelNode}</label>
          <input
            id={`f-${field.id}`}
            type={inputType}
            inputMode={field.type === "phone" ? "tel" : undefined}
            value={String(value ?? "")}
            placeholder={field.type === "url" ? "https://" : undefined}
            onChange={(e) => onChange(e.target.value)}
          />
          {help}
          {err}
        </div>
      );
    }
  }
}
