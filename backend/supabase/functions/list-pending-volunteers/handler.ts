import { SupabaseClient } from "@supabase/supabase-js";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

export interface ListPendingVolunteersInput {
  limit?: number;
  offset?: number;
  search?: string;
}

export interface PendingVolunteer {
  id: string;
  volunteerCode: string;
  fullName: string;
  dob: string;
  idDocType: string | null;
  idDocNumber: string | null;
  city: string;
  institution: string;
  institutionBranch: string | null;
  submittedAt: string;
  idDocAttachmentId: string | null;
  physicalVerificationRequested: boolean;
}

export interface ListPendingVolunteersResult {
  volunteers: PendingVolunteer[];
  total: number;
}

// Central identity-review queue: gated only by canVerifyIdentity, never a
// per-org permission.
export async function listPendingVolunteers(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: ListPendingVolunteersInput,
): Promise<ListPendingVolunteersResult> {
  if (staffClaims.canVerifyIdentity !== true) throw new Error("forbidden");

  const limit = Math.min(input.limit ?? 25, 100);
  const offset = input.offset ?? 0;

  let query = supabase
    .from("volunteers")
    .select(
      "id, volunteer_code, full_name, dob, id_doc_type, id_doc_number, city, institution, institution_branch, physical_verification_requested, created_at",
      { count: "exact" },
    )
    // Pending review only. Rejected volunteers leave this queue until a new
    // identity document is finalized, which sets status back to
    // pending_verification. No status argument: callers already ask for the
    // pending queue, and a filter would let a rejected row with no new
    // document back in.
    .eq("status", "pending_verification");

  if (input.search) {
    const term = input.search.replace(/[%,]/g, "");
    query = query.or(
      `full_name.ilike.%${term}%,volunteer_code.ilike.%${term}%,id_doc_number.ilike.%${term}%`,
    );
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw error;

  const rows = data ?? [];
  const ids = rows.map((r) => r.id as string);

  const attachmentByOwner: Record<string, string> = {};
  if (ids.length > 0) {
    const { data: attachments, error: attachError } = await supabase
      .from("attachments")
      .select("id, owner_id, status, created_at")
      .eq("owner_type", "volunteer")
      .in("owner_id", ids)
      .eq("domain", "identity_doc");
    if (attachError) throw attachError;
    // A replacement upload leaves the previous ready document in place until
    // the new file is finalized. Prefer a ready document over a pending one,
    // and the newest ready document when a failed delete left the old file
    // beside the replacement.
    const chosen: Record<string, { id: string; status: string | null; createdAt: string }> = {};
    for (const a of attachments ?? []) {
      const owner = a.owner_id as string;
      const status = (a.status as string | undefined) ?? null;
      const createdAt = (a.created_at as string | undefined) ?? "";
      const candidate = { id: a.id as string, status, createdAt };
      const current = chosen[owner];
      if (!current) {
        chosen[owner] = candidate;
        continue;
      }
      const candidateReady = status === "ready";
      const currentReady = current.status === "ready";
      if ((candidateReady && !currentReady) || (candidateReady === currentReady && createdAt > current.createdAt)) {
        chosen[owner] = candidate;
      }
    }
    for (const [owner, attachment] of Object.entries(chosen)) {
      attachmentByOwner[owner] = attachment.id;
    }
  }

  return {
    volunteers: rows.map((r) => ({
      id: r.id as string,
      volunteerCode: (r.volunteer_code as string) ?? "",
      fullName: (r.full_name as string) ?? "",
      dob: r.dob as string,
      idDocType: (r.id_doc_type as string | null) ?? null,
      idDocNumber: (r.id_doc_number as string | null) ?? null,
      city: (r.city as string) ?? "",
      institution: (r.institution as string) ?? "",
      institutionBranch: (r.institution_branch as string | null) ?? null,
      submittedAt: r.created_at as string,
      idDocAttachmentId: attachmentByOwner[r.id as string] ?? null,
      physicalVerificationRequested: Boolean(r.physical_verification_requested),
    })),
    total: count ?? 0,
  };
}
