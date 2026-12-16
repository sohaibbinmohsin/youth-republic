"use client";

import { describeApiError } from "@/lib/registrationErrors";
import { useState, useEffect, useRef } from "react";
import { CustomSelect } from "@/components/CustomSelect";

import { registerVolunteer, ValidationError, type RegisterVolunteerPayload } from "@/lib/edgeFunctions";
import { getBrowserSupabaseClient } from "@/lib/supabase/browserClient";
import { getOAuthAvatarUrl } from "@/lib/oauthAvatar";
import { isMinor } from "@/lib/ageUtils";
import { formatPhoneNumber } from "@/lib/phoneUtils";
import { formatCnic, isValidCnic } from "@/lib/cnicUtils";
import {
  CITIES,
  FIXED_COUNTRY,
  findCanonicalCity,
  findInstitutionByLabel,
  getProvinceForCity,
} from "@/lib/formDatasets";
import { GuardianConsentFields, type GuardianConsentValue } from "./GuardianConsentFields";
import { DateOfBirthInput } from "./DateOfBirthInput";
import { AutocompleteInput } from "./AutocompleteInput";
import {
  InstitutionBranchFields,
  validateInstitutionSelection,
} from "./InstitutionBranchFields";
import { CnicUploadField } from "./CnicUploadField";
import { OfficialDocumentHint } from "./OfficialDocumentHint";

type InitialFormKeys =
  | "fullName"
  | "email"
  | "phone"
  | "dob"
  | "gender"
  | "city"
  | "province"
  | "country"
  | "institution"
  | "institutionBranch"
  | "degreeProgram"
  | "idDocType"
  | "idDocNumber"
  | "idDocAttachmentId"
  | "emergencyContactName"
  | "emergencyContactPhone";

const initialForm: Record<InitialFormKeys, string> = {
  fullName: "",
  email: "",
  phone: "",
  dob: "",
  gender: "",
  city: "",
  province: "",
  country: FIXED_COUNTRY,
  institution: "",
  institutionBranch: "",
  degreeProgram: "",
  idDocType: "cnic",
  idDocNumber: "",
  idDocAttachmentId: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
};

