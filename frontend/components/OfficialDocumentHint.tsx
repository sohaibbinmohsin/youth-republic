/** Shown under a name, date of birth, or identity-number field the volunteer can still edit. */
export const OFFICIAL_DOCUMENT_HINT = "Must match your official document.";

export function OfficialDocumentHint() {
  return <p className="hint">{OFFICIAL_DOCUMENT_HINT}</p>;
}
