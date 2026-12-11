import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { verifyHours } from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";
import type { EmailClient } from "../_shared/sendEmail.ts";
import { signHoursApprovalGrant } from "../_shared/hoursApprovalGrant.ts";

class FakeEmailClient implements EmailClient {
  async send(_to: string, _subject: string, _html: string): Promise<void> {}
}

function makeMockSupabase(opts: {
  opportunityChapterId: string | null;
  applicationAffiliation?: unknown;
  linkChapterId?: string | null;
}) {
  return {
    from(table: string) {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      let isUpdate = false;
      let isInsert = false;

      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        update() {
          isUpdate = true;
          return chain;
        },
        insert() {
          isInsert = true;
          return Promise.resolve({ error: null });
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        single() {
          if (table === "activity_hours") {
            return Promise.resolve({
              data: {
                id: "hour-1",
                organization_id: "org-1",
                volunteer_id: "vol-1",
                hours_submitted: 4,
                opportunity_id: "opp-1",
              },
              error: null,
            });
          }
          if (table === "opportunities") {
            return Promise.resolve({
              data: { chapter_id: opts.opportunityChapterId },
              error: null,
            });
          }
          if (table === "volunteers") {
            return Promise.resolve({
              data: { email: "vol@example.com", full_name: "Volunteer" },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        maybeSingle() {
          if (table === "applications") {
            return Promise.resolve({
              data: opts.applicationAffiliation !== undefined
                ? { chapter_affiliation: opts.applicationAffiliation }
                : null,
              error: null,
            });
          }
          if (table === "volunteer_chapter_link") {
            return Promise.resolve({
              data: opts.linkChapterId ? { chapter_id: opts.linkChapterId } : null,
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve: (v: { error: null }) => void) {
          if (isUpdate || isInsert || filters.length >= 0) {
            resolve({ error: null });
          }
        },
      };
      return chain;
    },
  // deno-lint-ignore no-explicit-any
  } as any;
}

function chapterLeadClaims(chapterIds: string[]): StaffClaims {
  return {
    actorType: "staff",
    staffId: "lead-1",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [
      {
        organizationId: "org-1",
        module: "youth-republic",
        permissions: ["hours:update"],
        chapterScopes: { "hours:update": chapterIds },
      },
    ],
  };
}

Deno.test("verifyHours: chapter lead can verify hours on org-posted drive when volunteer application belongs to their chapter", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-secret");
  const supabase = makeMockSupabase({
    opportunityChapterId: null,
    applicationAffiliation: { affiliated: true, chapterId: "ch-lahore" },
  });
  const grant = await signHoursApprovalGrant("hour-1", "lead-1");

  const res = await verifyHours(
    supabase,
    chapterLeadClaims(["ch-lahore"]),
    { activityHoursId: "hour-1", decision: "verified", approvalGrant: grant },
    new FakeEmailClient(),
  );
  assertEquals(res.activityHoursId, "hour-1");
});

Deno.test("verifyHours: chapter lead is forbidden on org-posted drive when volunteer is independent or in another chapter", async () => {
  Deno.env.set("STAFF_JWT_SECRET", "test-secret");
  const grant = await signHoursApprovalGrant("hour-1", "lead-1");

  const independentDb = makeMockSupabase({
    opportunityChapterId: null,
    applicationAffiliation: { affiliated: false },
    linkChapterId: "ch-lahore",
  });
  await assertRejects(
    () =>
      verifyHours(
        independentDb,
        chapterLeadClaims(["ch-lahore"]),
        { activityHoursId: "hour-1", decision: "verified", approvalGrant: grant },
        new FakeEmailClient(),
      ),
    Error,
    "forbidden",
  );

  const otherChapterDb = makeMockSupabase({
    opportunityChapterId: null,
    applicationAffiliation: { affiliated: true, chapterId: "ch-karachi" },
  });
  await assertRejects(
    () =>
      verifyHours(
        otherChapterDb,
        chapterLeadClaims(["ch-lahore"]),
        { activityHoursId: "hour-1", decision: "verified", approvalGrant: grant },
        new FakeEmailClient(),
      ),
    Error,
    "forbidden",
  );
});
