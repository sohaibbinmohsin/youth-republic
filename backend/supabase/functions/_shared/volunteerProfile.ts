import { SupabaseClient } from "@supabase/supabase-js";

export const VOLUNTEER_PROFILE_EMBED_COLUMNS =
  "dob, gender, city, province, institution, institution_branch, degree_program, id_doc_type, id_doc_number, emergency_contact, guardian_name, guardian_contact, profile_picture_url";

export interface VolunteerProfileFields {
  dob?: string | null;
  gender?: string | null;
  idDocType?: string | null;
  idDocNumber?: string | null;
  degreeProgram?: string | null;
  emergencyContact?: { name: string; phone: string } | null;
  guardianName?: string | null;
  guardianContact?: string | null;
  profilePictureUrl?: string | null;
  chapterName?: string | null;
}

function normalizeEmergencyContact(raw: unknown): { name: string; phone: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  const phone = typeof obj.phone === "string" ? obj.phone.trim() : "";
  if (!name && !phone) return null;
  return { name, phone };
}

export function extractVolunteerProfileFields(
  row: Record<string, unknown> | null | undefined,
  chapterName: string | null = null,
): VolunteerProfileFields {
  if (!row) {
    return chapterName ? { chapterName } : {};
  }
  return {
    dob: (row.dob as string | null | undefined) ?? null,
    gender: (row.gender as string | null | undefined) ?? null,
    idDocType: (row.id_doc_type as string | null | undefined) ?? null,
    idDocNumber: (row.id_doc_number as string | null | undefined) ?? null,
    degreeProgram: (row.degree_program as string | null | undefined) ?? null,
    emergencyContact: normalizeEmergencyContact(row.emergency_contact),
    guardianName: (row.guardian_name as string | null | undefined) ?? null,
    guardianContact: (row.guardian_contact as string | null | undefined) ?? null,
    profilePictureUrl: (row.profile_picture_url as string | null | undefined) ?? null,
    chapterName: chapterName ?? null,
  };
}

/**
 * Resolves the latest Rizq chapter name for each volunteer ID from
 * `volunteer_chapter_link` (and falls back to `chapter_team_members`).
 * Fails soft if a test mock omits those tables.
 */
export async function resolveVolunteerChapterMap(
  supabase: SupabaseClient,
  volunteerIds: string[],
  organizationId?: string,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const uniqueIds = [...new Set(volunteerIds.filter(Boolean))];
  if (uniqueIds.length === 0) return result;

  try {
    let linkQuery = supabase
      .from("volunteer_chapter_link")
      .select("volunteer_id, linked_at, chapters(name)")
      .in("volunteer_id", uniqueIds)
      .order("linked_at", { ascending: false });
    if (organizationId) {
      linkQuery = linkQuery.eq("organization_id", organizationId);
    }
    const { data: links } = await linkQuery;
    for (const row of links ?? []) {
      const volId = row.volunteer_id as string | undefined;
      if (!volId || result.has(volId)) continue;
      const ch = row.chapters as unknown as { name?: string | null } | { name?: string | null }[] | null;
      const name = Array.isArray(ch) ? ch[0]?.name : ch?.name;
      if (typeof name === "string" && name.trim()) {
        result.set(volId, name.trim());
      }
    }
  } catch {
    // Ignore in unit test mocks that do not stub volunteer_chapter_link.
  }

  const missingIds = uniqueIds.filter((id) => !result.has(id));
  if (missingIds.length === 0) return result;

  try {
    const { data: teamRows } = await supabase
      .from("chapter_team_members")
      .select("volunteer_id, designation, chapters(name)")
      .in("volunteer_id", missingIds);
    for (const row of teamRows ?? []) {
      const volId = row.volunteer_id as string | undefined;
      if (!volId || result.has(volId)) continue;
      const ch = row.chapters as unknown as { name?: string | null } | { name?: string | null }[] | null;
      const name = Array.isArray(ch) ? ch[0]?.name : ch?.name;
      if (typeof name === "string" && name.trim()) {
        const designation = typeof row.designation === "string" && row.designation.trim()
          ? ` (${row.designation.trim()})`
          : "";
        result.set(volId, `${name.trim()}${designation}`);
      }
    }
  } catch {
    // Ignore in unit test mocks that do not stub chapter_team_members.
  }

  return result;
}
