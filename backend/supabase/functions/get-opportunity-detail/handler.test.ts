import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { getOpportunityDetail } from "./handler.ts";

function sbWith(
  row: Record<string, unknown> | null,
  chapters: Array<{ id: string; name: string; city: string | null }> = [],
) {
  return {
    from(table: string) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return Promise.resolve({ data: chapters, error: null });
        },
        async single() {
          if (table === "opportunities") {
            return row
              ? { data: row, error: null }
              : { data: null, error: { message: "no rows" } };
          }
          return { data: null, error: null };
        },
      };
    },
  } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

const seededRow = {
  id: "opp-1",
  name: "Ramadan Food Drive",
  description: "Pack and distribute food hampers.",
  about: "A city-wide volunteer effort during Ramadan.",
  duties: ["Sort donations", "Pack hampers", "Deliver to families"],
  eligibility: ["18 or older", "Available on weekends"],
  what_to_bring: ["ID card", "Water bottle"],
  type: "environment",
  location: "Lahore",
  is_online: false,
  application_open_at: null,
  application_deadline: null,
  activity_start_at: null,
  activity_end_at: null,
  capacity: 40,
  status_override: null,
  deactivated_at: null,
  organization_id: "org-1",
  application_form: {
    version: 1,
    fields: [
      { id: "why", type: "long_text", label: "Why do you want to join?" },
      { id: "phone", type: "phone", label: "Contact number", required: true },
      { id: "consent", type: "checkbox", label: "I accept the terms", required: true },
    ],
  },
  organizations: {
    name: "Rizq",
    about: "Fighting hunger across Pakistan.",
    logo_url: "https://cdn.example.com/rizq.png",
  },
};

Deno.test("getOpportunityDetail maps every content array and org branding field", async () => {
  const result = await getOpportunityDetail(sbWith(seededRow), { opportunityId: "opp-1" });

  assertEquals(result.id, "opp-1");
  assertEquals(result.name, "Ramadan Food Drive");
  assertEquals(result.about, "A city-wide volunteer effort during Ramadan.");
  assertEquals(result.duties, ["Sort donations", "Pack hampers", "Deliver to families"]);
  assertEquals(result.eligibility, ["18 or older", "Available on weekends"]);
  assertEquals(result.whatToBring, ["ID card", "Water bottle"]);
  assertEquals(result.type, "environment");
  assertEquals(result.location, "Lahore");
  assertEquals(result.isOnline, false);
  assertEquals(result.capacity, 40);
  assertEquals(result.orgId, "org-1");
  assertEquals(result.orgName, "Rizq");
  assertEquals(result.orgAbout, "Fighting hunger across Pakistan.");
  assertEquals(result.orgLogoUrl, "https://cdn.example.com/rizq.png");
  assertEquals(result.applicationForm.fields.length, 3);
});

Deno.test("getOpportunityDetail computes status via computeOpportunityStatus (coming_soon before applications open)", async () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const result = await getOpportunityDetail(
    sbWith({ ...seededRow, application_open_at: future }),
    { opportunityId: "opp-1" },
  );
  assertEquals(result.computedStatus, "coming_soon");
});

Deno.test("getOpportunityDetail computes 'open' with no scheduling signal", async () => {
  const result = await getOpportunityDetail(sbWith(seededRow), { opportunityId: "opp-1" });
  assertEquals(result.computedStatus, "open");
});

Deno.test("getOpportunityDetail returns the application_form verbatim", async () => {
  const result = await getOpportunityDetail(sbWith(seededRow), { opportunityId: "opp-1" });
  assertEquals(result.applicationForm, seededRow.application_form);
});

Deno.test("getOpportunityDetail throws not_found for an unknown id", async () => {
  await assertRejects(
    () => getOpportunityDetail(sbWith(null), { opportunityId: "missing" }),
    Error,
    "not_found",
  );
});

Deno.test("getOpportunityDetail returns coverImageUrl when set", async () => {
  const result = await getOpportunityDetail(
    sbWith({ ...seededRow, cover_image_url: "https://assets.example.com/cover.webp" }),
    { opportunityId: "opp-1" },
  );
  assertEquals(result.coverImageUrl, "https://assets.example.com/cover.webp");
});

