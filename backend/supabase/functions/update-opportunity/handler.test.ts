import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "@supabase/supabase-js";
import { updateOpportunity } from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";
import { signDriveApprovalGrant } from "../_shared/driveApprovalGrant.ts";

function testClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

const staffClaims = (
  orgId: string,
  permission: string,
  staffId = crypto.randomUUID(),
  canPublishDrivesDirectly = true,
): StaffClaims => ({
  actorType: "staff",
  staffId,
  platformOwner: false,
  canVerifyIdentity: false,
  orgRoles: [{ organizationId: orgId }],
  moduleAccess: [{
    organizationId: orgId,
    module: "youth-republic",
    permissions: [permission],
    canPublishDrivesDirectly,
  }],
});

async function seedOrg(supabase: ReturnType<typeof testClient>): Promise<string> {
  const id = crypto.randomUUID();
  const { error } = await supabase.from("organizations").insert({
    id, name: "Fixture Org", slug: `fixture-${id}`,
  });
  if (error) throw error;
  return id;
}

Deno.test("updateOpportunity publishes by setting status_override and logs the action", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Draft Opp", type: "event",
  }).select("id").single();

  await updateOpportunity(supabase, staffClaims(orgId, "opportunities:update"), {
    opportunityId: opportunity!.id, organizationId: orgId, statusOverride: "open",
  });

  const { data: updated } = await supabase.from("opportunities").select("status_override").eq("id", opportunity!.id).single();
  assertEquals(updated!.status_override, "open");

  const { data: logRows } = await supabase
    .from("admin_action_log")
    .select("*")
    .eq("target_id", opportunity!.id)
    .eq("action", "opportunity_updated");
  assertEquals(logRows?.length, 1);
});

Deno.test("updateOpportunity rejects a cross-tenant write even when the caller holds opportunities:update in the org they claim", async () => {
  const supabase = testClient();
  const orgA = await seedOrg(supabase);
  const orgB = await seedOrg(supabase);
  const originalName = `Org B Opp ${crypto.randomUUID()}`;
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgB, name: originalName, type: "event",
  }).select("id").single();

  // Staff genuinely hold opportunities:update for org A and pass orgA in the
  // input, but the referenced opportunity actually belongs to org B.
  await assertRejects(
    () => updateOpportunity(supabase, staffClaims(orgA, "opportunities:update"), {
      opportunityId: opportunity!.id, organizationId: orgA, name: "hijacked", statusOverride: "closed",
    }),
    Error,
    "forbidden",
  );

  const { data: unchanged } = await supabase
    .from("opportunities")
    .select("name, status_override, organization_id")
    .eq("id", opportunity!.id)
    .single();
  assertEquals(unchanged!.name, originalName);
  assertEquals(unchanged!.status_override, null);
  assertEquals(unchanged!.organization_id, orgB);
});

Deno.test("updateOpportunity rejects staff without opportunities:update for the org", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Draft Opp", type: "event",
  }).select("id").single();

  await assertRejects(
    () => updateOpportunity(supabase, staffClaims(orgId, "opportunities:read"), {
      opportunityId: opportunity!.id, organizationId: orgId, statusOverride: "open",
    }),
    Error,
    "forbidden",
  );
});

Deno.test("updateOpportunity lets staff with opportunities:delete deactivate an opportunity, and its computed status becomes closed", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Deactivate Target", type: "event",
  }).select("id").single();

  const deactivatedAt = new Date().toISOString();
  await updateOpportunity(supabase, staffClaims(orgId, "opportunities:delete"), {
    opportunityId: opportunity!.id, organizationId: orgId, deactivatedAt,
  });

  const { data: updated } = await supabase
    .from("opportunities")
    .select("deactivated_at, opportunity_status")
    .eq("id", opportunity!.id)
    .single();
  assertEquals(new Date(updated!.deactivated_at).getTime(), new Date(deactivatedAt).getTime());
  assertEquals(updated!.opportunity_status, "closed");
});

