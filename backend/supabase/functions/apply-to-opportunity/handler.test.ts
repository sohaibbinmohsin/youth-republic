import { assertEquals, assertRejects } from "jsr:@std/assert";
import { applyToOpportunity } from "./handler.ts";

const form = {
  version: 1,
  fields: [
    { id: "why", type: "long_text", label: "Why", required: true },
    { id: "consent", type: "checkbox", label: "I confirm", required: true },
    { id: "cv", type: "file", label: "CV", maxFiles: 1 },
  ],
};

interface SbOpts {
  oppForm?: unknown;
  volunteer?: Record<string, unknown>;
  existingApp?: Record<string, unknown> | null;
  deactivatedAt?: string | null;
  statusOverride?: string | null;
  applicationDeadline?: string | null;
  applicationOpenAt?: string | null;
  activeChapters?: Array<{ id: string; name?: string; city?: string | null }>;
  capture?: {
    application?: Record<string, unknown>;
    updatedApp?: Record<string, unknown>;
    chapterLinkDeletes?: Array<Record<string, unknown>>;
    chapterLinkUpserts?: Array<Record<string, unknown>>;
  };
}

function sb(opts: SbOpts = {}) {
  const volunteer = opts.volunteer ??
    { id: "v1", full_name: "Ayesha", email: "a@b.com", phone: "123", id_doc_number: "35202-1", emergency_contact: { name: "Parent", phone: "0300-0000000" } };
  return {
    from(table: string) {
      let mode: "select" | "delete" = "select";
      const eqFilters: Record<string, unknown> = {};
      const api = {
        select() { mode = "select"; return api; },
        delete() { mode = "delete"; return api; },
        eq(col: string, val: unknown) { eqFilters[col] = val; return api; },
        neq() { return api; },
        or() { return api; },
        in() { return api; },
        is() { return api; },
        async maybeSingle() {
          if (table === "applications") return { data: opts.existingApp ?? null, error: null };
          return { data: null, error: null };
        },
        async single() {
          if (table === "opportunities") {
            return {
              data: {
                id: "opp1",
                organization_id: "org1",
                deactivated_at: opts.deactivatedAt ?? null,
                status_override: opts.statusOverride ?? null,
                application_deadline: opts.applicationDeadline ?? null,
                application_open_at: opts.applicationOpenAt ?? null,
                activity_start_at: null,
                activity_end_at: null,
                application_form: opts.oppForm ?? form,
              },
              error: null,
            };
          }
          if (table === "volunteers") return { data: volunteer, error: null };
          if (table === "applications") return { data: { id: "app-new" }, error: null };
          return { data: null, error: null };
        },
        insert(payload: Record<string, unknown>) {
          if (table === "applications" && opts.capture) opts.capture.application = payload;
          return { select() { return { async single() { return { data: { id: "app-new" }, error: null }; } }; } };
        },
        update(payload: Record<string, unknown>) {
          if (table === "applications" && opts.capture) opts.capture.updatedApp = payload;
          return {
            eq() {
              return { select() { return { async single() { return { data: { id: "app-updated" }, error: null }; } }; } };
            },
          };
        },
        async upsert(payload: Record<string, unknown>) {
          if (table === "volunteer_chapter_link" && opts.capture) {
            opts.capture.chapterLinkUpserts ??= [];
            opts.capture.chapterLinkUpserts.push(payload);
          }
          return { error: null };
        },
        async then(res: (v: unknown) => void) {
          if (table === "chapters" && mode === "select") {
            res({ data: opts.activeChapters ?? [], error: null });
            return;
          }
          if (table === "volunteer_chapter_link" && mode === "delete" && opts.capture) {
            opts.capture.chapterLinkDeletes ??= [];
            opts.capture.chapterLinkDeletes.push({ ...eqFilters });
          }
          res({ error: null });
        },
      };
      return api;
    },
    async rpc() { return { error: null }; },
  } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

Deno.test("422 with fieldErrors when a required answer is missing", async () => {
  const err = await assertRejects(
    () => applyToOpportunity(sb(), { volunteerId: "v1", authUserId: "u1", opportunityId: "opp1", answers: {} }),
    Error,
    "validation",
  );
  assertEquals(typeof (err as Error & { fieldErrors: Record<string, string> }).fieldErrors.why, "string");
});

Deno.test("requires an emergency contact before an application can be submitted", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(
        sb({
          volunteer: {
            id: "v1",
            full_name: "A",
            email: "a@b.com",
            phone: "1",
            id_doc_number: "35202-1",
            emergency_contact: null,
          },
        }),
        { volunteerId: "v1", authUserId: "u1", opportunityId: "opp1", answers: { why: "x", consent: true } },
      ),
    Error,
    "emergency_contact_required",
  );
});

