import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { create, getNumericDate } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { signDriveApprovalGrant, verifyDriveApprovalGrant } from "./driveApprovalGrant.ts";

const secret = "test-shared-secret-32-characters!";

Deno.test("verifyDriveApprovalGrant accepts a valid grant for matching opportunity and organization", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await signDriveApprovalGrant({
    opportunityId: "opp-1",
    organizationId: "org-1",
    decision: "approved",
    reviewerStaffId: "staff-1",
  });
  const claims = await verifyDriveApprovalGrant(token, "opp-1", "org-1");
  assertEquals(claims.decision, "approved");
  assertEquals(claims.reviewerStaffId, "staff-1");
  assertEquals(claims.rejectionReason, null);
});

Deno.test("verifyDriveApprovalGrant rejects missing, wrong opportunity, or wrong organization", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await signDriveApprovalGrant({
    opportunityId: "opp-1",
    organizationId: "org-1",
    decision: "rejected",
    reviewerStaffId: "staff-1",
    rejectionReason: "Incomplete schedule",
  });
  await assertRejects(() => verifyDriveApprovalGrant(null, "opp-1", "org-1"), Error, "forbidden");
  await assertRejects(() => verifyDriveApprovalGrant(token, "opp-2", "org-1"), Error, "forbidden");
  await assertRejects(() => verifyDriveApprovalGrant(token, "opp-1", "org-2"), Error, "forbidden");
});

Deno.test("verifyDriveApprovalGrant rejects a grant that omits exp or has wrong purpose", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const noExp = await create({ alg: "HS256", typ: "JWT" }, {
    purpose: "drive_approval",
    opportunity_id: "opp-1",
    organization_id: "org-1",
    decision: "approved",
    reviewer_staff_id: "staff-1",
  }, key);
  await assertRejects(() => verifyDriveApprovalGrant(noExp, "opp-1", "org-1"), Error, "forbidden");

  const wrongPurpose = await create({ alg: "HS256", typ: "JWT" }, {
    purpose: "hours_approval",
    opportunity_id: "opp-1",
    organization_id: "org-1",
    decision: "approved",
    reviewer_staff_id: "staff-1",
    exp: getNumericDate(60),
  }, key);
  await assertRejects(() => verifyDriveApprovalGrant(wrongPurpose, "opp-1", "org-1"), Error, "forbidden");
});