Deno.test("updateOpportunity permanently deletes opportunity and logs when hardDelete is true", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Delete Target", type: "event",
  }).select("id").single();

  await updateOpportunity(supabase, staffClaims(orgId, "opportunities:delete"), {
    opportunityId: opportunity!.id, organizationId: orgId, hardDelete: true,
  });

  const { data: found } = await supabase.from("opportunities").select("id").eq("id", opportunity!.id).maybeSingle();
  assertEquals(found, null);

  const { data: logRows } = await supabase
    .from("admin_action_log")
    .select("*")
    .eq("target_id", opportunity!.id)
    .eq("action", "opportunity_deleted");
  assertEquals(logRows?.length, 1);
});

Deno.test("updateOpportunity rejects staff without opportunities:delete trying hardDelete", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Delete Target", type: "event",
  }).select("id").single();

  await assertRejects(
    () => updateOpportunity(supabase, staffClaims(orgId, "opportunities:update"), {
      opportunityId: opportunity!.id, organizationId: orgId, hardDelete: true,
    }),
    Error,
    "forbidden",
  );
});

Deno.test("updateOpportunity rejects staff with only opportunities:update trying to set deactivatedAt", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Deactivate Target", type: "event",
  }).select("id").single();

  await assertRejects(
    () => updateOpportunity(supabase, staffClaims(orgId, "opportunities:update"), {
      opportunityId: opportunity!.id, organizationId: orgId, deactivatedAt: new Date().toISOString(),
    }),
    Error,
    "forbidden",
  );

  const { data: unchanged } = await supabase
    .from("opportunities")
    .select("deactivated_at")
    .eq("id", opportunity!.id)
    .single();
  assertEquals(unchanged!.deactivated_at, null);
});

Deno.test("updateOpportunity persists about, duties, eligibility and whatToBring", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Content Target", type: "event",
  }).select("id").single();

  await updateOpportunity(supabase, staffClaims(orgId, "opportunities:update"), {
    opportunityId: opportunity!.id,
    organizationId: orgId,
    about: "Rewritten prose.",
    duties: ["Set up chairs"],
    eligibility: ["Any age"],
    whatToBring: ["ID card", "Pen"],
  });

  const { data: updated } = await supabase
    .from("opportunities")
    .select("about, duties, eligibility, what_to_bring")
    .eq("id", opportunity!.id)
    .single();
  assertEquals(updated!.about, "Rewritten prose.");
  assertEquals(updated!.duties, ["Set up chairs"]);
  assertEquals(updated!.eligibility, ["Any age"]);
  assertEquals(updated!.what_to_bring, ["ID card", "Pen"]);
});

Deno.test("updateOpportunity validates applicationForm and rejects an invalid one with invalid_form", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Form Target", type: "event",
  }).select("id").single();

  await assertRejects(
    () => updateOpportunity(supabase, staffClaims(orgId, "opportunities:update"), {
      opportunityId: opportunity!.id,
      organizationId: orgId,
      applicationForm: { version: 1, fields: [{ type: "bogus" }] },
    }),
    Error,
    "invalid_form",
  );
});

Deno.test("updateOpportunity writes a valid applicationForm definition", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Form Target", type: "event",
  }).select("id").single();
  const form = {
    version: 1,
    fields: [{ id: "q1", type: "short_text", label: "Full name" }],
  };

  await updateOpportunity(supabase, staffClaims(orgId, "opportunities:update"), {
    opportunityId: opportunity!.id,
    organizationId: orgId,
    applicationForm: form,
  });

  const { data: updated } = await supabase
    .from("opportunities")
    .select("application_form")
    .eq("id", opportunity!.id)
    .single();
  assertEquals(updated!.application_form, form);
});

Deno.test("updateOpportunity gates the new content fields on opportunities:update", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Guard Target", type: "event",
  }).select("id").single();

  await assertRejects(
    () => updateOpportunity(supabase, staffClaims(orgId, "opportunities:read"), {
      opportunityId: opportunity!.id, organizationId: orgId, about: "sneaky edit",
    }),
    Error,
    "forbidden",
  );
});

Deno.test("updateOpportunity lets staff with opportunities:delete reactivate an opportunity by setting deactivatedAt to null", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const { data: opportunity } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Reactivate Target", type: "event", deactivated_at: new Date().toISOString(),
  }).select("id").single();

  await updateOpportunity(supabase, staffClaims(orgId, "opportunities:delete"), {
    opportunityId: opportunity!.id, organizationId: orgId, deactivatedAt: null,
  });

  const { data: updated } = await supabase
    .from("opportunities")
    .select("deactivated_at, opportunity_status")
    .eq("id", opportunity!.id)
    .single();
  assertEquals(updated!.deactivated_at, null);
  assertEquals(updated!.opportunity_status, "open");
});

