import { SupabaseClient } from "@supabase/supabase-js";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";

export interface IndexOrgVolunteersInput {
  organizationId: string;
  chapterId?: string | null;
  volunteerCodes: string[];
}

export interface IndexOrgVolunteersResult {
  indexedVolunteerIds: string[];
  skippedCodes: string[];
}

const ALLOWED_PERMISSIONS = [
  "chapters:write",
  "chapters:update",
  "team:write",
  "volunteers:update",
] as const;

export async function indexOrgVolunteers(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: IndexOrgVolunteersInput,
): Promise<IndexOrgVolunteersResult> {
  if (!input.organizationId || typeof input.organizationId !== "string") {
    throw new Error("missing_organization_id");
  }
  if (!Array.isArray(input.volunteerCodes)) {
    throw new Error("invalid_volunteer_codes");
  }

  const targetChapterId = input.chapterId ?? null;
  const authorized =
    staffClaims.platformOwner ||
    ALLOWED_PERMISSIONS.some((perm) =>
      staffHasPermission(staffClaims, input.organizationId, "youth-republic", perm, targetChapterId)
    );

  if (!authorized) {
    throw new Error("forbidden");
  }

  const normalizedCodes = Array.from(
    new Set(
      input.volunteerCodes
        .filter((code): code is string => typeof code === "string")
        .map((code) => code.trim().toUpperCase())
        .filter(Boolean),
    ),
  );

  if (normalizedCodes.length === 0) {
    return { indexedVolunteerIds: [], skippedCodes: [] };
  }

  // Only index active (identity-verified) volunteers into org_volunteer_index.
  // Pending and rejected accounts stay excluded from organization directories.
  const { data: volunteers, error } = await supabase
    .from("volunteers")
    .select("id, volunteer_code")
    .eq("status", "active")
    .in("volunteer_code", normalizedCodes);

  if (error) throw error;

  const matchedByCode = new Map<string, string>();
  for (const row of volunteers ?? []) {
    if (row.volunteer_code && row.id) {
      matchedByCode.set(String(row.volunteer_code).toUpperCase(), String(row.id));
    }
  }

  const indexedVolunteerIds: string[] = [];
  const skippedCodes: string[] = [];

  for (const code of normalizedCodes) {
    const volunteerId = matchedByCode.get(code);
    if (!volunteerId) {
      skippedCodes.push(code);
      continue;
    }

    const { error: rpcError } = await supabase.rpc("touch_org_volunteer_index", {
      p_org_id: input.organizationId,
      p_volunteer_id: volunteerId,
    });
    if (rpcError) throw rpcError;
    indexedVolunteerIds.push(volunteerId);
  }

  return { indexedVolunteerIds, skippedCodes };
}