Deno.test("requires the volunteer to have an id doc on file", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(
        sb({ volunteer: { id: "v1", full_name: "A", email: "a@b.com", phone: "1", id_doc_number: null } }),
        { volunteerId: "v1", authUserId: "u1", opportunityId: "opp1", answers: { why: "x", consent: true } },
      ),
    Error,
    "id_doc_required",
  );
});

Deno.test("rejects an application to a deactivated opportunity", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(sb({ deactivatedAt: "2026-01-01T00:00:00Z" }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "opportunity_unavailable",
  );
});

Deno.test("rejects an application when opportunity status is closed", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(sb({ statusOverride: "closed" }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "opportunity_unavailable",
  );
});

Deno.test("accepts an application while the deadline instant is still ahead", async () => {
  const deadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const result = await applyToOpportunity(sb({ applicationDeadline: deadline }), {
    volunteerId: "v1",
    authUserId: "u1",
    opportunityId: "opp1",
    answers: { why: "I care", consent: true },
  });
  assertEquals(result.applicationId, "app-new");
});

Deno.test("accepts an in-progress drive until its deadline and rejects it after", async () => {
  const openDeadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const open = await applyToOpportunity(
    sb({ statusOverride: "in_progress", applicationDeadline: openDeadline }),
    {
      volunteerId: "v1",
      authUserId: "u1",
      opportunityId: "opp1",
      answers: { why: "I care", consent: true },
    },
  );
  assertEquals(open.applicationId, "app-new");

  const closedDeadline = new Date(Date.now() - 1).toISOString();
  await assertRejects(
    () =>
      applyToOpportunity(sb({ statusOverride: "in_progress", applicationDeadline: closedDeadline }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "opportunity_unavailable",
  );
});

Deno.test("rejects an application before the applications-open instant, including a manual open override", async () => {
  const futureOpen = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  await assertRejects(
    () =>
      applyToOpportunity(sb({ applicationOpenAt: futureOpen }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "opportunity_unavailable",
  );
  await assertRejects(
    () =>
      applyToOpportunity(sb({ statusOverride: "open", applicationOpenAt: futureOpen }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "opportunity_unavailable",
  );
});

Deno.test("accepts an application at the exact applications-open instant", async () => {
  const openAt = new Date().toISOString();
  const result = await applyToOpportunity(sb({ applicationOpenAt: openAt }), {
    volunteerId: "v1",
    authUserId: "u1",
    opportunityId: "opp1",
    answers: { why: "I care", consent: true },
  });
  assertEquals(result.applicationId, "app-new");
});

Deno.test("rejects an application when application deadline has passed", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(sb({ applicationDeadline: "2020-01-01T00:00:00Z" }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "opportunity_unavailable",
  );
  await assertRejects(
    () =>
      applyToOpportunity(sb({ statusOverride: "open", applicationDeadline: "2020-01-01T00:00:00Z" }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "opportunity_unavailable",
  );
});

Deno.test("rejects referenced attachments that are not this user's ready application files", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(sb(), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
        attachmentIds: ["att-1"],
      }),
    Error,
    "bad_attachment",
  );
});

Deno.test("rejects if a non-draft application already exists", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(sb({ existingApp: { id: "app-1", status: "pending_review" } }), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        answers: { why: "I care", consent: true },
      }),
    Error,
    "already_applied",
  );
});

Deno.test("updates existing draft application to pending_review", async () => {
  const capture: { updatedApp?: Record<string, unknown> } = {};
  const r = await applyToOpportunity(
    sb({ existingApp: { id: "app-draft-1", status: "draft" }, capture }),
    {
      volunteerId: "v1",
      authUserId: "u1",
      opportunityId: "opp1",
      answers: { why: "I care", consent: true },
    },
  );
  assertEquals(r.applicationId, "app-updated");
  assertEquals(capture.updatedApp?.status, "pending_review");
  assertEquals(capture.updatedApp?.applicant_name, "Ayesha");
});

Deno.test("rejects an application when the email is not verified", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(sb(), {
        volunteerId: "v1",
        authUserId: "u1",
        opportunityId: "opp1",
        emailVerified: false,
        answers: { why: "I care", consent: true },
      }),
    Error,
    "email_unverified",
  );
});

Deno.test("happy path snapshots the form and promotes the applicant columns", async () => {
  const capture: { application?: Record<string, unknown> } = {};
  const r = await applyToOpportunity(sb({ capture }), {
    volunteerId: "v1",
    authUserId: "u1",
    opportunityId: "opp1",
    answers: { why: "I care", consent: true },
  });
  assertEquals(r.applicationId, "app-new");

  const app = capture.application!;
  assertEquals(app.organization_id, "org1");
  assertEquals(app.answers, { why: "I care", consent: true });
  assertEquals(app.form_snapshot, form);
  assertEquals(app.applicant_name, "Ayesha");
  assertEquals(app.applicant_email, "a@b.com");
  assertEquals(app.applicant_phone, "123");
  assertEquals(app.consent_accepted, true);
});

