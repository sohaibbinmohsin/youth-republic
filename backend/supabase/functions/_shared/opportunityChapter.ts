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