Deno.test("getOpportunityDetail returns null coverImageUrl when not set", async () => {
  const result = await getOpportunityDetail(sbWith(seededRow), { opportunityId: "opp-1" });
  assertEquals(result.coverImageUrl, null);
});

Deno.test("getOpportunityDetail throws not_found for anon callers on draft, pending_approval, rejected, or deactivated drives", async () => {
  for (const status_override of ["draft", "pending_approval", "rejected"]) {
    await assertRejects(
      () => getOpportunityDetail(sbWith({ ...seededRow, status_override }), { opportunityId: "opp-1" }, null),
      Error,
      "not_found",
    );
  }
  await assertRejects(
    () =>
      getOpportunityDetail(
        sbWith({ ...seededRow, deactivated_at: "2026-01-01T00:00:00Z" }),
        { opportunityId: "opp-1" },
        null,
      ),
    Error,
    "not_found",
  );
});

Deno.test("getOpportunityDetail omits staff review fields for anon callers on open drives", async () => {
  const rowWithReview = {
    ...seededRow,
    status_override: "open",
    created_by: "staff-1",
    submitted_by_staff_id: "staff-1",
    submitted_at: "2026-01-01T00:00:00Z",
    reviewed_by_staff_id: "staff-2",
    reviewed_at: "2026-01-02T00:00:00Z",
    rejection_reason: null,
  };
  const result = await getOpportunityDetail(sbWith(rowWithReview), { opportunityId: "opp-1" }, null);
  assertEquals(result.computedStatus, "open");
  assertEquals("createdBy" in result, false);
  assertEquals("submittedByStaffId" in result, false);
  assertEquals("submittedAt" in result, false);
  assertEquals("reviewedByStaffId" in result, false);
  assertEquals("reviewedAt" in result, false);
  assertEquals("rejectionReason" in result, false);
});

Deno.test("getOpportunityDetail returns review fields for authorized staff on pending_approval drives", async () => {
  const rowWithReview = {
    ...seededRow,
    chapter_id: "ch-1",
    status_override: "pending_approval",
    created_by: "staff-1",
    submitted_by_staff_id: "staff-1",
    submitted_at: "2026-01-01T00:00:00Z",
    reviewed_by_staff_id: "staff-2",
    reviewed_at: "2026-01-02T00:00:00Z",
    rejection_reason: "Needs clearer venue",
  };
  const staffClaims: import("../_shared/verifyStaffToken.ts").StaffClaims = {
    actorType: "staff",
    staffId: "staff-2",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [{
      organizationId: "org-1",
      module: "youth-republic",
      permissions: ["opportunities:read"],
      chapterScopes: { "opportunities:read": ["ch-1"] },
    }],
  };
  const result = await getOpportunityDetail(sbWith(rowWithReview), { opportunityId: "opp-1" }, staffClaims);
  assertEquals(result.computedStatus, "pending_approval");
  assertEquals(result.createdBy, "staff-1");
  assertEquals(result.submittedByStaffId, "staff-1");
  assertEquals(result.submittedAt, "2026-01-01T00:00:00Z");
  assertEquals(result.reviewedByStaffId, "staff-2");
  assertEquals(result.reviewedAt, "2026-01-02T00:00:00Z");
  assertEquals(result.rejectionReason, "Needs clearer venue");
});

Deno.test("getOpportunityDetail rejects unauthorized staff with forbidden", async () => {
  const otherChapterStaff: import("../_shared/verifyStaffToken.ts").StaffClaims = {
    actorType: "staff",
    staffId: "staff-9",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [{
      organizationId: "org-1",
      module: "youth-republic",
      permissions: ["opportunities:read"],
      chapterScopes: { "opportunities:read": ["ch-other"] },
    }],
  };
  await assertRejects(
    () => getOpportunityDetail(sbWith({ ...seededRow, chapter_id: "ch-1" }), { opportunityId: "opp-1" }, otherChapterStaff),
    Error,
    "forbidden",
  );
});

Deno.test("getOpportunityDetail returns orgChapters for the opportunity organization", async () => {
  const chapters = [
    { id: "ch-1", name: "Islamabad Chapter", city: "Islamabad" },
    { id: "ch-2", name: "Lahore Chapter", city: "Lahore" },
  ];
  const result = await getOpportunityDetail(sbWith(seededRow, chapters), { opportunityId: "opp-1" });
  assertEquals(result.orgChapters, chapters);
});