const scopedClaims = (
  orgId: string,
  permission: string,
  scopes?: Record<string, string[]>,
  canPublishDrivesDirectly = true,
): StaffClaims => ({
  actorType: "staff",
  staffId: crypto.randomUUID(),
  platformOwner: false,
  canVerifyIdentity: false,
  orgRoles: [{ organizationId: orgId }],
  moduleAccess: [{
    organizationId: orgId,
    module: "youth-republic",
    permissions: [permission],
    canPublishDrivesDirectly,
    ...(scopes ? { chapterScopes: scopes } : {}),
  }],
});

Deno.test("updateOpportunity: a chapter-scoped updater can only touch its own chapter's opportunity", async () => {
  const supabase = testClient();
  const orgId = await seedOrg(supabase);
  const lums = crypto.randomUUID();
  const nust = crypto.randomUUID();

  const mk = async (chapterId: string | null) =>
    (await supabase.from("opportunities").insert({
      organization_id: orgId, name: `Opp ${chapterId ?? "org"}`, type: "event", chapter_id: chapterId,
    }).select("id").single()).data!.id as string;
  const lumsOpp = await mk(lums);
  const nustOpp = await mk(nust);
  const orgOpp = await mk(null);

  const claims = scopedClaims(orgId, "opportunities:update", { "opportunities:update": [lums] });

  await updateOpportunity(supabase, claims, { opportunityId: lumsOpp, organizationId: orgId, name: "LUMS renamed" });
  const { data: renamed } = await supabase.from("opportunities").select("name").eq("id", lumsOpp).single();
  assertEquals(renamed!.name, "LUMS renamed");

  await assertRejects(
    () => updateOpportunity(supabase, claims, { opportunityId: nustOpp, organizationId: orgId, name: "nope" }),
    Error, "forbidden",
  );
  await assertRejects(
    () => updateOpportunity(supabase, claims, { opportunityId: orgOpp, organizationId: orgId, name: "nope" }),
    Error, "forbidden",
  );
});

Deno.test("coverImageUrl is written to cover_image_url patch when provided", async () => {
  const patches: Record<string, unknown>[] = [];
  const mockSupabase = {
    from: (_table: string) => ({
      select: (_: string) => ({
        eq: (_k: string, _v: string) => ({
          single: async () => ({
            data: {
              id: "opp-1",
              organization_id: "org-1",
              name: "Test Drive",
              chapter_id: null,
              is_online: false,
              city: "Lahore",
              venue: null,
              location: "Lahore",
            },
            error: null,
          }),
        }),
      }),
      update: (patch: Record<string, unknown>) => {
        patches.push(patch);
        return {
          eq: (_k: string, _v: string) => ({
            eq: (_k2: string, _v2: string) => ({ error: null }),
          }),
        };
      },
      insert: (_: unknown) => ({ error: null }),
    }),
  } as unknown as import("@supabase/supabase-js").SupabaseClient;

  await updateOpportunity(mockSupabase, staffClaims("org-1", "opportunities:update"), {
    opportunityId: "opp-1",
    organizationId: "org-1",
    coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/staff-1/abc.webp",
  });

  assertEquals(patches.length, 1);
  assertEquals(
    patches[0].cover_image_url,
    "https://yr-assets.themohsinproject.org/opportunity_covers/staff-1/abc.webp",
  );
});

Deno.test("coverImageUrl null clears cover_image_url to null", async () => {
  const patches: Record<string, unknown>[] = [];
  const mockSupabase = {
    from: (_table: string) => ({
      select: (_: string) => ({
        eq: (_k: string, _v: string) => ({
          single: async () => ({
            data: {
              id: "opp-2",
              organization_id: "org-1",
              name: "Drive",
              chapter_id: null,
              is_online: false,
              city: "Karachi",
              venue: null,
              location: "Karachi",
            },
            error: null,
          }),
        }),
      }),
      update: (patch: Record<string, unknown>) => {
        patches.push(patch);
        return { eq: () => ({ eq: () => ({ error: null }) }) };
      },
      insert: () => ({ error: null }),
    }),
  } as unknown as import("@supabase/supabase-js").SupabaseClient;

  await updateOpportunity(mockSupabase, staffClaims("org-1", "opportunities:update"), {
    opportunityId: "opp-2",
    organizationId: "org-1",
    coverImageUrl: null,
  });

  assertEquals(patches[0].cover_image_url, null);
});

