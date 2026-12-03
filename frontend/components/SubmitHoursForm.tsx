"use client";

import { useEffect, useRef, useState } from "react";
import { finalizeAttachment, requestAttachmentUpload, submitHours } from "@/lib/edgeFunctions";
import { PhotoLightbox } from "@/components/PhotoLightbox";

const ERROR_TEXT: Record<string, string> = {
  drive_not_started: "This drive hasn't started yet, so hours can't be logged for it.",
  drive_logging_closed: "Logging hours for this drive closed 10 days after it ended.",
  invalid_input: "Please check the date and hours and try again.",
  forbidden: "You're not on this drive, so you can't log hours for it.",
  participation_not_active: "Your place on this drive isn't active, so hours can't be logged.",
  volunteer_unverified: "Your profile must be verified before you can log hours. If you're facing difficulty, contact support@themohsinproject.org.",
  unauthorized: "Your session has expired. Please sign in again.",
  mime_not_allowed: "Upload a JPEG, PNG, or WebP image.",
  file_too_large: "That photo is over the 8 MB limit. Choose a smaller one.",
  object_missing: "The photo did not finish uploading. Choose it and try again.",
  upload_url_failed: "The photo could not be uploaded. Try again in a moment.",
  bad_attachment: "That photo could not be attached to these hours. Choose it and try again.",
  too_many_files: "This claim already has the maximum number of photos.",
};

/** Matches session_photo in backend/supabase/functions/_shared/attachmentPolicy.ts. */
const PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

/** ISO datetime -> "YYYY-MM-DD" for a <input type="date"> min/max. */
function toDateInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function previewUrlFor(file: File): string | null {
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function revokePreview(url: string | null) {
  if (!url) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // jsdom and older browsers may not implement revokeObjectURL.
  }
}