Deno.test("throws invalid_chapter when org has active chapters and chapterAffiliation is omitted", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(
        sb({ activeChapters: [{ id: "ch-1", name: "Lahore", city: "Lahore" }] }),
        {
          volunteerId: "v1",
          authUserId: "u1",
          opportunityId: "opp1",
          answers: { why: "I care", consent: true },
        },
      ),
    Error,
    "invalid_chapter",
  );
});

Deno.test("upserts volunteer_chapter_link, replaces prior org links, and stores chapter_affiliation when affiliated with listed chapter", async () => {
  const capture: SbOpts["capture"] = {};
  const r = await applyToOpportunity(
    sb({ activeChapters: [{ id: "ch-1", name: "Lahore", city: "Lahore" }], capture }),
    {
      volunteerId: "v1",
      authUserId: "u1",
      opportunityId: "opp1",
      answers: { why: "I care", consent: true },
      chapterAffiliation: { affiliated: true, chapterId: "ch-1" },
    },
  );
  assertEquals(r.applicationId, "app-new");
  assertEquals(capture.application?.chapter_affiliation, {
    affiliated: true,
    chapterId: "ch-1",
    chapterName: "Lahore",
  });
  assertEquals(capture.chapterLinkDeletes, [{ volunteer_id: "v1", organization_id: "org1" }]);
  assertEquals(capture.chapterLinkUpserts, [{
    volunteer_id: "v1",
    chapter_id: "ch-1",
    organization_id: "org1",
  }]);
});

Deno.test("throws invalid_chapter when chapterId is from another org or inactive", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(
        sb({ activeChapters: [{ id: "ch-1", name: "Lahore", city: "Lahore" }] }),
        {
          volunteerId: "v1",
          authUserId: "u1",
          opportunityId: "opp1",
          answers: { why: "I care", consent: true },
          chapterAffiliation: { affiliated: true, chapterId: "ch-other-or-inactive" },
        },
      ),
    Error,
    "invalid_chapter",
  );
});

Deno.test("throws invalid_chapter when affiliated with Other chapter but otherChapterName is blank", async () => {
  await assertRejects(
    () =>
      applyToOpportunity(
        sb({ activeChapters: [{ id: "ch-1", name: "Lahore", city: "Lahore" }] }),
        {
          volunteerId: "v1",
          authUserId: "u1",
          opportunityId: "opp1",
          answers: { why: "I care", consent: true },
          chapterAffiliation: { affiliated: true, chapterId: null, otherChapterName: "   " },
        },
      ),
    Error,
    "invalid_chapter",
  );
});

Deno.test("deletes prior org volunteer_chapter_link and stores chapter_affiliation for Other chapter name", async () => {
  const capture: SbOpts["capture"] = {};
  const r = await applyToOpportunity(
    sb({ activeChapters: [{ id: "ch-1", name: "Lahore", city: "Lahore" }], capture }),
    {
      volunteerId: "v1",
      authUserId: "u1",
      opportunityId: "opp1",
      answers: { why: "I care", consent: true },
      chapterAffiliation: { affiliated: true, chapterId: null, otherChapterName: "Quetta Youth" },
    },
  );
  assertEquals(r.applicationId, "app-new");
  assertEquals(capture.application?.chapter_affiliation, {
    affiliated: true,
    chapterId: null,
    otherChapterName: "Quetta Youth",
  });
  assertEquals(capture.chapterLinkDeletes, [{ volunteer_id: "v1", organization_id: "org1" }]);
  assertEquals(capture.chapterLinkUpserts, undefined);
});

Deno.test("deletes prior org volunteer_chapter_link and stores chapter_affiliation when affiliated is false", async () => {
  const capture: SbOpts["capture"] = {};
  const r = await applyToOpportunity(
    sb({ activeChapters: [{ id: "ch-1", name: "Lahore", city: "Lahore" }], capture }),
    {
      volunteerId: "v1",
      authUserId: "u1",
      opportunityId: "opp1",
      answers: { why: "I care", consent: true },
      chapterAffiliation: { affiliated: false },
    },
  );
  assertEquals(r.applicationId, "app-new");
  assertEquals(capture.application?.chapter_affiliation, { affiliated: false });
  assertEquals(capture.chapterLinkDeletes, [{ volunteer_id: "v1", organization_id: "org1" }]);
  assertEquals(capture.chapterLinkUpserts, undefined);
});

Deno.test("succeeds normally when org has 0 active chapters and chapterAffiliation is omitted", async () => {
  const capture: SbOpts["capture"] = {};
  const r = await applyToOpportunity(
    sb({ activeChapters: [], capture }),
    {
      volunteerId: "v1",
      authUserId: "u1",
      opportunityId: "opp1",
      answers: { why: "I care", consent: true },
    },
  );
  assertEquals(r.applicationId, "app-new");
  assertEquals(capture.application?.chapter_affiliation, null);
});
