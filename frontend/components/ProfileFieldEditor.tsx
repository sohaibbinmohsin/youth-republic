"use client";

import { useState } from "react";
import {
  updateProfileField,
  type UpdateProfileFieldPayload,
  type UpdateProfileFieldResponse,
} from "@/lib/edgeFunctions";
import { FieldSaveButton } from "@/components/FieldSaveButton";
import { FieldRevertButton } from "@/components/FieldRevertButton";
import { AutocompleteInput } from "@/components/AutocompleteInput";
import { CustomSelect, type SelectOption } from "@/components/CustomSelect";
import type { AutocompleteItem } from "@/lib/formDatasets";

export function ProfileFieldEditor({
  fieldName,
  fieldLabel,
  currentValue,
  accessToken,
  onUpdated,
  dataset,
  strict = false,
  options,
  required = false,
  placeholder,
  hint,
}: {
  fieldName: UpdateProfileFieldPayload["fieldName"];
  fieldLabel: string;
  currentValue: string;
  accessToken: string;
  onUpdated: (newValue: string, response?: UpdateProfileFieldResponse) => void;
  /** When given, the field is a typeahead over this list (same as registration). */
  dataset?: AutocompleteItem[];
  /** When true (with `dataset`), blocks saving values that are not in the list. */
  strict?: boolean;
  /** When given, the field renders a CustomSelect dropdown over these options. */
  options?: SelectOption[];
  /** Block an empty save, matching the registration form's checks. */
  required?: boolean;
  placeholder?: string;
  hint?: string;
}) {
  const [value, setValue] = useState(currentValue);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    const trimmed = value.trim();
    if (required && !trimmed) {
      setError(`${fieldLabel} is required.`);
      return;
    }
    let resolvedValue = value;
    if (strict && dataset) {
      const match = dataset.find((item) => item.label.toLowerCase() === trimmed.toLowerCase());
      if (!match) {
        setError(`Please select a valid ${fieldLabel.toLowerCase()} from the list.`);
        return;
      }
      resolvedValue = match.label;
      if (resolvedValue !== value) {
        setValue(resolvedValue);
      }
    }
    setError(null);
    setSaving(true);
    try {
      const newValue = fieldName === "graduation_year" ? Number(resolvedValue) : resolvedValue;
      const res = await updateProfileField({ fieldName, newValue }, accessToken);
      onUpdated(resolvedValue, res);
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } catch (err) {
      setError(err instanceof Error ? err.message : "unknown_error");
    } finally {
      setSaving(false);
    }
  }

  const dirty = value !== currentValue;

  return (
    <div className={`field min-w-0${error ? " has-error" : ""}`}>
      <label htmlFor={fieldName}>{fieldLabel}</label>
      <div className="field-row">
        {options ? (
          <CustomSelect
            id={fieldName}
            name={fieldName}
            ariaLabel={fieldLabel}
            value={value}
            options={options}
            onChange={(val) => {
              setValue(val);
              if (error) setError(null);
            }}
            placeholder={placeholder}
            required={required}
            error={Boolean(error)}
          />
        ) : dataset ? (
          <AutocompleteInput
            id={fieldName}
            value={value}
            onChange={(val) => {
              setValue(val);
              if (error) setError(null);
            }}
            dataset={dataset}
            strict={strict}
            showDefaultSuggestions={strict}
            onInvalidBlur={() => {
              setError(`Please select a valid ${fieldLabel.toLowerCase()} from the list.`);
            }}
            placeholder={placeholder}
            required={required}
            hasError={Boolean(error)}
          />
        ) : (
          <input
            id={fieldName}
            value={value}
            placeholder={placeholder}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
          />
        )}
        {(dirty || saving || saved) && (
          <div className="field-actions">
            <FieldRevertButton onClick={() => { setValue(currentValue); setError(null); }} disabled={saving} />
            <FieldSaveButton saving={saving} saved={saved} onClick={handleSave} />
          </div>
        )}
      </div>
      {hint && !error && <p className="hint">{hint}</p>}
      {error && <p className="field-error-text">{error}</p>}
    </div>
  );
}
