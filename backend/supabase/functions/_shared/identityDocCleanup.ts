import { SupabaseClient } from "@supabase/supabase-js";
import { ATTACHMENT_POLICY } from "./attachmentPolicy.ts";

// Enough of the object store to delete an identity document. deleteObject
// resolves when the object is gone, including when it was already absent.
// headObject returns null when the object is absent.
export interface IdentityObjectStorage {
  deleteObject(key: string): Promise<void>;
  headObject(key: string): Promise<{ size: number } | null>;
  listKeys?(prefix: string): Promise<string[]>;
}

export interface IdentityDocumentRow {
  id: string;
  bucket: string;
  storage_path: string;
}

export interface IdentityDocCleanupResult {
  // True when no identity-document row remains and every leftover object
  // under the volunteer prefix was removed (or there was nothing to list).
  identityDocumentRemoved: boolean;
  removedAttachmentIds: string[];
  failedAttachmentIds: string[];
}

function logCleanup(event: string, detail: Record<string, unknown>) {
  console.error(JSON.stringify({ event, ...detail }));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return "unknown_error";
}

async function deleteStoredObject(
  supabase: SupabaseClient,
  storage: IdentityObjectStorage | undefined,
  bucket: string,
  key: string,
): Promise<void> {
  if (storage) {
    await storage.deleteObject(key);
    return;
  }
  const { error } = await supabase.storage.from(bucket).remove([key]);
  if (error) throw new Error(errorMessage(error));
}

// true: object is still there. false: object is gone. null: could not tell.
async function objectStillExists(
  supabase: SupabaseClient,
  storage: IdentityObjectStorage | undefined,
  bucket: string,
  key: string,
): Promise<boolean | null> {
  try {
    if (storage) {
      const head = await storage.headObject(key);
      return head !== null;
    }
    const { data, error } = await supabase.storage.from(bucket).info(key);
    if (error) {
      const message = errorMessage(error).toLowerCase();
      if (message.includes("not found") || message.includes("404")) return false;
      return null;
    }
    return data != null;
  } catch (err) {
    logCleanup("identity_doc_object_head_failed", {
      bucket,
      storagePath: key,
      message: errorMessage(err),
    });
    return null;
  }
}

// Deletes the object first. The row is removed only once the object is gone,
// so a failed delete cannot leave the row pointing at a missing file. If the
// object is already gone, the row is still removed.
async function removeOneIdentityDocument(
  supabase: SupabaseClient,
  storage: IdentityObjectStorage | undefined,
  volunteerId: string,
  row: IdentityDocumentRow,
): Promise<"removed" | "failed"> {
  let objectGone = false;
  try {
    await deleteStoredObject(supabase, storage, row.bucket, row.storage_path);
    objectGone = true;
  } catch (err) {
    logCleanup("identity_doc_object_delete_failed", {
      volunteerId,
      attachmentId: row.id,
      bucket: row.bucket,
      storagePath: row.storage_path,
      message: errorMessage(err),
    });
    const exists = await objectStillExists(supabase, storage, row.bucket, row.storage_path);
    // Keep the row when the file is still there, or when we cannot tell.
    // Drop it only when we know the object is already gone.
    objectGone = exists === false;
  }

  if (!objectGone) return "failed";

  const { error } = await supabase.from("attachments").delete().eq("id", row.id);
  if (error) {
    logCleanup("identity_doc_row_delete_failed", {
      volunteerId,
      attachmentId: row.id,
      bucket: row.bucket,
      storagePath: row.storage_path,
      message: errorMessage(error),
    });
    return "failed";
  }
  return "removed";
}

