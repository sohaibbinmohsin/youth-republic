"use client";

import { useState } from "react";
import { DateOfBirthInput } from "@/components/DateOfBirthInput";
import { FieldRevertButton } from "@/components/FieldRevertButton";
import { FieldSaveButton } from "@/components/FieldSaveButton";
import { OfficialDocumentHint } from "@/components/OfficialDocumentHint";
import { updateSensitiveField } from "@/lib/edgeFunctions";
import { formatIsoToDisplay } from "@/lib/dobUtils";

export function PortfolioDateOfBirthField({
  currentValue,
  accessToken,
  verified,
  onUpdated,
}: {
  currentValue: string;
  accessToken: string;
  /** Identity has been accepted. The date stays visible and can no longer be edited. */
  verified: boolean;
  onUpdated: (newValue: string) => void;
}) {
  const [value, setValue] = useState(currentValue);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    if (!value.trim()) {
      setError("Date of birth is required.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await updateSensitiveField({ fieldName: "dob", newValue: value }, accessToken);
      onUpdated(value);
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } catch (err) {
      setError(err instanceof Error ? err.message : "unknown_error");
    } finally {
      setSaving(false);
    }
  }

  const dirty = value !== currentValue;
  const tag = verified ? "Verified" : "Unverified";

  return (
    <div className={`field${error ? " has-error" : ""}`} id="portfolio-dob">
      <div className="field-verified-label">
        <label htmlFor="portfolio-dob-input">Date of birth</label>
        <span className={`pill ${verified ? "pill--pos" : "pill--pend"} text-[0.7rem] py-0.5 px-2`}>{tag}</span>
      </div>
      {verified ? (
        <input
          id="portfolio-dob-input"
          type="text"
          readOnly
          value={currentValue ? formatIsoToDisplay(currentValue) : ""}
          className="bg-gray-50 cursor-not-allowed"
        />
      ) : (
        <>
          <div className="field-row">
            <DateOfBirthInput id="portfolio-dob-input" value={value} onChange={setValue} required />
            {(dirty || saving || saved) && (
              <div className="field-actions">
                <FieldRevertButton
                  onClick={() => {
                    setValue(currentValue);
                    setError(null);
                  }}
                  disabled={saving}
                />
                <FieldSaveButton saving={saving} saved={saved} onClick={handleSave} />
              </div>
            )}
          </div>
          <OfficialDocumentHint />
        </>
      )}
      {error && <p className="field-error-text">{error}</p>}
    </div>
  );
}
