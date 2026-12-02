import { assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { create, getNumericDate } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { assertHoursApprovalGrant, signHoursApprovalGrant } from "./hoursApprovalGrant.ts";

const secret = "test-shared-secret-32-characters!";

Deno.test("assertHoursApprovalGrant accepts a grant for this staff member and this hours row", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await signHoursApprovalGrant("hours-1", "staff-1");
  await assertHoursApprovalGrant(token, "hours-1", "staff-1");
});

Deno.test("assertHoursApprovalGrant rejects a missing grant, the wrong row, and the wrong staff member", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await signHoursApprovalGrant("hours-1", "staff-1");
  await assertRejects(() => assertHoursApprovalGrant(undefined, "hours-1", "staff-1"), Error, "forbidden");
  await assertRejects(() => assertHoursApprovalGrant(token, "hours-2", "staff-1"), Error, "forbidden");
  await assertRejects(() => assertHoursApprovalGrant(token, "hours-1", "staff-2"), Error, "forbidden");
});

Deno.test("assertHoursApprovalGrant rejects a grant that never expires", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const token = await create({ alg: "HS256", typ: "JWT" }, {
    purpose: "hours_approval",
    activity_hours_id: "hours-1",
    staff_id: "staff-1",
  }, key);
  await assertRejects(() => assertHoursApprovalGrant(token, "hours-1", "staff-1"), Error, "forbidden");
});

Deno.test("assertHoursApprovalGrant rejects a staff session token used as a grant", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const staffToken = await create({ alg: "HS256", typ: "JWT" }, {
    exp: getNumericDate(60),
    staff_id: "staff-1",
    platform_owner: true,
  }, key);
  await assertRejects(() => assertHoursApprovalGrant(staffToken, "hours-1", "staff-1"), Error, "forbidden");
});