export async function removeIdentityDocuments(
  supabase: SupabaseClient,
  rows: IdentityDocumentRow[],
  storage: IdentityObjectStorage | undefined,
  volunteerId: string,
): Promise<Pick<IdentityDocCleanupResult, "removedAttachmentIds" | "failedAttachmentIds">> {
  const removedAttachmentIds: string[] = [];
  const failedAttachmentIds: string[] = [];
  for (const row of rows) {
    const outcome = await removeOneIdentityDocument(supabase, storage, volunteerId, row);
    if (outcome === "removed") removedAttachmentIds.push(row.id);
    else failedAttachmentIds.push(row.id);
  }
  return { removedAttachmentIds, failedAttachmentIds };
}

async function listIdentityDocuments(
  supabase: SupabaseClient,
  volunteerId: string,
): Promise<IdentityDocumentRow[]> {
  const { data, error } = await supabase
    .from("attachments")
    .select("id, bucket, storage_path")
    .eq("owner_type", "volunteer")
    .eq("owner_id", volunteerId)
    .eq("domain", "identity_doc");
  if (error) throw error;
  return (data ?? []) as IdentityDocumentRow[];
}

async function leftoverKeys(
  supabase: SupabaseClient,
  storage: IdentityObjectStorage | undefined,
  volunteerId: string,
): Promise<string[] | null> {
  const prefix = `volunteer/${volunteerId}/`;
  if (storage?.listKeys) {
    const keys = await storage.listKeys(prefix);
    return keys.filter((key) => key.startsWith(prefix));
  }

  try {
    const bucket = ATTACHMENT_POLICY.identity_doc.bucket;
    const folder = `volunteer/${volunteerId}`;
    const { data, error } = await supabase.storage.from(bucket).list(folder);
    if (error) throw new Error(errorMessage(error));
    return (data ?? [])
      .filter((entry) => {
        const item = entry as { name?: string; id?: string | null };
        return Boolean(item.name) && item.id !== null;
      })
      .map((entry) => `${folder}/${(entry as { name: string }).name}`);
  } catch (err) {
    // No listing API on this client. Known rows were already removed.
    logCleanup("identity_doc_orphan_sweep_skipped", {
      volunteerId,
      message: errorMessage(err),
    });
    return null;
  }
}

// Idempotent. Safe to call again after a partial failure: an object delete
// that already succeeded is a no-op, and the row is removed once the object
// is gone. When no attachment row remains, leftover objects under
// volunteer/{id}/ are deleted too. That covers historical rejects whose rows
// were removed while the R2 object stayed.
export async function cleanupIdentityDocuments(
  supabase: SupabaseClient,
  volunteerId: string,
  storage?: IdentityObjectStorage,
): Promise<IdentityDocCleanupResult> {
  const rows = await listIdentityDocuments(supabase, volunteerId);
  const removed = await removeIdentityDocuments(supabase, rows, storage, volunteerId);
  if (removed.failedAttachmentIds.length > 0) {
    return { identityDocumentRemoved: false, ...removed };
  }

  const remaining = await listIdentityDocuments(supabase, volunteerId);
  if (remaining.length > 0) {
    // A new upload landed while cleanup ran. Leave it alone.
    return { identityDocumentRemoved: true, ...removed };
  }

  let keys: string[] | null;
  try {
    keys = await leftoverKeys(supabase, storage, volunteerId);
  } catch (err) {
    logCleanup("identity_doc_orphan_list_failed", {
      volunteerId,
      message: errorMessage(err),
    });
    return { identityDocumentRemoved: false, ...removed };
  }
  if (keys === null) {
    return { identityDocumentRemoved: true, ...removed };
  }

  const bucket = ATTACHMENT_POLICY.identity_doc.bucket;
  for (const key of keys) {
    try {
      await deleteStoredObject(supabase, storage, bucket, key);
    } catch (err) {
      logCleanup("identity_doc_orphan_delete_failed", {
        volunteerId,
        bucket,
        storagePath: key,
        message: errorMessage(err),
      });
      return { identityDocumentRemoved: false, ...removed };
    }
  }

  return { identityDocumentRemoved: true, ...removed };
}
