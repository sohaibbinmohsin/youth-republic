import { SupabaseClient } from "@supabase/supabase-js";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";
import {
  extractChapterIdFromAffiliation,
  readScopeChapterIds,
  resolveActivityHoursChapterMap,
} from "../_shared/opportunityChapter.ts";

import {
  extractVolunteerProfileFields,
  resolveVolunteerChapterMap,
  VOLUNTEER_PROFILE_EMBED_COLUMNS,
  type VolunteerProfileFields,
} from "../_shared/volunteerProfile.ts";

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export interface ListActivityHoursInput {
  organizationId: string;
  activityType?: string;
  participationStatus?: string;
  verificationStatus?: string;
  opportunityId?: string;
  search?: string;
  ids?: string[];
  limit?: number;
  offset?: number;
}

export interface ActivityListRow extends VolunteerProfileFields {
  id: string;
  volunteerCode?: string | null;
  volunteerName: string;
  opportunityName: string;
  activityType: string;
  role: string | null;
  activityDate: string;
  hoursSubmitted: number;
  hoursVerified: number | null;
  verificationStatus: string;
  note?: string | null;
  adminNotes: string | null;
  photoAttachmentIds?: string[];
  volunteerId?: string | null;
  volunteerEmail?: string | null;
  volunteerPhone?: string | null;
  volunteerCity?: string | null;
  volunteerProvince?: string | null;
  volunteerInstitution?: string | null;
  volunteerInstitutionBranch?: string | null;
  volunteerStatus?: string | null;
  chapterId?: string | null;
  opportunityCity?: string | null;
}

export interface ListActivityHoursResult {
  activity: ActivityListRow[];
  total: number;
}

