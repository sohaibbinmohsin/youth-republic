import { SupabaseClient } from "@supabase/supabase-js";
import { type StaffClaims } from "./verifyStaffToken.ts";

/** The platform chapter id an opportunity is filed under, or null (org-wide). */
export async function opportunityChapterId(
  supabase: SupabaseClient,
  opportunityId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("opportunities")
    .select("chapter_id")
    .eq("id", opportunityId)
    .single();
  return (data?.chapter_id as string | null) ?? null;
}

export function extractChapterIdFromAffiliation(
  affiliation: unknown,
): { hasAffiliation: boolean; chapterId: string | null } {
  if (!affiliation || typeof affiliation !== "object" || Array.isArray(affiliation)) {
    return { hasAffiliation: false, chapterId: null };
  }
  const record = affiliation as { affiliated?: unknown; chapterId?: unknown };
  if (typeof record.affiliated !== "boolean") {
    return { hasAffiliation: false, chapterId: null };
  }
  if (record.affiliated && typeof record.chapterId === "string" && record.chapterId.trim()) {
    return { hasAffiliation: true, chapterId: record.chapterId.trim() };
  }
  return { hasAffiliation: true, chapterId: null };
}

/**
 * Effective chapter id for an activity_hours row:
 * 1. opportunity.chapter_id when the drive is chapter-owned.
 * 2. application.chapter_affiliation.chapterId when present on the application
 *    (explicit `affiliated: false` or `"Other"` resolves to `null`, no fallback).
 * 3. Latest volunteer_chapter_link.chapter_id for `(volunteer_id, organization_id)`.
 */
export async function resolveActivityHoursChapterId(
  supabase: SupabaseClient,
  input: {
    organizationId: string;
    opportunityId: string;
    volunteerId: string;
  },
): Promise<string | null> {
  const driveChapterId = await opportunityChapterId(supabase, input.opportunityId);
  if (driveChapterId) return driveChapterId;

  const { data: app } = await supabase
    .from("applications")
    .select("chapter_affiliation")
    .eq("opportunity_id", input.opportunityId)
    .eq("volunteer_id", input.volunteerId)
    .maybeSingle();

  const extracted = extractChapterIdFromAffiliation(app?.chapter_affiliation);
  if (extracted.hasAffiliation) return extracted.chapterId;

  const { data: link } = await supabase
    .from("volunteer_chapter_link")
    .select("chapter_id")
    .eq("organization_id", input.organizationId)
    .eq("volunteer_id", input.volunteerId)
    .order("linked_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (link?.chapter_id as string | null) ?? null;
}

export async function resolveActivityHoursChapterMap(
  supabase: SupabaseClient,
  organizationId: string,
  rows: Array<{
    id: string;
    opportunityId: string;
    opportunityChapterId: string | null;
    volunteerId: string | null;
  }>,
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const orgWideRows = rows.filter((r) => !r.opportunityChapterId && r.volunteerId);
  for (const r of rows) {
    result.set(r.id, r.opportunityChapterId ?? null);
  }
  if (orgWideRows.length === 0) return result;

  const oppIds = [...new Set(orgWideRows.map((r) => r.opportunityId))];
  const volIds = [...new Set(orgWideRows.map((r) => r.volunteerId!))];

  const [{ data: apps }, { data: links }] = await Promise.all([
    supabase
      .from("applications")
      .select("volunteer_id, opportunity_id, chapter_affiliation")
      .in("opportunity_id", oppIds)
      .in("volunteer_id", volIds),
    supabase
      .from("volunteer_chapter_link")
      .select("volunteer_id, chapter_id, linked_at")
      .eq("organization_id", organizationId)
      .in("volunteer_id", volIds)
      .order("linked_at", { ascending: false }),
  ]);

  const appMap = new Map<string, { hasAffiliation: boolean; chapterId: string | null }>();
  for (const a of apps ?? []) {
    const key = `${a.volunteer_id}:${a.opportunity_id}`;
    appMap.set(key, extractChapterIdFromAffiliation(a.chapter_affiliation));
  }

  const linkMap = new Map<string, string>();
  for (const l of links ?? []) {
    const volId = l.volunteer_id as string;
    if (!linkMap.has(volId) && typeof l.chapter_id === "string") {
      linkMap.set(volId, l.chapter_id);
    }
  }

  for (const r of orgWideRows) {
    const key = `${r.volunteerId}:${r.opportunityId}`;
    const appInfo = appMap.get(key);
    if (appInfo?.hasAffiliation) {
      result.set(r.id, appInfo.chapterId);
    } else {
      result.set(r.id, linkMap.get(r.volunteerId!) ?? null);
    }
  }

  return result;
}

/**
 * The chapter ids a caller's read scope is limited to for `readPermission`, or
 * `null` when unrestricted (platform owner, no scope entry, or an empty list).
 */
export function readScopeChapterIds(
  claims: StaffClaims,
  organizationId: string,
  readPermission: string,
): string[] | null {
  if (claims.platformOwner) return null;
  const entry = claims.moduleAccess.find(
    (m) => m.organizationId === organizationId && m.module === "youth-republic",
  );
  const scope = entry?.chapterScopes?.[readPermission];
  return scope && scope.length > 0 ? scope : null;
}

export interface OpportunityListScope {
  /** `null` means every chapter, including org-wide drives. */
  chapterIds: string[] | null;
  /**
   * When set, drives this staff member created are included even if their
   * chapter is outside `chapterIds` (including a null, org-wide chapter).
   */
  createdByStaffId: string | null;
}

const OPPORTUNITY_LIST_KEYS = ["opportunities:read", "opportunities:write"] as const;

/**
 * Who may see which drives on the admin noticeboard.
 *
 * A key the caller holds with no chapter scope (or an empty one) is
 * unrestricted, and one unrestricted key opens the whole org — that is how
 * super admins, org admins, and "view all, edit mine" stay unchanged.
 * When every held list key is chapter-scoped, the visible chapters are the
 * union of those scopes. `createdByStaffId` is set in that case so a drive
 * the caller filed (often org-wide, `chapter_id` null) is not dropped.
 */
export function opportunityListScope(
  claims: StaffClaims,
  organizationId: string,
): OpportunityListScope {
  if (claims.platformOwner) return { chapterIds: null, createdByStaffId: null };
  const entry = claims.moduleAccess.find(
    (m) => m.organizationId === organizationId && m.module === "youth-republic",
  );
  const held = OPPORTUNITY_LIST_KEYS.filter((key) => entry?.permissions.includes(key));
  if (held.length === 0) return { chapterIds: null, createdByStaffId: null };

  const unrestricted = held.some((key) => {
    const scope = entry?.chapterScopes?.[key];
    return !scope || scope.length === 0;
  });
  if (unrestricted) return { chapterIds: null, createdByStaffId: null };

  const ids = new Set<string>();
  for (const key of held) {
    for (const id of entry?.chapterScopes?.[key] ?? []) {
      if (id) ids.add(id);
    }
  }
  return {
    chapterIds: [...ids],
    createdByStaffId: claims.staffId || null,
  };
}
