/**
 * Maps register-volunteer / profile API error codes to a field error (if the
 * error belongs to a specific input) and a human-readable banner message.
 */
export interface FriendlyApiError {
  fieldErrors: Record<string, string>;
  message: string;
}

const MAP: Record<string, { field?: string; message: string }> = {
  id_doc_already_registered: {
    field: "idDocNumber",
    message: "This identification number is already registered with another account.",
  },
  phone_already_registered: {
    field: "phone",
    message: "This phone number is already registered with another account.",
  },
  email_already_registered: {
    field: "email",
    message: "This email address is already registered with another account.",
  },
  volunteer_profile_exists: {
    message: "A volunteer profile already exists for your account. Please refresh the page and try again.",
  },
  id_doc_attachment_required: {
    field: "idDocAttachmentId",
    message: "Please upload a scan or photo of your identification document.",
  },
  minor_consent_required: {
    field: "guardianConsent",
    message: "Guardian consent is mandatory for volunteers under 18.",
  },
  b_form_not_allowed_for_adult: {
    field: "idDocType",
    message: "B-Form is only allowed for volunteers under 18.",
  },
  b_form_required_for_minor: {
    field: "idDocType",
    message: "Volunteers under 18 must select B-Form as the document type.",
  },
  already_applied: {
    message: "You have already applied to this opportunity. Each volunteer can only apply once.",
  },
  already_selected: {
    message: "You have already been selected for this opportunity. Each volunteer can only apply once.",
  },
  already_rejected: {
    message: "Your previous application for this opportunity was not selected. Each volunteer can only apply once.",
  },
  already_withdrawn: {
    message: "You have already applied to and withdrawn from this opportunity. Each volunteer can only apply once.",
  },
  already_waitlisted: {
    message: "You are already on the waitlist for this opportunity. Each volunteer can only apply once.",
  },
  opportunity_unavailable: { message: "This opportunity is no longer accepting applications." },
  id_doc_required: {
    field: "idDocNumber",
    message: "Please add your identification document number to your profile before applying.",
  },
  emergency_contact_required: {
    field: "emergencyContactName",
    message: "Please provide an emergency contact before applying.",
  },
  rate_limited: { message: "Too many attempts. Please wait a moment and try again." },
  unauthorized: { message: "Your session has expired. Please sign in again." },
  invalid_chapter: {
    field: "chapterAffiliation",
    message: "Please select a valid chapter affiliation.",
  },
};

export function describeApiError(code: string): FriendlyApiError {
  const hit = MAP[code];
  if (!hit) {
    return { fieldErrors: {}, message: "Something went wrong. Please try again." };
  }
  return {
    fieldErrors: hit.field ? { [hit.field]: hit.message } : {},
    message: hit.message,
  };
}

let pendingScrollTimer: ReturnType<typeof setTimeout> | null = null;

/** Scrolls to (and focuses) the first visible error after React has re-rendered. */
export function scrollToFirstFormError(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (pendingScrollTimer !== null) {
    clearTimeout(pendingScrollTimer);
  }
  pendingScrollTimer = setTimeout(() => {
    pendingScrollTimer = null;
    if (typeof document === "undefined") return;
    const el =
      document.querySelector<HTMLElement>(".has-error, .input-error, .field__error") ??
      document.querySelector<HTMLElement>("[role='alert']");
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const input = el.matches("input,select,textarea,button")
        ? el
        : el.querySelector<HTMLElement>("input,select,textarea,button");
      input?.focus({ preventScroll: true });
    } catch {
      // ignore
    }
  }, 50);
}
