import { SupabaseClient } from "@supabase/supabase-js";
import { removeIdentityDocuments, type IdentityObjectStorage } from "../_shared/identityDocCleanup.ts";
import { type R2Client } from "../_shared/r2.ts";

export interface FinalizeAttachmentInput { attachmentId: string; }

export async function finalizeAttachment(
  supabase: SupabaseClient,
  requester: { authUserId: string },
  input: FinalizeAttachmentInput,
  r2Client?: R2Client,
): Promise<{ ok: true }> {
  const { data: att, error } = await supabase.from("attachments")
    .select("id, uploaded_by, bucket, storage_path, size_bytes, status, domain, owner_type, owner_id")
    .eq("id", input.attachmentId).single();
  if (error || !att) throw new Error("not_found");
  if (att.uploaded_by !== requester.authUserId) throw new Error("forbidden");
  if (att.status === "ready") {
    // A previous attempt may have marked this row ready and then failed while
    // retiring the document it replaced. Retrying finishes that cleanup.
    await supersedePreviousIdentityDocs(supabase, att, r2Client);
    return { ok: true };
  }

  let actualSize: number;
  if (r2Client) {
    const head = await r2Client.headObject(att.storage_path);
    if (!head) throw new Error("object_missing");
    actualSize = head.size;
  } else {
    const { data: obj, error: oErr } = await supabase.storage.from(att.bucket).info(att.storage_path);
    if (oErr || !obj) throw new Error("object_missing");
    actualSize = obj.size as number;
  }

  // size tolerance: allow the row's declared size to be within 10% of the actual object (if size reported).
  if (actualSize > 0 && Math.abs(actualSize - att.size_bytes) > att.size_bytes * 0.1 + 1024) {
    throw new Error("size_mismatch");
  }

  const { error: uErr } = await supabase.from("attachments")
    .update({ status: "ready", size_bytes: actualSize || att.size_bytes }).eq("id", att.id);
  if (uErr) throw uErr;
  await supersedePreviousIdentityDocs(supabase, att, r2Client);
  return { ok: true };
}

// Keep a single ready identity document. When the new file replaces one that
// had already been verified, the volunteer returns to pending_verification so
// the new document is reviewed. A rejected volunteer returns to
// pending_verification as soon as the new file is finalized, including when
// the rejected document was already removed, and the rejection reason is
// cleared. Lookup of active members is unchanged: it still returns only
// volunteers whose status is active.
async function supersedePreviousIdentityDocs(
  supabase: SupabaseClient,
  att: { id: string; domain?: string; owner_type?: string; owner_id?: string },
  storage?: R2Client,
): Promise<void> {
  if (att.domain !== "identity_doc" || att.owner_type !== "volunteer" || !att.owner_id) return;

  const { data: previous, error: listError } = await supabase
    .from("attachments")
    .select("id, bucket, storage_path, status")
    .eq("owner_type", "volunteer")
    .eq("owner_id", att.owner_id)
    .eq("domain", "identity_doc")
    .neq("id", att.id);
  if (listError) throw listError;

  const previousRows = (previous ?? []) as Array<{
    id: string;
    bucket?: string;
    storage_path?: string;
    status?: string;
  }>;
  const replacedReady = previousRows.some((row) => row.status === "ready");
  if (previousRows.length > 0) {
    const objectStorage: IdentityObjectStorage | undefined = storage;
    await removeIdentityDocuments(
      supabase,
      previousRows.map((row) => ({
        id: row.id,
        bucket: row.bucket ?? "identity-docs",
        storage_path: row.storage_path ?? "",
      })),
      objectStorage,
      att.owner_id,
    );
  }

  const { data: volunteer, error: volunteerError } = await supabase
    .from("volunteers")
    .select("id, status, physical_verification_requested")
    .eq("id", att.owner_id)
    .maybeSingle();
  if (volunteerError) throw volunteerError;
  if (!volunteer) return;

  const clearPhysical = volunteer.physical_verification_requested === true
    ? { physical_verification_requested: false }
    : {};

  if (volunteer.status === "rejected") {
    const { error: statusError } = await supabase
      .from("volunteers")
      .update({
        status: "pending_verification",
        identity_rejection_reason: null,
        ...clearPhysical,
      })
      .eq("id", volunteer.id);
    if (statusError) throw statusError;
    return;
  }

  if (replacedReady && volunteer.status === "active") {
    const { error: statusError } = await supabase
      .from("volunteers")
      .update({ status: "pending_verification", ...clearPhysical })
      .eq("id", volunteer.id);
    if (statusError) throw statusError;
    return;
  }

  if (volunteer.physical_verification_requested === true) {
    const { error: clearError } = await supabase
      .from("volunteers")
      .update({ physical_verification_requested: false })
      .eq("id", volunteer.id);
    if (clearError) throw clearError;
  }
}
