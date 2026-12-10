import { SupabaseClient } from "@supabase/supabase-js";
import { staffHasPermission, type StaffClaims } from "../_shared/verifyStaffToken.ts";

export interface SyncChapterInput {
  chapterId: string;
  organizationId: string;
  name: string;
  city?: string | null;
  status?: "active" | "inactive";
  logoUrl?: string | null;
  about?: string | null;
}

export async function syncChapter(
  supabase: SupabaseClient,
  claims: StaffClaims,
  input: SyncChapterInput,
): Promise<{ chapterId: string }> {
  if (!input?.chapterId || !input?.organizationId || !input?.name?.trim()) {
    throw new Error("invalid_input");
  }

  const allowed =
    claims.platformOwner ||
    staffHasPermission(claims, input.organizationId, "youth-republic", "chapters:write", input.chapterId);

  if (!allowed) {
    throw new Error("forbidden");
  }

  const { data: existing } = await supabase
    .from("chapters")
    .select("logo_url, about, city, status")
    .eq("id", input.chapterId)
    .maybeSingle();

  const { error } = await supabase.from("chapters").upsert({
    id: input.chapterId,
    organization_id: input.organizationId,
    name: input.name.trim(),
    city: input.city !== undefined ? (input.city?.trim() || null) : (existing?.city ?? null),
    status: input.status ?? existing?.status ?? "active",
    logo_url: input.logoUrl !== undefined ? (input.logoUrl?.trim() || null) : (existing?.logo_url ?? null),
    about: input.about !== undefined ? (input.about?.trim() || null) : (existing?.about ?? null),
  });

  if (error) throw new Error(error.message);
  return { chapterId: input.chapterId };
}