export function RegisterForm({
  accessToken,
  email,
  initialFullName = "",
  initialPhone = "",
  initialCity = "",
  initialInstitution = "",
  initialInstitutionBranch = "",
  showCnicUpload = false,
  emailVerified = true,
  submitLabel,
  onSuccess,
  onSkip,
}: {
  accessToken: string;
  email: string;
  initialFullName?: string;
  initialPhone?: string;
  initialCity?: string;
  initialInstitution?: string;
  initialInstitutionBranch?: string;
  initialCountry?: string;
  showCnicUpload?: boolean;
  emailVerified?: boolean;
  submitLabel?: string;
  onSuccess?: () => void;
  onSkip?: () => void;
}) {
  const initialCanonicalCity = findCanonicalCity(initialCity);
  const [form, setForm] = useState({
    ...initialForm,
    email: email || "",
    fullName: initialFullName || "",
    phone: initialPhone || "",
    city: initialCanonicalCity?.label || "",
    province: initialCanonicalCity?.secondary || "",
    country: FIXED_COUNTRY,
    institution: initialInstitution || "",
    institutionBranch: initialInstitutionBranch || "",
  });

  const [isOtherInstitution, setIsOtherInstitution] = useState(
    Boolean(initialInstitution.trim() && !findInstitutionByLabel(initialInstitution)),
  );
  const [isOtherBranch, setIsOtherBranch] = useState(false);

  useEffect(() => {
    const matchedCity = findCanonicalCity(initialCity);
    setForm((prev) => ({
      ...prev,
      email: email || prev.email,
      fullName: initialFullName || prev.fullName,
      phone: initialPhone || prev.phone,
      city: matchedCity?.label || prev.city,
      province: matchedCity?.secondary || prev.province,
      country: FIXED_COUNTRY,
      institution: initialInstitution || prev.institution,
      institutionBranch: initialInstitutionBranch || prev.institutionBranch,
    }));
  }, [email, initialFullName, initialPhone, initialCity, initialInstitution, initialInstitutionBranch]);

  const [guardian, setGuardian] = useState<GuardianConsentValue>({
    guardianName: "",
    guardianContact: "",
    guardianConsent: false,
  });

  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [physicalVerification, setPhysicalVerification] = useState(false);

  const minor = form.dob !== "" && isMinor(form.dob);
  const showGuardianFields = minor;

  // When switching between adult and minor DOB:
  // - Entering minor DOB defaults to b_form only if the user hasn't picked a doc number yet on the default cnic
  // - Switching back to adult DOB resets b_form to cnic and clears any stale guardian errors
  const prevMinorRef = useRef(minor);
  useEffect(() => {
    const wasMinor = prevMinorRef.current;
    prevMinorRef.current = minor;

    if (minor && !wasMinor) {
      setForm((prev) =>
        prev.idDocType === "cnic" && !prev.idDocNumber.trim()
          ? { ...prev, idDocType: "b_form" }
          : prev,
      );
    } else if (!minor) {
      setForm((prev) => (prev.idDocType === "b_form" ? { ...prev, idDocType: "cnic" } : prev));
      setFieldErrors((prev) => {
        if (!prev.guardianName && !prev.guardianContact && !prev.guardianConsent) return prev;
        const next = { ...prev };
        delete next.guardianName;
        delete next.guardianContact;
        delete next.guardianConsent;
        return next;
      });
    }
  }, [minor]);

  function clearFieldError(key: string) {
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (validationError) {
      setValidationError(null);
    }
  }

  function updateField<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
    clearFieldError(key);
  }

  function handleCityChange(val: string) {
    const matched = findCanonicalCity(val);
    setForm((prev) => ({
      ...prev,
      city: val,
      province: matched ? matched.secondary ?? "" : "",
      country: FIXED_COUNTRY,
    }));
    clearFieldError("city");
    if (matched) {
      clearFieldError("province");
    }
  }

  function validate(resolvedAttachmentIdOverride?: string): {
    isValid: boolean;
    errors: Record<string, string>;
    missingLabels: string[];
  } {
    const errors: Record<string, string> = {};
    const missingLabels: string[] = [];

    const checkRequired = (key: keyof typeof form, label: string) => {
      if (!form[key] || form[key].trim() === "") {
        errors[key] = `${label} is required`;
        missingLabels.push(label);
      }
    };

    checkRequired("fullName", "Full name");
    checkRequired("phone", "Phone");
    checkRequired("emergencyContactName", "Emergency contact name");
    checkRequired("emergencyContactPhone", "Emergency contact phone");
    checkRequired("dob", "Date of birth");
    checkRequired("gender", "Gender");

    const instCheck = validateInstitutionSelection(
      form.institution,
      form.institutionBranch,
      isOtherInstitution,
      isOtherBranch,
    );
    if (instCheck.institutionError) {
      errors.institution = instCheck.institutionError;
      missingLabels.push("Institution");
    }
    if (instCheck.branchError) {
      errors.institutionBranch = instCheck.branchError;
      missingLabels.push("Branch / Campus");
    }

    const matchedCity = findCanonicalCity(form.city);
    if (!form.city || form.city.trim() === "") {
      errors.city = "City is required";
      missingLabels.push("City");
    } else if (!matchedCity) {
      errors.city = "Please select a city from the list";
      missingLabels.push("City");
    }

    checkRequired("degreeProgram", "Degree program");

    if (minor) {
      if (!guardian.guardianName.trim()) {
        errors.guardianName = "Guardian name is required";
        missingLabels.push("Guardian name");
      }
      if (!guardian.guardianContact.trim()) {
        errors.guardianContact = "Guardian contact is required";
        missingLabels.push("Guardian contact");
      }
      if (!guardian.guardianConsent) {
        errors.guardianConsent = "Guardian consent is required for volunteers under 18";
        missingLabels.push("Guardian consent");
      }
    }

    if (showCnicUpload) {
      if (!minor && form.idDocType === "b_form") {
        errors.idDocType = "B-Form is only allowed for volunteers under 18";
        missingLabels.push("Document type");
      }
      const docLabel =
        form.idDocType === "passport"
          ? "Passport number"
          : form.idDocType === "b_form"
          ? "B-Form number"
          : "CNIC number";
      if (!form.idDocNumber || form.idDocNumber.trim() === "") {
        errors.idDocNumber = `${docLabel} is required`;
        missingLabels.push(docLabel);
      } else if (
        (form.idDocType === "cnic" || form.idDocType === "b_form") &&
        !isValidCnic(form.idDocNumber)
      ) {
        errors.idDocNumber = "Must be a 13-digit number (XXXXX-XXXXXXX-X)";
        missingLabels.push(docLabel);
      }

      const effectiveAttachmentId = (resolvedAttachmentIdOverride ?? form.idDocAttachmentId).trim();
      if (!effectiveAttachmentId && !physicalVerification) {
        errors.idDocAttachmentId =
          form.idDocType === "passport"
            ? "Please upload your Passport scan or photo, or select in-person verification"
            : form.idDocType === "b_form"
            ? "Please upload your B-Form document scan, or select in-person verification"
            : "Please upload your CNIC document scan, or select in-person verification";
        missingLabels.push("Identity verification");
      }
    }

    return {
      isValid: Object.keys(errors).length === 0,
      errors,
      missingLabels,
    };
  }

  const scrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pendingUploadPromiseRef = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, []);

  function scrollToFirstError(errorsMap?: Record<string, string>) {
    if (typeof window === "undefined") return;
    if (scrollTimeoutRef.current) {
      clearTimeout(scrollTimeoutRef.current);
    }
    scrollTimeoutRef.current = setTimeout(() => {
      // 1. Look for the top-most error field/element in the DOM (field errors before alert banner)
      const errorEl =
        document.querySelector<HTMLElement>(".has-error, .input-error, .field__error") ??
        document.querySelector<HTMLElement>("[role='alert']");
      if (errorEl) {
        if (typeof errorEl.scrollIntoView === "function") {
          try {
            errorEl.scrollIntoView({ behavior: "smooth", block: "center" });
            const input = errorEl.matches("input,select,textarea,button")
              ? errorEl
              : errorEl.querySelector<HTMLElement>("input,select,textarea,button");
            input?.focus({ preventScroll: true });
          } catch {
            // Ignore scroll errors
          }
        }
        return;
      }

      // 2. Fallback: check elements by ID in logical form order
      if (errorsMap) {
        const order = [
          "fullName", "phone", "email", "dob", "gender", "institution", "institutionBranch",
          "city", "province", "country", "degreeProgram",
          "emergencyContactName", "emergencyContactPhone", "guardianName",
          "guardianContact", "guardianConsent", "idDocNumber", "idDocType", "idDocAttachmentId"
        ];
        for (const key of order) {
          if (errorsMap[key]) {
            const el = document.getElementById(key) || document.querySelector(`[name="${key}"]`);
            if (el) {
              if (typeof el.scrollIntoView === "function") {
                try {
                  el.scrollIntoView({ behavior: "smooth", block: "center" });
                } catch {
                  // Ignore scroll errors
                }
              }
              break;
            }
          }
        }
      }
    }, 0);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setValidationError(null);
    setSubmitting(true);

    let saved = false;
    try {
      // If a document upload is currently in flight, wait briefly for it before validating
      let resolvedAttachmentId = form.idDocAttachmentId.trim() || undefined;
      if (!resolvedAttachmentId && !physicalVerification && pendingUploadPromiseRef.current) {
        try {
          const uploadedId = await Promise.race([
            pendingUploadPromiseRef.current,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
          ]);
          if (uploadedId) {
            resolvedAttachmentId = uploadedId;
          }
        } catch {
          // Upload failure is handled by validation below
        }
      }

      const { isValid, errors, missingLabels } = validate(resolvedAttachmentId);
      if (!isValid) {
        setFieldErrors(errors);
        setValidationError(`Please fill in: ${missingLabels.join(", ")}`);
        setSubmitting(false);
        scrollToFirstError(errors);
        return;
      }

      const canonicalCity = findCanonicalCity(form.city);
      const resolvedCity = canonicalCity?.label ?? form.city.trim();
      const resolvedProvince = canonicalCity?.secondary ?? getProvinceForCity(resolvedCity);

      const emergencyName = form.emergencyContactName.trim();
      const emergencyPhone = form.emergencyContactPhone.trim();
      const trimmedBranch = form.institutionBranch.trim();
      let oauthAvatar: string | null = null;
      try {
        const { data: sessionData } = await getBrowserSupabaseClient().auth.getSession();
        oauthAvatar = getOAuthAvatarUrl(sessionData?.session?.user);
      } catch {
        oauthAvatar = null;
      }

      const payload: RegisterVolunteerPayload = {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        dob: form.dob.trim(),
        gender: form.gender.trim(),
        city: resolvedCity,
        province: resolvedProvince,
        country: FIXED_COUNTRY,
        institution: form.institution.trim(),
        ...(trimmedBranch ? { institutionBranch: trimmedBranch } : {}),
        degreeProgram: form.degreeProgram.trim(),
        idDocType: (form.idDocType as "cnic" | "b_form" | "passport") || (minor ? "b_form" : "cnic"),
        idDocNumber: form.idDocNumber.trim() || undefined,
        idDocAttachmentId: resolvedAttachmentId,
        ...(showCnicUpload
          ? { physicalVerification: Boolean(physicalVerification && !resolvedAttachmentId) }
          : {}),
        emergencyContact: { name: emergencyName, phone: emergencyPhone },
        ...(oauthAvatar ? { profilePictureUrl: oauthAvatar } : {}),
        ...(showGuardianFields
          ? {
              guardianName: guardian.guardianName.trim(),
              guardianContact: guardian.guardianContact.trim(),
              guardianConsent: guardian.guardianConsent,
            }
          : {}),
      };

      await registerVolunteer(payload, accessToken);
      saved = true;
    } catch (err) {
      if (err instanceof ValidationError && Object.keys(err.fieldErrors ?? {}).length > 0) {
        setFieldErrors(err.fieldErrors);
        setError("Please fix the highlighted fields.");
        scrollToFirstError(err.fieldErrors);
      } else {
        const message = err instanceof Error ? err.message : "unknown_error";
        const errMap: Record<string, string> = {};
        if (message === "id_doc_attachment_required") {
          errMap.idDocAttachmentId =
            form.idDocType === "passport"
              ? "Please upload your Passport scan or photo"
              : form.idDocType === "b_form"
              ? "Please upload your B-Form document scan"
              : "Please upload your CNIC document scan";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        } else if (message === "b_form_required_for_minor") {
          errMap.idDocType = "Minors under 18 must select B-Form document type";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        } else if (message === "b_form_not_allowed_for_adult") {
          errMap.idDocType = "B-Form is only allowed for volunteers 18 years or younger.";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        } else if (message === "id_doc_already_registered") {
          errMap.idDocNumber = "This identification number is already registered with another account.";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        } else if (message === "phone_already_registered") {
          errMap.phone = "This phone number is already registered with another account.";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        } else if (message === "email_already_registered") {
          errMap.email = "This email address is already registered with another account.";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        } else if (message === "minor_consent_required") {
          errMap.guardianConsent = "Guardian consent is mandatory for volunteers 18 years or younger";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        } else if (message === "invalid_city") {
          errMap.city = "Please select a city from the list";
          setFieldErrors((prev) => ({
            ...prev,
            ...errMap,
          }));
        }
        const friendly = describeApiError(message);
        setError(
          Object.keys(errMap).length > 0
            ? "Please fix the highlighted fields."
            : friendly.message,
        );
        scrollToFirstError(errMap);
      }
    } finally {
      setSubmitting(false);
    }
    if (saved) onSuccess?.();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="profile-details-form">
      {validationError && (
        <div
          className="notice"
          style={{ background: "var(--st-neg-bg)", color: "var(--st-neg-fg)", marginBottom: "1rem" }}
          role="alert"
        >
          {validationError}
        </div>
      )}
      {error && (
        <div
          className="notice"
          style={{ background: "var(--st-neg-bg)", color: "var(--st-neg-fg)", marginBottom: "1rem" }}
          role="alert"
        >
          {error}
        </div>
      )}

      <div className="grid-2">
        <div className={`field ${fieldErrors.fullName ? "has-error" : ""}`}>
          <label htmlFor="fullName">Full name</label>
          <input
            id="fullName"
            required
            value={form.fullName}
            onChange={(e) => updateField("fullName", e.target.value)}
            placeholder="e.g. Ayesha Khan"
            className={fieldErrors.fullName ? "input-error" : ""}
          />
          <OfficialDocumentHint />
          {fieldErrors.fullName && <p className="field__error" role="alert">{fieldErrors.fullName}</p>}
        </div>

        <div className={`field ${fieldErrors.phone ? "has-error" : ""}`}>
          <label htmlFor="phone">Phone</label>
          <input
            id="phone"
            inputMode="tel"
            required
            value={form.phone}
            onChange={(e) => updateField("phone", formatPhoneNumber(e.target.value))}
            placeholder="0300 1234567"
            className={fieldErrors.phone ? "input-error" : ""}
          />
          {fieldErrors.phone && <p className="field__error" role="alert">{fieldErrors.phone}</p>}
        </div>
      </div>

      <div className={`field ${fieldErrors.email ? "has-error" : ""}`}>
        <div className="flex items-center justify-between mb-1">
          <label htmlFor="email" className="mb-0">Email</label>
          <span className={`pill ${emailVerified ? "pill--pos" : "pill--pend"} text-[0.7rem] py-0.5 px-2`}>
            {emailVerified ? "Verified" : "Unverified"}
          </span>
        </div>
        <input id="email" type="email" required readOnly value={form.email} />
        <p className="hint">This address is confirmed from your account and cannot be changed here.</p>
        {fieldErrors.email && <p className="field__error" role="alert">{fieldErrors.email}</p>}
      </div>

      <div className="grid-2">
        <div className={`field ${fieldErrors.dob ? "has-error" : ""}`}>
          <label htmlFor="dob">Date of birth</label>
          <DateOfBirthInput
            id="dob"
            required
            value={form.dob}
            onChange={(val) => updateField("dob", val)}
          />
          <OfficialDocumentHint />
          {fieldErrors.dob && <p className="field__error" role="alert">{fieldErrors.dob}</p>}
        </div>

        <div className={`field ${fieldErrors.gender ? "has-error" : ""}`}>
          <label htmlFor="gender">Gender</label>
          <CustomSelect
            id="gender"
            name="gender"
            required={true}
            placeholder="Select gender…"
            value={form.gender}
            onChange={(val: string) => updateField("gender", val)}
            error={!!fieldErrors.gender}
            options={[
              { value: "female", label: "Female" },
              { value: "male", label: "Male" },
              { value: "other", label: "Other" },
              { value: "prefer_not_to_say", label: "Prefer not to say" },
            ]}
          />
          {fieldErrors.gender && <p className="field__error" role="alert">{fieldErrors.gender}</p>}
        </div>
      </div>

      <div className="grid-2">
        <InstitutionBranchFields
          id="institution"
          institution={form.institution}
          institutionBranch={form.institutionBranch}
          institutionError={fieldErrors.institution}
          branchError={fieldErrors.institutionBranch}
          onClearError={(field) => clearFieldError(field)}
          onChange={(next) => {
            setForm((prev) => ({
              ...prev,
              institution: next.institution,
              institutionBranch: next.institutionBranch,
            }));
            setIsOtherInstitution(next.isOtherInstitution);
            setIsOtherBranch(next.isOtherBranch);
          }}
        />
      </div>

      <div className="grid-3">
        <div className={`field ${fieldErrors.city ? "has-error" : ""}`}>
          <label htmlFor="city">City</label>
          <AutocompleteInput
            id="city"
            required
            strict
            showDefaultSuggestions
            value={form.city}
            onChange={handleCityChange}
            onSelectItem={(item) => {
              setForm((prev) => ({
                ...prev,
                city: item.label,
                province: item.secondary ?? getProvinceForCity(item.label),
                country: FIXED_COUNTRY,
              }));
              clearFieldError("city");
              clearFieldError("province");
            }}
            onInvalidBlur={() => {
              setFieldErrors((prev) => ({
                ...prev,
                city: "Please select a city from the list",
              }));
            }}
            dataset={CITIES}
            emptyMessage="No matching city found. Please select from the list."
            placeholder="Search and select city…"
            hasError={Boolean(fieldErrors.city)}
          />
          {fieldErrors.city && <p className="field__error" role="alert">{fieldErrors.city}</p>}
        </div>

        <div className={`field ${fieldErrors.province ? "has-error" : ""}`}>
          <label htmlFor="province">Province</label>
          <input
            id="province"
            name="province"
            type="text"
            required
            readOnly
            value={form.province}
            placeholder="Auto-filled from city"
            className="input-readonly"
          />
          {fieldErrors.province && <p className="field__error" role="alert">{fieldErrors.province}</p>}
        </div>

        <div className={`field ${fieldErrors.country ? "has-error" : ""}`}>
          <label htmlFor="country">Country</label>
          <input
            id="country"
            name="country"
            type="text"
            required
            readOnly
            value={FIXED_COUNTRY}
            className="input-readonly"
          />
          {fieldErrors.country && <p className="field__error" role="alert">{fieldErrors.country}</p>}
        </div>
      </div>

      <div className={`field ${fieldErrors.degreeProgram ? "has-error" : ""}`}>
        <label htmlFor="degreeProgram">Degree program</label>
        <input
          id="degreeProgram"
          required
          value={form.degreeProgram}
          onChange={(e) => updateField("degreeProgram", e.target.value)}
          placeholder="e.g. O-Levels, A-Levels, FSc, BS Computer Science"
          className={fieldErrors.degreeProgram ? "input-error" : ""}
        />
        {fieldErrors.degreeProgram && <p className="field__error" role="alert">{fieldErrors.degreeProgram}</p>}
      </div>

      <div className="grid-2">
        <div className={`field ${fieldErrors.emergencyContactName ? "has-error" : ""}`}>
          <label htmlFor="emergencyContactName">Emergency contact name</label>
          <input
            id="emergencyContactName"
            required
            value={form.emergencyContactName}
            onChange={(e) => updateField("emergencyContactName", e.target.value)}
            placeholder="Contact name"
            className={fieldErrors.emergencyContactName ? "input-error" : ""}
          />
          {fieldErrors.emergencyContactName && (
            <p className="field__error" role="alert">{fieldErrors.emergencyContactName}</p>
          )}
        </div>
        <div className={`field ${fieldErrors.emergencyContactPhone ? "has-error" : ""}`}>
          <label htmlFor="emergencyContactPhone">Emergency contact phone</label>
          <input
            id="emergencyContactPhone"
            inputMode="tel"
            required
            value={form.emergencyContactPhone}
            onChange={(e) => updateField("emergencyContactPhone", formatPhoneNumber(e.target.value))}
            placeholder="0300 1234567"
            className={fieldErrors.emergencyContactPhone ? "input-error" : ""}
          />
          {fieldErrors.emergencyContactPhone && (
            <p className="field__error" role="alert">{fieldErrors.emergencyContactPhone}</p>
          )}
        </div>
      </div>

      {showGuardianFields && (
        <GuardianConsentFields
          guardianName={guardian.guardianName}
          guardianContact={guardian.guardianContact}
          guardianConsent={guardian.guardianConsent}
          errors={{
            guardianName: fieldErrors.guardianName,
            guardianContact: fieldErrors.guardianContact,
            guardianConsent: fieldErrors.guardianConsent,
          }}
          onChange={(newVal) => {
            setGuardian(newVal);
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

      {showCnicUpload && (
        <div
          className="cnic-card"
          style={{
            marginTop: "1.25rem",
            background: "var(--bg-2)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-card)",
            padding: "1.25rem",
          }}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
            <div>
              <h4 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 600, color: "var(--ink)" }}>
                Identity Details &amp; Document
              </h4>
              <p style={{ margin: "0.2rem 0 0", fontSize: "0.8rem", color: "var(--ink-2)" }}>
                Enter your identification number. You can upload your document now or verify in person later.
              </p>
            </div>
            {form.idDocAttachmentId ? (
              <span className="pill pill--pos text-[0.7rem] py-0.5 px-2">Document Attached</span>
            ) : physicalVerification ? (
              <span className="pill pill--pend text-[0.7rem] py-0.5 px-2">In-Person Selected</span>
            ) : (
              <span className="pill pill--pend text-[0.7rem] py-0.5 px-2">Verification Document</span>
            )}
          </div>

          <div className="grid-2" style={{ marginBottom: "1rem" }}>
            <div className={`field ${fieldErrors.idDocType ? "has-error" : ""}`} style={{ marginBottom: 0 }}>
              <label htmlFor="idDocType">Document type</label>
              <CustomSelect
                id="idDocType"
                ariaLabel="Document type"
                value={form.idDocType}
                onChange={(val: string) => {
                  const nextType = val as "cnic" | "b_form" | "passport";
                  updateField("idDocType", nextType);
                  if (nextType === "cnic" || nextType === "b_form") {
                    updateField("idDocNumber", formatCnic(form.idDocNumber));
                  }
                }}
                error={!!fieldErrors.idDocType}
                options={
                  minor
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
              {fieldErrors.idDocType && (
                <p className="field__error" role="alert">{fieldErrors.idDocType}</p>
              )}
            </div>

            <div className={`field ${fieldErrors.idDocNumber ? "has-error" : ""}`} style={{ marginBottom: 0 }}>
              <label htmlFor="idDocNumber">
                {form.idDocType === "passport"
                  ? "Passport number"
                  : form.idDocType === "b_form"
                  ? "B-Form number"
                  : "CNIC number"}
              </label>
              <input
                id="idDocNumber"
                type="text"
                required={showCnicUpload}
                inputMode={form.idDocType === "passport" ? "text" : "numeric"}
                value={form.idDocNumber}
                onChange={(e) => {
                  const val =
                    form.idDocType === "passport"
                      ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15)
                      : formatCnic(e.target.value);
                  updateField("idDocNumber", val);
                }}
                placeholder={form.idDocType === "passport" ? "e.g. AB1234567" : "e.g. 35202-1234567-1"}
                className={fieldErrors.idDocNumber ? "input-error" : ""}
              />
              <OfficialDocumentHint />
              {fieldErrors.idDocNumber && (
                <p className="field__error" role="alert">{fieldErrors.idDocNumber}</p>
              )}
            </div>
          </div>

          <div className={fieldErrors.idDocAttachmentId ? "field has-error" : ""} style={{ marginBottom: 0 }}>
            <CnicUploadField
              accessToken={accessToken}
              docType={form.idDocType}
              physicalVerification={physicalVerification}
              onPhysicalVerificationChange={(checked) => {
                setPhysicalVerification(checked);
                if (checked) {
                  updateField("idDocAttachmentId", "");
                }
                if (fieldErrors.idDocAttachmentId) {
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.idDocAttachmentId;
                    return next;
                  });
                }
                if (validationError) setValidationError(null);
              }}
              onUploadPromise={(promise) => {
                pendingUploadPromiseRef.current = promise;
              }}
              onUploaded={(attachmentId) => {
                setPhysicalVerification(false);
                updateField("idDocAttachmentId", attachmentId);
                if (fieldErrors.idDocAttachmentId) {
                  setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.idDocAttachmentId;
                    return next;
                  });
                }
              }}
            />
            {fieldErrors.idDocAttachmentId && (
              <p className="field__error" role="alert" style={{ marginTop: "0.5rem" }}>
                {fieldErrors.idDocAttachmentId}
              </p>
            )}
          </div>
        </div>
      )}

      <div
        className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center sm:justify-end gap-3 w-full"
        style={{ marginTop: "1.5rem" }}
      >
        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="btn btn--ghost w-full sm:w-auto"
            aria-label="Skip for now"
          >
            Skip for now
          </button>
        )}

        <button
          type="submit"
          aria-label={submitLabel || "Save details"}
          disabled={submitting}
          className="btn btn--primary w-full sm:w-auto"
        >
          {submitting ? "Saving details..." : submitLabel || "Save & build portfolio"}
        </button>
      </div>
    </form>
  );
}