export function SubmitHoursForm({
  participationId,
  opportunityId,
  organizationId,
  accessToken,
  driveStartAt,
  onSubmitted,
}: {
  participationId: string;
  opportunityId: string;
  organizationId: string;
  accessToken: string;
  /** The drive's start date — hours can't be logged before it. */
  driveStartAt?: string | null;
  onSubmitted: () => void;
}) {
  const today = toDateInput(new Date().toISOString());
  const minDate = toDateInput(driveStartAt);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const [activityDate, setActivityDate] = useState("");
  const [hoursSubmitted, setHoursSubmitted] = useState("");
  const [note, setNote] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ date?: string; hours?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview(null);
      setLightboxOpen(false);
      return;
    }
    const url = previewUrlFor(photoFile);
    setPhotoPreview(url);
    return () => revokePreview(url);
  }, [photoFile]);

  function clearPhoto() {
    setPhotoFile(null);
    setLightboxOpen(false);
    setPhotoError(null);
    if (photoInputRef.current) photoInputRef.current.value = "";
  }

  function rejectPhoto(message: string) {
    setPhotoFile(null);
    setPhotoError(message);
    if (photoInputRef.current) photoInputRef.current.value = "";
  }

  function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Clearing the input after a rejection fires an empty change. Leave the
    // message in place; Remove photo is what drops a chosen file.
    if (!file) return;
    if (!PHOTO_MIME_TYPES.includes(file.type)) {
      rejectPhoto("Upload a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size <= 0 || file.size > PHOTO_MAX_BYTES) {
      rejectPhoto("That photo is over the 8 MB limit. Choose a smaller one.");
      return;
    }
    setPhotoError(null);
    setPhotoFile(file);
  }

  async function uploadClaimPhoto(file: File): Promise<string> {
    // The hours row does not exist yet. submit-hours re-points this
    // session_photo onto the new activity_hours id.
    const ownerId = crypto.randomUUID();
    const { uploadUrl, attachmentId } = await requestAttachmentUpload(
      {
        domain: "session_photo",
        ownerType: "activity_hours",
        ownerId,
        mimeType: file.type,
        sizeBytes: file.size,
        originalFilename: file.name,
      },
      accessToken,
    );
    const put = await fetch(uploadUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type || "application/octet-stream" },
    });
    if (!put.ok) throw new Error("upload_url_failed");
    await finalizeAttachment({ attachmentId }, accessToken);
    return attachmentId;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const next: { date?: string; hours?: string } = {};
    if (!activityDate) {
      next.date = "Pick the date you volunteered.";
    } else if (minDate && activityDate < minDate) {
      next.date = `The drive started on ${new Date(minDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} — pick that day or later.`;
    } else if (today && activityDate > today) {
      next.date = "You can't log hours for a future date.";
    }
    const hoursNum = Number(hoursSubmitted);
    if (!hoursSubmitted.trim() || !Number.isFinite(hoursNum) || hoursNum <= 0) {
      next.hours = "Enter how many hours you volunteered (more than 0).";
    }
    setFieldErrors(next);
    if (next.date || next.hours) return;

    setSubmitting(true);
    try {
      const attachmentId = photoFile ? await uploadClaimPhoto(photoFile) : null;
      await submitHours(
        {
          participationId,
          opportunityId,
          organizationId,
          activityDate,
          hoursSubmitted: hoursNum,
          note: note.trim() || undefined,
          ...(attachmentId ? { attachmentIds: [attachmentId] } : {}),
        },
        accessToken,
      );
      onSubmitted();
    } catch (err) {
      if (err instanceof TypeError) {
        setError("The photo could not be uploaded. Try again in a moment.");
      } else {
        const code = err instanceof Error ? err.message : "unknown_error";
        setError(ERROR_TEXT[code] ?? "Something went wrong logging your hours. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="log-hours__form">
      <div className="log-hours__row">
        <div className={`field${fieldErrors.date ? " has-error" : ""}`}>
          <label htmlFor="activityDate">Date</label>
          <input
            id="activityDate"
            type="date"
            min={minDate || undefined}
            max={today || undefined}
            aria-invalid={Boolean(fieldErrors.date)}
            value={activityDate}
            onChange={(e) => {
              setActivityDate(e.target.value);
              if (fieldErrors.date) setFieldErrors((f) => ({ ...f, date: undefined }));
            }}
          />
          {fieldErrors.date && <p className="field-error-text">{fieldErrors.date}</p>}
        </div>
        <div className={`field${fieldErrors.hours ? " has-error" : ""}`}>
          <label htmlFor="hoursSubmitted">Hours</label>
          <input
            id="hoursSubmitted"
            type="number"
            step="0.5"
            min="0"
            placeholder="e.g. 3"
            aria-invalid={Boolean(fieldErrors.hours)}
            value={hoursSubmitted}
            onChange={(e) => {
              setHoursSubmitted(e.target.value);
              if (fieldErrors.hours) setFieldErrors((f) => ({ ...f, hours: undefined }));
            }}
          />
          {fieldErrors.hours && <p className="field-error-text">{fieldErrors.hours}</p>}
        </div>
      </div>

      <div className="field">
        <label htmlFor="hoursNote">What you did <span className="log-hours__optional">(optional)</span></label>
        <textarea
          id="hoursNote"
          rows={3}
          placeholder="A short note about the work you did on this shift."
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <div className={`field${photoError ? " has-error" : ""}`}>
        <label htmlFor="hoursPhoto">
          Photo <span className="log-hours__optional">(optional)</span>
        </label>
        <input
          ref={photoInputRef}
          id="hoursPhoto"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-invalid={Boolean(photoError)}
          disabled={submitting}
          onChange={handlePhotoChange}
          className="sr-only"
        />
        <div className="log-hours__photo-row">
          {!photoFile ? (
            <label
              htmlFor="hoursPhoto"
              className="log-hours__photo-add"
              aria-label="Add photo"
              title="Add photo"
            >
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </label>
          ) : (
            <div className="log-hours__thumb-wrap">
              <button
                type="button"
                className="log-hours__thumb-btn"
                aria-label={`View ${photoFile.name}`}
                onClick={() => {
                  if (photoPreview) setLightboxOpen(true);
                }}
              >
                {photoPreview ? (
                  <img src={photoPreview} alt={photoFile.name} className="log-hours__preview" />
                ) : (
                  <span className="text-[11px] text-[var(--ink-2)] px-1 truncate block">
                    {photoFile.name}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="log-hours__thumb-remove"
                aria-label="Remove photo"
                onClick={clearPhoto}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          )}
        </div>
        <p className="hint">A picture from the shift. JPEG, PNG, or WebP, up to 8 MB.</p>
        {photoError && <p className="field-error-text" role="alert">{photoError}</p>}
      </div>

      <div className="log-hours__actions">
        {error && (
          <p className="log-hours__error" role="alert">
            {error}
          </p>
        )}
        <div className="log-hours__submit-wrap">
          <button type="submit" disabled={submitting} className="btn btn--primary log-hours__submit">
            {submitting ? "Submitting…" : "Submit hours"}
          </button>
        </div>
      </div>

      <PhotoLightbox
        src={lightboxOpen ? photoPreview : null}
        alt={photoFile?.name || "Selected photo"}
        onClose={() => setLightboxOpen(false)}
      />
    </form>
  );
}
