import { assertEquals, assertRejects } from "jsr:@std/assert";
import { lookupVolunteerForVerification } from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

const leadClaims = (over: Partial<StaffClaims> = {}): StaffClaims => ({
  actorType: "staff",
  staffId: "staff-lead",
  platformOwner: false,
  canVerifyIdentity: false,
  orgRoles: [{ organizationId: "org-1" }],
  moduleAccess: [
    {
      organizationId: "org-1",
      module: "youth-republic",
      permissions: ["identity:verify_physical"],
    },
  ],
  ...over,
});

const volunteerRow = {
  id: "vol-1",
  volunteer_code: "YR-2026-000042",
  full_name: "Aisha Khan",
  dob: "2001-05-01",
  id_doc_type: "cnic",
  id_doc_number: "35202-1234567-1",
  city: "Lahore",
  institution: "LUMS",
  status: "pending_verification",
  physical_verification_requested: true,
  email: "aisha_khan@example.com",
};

function mockSb(rows: Record<string, unknown>[], capture?: { column?: string; value?: string }) {
  return {
    from() {
      const api = {
        select() {
          return api;
        },
        ilike(col: string, val: string) {
          if (capture) {
            capture.column = col;
            capture.value = val;
          }
          return api;
        },
        limit() {
          return Promise.resolve({ data: rows, error: null });
        },
      };
      return api;
    },
  } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

Deno.test("lookupVolunteerForVerification rejects callers without identity:verify_physical or canVerifyIdentity", async () => {
  const noPerm = leadClaims({
    moduleAccess: [{ organizationId: "org-1", module: "youth-republic", permissions: ["opportunities:read"] }],
  });
  await assertRejects(
    () => lookupVolunteerForVerification(mockSb([volunteerRow]), noPerm, { organizationId: "org-1", query: "YR-2026-000042" }),
    Error,
    "forbidden",
  );
});

Deno.test("lookupVolunteerForVerification rejects read-only impersonation tokens", async () => {
  await assertRejects(
    () =>
      lookupVolunteerForVerification(
        mockSb([volunteerRow]),
        leadClaims({ canVerifyIdentity: true, impersonating: true, writesBlocked: true }),
        { organizationId: "org-1", query: "YR-2026-000042" },
      ),
    Error,
    "forbidden",
  );
});

Deno.test("lookupVolunteerForVerification matches exact volunteer code case-insensitively without attachment fields", async () => {
  const capture: { column?: string; value?: string } = {};
  const result = await lookupVolunteerForVerification(
    mockSb([volunteerRow], capture),
    leadClaims(),
    { organizationId: "org-1", query: "  yr-2026-000042  " },
  );

  assertEquals(capture.column, "volunteer_code");
  assertEquals(capture.value, "yr-2026-000042");
  assertEquals(result, {
    volunteer: {
      id: "vol-1",
      volunteerCode: "YR-2026-000042",
      fullName: "Aisha Khan",
      dob: "2001-05-01",
      idDocType: "cnic",
      idDocNumber: "35202-1234567-1",
      city: "Lahore",
      institution: "LUMS",
      status: "pending_verification",
      physicalVerificationRequested: true,
    },
  });
  assertEquals("idDocAttachmentId" in (result.volunteer as unknown as Record<string, unknown>), false);
  assertEquals("email" in (result.volunteer as unknown as Record<string, unknown>), false);
});

Deno.test("lookupVolunteerForVerification matches exact email with escaped underscores", async () => {
  const capture: { column?: string; value?: string } = {};
  const result = await lookupVolunteerForVerification(
    mockSb([volunteerRow], capture),
    leadClaims(),
    { organizationId: "org-1", query: "AISHA_KHAN@example.com" },
  );

  assertEquals(capture.column, "email");
  assertEquals(capture.value, "AISHA\\_KHAN@example.com");
  assertEquals(result.volunteer?.id, "vol-1");
});

Deno.test("lookupVolunteerForVerification rejects partial names and wildcard characters", async () => {
  const partialName = await lookupVolunteerForVerification(
    mockSb([volunteerRow]),
    leadClaims(),
    { organizationId: "org-1", query: "Aisha" },
  );
  assertEquals(partialName, { volunteer: null });

  const wildcard = await lookupVolunteerForVerification(
    mockSb([volunteerRow]),
    leadClaims(),
    { organizationId: "org-1", query: "YR-2026-%" },
  );
  assertEquals(wildcard, { volunteer: null });
});

Deno.test("lookupVolunteerForVerification allows platform verifiers without organizationId", async () => {
  const result = await lookupVolunteerForVerification(
    mockSb([volunteerRow]),
    leadClaims({ canVerifyIdentity: true, moduleAccess: [], orgRoles: [] }),
    { query: "YR-2026-000042" },
  );
  assertEquals(result.volunteer?.volunteerCode, "YR-2026-000042");
});

Deno.test("lookupVolunteerForVerification throws query_required for blank queries", async () => {
  await assertRejects(
    () => lookupVolunteerForVerification(mockSb([]), leadClaims(), { organizationId: "org-1", query: "   " }),
    Error,
    "query_required",
  );
});
