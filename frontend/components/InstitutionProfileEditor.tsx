"use client";

import { useState } from "react";
import { updateProfileField } from "@/lib/edgeFunctions";
import { FieldSaveButton } from "@/components/FieldSaveButton";
import { FieldRevertButton } from "@/components/FieldRevertButton";
import {
  InstitutionBranchFields,
  validateInstitutionSelection,
} from "@/components/InstitutionBranchFields";
import { findInstitutionByLabel, getInstitutionBranches } from "@/lib/formDatasets";

export function InstitutionProfileEditor({
  currentInstitution,
  currentBranch,
  accessToken,
  onUpdated,
}: {
  currentInstitution: string;
  currentBranch: string;
  accessToken: string;
  onUpdated: (next: { institution: string; institutionBranch: string | null }) => void;
}) {
  const initialIsOtherInst = Boolean(
    currentInstitution.trim() && !findInstitutionByLabel(currentInstitution),
  );
  const initialBranches = initialIsOtherInst ? [] : getInstitutionBranches(currentInstitution);
  const initialIsOtherBranch = Boolean(
    currentBranch.trim() &&
      initialBranches.length > 0 &&
      !initialBranches.some((b) => b.label.toLowerCase() === currentBranch.trim().toLowerCase()),
  );

  const [institution, setInstitution] = useState(currentInstitution);
  const [institutionBranch, setInstitutionBranch] = useState(currentBranch);
  const [isOtherInstitution, setIsOtherInstitution] = useState(initialIsOtherInst);
  const [isOtherBranch, setIsOtherBranch] = useState(initialIsOtherBranch);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [instError, setInstError] = useState<string | undefined>(undefined);
  const [branchError, setBranchError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Key bumped on revert so InstitutionBranchFields resets its internal Other-mode state cleanly.
  const [resetNonce, setResetNonce] = useState(0);

  const dirty = institution !== currentInstitution || institutionBranch !== currentBranch;

  function handleRevert() {
    setInstitution(currentInstitution);
    setInstitutionBranch(currentBranch);
    setIsOtherInstitution(initialIsOtherInst);
    setIsOtherBranch(initialIsOtherBranch);
    setInstError(undefined);
    setBranchError(undefined);
    setSubmitError(null);
    setResetNonce((n) => n + 1);
  }

  async function handleSave() {
    const check = validateInstitutionSelection(
      institution,
      institutionBranch,
      isOtherInstitution,
      isOtherBranch,
    );
    if (check.institutionError || check.branchError) {
      setInstError(check.institutionError);
      setBranchError(check.branchError);
      return;
    }

    setInstError(undefined);
    setBranchError(undefined);
    setSubmitError(null);
    setSaving(true);
    try {
      const trimmedInst = institution.trim();
      const trimmedBranch = institutionBranch.trim() || null;
      await updateProfileField(
        {
          fieldName: "institution",
          newValue: trimmedInst,
          institutionBranch: trimmedBranch,
        },
        accessToken,
      );
      onUpdated({ institution: trimmedInst, institutionBranch: trimmedBranch });
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "unknown_error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <InstitutionBranchFields
        key={resetNonce}
        id="institution"
        institution={institution}
        institutionBranch={institutionBranch}
        institutionError={instError}
        branchError={branchError}
        onClearError={(field) => {
          if (field === "institution") setInstError(undefined);
          if (field === "institutionBranch") setBranchError(undefined);
          setSubmitError(null);
        }}
        onChange={(next) => {
          setInstitution(next.institution);
          setInstitutionBranch(next.institutionBranch);
          setIsOtherInstitution(next.isOtherInstitution);
          setIsOtherBranch(next.isOtherBranch);
        }}
      />
      {(dirty || saving || saved) && (
        <div className="field-actions">
          <FieldRevertButton onClick={handleRevert} disabled={saving} />
          <FieldSaveButton saving={saving} saved={saved} onClick={handleSave} />
        </div>
      )}
      {submitError && <p className="field-error-text">{submitError}</p>}
    </div>
  );
}
