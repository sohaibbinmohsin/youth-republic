import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { create, getNumericDate } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { handler as createOpportunity } from "../create-opportunity/index.ts";
import { handler as updateOpportunity } from "../update-opportunity/index.ts";
import { handler as decideApplication } from "../decide-application/index.ts";
import { handler as verifyHours } from "../verify-hours/index.ts";
import { handler as bulkAssignHours } from "../bulk-assign-hours/index.ts";
import { handler as enrollParticipant } from "../enroll-participant/index.ts";
import { handler as updateParticipation } from "../update-participation-status/index.ts";
import { handler as syncOrganization } from "../sync-organization/index.ts";
import { handler as getModuleCatalog } from "../get-module-catalog/index.ts";
import { handler as startVolunteerImpersonation } from "../start-volunteer-impersonation/index.ts";

const secret = "test-shared-secret-32-characters!";

async function sign(claims: Record<string, unknown>): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return create({ alg: "HS256", typ: "JWT" }, { exp: getNumericDate(60), staff_id: "staff-1", ...claims }, key);
}

function post(token: string) {
  return new Request("https://example.com/fn", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
}

const writes = [
  ["create-opportunity", createOpportunity],
  ["update-opportunity", updateOpportunity],
  ["decide-application", decideApplication],
  ["verify-hours", verifyHours],
  ["bulk-assign-hours", bulkAssignHours],
  ["enroll-participant", enrollParticipant],
  ["update-participation-status", updateParticipation],
  ["sync-organization", syncOrganization],
  ["start-volunteer-impersonation", startVolunteerImpersonation],
] as const;

Deno.test("mutating staff handlers return 403 writes_blocked for a view-as token", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await sign({
    actor_type: "impersonation",
    writes_blocked: true,
    impersonating: true,
    platform_owner: true,
  });
  for (const [name, handle] of writes) {
    const res = await handle(post(token));
    const body = await res.json();
    assertEquals(res.status, 403, name);
    assertEquals(body.error, "writes_blocked", name);
  }
});

Deno.test("each view-as claim on its own blocks create-opportunity", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  for (const extra of [
    { writes_blocked: true, actor_type: "staff" },
    { impersonating: true, actor_type: "staff" },
    { actor_type: "impersonation" },
  ]) {
    const token = await sign({ platform_owner: false, ...extra });
    const res = await createOpportunity(post(token));
    const body = await res.json();
    assertEquals(res.status, 403);
    assertEquals(body.error, "writes_blocked");
  }
});

Deno.test("a view-as token can still read the module catalog", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await sign({
    actor_type: "impersonation",
    writes_blocked: true,
    impersonating: true,
    platform_owner: false,
    module_access: [{
      organization_id: "org-1",
      module: "youth-republic",
      permissions: ["opportunities:read"],
    }],
  });
  const res = await getModuleCatalog(post(token));
  assertEquals(res.status, 200);
});

Deno.test("start-volunteer-impersonation rejects a platform owner who is not in a view-as session only after the shared guard", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await sign({ actor_type: "staff", platform_owner: false });
  const res = await startVolunteerImpersonation(post(token));
  const body = await res.json();
  assertEquals(res.status, 403);
  assertEquals(body.error, "forbidden");
});

const readIndexes = [
  "list-opportunities/index.ts",
  "export-csv/index.ts",
  "get-attachment/index.ts",
  "get-kpi-summary/index.ts",
  "get-module-catalog/index.ts",
  "get-volunteer-detail/index.ts",
  "get-volunteer-portfolio/index.ts",
  "list-activity-hours/index.ts",
  "list-applications/index.ts",
  "list-participation-for-opportunity/index.ts",
  "list-pending-volunteers/index.ts",
  "list-volunteers/index.ts",
  "lookup-youth-republic-member/index.ts",
];

const writeIndexes = [
  "create-opportunity/index.ts",
  "update-opportunity/index.ts",
  "update-opportunity-form/index.ts",
  "decide-application/index.ts",
  "verify-hours/index.ts",
  "verify-volunteer/index.ts",
  "bulk-assign-hours/index.ts",
  "update-participation-status/index.ts",
  "enroll-participant/index.ts",
  "sync-organization/index.ts",
  "upload-cnic-document/index.ts",
  "upload-public-asset/index.ts",
  "finalize-attachment/index.ts",
  "request-attachment-upload/index.ts",
  "apply-to-opportunity/index.ts",
  "submit-hours/index.ts",
  "update-profile-field/index.ts",
  "update-sensitive-field/index.ts",
  "register-volunteer/index.ts",
  "start-volunteer-impersonation/index.ts",
  "end-volunteer-impersonation/index.ts",
];

Deno.test("every current read opts into read:true and every current write maps writes_blocked", async () => {
  for (const path of readIndexes) {
    const text = await Deno.readTextFile(new URL(`../${path}`, import.meta.url));
    assertEquals(text.includes("{ read: true }"), true, path);
  }
  for (const path of writeIndexes) {
    const text = await Deno.readTextFile(new URL(`../${path}`, import.meta.url));
    assertEquals(text.includes("writes_blocked"), true, path);
  }
  const cnic = await Deno.readTextFile(new URL("../upload-cnic-document/index.ts", import.meta.url));
  assertEquals(cnic.includes("{ read: true }"), true);
});