export async function listActivityHours(
  supabase: SupabaseClient,
  staffClaims: StaffClaims,
  input: ListActivityHoursInput,
): Promise<ListActivityHoursResult> {
  if (!staffHasPermission(staffClaims, input.organizationId, "youth-republic", "hours:read")) {
    throw new Error("forbidden");
  }

  const ids = Array.isArray(input.ids)
    ? input.ids.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, 100)
    : null;
  if (ids && ids.length === 0) return { activity: [], total: 0 };

  const limit = Math.min(input.limit ?? (ids ? ids.length : 25), 100);
  const offset = input.offset ?? 0;

  let opportunityIdFilter: string[] | null = null;
  if (input.activityType) {
    const { data: opportunityRows, error: opportunityError } = await supabase
      .from("opportunities")
      .select("id")
      .eq("organization_id", input.organizationId)
      .eq("type", input.activityType);
    if (opportunityError) throw opportunityError;
    opportunityIdFilter = (opportunityRows ?? []).map((o) => o.id as string);
    if (opportunityIdFilter.length === 0) return { activity: [], total: 0 };
  }

  if (input.opportunityId) {
    if (opportunityIdFilter) {
      opportunityIdFilter = opportunityIdFilter.includes(input.opportunityId) ? [input.opportunityId] : [];
      if (opportunityIdFilter.length === 0) return { activity: [], total: 0 };
    } else {
      opportunityIdFilter = [input.opportunityId];
    }
  }

  let scopeOrExpr: string | null = null;
  const chapterIds = readScopeChapterIds(staffClaims, input.organizationId, "hours:read");
  if (chapterIds) {
    const chapterSet = new Set(chapterIds);
    const { data: orgOpps, error: oppErr } = await supabase
      .from("opportunities")
      .select("id, chapter_id")
      .eq("organization_id", input.organizationId);
    if (oppErr) throw oppErr;

    const allowedOppSet = opportunityIdFilter ? new Set(opportunityIdFilter) : null;
    const chapterOppIds: string[] = [];
    const orgWideOppIds: string[] = [];
    for (const o of orgOpps ?? []) {
      const id = o.id as string;
      if (allowedOppSet && !allowedOppSet.has(id)) continue;
      if (o.chapter_id && chapterSet.has(o.chapter_id as string)) {
        chapterOppIds.push(id);
      } else if (!o.chapter_id) {
        orgWideOppIds.push(id);
      }
    }

    const orParts: string[] = [];
    if (chapterOppIds.length > 0) {
      orParts.push(`opportunity_id.in.(${chapterOppIds.join(",")})`);
    }

    if (orgWideOppIds.length > 0) {
      const [{ data: apps, error: appsErr }, { data: links, error: linksErr }] = await Promise.all([
        supabase
          .from("applications")
          .select("volunteer_id, opportunity_id, chapter_affiliation")
          .in("opportunity_id", orgWideOppIds),
        supabase
          .from("volunteer_chapter_link")
          .select("volunteer_id, chapter_id, linked_at")
          .eq("organization_id", input.organizationId)
          .order("linked_at", { ascending: false }),
      ]);
      if (appsErr) throw appsErr;
      if (linksErr) throw linksErr;

      const latestLinkByVol = new Map<string, string>();
      for (const l of links ?? []) {
        const volId = l.volunteer_id as string;
        if (!latestLinkByVol.has(volId) && typeof l.chapter_id === "string") {
          latestLinkByVol.set(volId, l.chapter_id);
        }
      }

      const appByOppVol = new Map<string, { hasAffiliation: boolean; chapterId: string | null }>();
      for (const a of apps ?? []) {
        appByOppVol.set(`${a.opportunity_id}:${a.volunteer_id}`, extractChapterIdFromAffiliation(a.chapter_affiliation));
      }

      const matchedVolsByOpp = new Map<string, Set<string>>();
      for (const oppId of orgWideOppIds) {
        const vols = new Set<string>();
        for (const [volId, chId] of latestLinkByVol.entries()) {
          if (!chapterSet.has(chId)) continue;
          const appInfo = appByOppVol.get(`${oppId}:${volId}`);
          if (!appInfo?.hasAffiliation) vols.add(volId);
        }
        for (const a of apps ?? []) {
          if (a.opportunity_id !== oppId) continue;
          const appInfo = extractChapterIdFromAffiliation(a.chapter_affiliation);
          if (appInfo.hasAffiliation && appInfo.chapterId && chapterSet.has(appInfo.chapterId)) {
            vols.add(a.volunteer_id as string);
          }
        }
        if (vols.size > 0) matchedVolsByOpp.set(oppId, vols);
      }

      for (const [oppId, vols] of matchedVolsByOpp.entries()) {
        orParts.push(`and(opportunity_id.eq.${oppId},volunteer_id.in.(${[...vols].join(",")}))`);
      }
    }

    if (orParts.length === 0) return { activity: [], total: 0 };
    scopeOrExpr = orParts.join(",");
  }

  let participationIdFilter: string[] | null = null;
  if (input.participationStatus) {
    const { data: participationRows, error: participationError } = await supabase
      .from("participation")
      .select("id")
      .eq("organization_id", input.organizationId)
      .eq("status", input.participationStatus);
    if (participationError) throw participationError;
    participationIdFilter = (participationRows ?? []).map((p) => p.id as string);
    if (participationIdFilter.length === 0) return { activity: [], total: 0 };
  }

  let query = supabase
    .from("activity_hours")
    .select(
      `id, opportunity_id, role, activity_date, hours_submitted, hours_verified, verification_status, note, admin_notes, volunteers(id, full_name, volunteer_code, email, phone, status, ${VOLUNTEER_PROFILE_EMBED_COLUMNS}), opportunities(name, type, chapter_id, city)`,
      { count: "exact" },
    )
    .eq("organization_id", input.organizationId);
  if (ids) query = query.in("id", ids);
  if (opportunityIdFilter) query = query.in("opportunity_id", opportunityIdFilter);
  if (scopeOrExpr) query = query.or(scopeOrExpr);
  if (participationIdFilter) query = query.in("participation_id", participationIdFilter);
  if (input.verificationStatus === "pending") {
    query = query.in("verification_status", ["recorded", "pending"]);
  } else if (input.verificationStatus && input.verificationStatus !== "all") {
    query = query.eq("verification_status", input.verificationStatus);
  }

  const rawSearch = input.search?.trim();
  if (rawSearch) {
    const safeSearch = rawSearch.replace(/[(),]/g, " ").trim();
    if (safeSearch) {
      const term = `%${safeSearch}%`;
      const [{ data: volRows }, { data: oppRows }] = await Promise.all([
        supabase
          .from("volunteers")
          .select("id")
          .or(`full_name.ilike.${term},volunteer_code.ilike.${term}`)
          .limit(500),
        supabase
          .from("opportunities")
          .select("id")
          .eq("organization_id", input.organizationId)
          .ilike("name", term)
          .limit(500),
      ]);
      const orParts: string[] = [];
      const volIds = (volRows ?? []).map((v) => v.id as string);
      const oppIds = (oppRows ?? []).map((o) => o.id as string);
      if (volIds.length > 0) orParts.push(`volunteer_id.in.(${volIds.join(",")})`);
      if (oppIds.length > 0) orParts.push(`opportunity_id.in.(${oppIds.join(",")})`);
      if (orParts.length === 0) return { activity: [], total: 0 };
      query = query.or(orParts.join(","));
    }
  }

  const { data, error, count } = await query.order("activity_date", { ascending: true }).range(offset, offset + limit - 1);
  if (error) throw error;

  const rowIds = (data ?? []).map((r) => r.id as string);
  const photosByHour = new Map<string, string[]>();
  if (rowIds.length > 0) {
    const { data: photoRows } = await supabase
      .from("attachments")
      .select("id, owner_id")
      .eq("domain", "session_photo")
      .eq("owner_type", "activity_hours")
      .eq("status", "ready")
      .in("owner_id", rowIds);
    for (const att of photoRows ?? []) {
      const ownerId = att.owner_id as string;
      const list = photosByHour.get(ownerId) ?? [];
      list.push(att.id as string);
      photosByHour.set(ownerId, list);
    }
  }

  const resolvedChapterByHourId = await resolveActivityHoursChapterMap(
    supabase,
    input.organizationId,
    (data ?? []).map((r) => {
      const vol = one(r.volunteers) as { id?: string } | null;
      const opp = one(r.opportunities) as { chapter_id?: string | null } | null;
      return {
        id: r.id as string,
        opportunityId: r.opportunity_id as string,
        opportunityChapterId: opp?.chapter_id ?? null,
        volunteerId: vol?.id ?? null,
      };
    }),
  );

  const volIdsForChapter = (data ?? [])
    .map((r) => (one(r.volunteers) as { id?: string } | null)?.id)
    .filter((id): id is string => Boolean(id));
  const chapterMap = await resolveVolunteerChapterMap(supabase, volIdsForChapter, input.organizationId);

  return {
    activity: (data ?? []).map((r) => {
      const vol = one(r.volunteers) as Record<string, unknown> | null;
      const opp = one(r.opportunities) as { name?: string; type?: string; chapter_id?: string | null; city?: string | null } | null;
      const volId = (vol?.id as string | undefined) ?? null;
      return {
        id: r.id as string,
        volunteerCode: (vol?.volunteer_code as string | null | undefined) ?? null,
        volunteerName: (vol?.full_name as string | undefined) ?? "",
        volunteerId: volId,
        volunteerEmail: (vol?.email as string | null | undefined) ?? null,
        volunteerPhone: (vol?.phone as string | null | undefined) ?? null,
        volunteerCity: (vol?.city as string | null | undefined) ?? null,
        volunteerProvince: (vol?.province as string | null | undefined) ?? null,
        volunteerInstitution: (vol?.institution as string | null | undefined) ?? null,
        volunteerInstitutionBranch: (vol?.institution_branch as string | null | undefined) ?? null,
        volunteerStatus: (vol?.status as string | null | undefined) ?? null,
        ...extractVolunteerProfileFields(vol, volId ? chapterMap.get(volId) ?? null : null),
        opportunityName: opp?.name ?? "",
        activityType: opp?.type ?? "",
        chapterId: resolvedChapterByHourId.get(r.id as string) ?? opp?.chapter_id ?? null,
        opportunityCity: opp?.city ?? null,
        role: r.role as string | null,
        activityDate: r.activity_date as string,
        hoursSubmitted: r.hours_submitted as number,
        hoursVerified: r.hours_verified as number | null,
        verificationStatus: r.verification_status as string,
        note: (r.note as string | null) ?? null,
        adminNotes: r.admin_notes as string | null,
        photoAttachmentIds: photosByHour.get(r.id as string) ?? [],
      };
    }),
    total: count ?? 0,
  };
}
