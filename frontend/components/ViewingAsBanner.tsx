"use client";

export function ViewingAsBanner({
  targetName,
  onExit,
  pending = false,
  error = null,
}: {
  targetName: string;
  onExit: () => void;
  pending?: boolean;
  error?: string | null;
}) {
  return (
    <div className="viewing-as-banner" role="status">
      <p>
        Viewing as <strong>{targetName}</strong>
        <span aria-hidden="true"> — </span>
        <button type="button" onClick={onExit} disabled={pending}>
          {pending ? "Exiting…" : "Exit"}
        </button>
      </p>
      {error ? <p className="viewing-as-banner__error">{error}</p> : null}
    </div>
  );
}
