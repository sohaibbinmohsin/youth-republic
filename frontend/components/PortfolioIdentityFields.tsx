"use client";

import { useState } from "react";
import { CnicUploadField } from "@/components/CnicUploadField";
import { SensitiveFieldEditor } from "@/components/SensitiveFieldEditor";
import { isValidCnic } from "@/lib/cnicUtils";
import { updateProfileField } from "@/lib/edgeFunctions";

function identificationTypeLabel(idDocType?: string | null) {
  if (idDocType === "passport") return "Passport";
  if (idDocType === "b_form") return "B-Form (Child Registration Certificate)";
  return "CNIC (National Identity Card)";
}

function identificationNumberLabel(idDocType?: string | null) {
  if (idDocType === "passport") return "Passport number";
  if (idDocType === "b_form") return "B-Form number";
  return "CNIC number";
}

export function PortfolioIdentityFields({
  idDocType,
  idDocNumber,
  accessToken,
  identityVerified,
  numberHint,
  onIdNumberUpdated,
  ownerId,
  documentOnFile,
  verificationStatus,
  rejectionReason,
  physicalVerificationRequested = false,
  onPhysicalVerificationChanged,
  onUploaded,
}: {
  idDocType?: string | null;
  idDocNumber: string;
  accessToken: string;
  /** Accepted identity document. Hides the upload card and marks the number verified. */
  identityVerified: boolean;
  /** Shown while the number can still be corrected. Omitted once the field is verified. */
  numberHint?: string;
  onIdNumberUpdated: (newValue: string) => void;
  ownerId: string;
  documentOnFile: { filename?: string | null } | null;
  verificationStatus?: string | null;
  rejectionReason?: string | null;
  physicalVerificationRequested?: boolean;
  onPhysicalVerificationChanged?: (checked: boolean) => void;
  onUploaded: () => void;
}) {
  const [savingPhysical, setSavingPhysical] = useState(false);
  const [savedPhysical, setSavedPhysical] = useState(false);
  const [physicalError, setPhysicalError] = useState<string | null>(null);

  async function handlePhysicalChange(checked: boolean) {
    setPhysicalError(null);
    setSavedPhysical(false);
    setSavingPhysical(true);
    try {
      await updateProfileField(
        { fieldName: "physical_verification_requested", newValue: checked },
        accessToken,
      );
      onPhysicalVerificationChanged?.(checked);
      setSavedPhysical(true);
    } catch {
      setPhysicalError("Could not update your verification preference. Please try again.");
    } finally {
      setSavingPhysical(false);
    }
  }

  return (
    <>
      <div className="grid-2 identity-pair">
        <div className="field min-w-0">
          <label htmlFor="portfolio-id-type">Identification type</label>
          <input
            id="portfolio-id-type"
            type="text"
            readOnly
            value={identificationTypeLabel(idDocType)}
            className="min-w-0 bg-gray-50 cursor-not-allowed"
          />
        </div>

        <SensitiveFieldEditor
          fieldName="id_doc_number"
          fieldLabel={identificationNumberLabel(idDocType)}
          currentValue={idDocNumber}
          accessToken={accessToken}
          required
          verified={identityVerified}
          hint={numberHint}
          validate={(value) =>
            idDocType === "passport" || isValidCnic(value)
              ? null
              : "Must be a 13-digit number (XXXXX-XXXXXXX-X)."
          }
          onUpdated={onIdNumberUpdated}
        />
      </div>

      {!identityVerified && (
        <div id="portfolio-identity-document" className="portfolio-scroll-target">
          <CnicUploadField
            accessToken={accessToken}
            ownerId={ownerId}
            documentOnFile={documentOnFile}
            verificationStatus={verificationStatus}
            rejectionReason={rejectionReason}
            physicalVerification={physicalVerificationRequested}
            physicalVerificationSaving={savingPhysical}
            physicalVerificationSaved={savedPhysical}
            physicalVerificationError={physicalError}
            onPhysicalVerificationChange={(checked) => {
              void handlePhysicalChange(checked);
            }}
            onUploaded={() => {
              onPhysicalVerificationChanged?.(false);
              onUploaded();
            }}
          />
        </div>
      )}
    </>
  );
}
