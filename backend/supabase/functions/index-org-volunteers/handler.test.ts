import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "@supabase/supabase-js";
import { indexOrgVolunteers } from "./handler.ts";
import { listVolunteers } from "../list-volunteers/handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

function testClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

async function makeOrg(supabase: ReturnType<typeof testClient>) {
  const { data, error } = await supabase.from("organizations").insert({
    id: crypto.randomUUID(),
    name: "Roster Index Test Org",
    slug: `roster-index-${crypto.randomUUID()}`,
  }).select("id").single();
  if (error || !data) throw new Error(`failed to create org: ${error?.message}`);
  return data.id as string;
}

async function makeVolunteer(
  supabase: ReturnType<typeof testClient>,
  overrides: Partial<{ volunteer_code: string; full_name: string; status: string }> = {},
) {
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email: `roster-index-${crypto.randomUUID()}@example.com`,
    email_confirm: true,
  });
  if (authError || !authUser.user) throw new Error(`failed to create auth user: ${authError?.message}`);

  const code = overrides.volunteer_code ?? `YR-2026-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const { data, error } = await supabase.from("volunteers").insert({
    auth_user_id: authUser.user.id,
    volunteer_code: code,
    full_name: overrides.full_name ?? "Roster Member",
    email: `roster-index-${crypto.randomUUID()}@example.com`,
    phone: `0300-${Math.floor(Math.random() * 10000000)}`,
    dob: "1999-01-01",
    gender: "female",
    city: "Lahore",
    province: "Punjab",
    country: "Pakistan",
    institution: "LUMS",
    degree_program: "BSCS",
    status: overrides.status ?? "active",
  }).select("id, volunteer_code").single();

  if (error || !data) throw new Error(`failed to create volunteer: ${error?.message}`);
  return { id: data.id as string, volunteerCode: data.volunteer_code as string };
}

function makeClaims(
  orgId: string,
  permissions: string[],
  chapterScopes?: Record<string, string[]>,
): StaffClaims {
  return {
    actorType: "staff",
    staffId: "staff-1",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: orgId }],
    moduleAccess: [
      {
        organizationId: orgId,
        module: "youth-republic",
        permissions,
        ...(chapterScopes ? { chapterScopes } : {}),
      },
    ],
  };
}

Deno.test("indexOrgVolunteers links active verified volunteers so they appear in listVolunteers and skips unverified/unknown codes", async () => {
  const supabase = testClient();
  const orgId = await makeOrg(supabase);
  const activeVol = await makeVolunteer(supabase, { full_name: "Verified Roster Lead", status: "active" });
  const pendingVol = await makeVolunteer(supabase, { full_name: "Pending Volunteer", status: "pending_verification" });
  const rejectedVol = await makeVolunteer(supabase, { full_name: "Rejected Volunteer", status: "rejected" });

  const claims = makeClaims(orgId, ["chapters:write", "volunteers:read"]);

  // Before indexing, none appear in the org's volunteers directory.
  const before = await listVolunteers(supabase, claims, { organizationId: orgId });
  assertEquals(before.volunteers.length, 0);

  const result = await indexOrgVolunteers(supabase, claims, {
    organizationId: orgId,
    chapterId: "chapter-1",
    volunteerCodes: [
      activeVol.volunteerCode.toLowerCase(),
      activeVol.volunteerCode, // duplicate should be deduped
      pendingVol.volunteerCode,
      rejectedVol.volunteerCode,
      "YR-9999-000000",
    ],
  });

  assertEquals(result.indexedVolunteerIds, [activeVol.id]);
  assertEquals(result.skippedCodes, [
    pendingVol.volunteerCode,
    rejectedVol.volunteerCode,
    "YR-9999-000000",
  ]);

  // After indexing, the verified roster volunteer appears in listVolunteers.
  const after = await listVolunteers(supabase, claims, { organizationId: orgId });
  assertEquals(after.volunteers.map((v) => v.id), [activeVol.id]);
});

Deno.test("indexOrgVolunteers allows chapter-scoped Chapter Lead for their own chapter and rejects other chapters", async () => {
  const supabase = testClient();
  const orgId = await makeOrg(supabase);
  const activeVol = await makeVolunteer(supabase, { status: "active" });

  const chapterLeadClaims = makeClaims(orgId, ["chapters:write"], {
    "chapters:write": ["chapter-own"],
  });

  const allowed = await indexOrgVolunteers(supabase, chapterLeadClaims, {
    organizationId: orgId,
    chapterId: "chapter-own",
    volunteerCodes: [activeVol.volunteerCode],
  });
  assertEquals(allowed.indexedVolunteerIds, [activeVol.id]);

  await assertRejects(
    () =>
      indexOrgVolunteers(supabase, chapterLeadClaims, {
        organizationId: orgId,
        chapterId: "chapter-other",
        volunteerCodes: [activeVol.volunteerCode],
      }),
    Error,
    "forbidden",
  );
});

Deno.test("indexOrgVolunteers rejects callers without chapter/team write permission", async () => {
  const supabase = testClient();
  const orgId = await makeOrg(supabase);
  const auditorClaims = makeClaims(orgId, ["volunteers:read", "hours:read"]);

  await assertRejects(
    () =>
      indexOrgVolunteers(supabase, auditorClaims, {
        organizationId: orgId,
        chapterId: "chapter-1",
        volunteerCodes: ["YR-2026-000001"],
      }),
    Error,
    "forbidden",
  );
});
