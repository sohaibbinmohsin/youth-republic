"use client";

import { useState } from "react";
import { updateSensitiveField } from "@/lib/edgeFunctions";
import { GuardianConsentFields, type GuardianConsentValue } from "@/components/GuardianConsentFields";
import { FieldRevertButton } from "@/components/FieldRevertButton";
import { FieldSaveButton } from "@/components/FieldSaveButton";

export function GuardianConsentEditor({
  currentValue,
  accessToken,
  onUpdated,
}: {
  currentValue: GuardianConsentValue;
  accessToken: string;
  onUpdated: (newValue: GuardianConsentValue) => void;
}) {
  const [value, setValue] = useState<GuardianConsentValue>(currentValue);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    guardianName?: string;
    guardianContact?: string;
    guardianConsent?: string;
  }>({});

  const dirty =
    value.guardianName !== currentValue.guardianName ||
    value.guardianContact !== currentValue.guardianContact ||
    value.guardianConsent !== currentValue.guardianConsent;

  function handleChange(next: GuardianConsentValue) {
    setValue(next);
    setError(null);
    setFieldErrors((prev) => ({
      guardianName: next.guardianName !== value.guardianName ? undefined : prev.guardianName,
      guardianContact: next.guardianContact !== value.guardianContact ? undefined : prev.guardianContact,
      guardianConsent: next.guardianConsent !== value.guardianConsent ? undefined : prev.guardianConsent,
    }));
  }

  function handleRevert() {
    setValue(currentValue);
    setError(null);
    setFieldErrors({});
  }

  async function handleSave() {
    const trimmedName = value.guardianName.trim();
    const trimmedContact = value.guardianContact.trim();
    const nextErrors: {
      guardianName?: string;
      guardianContact?: string;
      guardianConsent?: string;
    } = {};

    if (!trimmedName) nextErrors.guardianName = "Guardian name is required";
    if (!trimmedContact) nextErrors.guardianContact = "Guardian contact is required";
    if (!value.guardianConsent) {
      nextErrors.guardianConsent = "Guardian consent is required for volunteers under 18";
    }

    if (nextErrors.guardianName || nextErrors.guardianContact || nextErrors.guardianConsent) {
      setFieldErrors(nextErrors);
      return;
    }

    setError(null);
    setFieldErrors({});
    setSaving(true);
    try {
      const normalized: GuardianConsentValue = {
        guardianName: trimmedName,
        guardianContact: trimmedContact,
        guardianConsent: true,
      };
      await updateSensitiveField({ fieldName: "guardian", newValue: normalized }, accessToken);
      setValue(normalized);
      onUpdated(normalized);
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown_error";
      setError(
        message === "minor_consent_required"
          ? "Guardian name, contact, and consent are required for volunteers under 18."
          : message,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="guardian-editor" id="portfolio-guardian">
      <GuardianConsentFields
        guardianName={value.guardianName}
        guardianContact={value.guardianContact}
        guardianConsent={value.guardianConsent}
        onChange={handleChange}
        errors={fieldErrors}
        cardStyle={{ marginTop: "0.25rem", marginBottom: 0 }}
      />
      {(dirty || saving || saved) && (
        <div className="field-actions field-actions--card">
          <FieldRevertButton onClick={handleRevert} disabled={saving} />
          <FieldSaveButton saving={saving} saved={saved} onClick={handleSave} />
        </div>
      )}
      {error && (
        <p className="field-error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
