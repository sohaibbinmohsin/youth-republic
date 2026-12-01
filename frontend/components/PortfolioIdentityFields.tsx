"use client";

import { CnicUploadField } from "@/components/CnicUploadField";
import { SensitiveFieldEditor } from "@/components/SensitiveFieldEditor";
import { isValidCnic } from "@/lib/cnicUtils";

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
  onUploaded: () => void;
}) {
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
            onUploaded={() => onUploaded()}
          />
        </div>
      )}
    </>
  );
}
