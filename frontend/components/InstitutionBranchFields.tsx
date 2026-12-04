"use client";

import { useState, useMemo } from "react";
import { AutocompleteInput } from "./AutocompleteInput";
import {
  INSTITUTIONS,
  findInstitutionByLabel,
  getInstitutionBranches,
  searchInstitutionItems,
} from "@/lib/formDatasets";

export interface InstitutionBranchValue {
  institution: string;
  institutionBranch: string;
  isOtherInstitution: boolean;
  isOtherBranch: boolean;
}

export interface InstitutionBranchFieldsProps {
  /** Base DOM id for the institution field (branch uses `${id}-branch`). */
  id?: string;
  institution: string;
  institutionBranch: string;
  onChange: (next: InstitutionBranchValue) => void;
  institutionError?: string;
  branchError?: string;
  onClearError?: (field: "institution" | "institutionBranch") => void;
  required?: boolean;
  institutionLabel?: string;
  branchLabel?: string;
  showRequiredAsterisk?: boolean;
}

/**
 * Checks whether the current institution + branch values are valid under the
 * catalog + "Other" rules.
 */
export function validateInstitutionSelection(
  institution: string,
  institutionBranch: string,
  isOtherInstitution: boolean,
  isOtherBranch: boolean,
): { institutionError?: string; branchError?: string } {
  const trimmedInst = institution.trim();
  if (!trimmedInst) {
    return { institutionError: "Institution is required" };
  }
  if (!isOtherInstitution && !findInstitutionByLabel(trimmedInst)) {
    return {
      institutionError: 'Please select an institution from the list or choose "Other".',
    };
  }
  const trimmedBranch = institutionBranch.trim();
  if (trimmedBranch && !isOtherInstitution && !isOtherBranch) {
    const branches = getInstitutionBranches(trimmedInst);
    if (
      branches.length > 0 &&
      !branches.some((b) => b.label.toLowerCase() === trimmedBranch.toLowerCase())
    ) {
      return {
        branchError: 'Please select a branch from the list or choose "Other".',
      };
    }
  }
  return {};
}