Deno.test("updateOpportunity allows chapter-scoped opportunities:write holder to edit their own chapter drive and cover", async () => {
  const patches: Record<string, unknown>[] = [];
  const makeMock = (row: { chapter_id: string | null; created_by?: string | null }) => ({
    from: (_table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              id: "opp-1",
              organization_id: "org-1",
              name: "Kickoff",
              chapter_id: row.chapter_id,
              created_by: row.created_by ?? null,
              is_online: false,
              city: "Lahore",
              venue: null,
              location: "Lahore",
            },
            error: null,
          }),
        }),
      }),
      update: (patch: Record<string, unknown>) => {
        patches.push(patch);
        return { eq: () => ({ eq: () => ({ error: null }) }) };
      },
      insert: () => ({ error: null }),
    }),
  }) as unknown as import("@supabase/supabase-js").SupabaseClient;

  const claims = scopedClaims("org-1", "opportunities:write", { "opportunities:write": ["ch-ivy"] });

  // Own chapter succeeds (including cover image upload save)
  await updateOpportunity(makeMock({ chapter_id: "ch-ivy" }), claims, {
    opportunityId: "opp-1",
    organizationId: "org-1",
    coverImageUrl: "https://yr-assets.themohsinproject.org/opportunity_covers/s1/k.webp",
  });
  assertEquals(patches.length, 1);
  assertEquals(patches[0].cover_image_url, "https://yr-assets.themohsinproject.org/opportunity_covers/s1/k.webp");

  // Different chapter is still rejected
  await assertRejects(
    () => updateOpportunity(makeMock({ chapter_id: "ch-other" }), claims, {
      opportunityId: "opp-1",
      organizationId: "org-1",
      name: "Should fail",
    }),
    Error,
    "forbidden",
  );

  // Org-wide drive created by this same lead is allowed
  await updateOpportunity(makeMock({ chapter_id: null, created_by: claims.staffId }), claims, {
    opportunityId: "opp-1",
    organizationId: "org-1",
    name: "Own org-wide drive",
  });
  assertEquals(patches.length, 2);

  // Org-wide drive created by someone else is rejected
  await assertRejects(
    () => updateOpportunity(makeMock({ chapter_id: null, created_by: "someone-else" }), claims, {
      opportunityId: "opp-1",
      organizationId: "org-1",
      name: "Other org-wide drive",
    }),
    Error,
    "forbidden",
  );
});

function makeMockUpdateSupabase(
  row: {
    id?: string;
    organization_id?: string;
    name?: string;
    chapter_id?: string | null;
    created_by?: string | null;
    status_override?: string | null;
    submitted_by_staff_id?: string | null;
    application_open_at?: string | null;
    application_deadline?: string | null;
    activity_start_at?: string | null;
    activity_end_at?: string | null;
    deactivated_at?: string | null;
  },
  patches: Record<string, unknown>[],
) {
  return {
    from: (_table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              id: row.id ?? "opp-1",
              organization_id: row.organization_id ?? "org-1",
              name: row.name ?? "Drive",
              chapter_id: row.chapter_id ?? null,
              created_by: row.created_by ?? null,
              is_online: false,
              city: "Lahore",
              venue: null,
              location: "Lahore",
              status_override: row.status_override ?? null,
              submitted_by_staff_id: row.submitted_by_staff_id ?? null,
              application_open_at: row.application_open_at ?? null,
              application_deadline: row.application_deadline ?? null,
              activity_start_at: row.activity_start_at ?? null,
              activity_end_at: row.activity_end_at ?? null,
              deactivated_at: row.deactivated_at ?? null,
            },
            error: null,
          }),
        }),
      }),
      update: (patch: Record<string, unknown>) => {
        patches.push(patch);
        return { eq: () => ({ eq: () => ({ error: null }) }) };
      },
      insert: () => ({ error: null }),
    }),
  } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

