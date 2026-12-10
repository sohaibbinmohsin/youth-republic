import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";
import { syncChapter } from "./handler.ts";

function makeMockSupabase(existing: Record<string, unknown> | null = null) {
  const upserted: Record<string, unknown>[] = [];
  const supabase = {
    from: (_table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: existing, error: null }),
        }),
      }),
      upsert: (row: Record<string, unknown>) => {
        upserted.push(row);
        return Promise.resolve({ error: null });
      },
    }),
  } as unknown as SupabaseClient;
  return { supabase, upserted };
}

const ownerClaims: StaffClaims = {
  actorType: "staff",
  staffId: "staff-1",
  platformOwner: true,
  canVerifyIdentity: true,
  orgRoles: [],
  moduleAccess: [],
};

Deno.test("syncChapter upserts chapter name, city, status, logo_url, and about", async () => {
  const { supabase, upserted } = makeMockSupabase();
  const result = await syncChapter(supabase, ownerClaims, {
    chapterId: "ch-1",
    organizationId: "org-1",
    name: "Lahore Chapter",
    city: "Lahore",
    status: "active",
    logoUrl: "https://cdn.example.com/ch-1.png",
    about: "Lahore local team",
  });

  assertEquals(result, { chapterId: "ch-1" });
  assertEquals(upserted.length, 1);
  assertEquals(upserted[0], {
    id: "ch-1",
    organization_id: "org-1",
    name: "Lahore Chapter",
    city: "Lahore",
    status: "active",
    logo_url: "https://cdn.example.com/ch-1.png",
    about: "Lahore local team",
  });
});

Deno.test("syncChapter allows chapter-scoped chapters:write holder for matching chapter", async () => {
  const { supabase, upserted } = makeMockSupabase();
  const chapterClaims: StaffClaims = {
    actorType: "staff",
    staffId: "staff-2",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [
      {
        organizationId: "org-1",
        module: "youth-republic",
        permissions: ["chapters:write"],
        chapterScopes: { "chapters:write": ["ch-1"] },
      },
    ],
  };

  await syncChapter(supabase, chapterClaims, {
    chapterId: "ch-1",
    organizationId: "org-1",
    name: "Lahore Chapter",
    logoUrl: "https://cdn.example.com/logo.png",
  });
  assertEquals(upserted.length, 1);

  await assertRejects(
    () =>
      syncChapter(supabase, chapterClaims, {
        chapterId: "ch-2",
        organizationId: "org-1",
        name: "Karachi Chapter",
      }),
    Error,
    "forbidden",
  );
});
