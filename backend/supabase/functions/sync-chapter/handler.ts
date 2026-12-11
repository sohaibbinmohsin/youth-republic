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
  if (
    typeof input?.chapterId !== "string" ||
    !input.chapterId.trim() ||
    typeof input?.organizationId !== "string" ||
    !input.organizationId.trim() ||
    typeof input?.name !== "string" ||
    !input.name.trim()
  ) {
    throw new Error("invalid_input");
  }

  if (
    input.status !== undefined &&
    input.status !== "active" &&
    input.status !== "inactive"
  ) {
    throw new Error("invalid_status");
  }

  const chapterId = input.chapterId.trim();
  const organizationId = input.organizationId.trim();

  const allowed =
    claims.platformOwner ||
    staffHasPermission(claims, organizationId, "youth-republic", "chapters:write", chapterId);

  if (!allowed) {
    throw new Error("forbidden");
  }

  const { data: existing } = await supabase
    .from("chapters")
    .select("logo_url, about, city, status")
    .eq("id", chapterId)
    .maybeSingle();

  const { error } = await supabase.from("chapters").upsert(
    {
      id: chapterId,
      organization_id: organizationId,
      name: input.name.trim(),
      city: input.city !== undefined ? (input.city?.trim() || null) : (existing?.city ?? null),
      status: input.status ?? existing?.status ?? "active",
      logo_url: input.logoUrl !== undefined ? (input.logoUrl?.trim() || null) : (existing?.logo_url ?? null),
      about: input.about !== undefined ? (input.about?.trim() || null) : (existing?.about ?? null),
    },
    { onConflict: "id" },
  );

  if (error) throw new Error(error.message);
  return { chapterId };
}