Deno.test("updateOpportunity: non-direct role submitting a draft is coerced to pending_approval", async () => {
  const patches: Record<string, unknown>[] = [];
  const claims = staffClaims("org-1", "opportunities:write", "staff-submitter", false);

  await updateOpportunity(
    makeMockUpdateSupabase({ status_override: "draft", created_by: "staff-submitter" }, patches),
    claims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      statusOverride: "open",
    },
  );

  assertEquals(patches.length, 1);
  assertEquals(patches[0].status_override, "pending_approval");
  assertEquals(patches[0].submitted_by_staff_id, "staff-submitter");
  assertEquals(typeof patches[0].submitted_at, "string");
  assertEquals(patches[0].rejection_reason, null);
});

Deno.test("updateOpportunity: non-direct role editing an already-live drive transitions it to pending_approval", async () => {
  for (const liveStatus of [null, "open", "coming_soon", "in_progress", "closed"]) {
    const patches: Record<string, unknown>[] = [];
    const claims = staffClaims("org-1", "opportunities:update", "staff-editor", false);

    await updateOpportunity(
      makeMockUpdateSupabase({ status_override: liveStatus }, patches),
      claims,
      {
        opportunityId: "opp-1",
        organizationId: "org-1",
        name: "Edited Live Drive",
      },
    );

    assertEquals(patches.length, 1);
    assertEquals(patches[0].status_override, "pending_approval");
    assertEquals(patches[0].submitted_by_staff_id, "staff-editor");
    assertEquals(typeof patches[0].submitted_at, "string");
    assertEquals(patches[0].rejection_reason, null);
  }
});

Deno.test("updateOpportunity: non-submitter non-direct role cannot edit a pending_approval drive, while original submitter and direct publisher can", async () => {
  const nonSubmitterClaims = staffClaims("org-1", "opportunities:update", "city-lead-1", false);
  const submitterClaims = staffClaims("org-1", "opportunities:update", "chapter-lead-1", false);
  const directPublisherClaims = staffClaims("org-1", "opportunities:update", "org-admin-1", true);

  await assertRejects(
    () =>
      updateOpportunity(
        makeMockUpdateSupabase(
          { status_override: "pending_approval", submitted_by_staff_id: "chapter-lead-1" },
          [],
        ),
        nonSubmitterClaims,
        {
          opportunityId: "opp-1",
          organizationId: "org-1",
          name: "City Lead Direct Edit",
        },
      ),
    Error,
    "forbidden",
  );

  const submitterPatches: Record<string, unknown>[] = [];
  await updateOpportunity(
    makeMockUpdateSupabase(
      { status_override: "pending_approval", submitted_by_staff_id: "chapter-lead-1" },
      submitterPatches,
    ),
    submitterClaims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      name: "Submitter Edit",
    },
  );
  assertEquals(submitterPatches.length, 1);
  assertEquals(submitterPatches[0].name, "Submitter Edit");

  const adminPatches: Record<string, unknown>[] = [];
  await updateOpportunity(
    makeMockUpdateSupabase(
      { status_override: "pending_approval", submitted_by_staff_id: "chapter-lead-1" },
      adminPatches,
    ),
    directPublisherClaims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      name: "Admin Edit",
    },
  );
  assertEquals(adminPatches.length, 1);
  assertEquals(adminPatches[0].name, "Admin Edit");
});

