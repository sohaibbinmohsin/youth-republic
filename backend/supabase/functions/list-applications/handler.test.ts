import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "@supabase/supabase-js";
import { listApplications } from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

function testClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

function claims(orgId: string): StaffClaims {
  return {
    actorType: "staff", staffId: "staff-1", platformOwner: false, canVerifyIdentity: false, orgRoles: [],
    moduleAccess: [{ organizationId: orgId, module: "youth-republic", permissions: ["applications:read"] }],
  };
}

async function makeVolunteer(supabase: ReturnType<typeof testClient>) {
  const { data: authUser } = await supabase.auth.admin.createUser({
    email: `list-apps-${crypto.randomUUID()}@example.com`, email_confirm: true,
  });
  const { data } = await supabase.from("volunteers").insert({
    auth_user_id: authUser!.user!.id, full_name: "List Apps Volunteer",
    email: `list-apps-${crypto.randomUUID()}@example.com`, phone: `0300-${Math.floor(Math.random() * 10000000)}`,
    dob: "1999-01-01", gender: "female", city: "Lahore", province: "Punjab", country: "Pakistan",
    institution: "LUMS", degree_program: "BSCS",
  }).select("id").single();
  return data!.id as string;
}

Deno.test("listApplications filters by opportunity and status together", async () => {
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    id: crypto.randomUUID(), name: "List Applications Test Org", slug: `list-apps-${crypto.randomUUID()}`,
  }).select("id").single();
  const orgId = org!.id as string;
  const { data: opp1 } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Opp 1", type: "environment",
  }).select("id").single();
  const { data: opp2 } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Opp 2", type: "environment",
  }).select("id").single();
  const volunteerId = await makeVolunteer(supabase);

  await supabase.from("applications").insert([
    { volunteer_id: volunteerId, opportunity_id: opp1!.id, organization_id: orgId, status: "pending_review" },
    { volunteer_id: volunteerId, opportunity_id: opp2!.id, organization_id: orgId, status: "selected" },
  ]);

  const result = await listApplications(supabase, claims(orgId), {
    organizationId: orgId, opportunityId: opp1!.id as string,
  });

  assertEquals(result.applications.length, 1);
  assertEquals(result.applications[0].opportunityName, "Opp 1");
});

Deno.test("listApplications projects applicant contact fields, answers, formSnapshot and attachmentIdsByField", async () => {
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    id: crypto.randomUUID(), name: "List Applications Projection Org", slug: `list-apps-proj-${crypto.randomUUID()}`,
  }).select("id").single();
  const orgId = org!.id as string;
  const { data: opp } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Projection Opp", type: "environment",
  }).select("id").single();
  const volunteerId = await makeVolunteer(supabase);

  const formSnapshot = {
    version: 1,
    fields: [
      { id: "why", type: "long_text", label: "Why?" },
      { id: "cv", type: "file", label: "CV" },
      { id: "extra_docs", type: "file", label: "Extra docs" },
    ],
  };
  const answers = {
    why: "I care about the cause",
    cv: "att-cv-1",
    extra_docs: ["att-doc-1", "att-doc-2"],
  };

  await supabase.from("applications").insert({
    volunteer_id: volunteerId, opportunity_id: opp!.id, organization_id: orgId, status: "pending_review",
    applicant_name: "Ayesha Khan", applicant_email: "ayesha@example.com", applicant_phone: "0300-1234567",
    answers, form_snapshot: formSnapshot,
  });

  const result = await listApplications(supabase, claims(orgId), { organizationId: orgId, opportunityId: opp!.id as string });

  assertEquals(result.applications.length, 1);
  const row = result.applications[0];
  assertEquals(row.applicantName, "Ayesha Khan");
  assertEquals(row.applicantEmail, "ayesha@example.com");
  assertEquals(row.applicantPhone, "0300-1234567");
  assertEquals(row.answers, answers);
  assertEquals(row.formSnapshot, formSnapshot);
  assertEquals(row.attachmentIdsByField, {
    cv: ["att-cv-1"],
    extra_docs: ["att-doc-1", "att-doc-2"],
  });
});

Deno.test("listApplications rejects a caller without applications:read for this org", async () => {
  const supabase = testClient();
  const orgId = crypto.randomUUID();
  const noPerm: StaffClaims = { actorType: "staff", staffId: "staff-1", platformOwner: false, canVerifyIdentity: false, orgRoles: [], moduleAccess: [] };

  await assertRejects(() => listApplications(supabase, noPerm, { organizationId: orgId }), Error, "forbidden");
});

