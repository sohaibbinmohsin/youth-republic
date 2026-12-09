import { SupabaseClient } from "@supabase/supabase-js";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";
import { readScopeChapterIds } from "../_shared/opportunityChapter.ts";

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

export interface ActivityListRow {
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
  volunteerCity?: string | null;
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

  const chapterIds = readScopeChapterIds(staffClaims, input.organizationId, "hours:read");
  if (chapterIds) {
    const { data: chapterOpps, error: chapterErr } = await supabase
      .from("opportunities")
      .select("id")
      .eq("organization_id", input.organizationId)
      .in("chapter_id", chapterIds);
    if (chapterErr) throw chapterErr;
    const chapterOppIds = (chapterOpps ?? []).map((o) => o.id as string);
    opportunityIdFilter = opportunityIdFilter
      ? opportunityIdFilter.filter((id) => chapterOppIds.includes(id))
      : chapterOppIds;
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
      "id, role, activity_date, hours_submitted, hours_verified, verification_status, note, admin_notes, volunteers(id, full_name, volunteer_code, email, city), opportunities(name, type, chapter_id, city)",
      { count: "exact" },
    )
    .eq("organization_id", input.organizationId);
  if (ids) query = query.in("id", ids);
  if (opportunityIdFilter) query = query.in("opportunity_id", opportunityIdFilter);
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

  return {
    activity: (data ?? []).map((r) => {
      const vol = one(r.volunteers) as { id?: string; full_name?: string; volunteer_code?: string; email?: string; city?: string } | null;
      const opp = one(r.opportunities) as { name?: string; type?: string; chapter_id?: string | null; city?: string | null } | null;
      return {
        id: r.id as string,
        volunteerCode: vol?.volunteer_code ?? null,
        volunteerName: vol?.full_name ?? "",
        volunteerId: vol?.id ?? null,
        volunteerEmail: vol?.email ?? null,
        volunteerCity: vol?.city ?? null,
        opportunityName: opp?.name ?? "",
        activityType: opp?.type ?? "",
        chapterId: opp?.chapter_id ?? null,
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