export function InstitutionBranchFields({
  id = "institution",
  institution,
  institutionBranch,
  onChange,
  institutionError,
  branchError,
  onClearError,
  required = true,
  institutionLabel = "Institution",
  branchLabel = "Branch / Campus",
  showRequiredAsterisk = false,
}: InstitutionBranchFieldsProps) {
  const initialIsOtherInstitution = Boolean(
    institution.trim() && !findInstitutionByLabel(institution),
  );
  const initialBranches = useMemo(
    () => (initialIsOtherInstitution ? [] : getInstitutionBranches(institution)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const initialIsOtherBranch = Boolean(
    institutionBranch.trim() &&
      initialBranches.length > 0 &&
      !initialBranches.some(
        (b) => b.label.toLowerCase() === institutionBranch.trim().toLowerCase(),
      ),
  );

  const [isOtherInstitution, setIsOtherInstitution] = useState(initialIsOtherInstitution);
  const [isOtherBranch, setIsOtherBranch] = useState(initialIsOtherBranch);
  const [localInstHint, setLocalInstHint] = useState<string | null>(null);
  const [localBranchHint, setLocalBranchHint] = useState<string | null>(null);

  const matchedInstitution = useMemo(
    () => (isOtherInstitution ? undefined : findInstitutionByLabel(institution)),
    [institution, isOtherInstitution],
  );

  const branchOptions = useMemo(
    () => (matchedInstitution ? getInstitutionBranches(matchedInstitution.label) : []),
    [matchedInstitution],
  );

  const showBranchField = isOtherInstitution || branchOptions.length > 0;
  const branchId = `${id}-branch`;

  function handleInstitutionTextChange(val: string) {
    setLocalInstHint(null);
    onClearError?.("institution");
    // If the user switches away from the previously matched institution, clear any stale branch.
    const prevMatched = matchedInstitution?.label;
    const nextMatched = findInstitutionByLabel(val)?.label;
    const shouldClearBranch = Boolean(prevMatched && prevMatched !== nextMatched && institutionBranch);
    const nextOtherBranch = shouldClearBranch ? false : isOtherBranch;
    if (shouldClearBranch) {
      setIsOtherBranch(false);
    }
    onChange({
      institution: val,
      institutionBranch: shouldClearBranch ? "" : institutionBranch,
      isOtherInstitution: false,
      isOtherBranch: nextOtherBranch,
    });
  }

  function handleSelectOtherInstitution(typedQuery: string) {
    setIsOtherInstitution(true);
    setIsOtherBranch(true);
    setLocalInstHint(null);
    onClearError?.("institution");
    onChange({
      institution: typedQuery,
      institutionBranch: "",
      isOtherInstitution: true,
      isOtherBranch: true,
    });
  }

  function handleBackToInstitutionList() {
    setIsOtherInstitution(false);
    setIsOtherBranch(false);
    setLocalInstHint(null);
    setLocalBranchHint(null);
    onClearError?.("institution");
    onClearError?.("institutionBranch");
    onChange({
      institution: "",
      institutionBranch: "",
      isOtherInstitution: false,
      isOtherBranch: false,
    });
  }

  function handleBranchTextChange(val: string) {
    setLocalBranchHint(null);
    onClearError?.("institutionBranch");
    onChange({
      institution,
      institutionBranch: val,
      isOtherInstitution,
      isOtherBranch,
    });
  }

  function handleSelectOtherBranch(typedQuery: string) {
    setIsOtherBranch(true);
    setLocalBranchHint(null);
    onClearError?.("institutionBranch");
    onChange({
      institution,
      institutionBranch: typedQuery,
      isOtherInstitution,
      isOtherBranch: true,
    });
  }

  function handleBackToBranchList() {
    setIsOtherBranch(false);
    setLocalBranchHint(null);
    onClearError?.("institutionBranch");
    onChange({
      institution,
      institutionBranch: "",
      isOtherInstitution,
      isOtherBranch: false,
    });
  }

  const effectiveInstError = institutionError || localInstHint || undefined;
  const effectiveBranchError = branchError || localBranchHint || undefined;

  return (
    <>
      <div className={`field ${effectiveInstError ? "has-error" : ""}`}>
        <div className="field-label-row">
          <label htmlFor={id}>
            {institutionLabel}
            {showRequiredAsterisk ? " *" : ""}
          </label>
          {isOtherInstitution && (
            <button
              type="button"
              className="field-mode-toggle"
              onClick={handleBackToInstitutionList}
            >
              Choose from list
            </button>
          )}
        </div>

        {isOtherInstitution ? (
          <input
            id={id}
            name={id}
            type="text"
            required={required}
            value={institution}
            onChange={(e) => {
              setLocalInstHint(null);
              onClearError?.("institution");
              onChange({
                institution: e.target.value,
                institutionBranch,
                isOtherInstitution: true,
                isOtherBranch: true,
              });
            }}
            placeholder="Enter your school, college, or university name"
            className={effectiveInstError ? "input-error" : ""}
          />
        ) : (
          <AutocompleteInput
            id={id}
            required={required}
            strict
            value={institution}
            onChange={handleInstitutionTextChange}
            onSelectItem={(item) => {
              setLocalInstHint(null);
              onClearError?.("institution");
              const changed = matchedInstitution?.label !== item.label;
              if (changed) setIsOtherBranch(false);
              onChange({
                institution: item.label,
                institutionBranch: changed ? "" : institutionBranch,
                isOtherInstitution: false,
                isOtherBranch: changed ? false : isOtherBranch,
              });
            }}
            onInvalidBlur={() => {
              setLocalInstHint(
                'Please select an institution from the list or choose "Other".',
              );
            }}
            dataset={INSTITUTIONS}
            searchFn={searchInstitutionItems}
            maxResults={8}
            placeholder="e.g. Beaconhouse, LGS, LUMS, NUST"
            emptyMessage="Not in our list yet"
            otherOptionLabel="Other (not listed)"
            otherOptionSublabel="Enter your school, college, or university manually"
            onSelectOther={handleSelectOtherInstitution}
            hasError={Boolean(effectiveInstError)}
          />
        )}

        {effectiveInstError && (
          <p className="field__error" role="alert">
            {effectiveInstError}
          </p>
        )}
      </div>

      {showBranchField && (
        <div className={`field ${effectiveBranchError ? "has-error" : ""}`}>
          <div className="field-label-row">
            <label htmlFor={branchId}>
              {branchLabel}{" "}
              <span className="log-hours__optional">(optional)</span>
            </label>
            {!isOtherInstitution && isOtherBranch && (
              <button
                type="button"
                className="field-mode-toggle"
                onClick={handleBackToBranchList}
              >
                Choose from list
              </button>
            )}
          </div>

          {isOtherInstitution || isOtherBranch ? (
            <input
              id={branchId}
              name={branchId}
              type="text"
              value={institutionBranch}
              onChange={(e) => handleBranchTextChange(e.target.value)}
              placeholder="e.g. Johar Town Campus, Gulberg Branch"
              className={effectiveBranchError ? "input-error" : ""}
            />
          ) : (
            <AutocompleteInput
              id={branchId}
              strict
              showDefaultSuggestions
              value={institutionBranch}
              onChange={handleBranchTextChange}
              onSelectItem={(item) => {
                setLocalBranchHint(null);
                onClearError?.("institutionBranch");
                onChange({
                  institution,
                  institutionBranch: item.label,
                  isOtherInstitution: false,
                  isOtherBranch: false,
                });
              }}
              onInvalidBlur={() => {
                setLocalBranchHint(
                  'Please select a branch from the list or choose "Other".',
                );
              }}
              dataset={branchOptions}
              maxResults={10}
              placeholder="Select or search branch / campus…"
              emptyMessage="Branch not listed"
              otherOptionLabel="Other branch / campus"
              otherOptionSublabel="Enter branch or campus name manually"
              onSelectOther={handleSelectOtherBranch}
              hasError={Boolean(effectiveBranchError)}
            />
          )}

          {effectiveBranchError && (
            <p className="field__error" role="alert">
              {effectiveBranchError}
            </p>
          )}
        </div>
      )}
    </>
  );
}