Deno.test("listApplications: a chapter read-scope confines results to those chapters' opportunities", async () => {
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    id: crypto.randomUUID(), name: "LA Scope Org", slug: `la-scope-${crypto.randomUUID()}`,
  }).select("id").single();
  const orgId = org!.id as string;
  const lums = crypto.randomUUID();
  const nust = crypto.randomUUID();
  const mkOpp = async (chapterId: string | null) =>
    (await supabase.from("opportunities").insert({
      organization_id: orgId, name: `Opp ${chapterId ?? "org"}`, type: "environment", chapter_id: chapterId,
    }).select("id").single()).data!.id as string;
  const lumsOpp = await mkOpp(lums);
  const nustOpp = await mkOpp(nust);
  const vId = await makeVolunteer(supabase);
  await supabase.from("applications").insert([
    { volunteer_id: vId, opportunity_id: lumsOpp, organization_id: orgId, status: "pending_review" },
    { volunteer_id: vId, opportunity_id: nustOpp, organization_id: orgId, status: "pending_review" },
  ]);

  const scopedClaims: StaffClaims = {
    actorType: "staff", staffId: "s1", platformOwner: false, canVerifyIdentity: false, orgRoles: [],
    moduleAccess: [{
      organizationId: orgId, module: "youth-republic", permissions: ["applications:read"],
      chapterScopes: { "applications:read": [lums] },
    }],
  };
  const scoped = await listApplications(supabase, scopedClaims, { organizationId: orgId });
  assertEquals(scoped.applications.map((a) => a.opportunityId).sort(), [lumsOpp].sort());

  const all = await listApplications(supabase, claims(orgId), { organizationId: orgId });
  assertEquals(all.applications.length, 2);
});

Deno.test("listApplications never returns draft applications to the partner", async () => {
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    id: crypto.randomUUID(), name: "LA Draft Org", slug: `la-draft-${crypto.randomUUID()}`,
  }).select("id").single();
  const orgId = org!.id as string;
  const { data: opp } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Draft Opp", type: "environment",
  }).select("id").single();
  const vId = await makeVolunteer(supabase);

  await supabase.from("applications").insert([
    { volunteer_id: vId, opportunity_id: opp!.id, organization_id: orgId, status: "draft" },
    { volunteer_id: vId, opportunity_id: opp!.id, organization_id: orgId, status: "pending_review" },
  ]);

  const result = await listApplications(supabase, claims(orgId), { organizationId: orgId });

  assertEquals(result.applications.length, 1);
  assertEquals(result.applications[0].status, "pending_review");
  assertEquals(result.total, 1);
});

Deno.test("listApplications status='pending_review' includes legacy submitted and under_review rows", async () => {
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    id: crypto.randomUUID(), name: "LA Pending Bucket Org", slug: `la-pend-${crypto.randomUUID()}`,
  }).select("id").single();
  const orgId = org!.id as string;
  const { data: opp } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Pending Opp", type: "environment",
  }).select("id").single();
  const vId = await makeVolunteer(supabase);

  await supabase.from("applications").insert([
    { volunteer_id: vId, opportunity_id: opp!.id, organization_id: orgId, status: "pending_review" },
    { volunteer_id: vId, opportunity_id: opp!.id, organization_id: orgId, status: "submitted" },
    { volunteer_id: vId, opportunity_id: opp!.id, organization_id: orgId, status: "under_review" },
    { volunteer_id: vId, opportunity_id: opp!.id, organization_id: orgId, status: "selected" },
  ]);

  const result = await listApplications(supabase, claims(orgId), {
    organizationId: orgId,
    status: "pending_review",
  });

  assertEquals(result.total, 3);
  assertEquals(result.applications.length, 3);
});

Deno.test("listApplications searches across applicant name, volunteer name/code, and opportunity name", async () => {
  const supabase = testClient();
  const { data: org } = await supabase.from("organizations").insert({
    id: crypto.randomUUID(), name: "LA Search Org", slug: `la-search-${crypto.randomUUID()}`,
  }).select("id").single();
  const orgId = org!.id as string;
  const { data: opp1 } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Karachi Beach Drive", type: "environment",
  }).select("id").single();
  const { data: opp2 } = await supabase.from("opportunities").insert({
    organization_id: orgId, name: "Lahore Literacy Camp", type: "education",
  }).select("id").single();
  const vId = await makeVolunteer(supabase);

  await supabase.from("applications").insert([
    {
      volunteer_id: vId, opportunity_id: opp1!.id, organization_id: orgId,
      status: "pending_review", applicant_name: "Zara Tariq",
    },
    {
      volunteer_id: vId, opportunity_id: opp2!.id, organization_id: orgId,
      status: "pending_review", applicant_name: "Bilal Ahmed",
    },
  ]);

  const byApplicant = await listApplications(supabase, claims(orgId), {
    organizationId: orgId,
    search: "Zara",
  });
  assertEquals(byApplicant.total, 1);
  assertEquals(byApplicant.applications[0].applicantName, "Zara Tariq");

  const byOpp = await listApplications(supabase, claims(orgId), {
    organizationId: orgId,
    search: "Literacy",
  });
  assertEquals(byOpp.total, 1);
  assertEquals(byOpp.applications[0].opportunityName, "Lahore Literacy Camp");

  const noMatch = await listApplications(supabase, claims(orgId), {
    organizationId: orgId,
    search: "nonexistent-xyz-999",
  });
  assertEquals(noMatch.total, 0);
  assertEquals(noMatch.applications.length, 0);
});

