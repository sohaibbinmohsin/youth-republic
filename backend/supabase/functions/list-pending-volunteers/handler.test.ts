import { assertEquals, assertRejects } from "jsr:@std/assert";
import { listPendingVolunteers } from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

type Row = Record<string, unknown>;

const claims = (over: Partial<StaffClaims> = {}): StaffClaims => ({
  actorType: "staff",
  staffId: "staff-1",
  platformOwner: false,
  canVerifyIdentity: true,
  orgRoles: [],
  moduleAccess: [],
  ...over,
});

// In-memory fake of the PostgREST builder: select (with count) / eq / in / or /
// order / range, resolved on await.
function makeDb(tables: Record<string, Row[]>) {
  function builder(name: string) {
    let rows: Row[] = [...(tables[name] ?? [])];
    let wantCount = false;
    // deno-lint-ignore no-explicit-any
    const api: any = {
      select(_cols?: string, opts?: { count?: string }) {
        wantCount = opts?.count === "exact";
        return api;
      },
      eq(col: string, val: unknown) {
        rows = rows.filter((r) => (r[col] ?? null) === val);
        return api;
      },
      in(col: string, vals: unknown[]) {
        rows = rows.filter((r) => vals.includes(r[col]));
        return api;
      },
      or() {
        // Search filter is a no-op in the fake; search is not exercised here.
        return api;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        const asc = opts?.ascending !== false;
        rows = [...rows].sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av === bv) return 0;
          return (av! > bv! ? 1 : -1) * (asc ? 1 : -1);
        });
        return api;
      },
      range(from: number, to: number) {
        const count = wantCount ? rows.length : null;
        const sliced = rows.slice(from, to + 1);
        return Promise.resolve({ data: sliced, error: null, count });
      },
      then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
        const count = wantCount ? rows.length : null;
        return Promise.resolve({ data: rows, error: null, count }).then(onF, onR);
      },
    };
    return api;
  }
  return { from: builder } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

function seed() {
  return makeDb({
    volunteers: [
      {
        id: "v-old",
        volunteer_code: "VOL-2026-000001",
        full_name: "Old Pending",
        dob: "2000-01-01",
        id_doc_type: "cnic",
        id_doc_number: "35202-1111111-1",
        city: "Lahore",
        institution: "LUMS",
        status: "pending_verification",
        physical_verification_requested: true,
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "v-new",
        volunteer_code: "VOL-2026-000002",
        full_name: "New Pending",
        dob: "2001-05-05",
        id_doc_type: "b_form",
        id_doc_number: "35202-2222222-2",
        city: "Karachi",
        institution: "IBA",
        status: "pending_verification",
        physical_verification_requested: false,
        created_at: "2026-03-01T00:00:00Z",
      },
      {
        id: "v-active",
        volunteer_code: "VOL-2026-000003",
        full_name: "Already Active",
        dob: "1999-09-09",
        id_doc_type: "cnic",
        id_doc_number: "35202-3333333-3",
        city: "Lahore",
        institution: "LUMS",
        status: "active",
        created_at: "2026-02-01T00:00:00Z",
      },
      {
        id: "v-rejected",
        volunteer_code: "VOL-2026-000004",
        full_name: "Rejected Volunteer",
        dob: "2002-02-02",
        id_doc_type: "cnic",
        id_doc_number: "35202-4444444-4",
        city: "Lahore",
        institution: "PU",
        status: "rejected",
        created_at: "2026-04-01T00:00:00Z",
      },
    ],
    attachments: [
      { id: "att-new", owner_id: "v-new", owner_type: "volunteer", domain: "identity_doc" },
    ],
  });
}

Deno.test("listPendingVolunteers rejects a caller without canVerifyIdentity", async () => {
  await assertRejects(
    () => listPendingVolunteers(seed(), claims({ canVerifyIdentity: false }), {}),
    Error,
    "forbidden",
  );
});

Deno.test("listPendingVolunteers returns only pending_verification rows that have an identity document on file, newest first", async () => {
  const result = await listPendingVolunteers(seed(), claims(), {});

  assertEquals(result.total, 1);
  assertEquals(result.volunteers.map((v) => v.id), ["v-new"]);

  const newRow = result.volunteers[0];
  assertEquals(newRow.volunteerCode, "VOL-2026-000002");
  assertEquals(newRow.fullName, "New Pending");
  assertEquals(newRow.dob, "2001-05-05");
  assertEquals(newRow.idDocType, "b_form");
  assertEquals(newRow.idDocNumber, "35202-2222222-2");
  assertEquals(newRow.city, "Karachi");
  assertEquals(newRow.institution, "IBA");
  assertEquals(newRow.submittedAt, "2026-03-01T00:00:00Z");
  assertEquals(newRow.idDocAttachmentId, "att-new");
  assertEquals(newRow.physicalVerificationRequested, false);
});

Deno.test("listPendingVolunteers excludes volunteers with only a pending unfinalized upload and prefers the ready document", async () => {
  const db = makeDb({
    volunteers: [
      {
        id: "v-ready",
        volunteer_code: "YR-2026-000010",
        full_name: "Retry Volunteer",
        dob: "2002-02-02",
        id_doc_type: "cnic",
        id_doc_number: "35202-4444444-4",
        city: "Lahore",
        institution: "PU",
        status: "pending_verification",
        created_at: "2026-04-01T00:00:00Z",
      },
      {
        id: "v-unfinalized",
        volunteer_code: "YR-2026-000012",
        full_name: "Unfinalized Upload",
        dob: "2002-02-02",
        id_doc_type: "cnic",
        id_doc_number: "35202-6666666-6",
        city: "Lahore",
        institution: "PU",
        status: "pending_verification",
        created_at: "2026-04-02T00:00:00Z",
      },
    ],
    attachments: [
      { id: "att-pending", owner_id: "v-ready", owner_type: "volunteer", domain: "identity_doc", status: "pending" },
      { id: "att-ready", owner_id: "v-ready", owner_type: "volunteer", domain: "identity_doc", status: "ready" },
      { id: "att-incomplete", owner_id: "v-unfinalized", owner_type: "volunteer", domain: "identity_doc", status: "pending" },
    ],
  });
  const result = await listPendingVolunteers(db, claims(), {});
  assertEquals(result.total, 1);
  assertEquals(result.volunteers.map((v) => v.id), ["v-ready"]);
  assertEquals(result.volunteers[0].idDocAttachmentId, "att-ready");
});

Deno.test("listPendingVolunteers prefers the newest ready identity document", async () => {
  const db = makeDb({
    volunteers: [
      {
        id: "v1",
        volunteer_code: "YR-2026-000011",
        full_name: "Two Files",
        dob: "2002-02-02",
        id_doc_type: "cnic",
        id_doc_number: "35202-5555555-5",
        city: "Lahore",
        institution: "PU",
        status: "pending_verification",
        created_at: "2026-04-01T00:00:00Z",
      },
    ],
    attachments: [
      { id: "att-old", owner_id: "v1", owner_type: "volunteer", domain: "identity_doc", status: "ready", created_at: "2026-04-01T00:00:00Z" },
      { id: "att-new", owner_id: "v1", owner_type: "volunteer", domain: "identity_doc", status: "ready", created_at: "2026-05-01T00:00:00Z" },
    ],
  });
  const result = await listPendingVolunteers(db, claims(), {});
  assertEquals(result.volunteers[0].idDocAttachmentId, "att-new");
});