Deno.test("updateOpportunity: valid driveApprovalGrant allows approving or rejecting a pending_approval drive", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const cityLeadClaims = staffClaims("org-1", "opportunities:update", "city-lead-1", false);

  const approveGrant = await signDriveApprovalGrant({
    opportunityId: "opp-1",
    organizationId: "org-1",
    decision: "approved",
    reviewerStaffId: "city-lead-1",
  });
  const approvePatches: Record<string, unknown>[] = [];
  await updateOpportunity(
    makeMockUpdateSupabase(
      { status_override: "pending_approval", submitted_by_staff_id: "chapter-lead-1" },
      approvePatches,
    ),
    cityLeadClaims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      statusOverride: "open",
    },
    { driveApprovalGrant: approveGrant },
  );
  assertEquals(approvePatches.length, 1);
  assertEquals(approvePatches[0].status_override, "open");
  assertEquals(approvePatches[0].reviewed_by_staff_id, "city-lead-1");
  assertEquals(typeof approvePatches[0].reviewed_at, "string");
  assertEquals(approvePatches[0].rejection_reason, null);

  const rejectGrant = await signDriveApprovalGrant({
    opportunityId: "opp-1",
    organizationId: "org-1",
    decision: "rejected",
    reviewerStaffId: "city-lead-1",
    rejectionReason: "Missing venue details",
  });
  const rejectPatches: Record<string, unknown>[] = [];
  await updateOpportunity(
    makeMockUpdateSupabase(
      { status_override: "pending_approval", submitted_by_staff_id: "chapter-lead-1" },
      rejectPatches,
    ),
    cityLeadClaims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      statusOverride: "rejected",
      rejectionReason: "Missing venue details",
    },
    { driveApprovalGrant: rejectGrant },
  );
  assertEquals(rejectPatches.length, 1);
  assertEquals(rejectPatches[0].status_override, "rejected");
  assertEquals(rejectPatches[0].reviewed_by_staff_id, "city-lead-1");
  assertEquals(typeof rejectPatches[0].reviewed_at, "string");
  assertEquals(rejectPatches[0].rejection_reason, "Missing venue details");
});

Deno.test("updateOpportunity: direct publisher publishes and edits live drives directly without grant", async () => {
  const patches: Record<string, unknown>[] = [];
  const adminClaims = staffClaims("org-1", "opportunities:update", "org-admin-1", true);

  await updateOpportunity(
    makeMockUpdateSupabase({ status_override: "open" }, patches),
    adminClaims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      name: "Direct Admin Edit",
      statusOverride: "open",
    },
  );

  assertEquals(patches.length, 1);
  assertEquals(patches[0].status_override, "open");
  assertEquals(patches[0].name, "Direct Admin Edit");
});

Deno.test("updateOpportunity: chapter-scoped City Lead can approve a drive in another chapter via valid driveApprovalGrant", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-shared-secret-32-characters!");
  const cityLeadClaims: StaffClaims = {
    actorType: "staff",
    staffId: "city-lead-1",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [{
      organizationId: "org-1",
      module: "youth-republic",
      permissions: ["opportunities:write"],
      chapterScopes: { "opportunities:write": ["chapter-lums"] },
      canPublishDrivesDirectly: false,
    }],
  };

  const approveGrant = await signDriveApprovalGrant({
    opportunityId: "opp-1",
    organizationId: "org-1",
    decision: "approved",
    reviewerStaffId: "city-lead-1",
  });

  const patches: Record<string, unknown>[] = [];
  await updateOpportunity(
    makeMockUpdateSupabase(
      {
        chapter_id: "chapter-nust",
        status_override: "pending_approval",
        submitted_by_staff_id: "chapter-lead-nust",
      },
      patches,
    ),
    cityLeadClaims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      statusOverride: "open",
    },
    { driveApprovalGrant: approveGrant },
  );

  assertEquals(patches.length, 1);
  assertEquals(patches[0].status_override, "open");
  assertEquals(patches[0].reviewed_by_staff_id, "city-lead-1");
});

Deno.test("updateOpportunity: impactStats-only update on a status_override null completed drive preserves status_override null", async () => {
  const patches: Record<string, unknown>[] = [];
  const leadClaims = staffClaims("org-1", "opportunities:write", "chapter-lead-1", false);
  const pastStart = new Date(Date.now() - 10 * 86_400_000).toISOString();
  const pastEnd = new Date(Date.now() - 8 * 86_400_000).toISOString();

  await updateOpportunity(
    makeMockUpdateSupabase(
      {
        status_override: null,
        activity_start_at: pastStart,
        activity_end_at: pastEnd,
      },
      patches,
    ),
    leadClaims,
    {
      opportunityId: "opp-1",
      organizationId: "org-1",
      impactStats: { mealsServed: 250 },
    },
  );

  assertEquals(patches.length, 1);
  assertEquals(patches[0].impact_stats, { mealsServed: 250 });
  assertEquals("status_override" in patches[0], false);
});



