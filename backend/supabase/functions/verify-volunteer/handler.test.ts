import { assertEquals, assertRejects } from "jsr:@std/assert";
import { verifyVolunteer } from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";
import type { IdentityObjectStorage } from "../_shared/identityDocCleanup.ts";

const claims = (over: Partial<StaffClaims> = {}): StaffClaims => ({
  actorType: "staff",
  staffId: "staff-1",
  platformOwner: false,
  canVerifyIdentity: true,
  orgRoles: [],
  moduleAccess: [],
  ...over,
});

interface AttachmentRow {
  id: string;
  owner_type: string;
  owner_id: string;
  domain: string;
  bucket: string;
  storage_path: string;
  status: string;
}

interface Capture {
  update?: Record<string, unknown>;
  logs: Record<string, unknown>[];
  deletes: { table: string; filters: Record<string, unknown> }[];
  order: string[];
}

interface SbOpts {
  volunteer?: Record<string, unknown> | null;
  attachments?: AttachmentRow[];
  capture?: Capture;
  failRowDeletes?: number;
  storageRemoveError?: string;
  storageObjectMissing?: boolean;
}

function sb(opts: SbOpts = {}) {
  const volunteer = opts.volunteer === undefined
    ? { id: "vol1", status: "pending_verification" }
    : opts.volunteer;
  const attachments = [...(opts.attachments ?? [])];
  const cap = opts.capture;
  let rowDeletesLeftToFail = opts.failRowDeletes ?? 0;
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      // deno-lint-ignore no-explicit-any
      const api: any = {
        select() {
          return api;
        },
        eq(col: string, val: unknown) {
          filters[col] = val;
          return api;
        },
        // deno-lint-ignore require-await
        async maybeSingle() {
          if (table === "volunteers") return { data: volunteer, error: null };
          return { data: null, error: null };
        },
        update(payload: Record<string, unknown>) {
          if (table === "volunteers" && cap) cap.update = payload;
          return { eq: () => ({ then: (r: (v: unknown) => void) => r({ error: null }) }) };
        },
        insert(payload: Record<string, unknown>) {
          if (table === "admin_action_log" && cap) cap.logs.push(payload);
          return { then: (r: (v: unknown) => void) => r({ error: null }) };
        },
        delete() {
          const delFilters: Record<string, unknown> = {};
          // deno-lint-ignore no-explicit-any
          const dapi: any = {
            eq(col: string, val: unknown) {
              delFilters[col] = val;
              return dapi;
            },
            then(r: (v: unknown) => void) {
              if (cap) cap.deletes.push({ table, filters: { ...delFilters } });
              if (rowDeletesLeftToFail > 0) {
                rowDeletesLeftToFail -= 1;
                return r({ error: { message: "row_delete_failed" } });
              }
              if (table === "attachments" && delFilters.id) {
                const index = attachments.findIndex((row) => row.id === delFilters.id);
                if (index >= 0) attachments.splice(index, 1);
              }
              if (cap) cap.order.push(`row:${String(delFilters.id)}`);
              return r({ error: null });
            },
          };
          return dapi;
        },
        then(r: (v: unknown) => void) {
          if (table !== "attachments") return r({ data: [], error: null });
          const rows = attachments.filter((row) => {
            const record = row as unknown as Record<string, unknown>;
            return Object.entries(filters).every(([key, value]) => record[key] === value);
          });
          return r({ data: rows, error: null });
        },
      };
      return api;
    },
    storage: {
      from(bucket: string) {
        return {
          async remove(paths: string[]) {
            if (cap) cap.order.push(`storage:${bucket}:${paths.join(",")}`);
            if (opts.storageRemoveError) return { error: { message: opts.storageRemoveError } };
            return { data: paths, error: null };
          },
          async info() {
            if (opts.storageObjectMissing) return { data: null, error: { message: "Object not found" } };
            return { data: { size: 10 }, error: null };
          },
          async list() {
            return { data: [], error: null };
          },
        };
      },
    },
  } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

function newCapture(): Capture {
  return { logs: [], deletes: [], order: [] };
}

const identityDoc: AttachmentRow = {
  id: "att-1",
  owner_type: "volunteer",
  owner_id: "vol1",
  domain: "identity_doc",
  bucket: "identity-docs",
  storage_path: "volunteer/vol1/att-1.pdf",
  status: "ready",
};

function memoryStorage(over: {
  failKeys?: string[];
  missingKeys?: string[];
  orphans?: string[];
  order?: string[];
} = {}): IdentityObjectStorage & { deleted: string[] } {
  const deleted: string[] = [];
  const missing = new Set(over.missingKeys ?? []);
  return {
    deleted,
    async deleteObject(key: string) {
      over.order?.push(`object:${key}`);
      if (over.failKeys?.includes(key)) throw new Error("r2_down");
      deleted.push(key);
      missing.add(key);
    },
    async headObject(key: string) {
      if (missing.has(key)) return null;
      return { size: 1200 };
    },
    async listKeys(prefix: string) {
      return (over.orphans ?? []).filter((key) => key.startsWith(prefix) && !missing.has(key));
    },
  };
}

Deno.test("verifyVolunteer rejects a caller without canVerifyIdentity", async () => {
  await assertRejects(
    () => verifyVolunteer(sb(), claims({ canVerifyIdentity: false }), { volunteerId: "vol1", decision: "verify" }),
    Error,
    "forbidden",
  );
});

Deno.test("verifyVolunteer verify sets status active, clears a rejection reason, and logs volunteer_identity_verified", async () => {
  const capture = newCapture();
  const result = await verifyVolunteer(sb({ capture }), claims({ staffId: "real-staff" }), {
    volunteerId: "vol1",
    decision: "verify",
  });

  assertEquals(result, { status: "active" });
  assertEquals(capture.update, { status: "active", identity_rejection_reason: null });
  assertEquals(capture.logs.length, 1);
  const log = capture.logs[0];
  assertEquals(log.staff_id, "real-staff");
  assertEquals(log.action, "volunteer_identity_verified");
  assertEquals(log.target_type, "volunteer");
  assertEquals(log.target_id, "vol1");
  assertEquals(log.organization_id, null);
  assertEquals(capture.deletes.length, 0);
});

Deno.test("verifyVolunteer reject sets rejected, stores the reason, and deletes the object before the row", async () => {
  const capture = newCapture();
  const storage = memoryStorage({ order: capture.order });
  const result = await verifyVolunteer(
    sb({ capture, attachments: [identityDoc] }),
    claims(),
    { volunteerId: "vol1", decision: "reject", reason: "  Blurry document  " },
    storage,
  );

  assertEquals(result, { status: "rejected", identityDocumentRemoved: true });
  assertEquals(capture.update, { status: "rejected", identity_rejection_reason: "Blurry document" });
  assertEquals(capture.logs.length, 1);
  assertEquals(capture.logs[0].action, "volunteer_identity_rejected");
  assertEquals(capture.logs[0].organization_id, null);
  assertEquals(capture.logs[0].metadata, { reason: "Blurry document" });
  assertEquals(capture.deletes, [{
    table: "attachments",
    filters: { id: "att-1" },
  }]);
  assertEquals(storage.deleted, ["volunteer/vol1/att-1.pdf"]);
  assertEquals(capture.order, ["object:volunteer/vol1/att-1.pdf", "row:att-1"]);
});

Deno.test("verifyVolunteer reject keeps the row when the object delete fails and the file is still there", async () => {
  const capture = newCapture();
  const storage = memoryStorage({ failKeys: ["volunteer/vol1/att-1.pdf"] });
  const errors: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  try {
    const result = await verifyVolunteer(
      sb({ capture, attachments: [identityDoc] }),
      claims(),
      { volunteerId: "vol1", decision: "reject", reason: "Name does not match" },
      storage,
    );
    assertEquals(result, { status: "rejected", identityDocumentRemoved: false });
  } finally {
    console.error = original;
  }

  assertEquals(capture.update, { status: "rejected", identity_rejection_reason: "Name does not match" });
  assertEquals(capture.deletes.length, 0);
  assertEquals(storage.deleted, []);
  assertEquals(errors.length > 0, true);
  assertEquals(String(errors[0][0]).includes("identity_doc_object_delete_failed"), true);
});

Deno.test("verifyVolunteer reject drops the row when the object is already gone", async () => {
  const capture = newCapture();
  const storage = memoryStorage({
    failKeys: ["volunteer/vol1/att-1.pdf"],
    missingKeys: ["volunteer/vol1/att-1.pdf"],
  });
  const original = console.error;
  console.error = () => {};
  try {
    const result = await verifyVolunteer(
      sb({ capture, attachments: [identityDoc] }),
      claims(),
      { volunteerId: "vol1", decision: "reject", reason: "Unreadable" },
      storage,
    );
    assertEquals(result, { status: "rejected", identityDocumentRemoved: true });
  } finally {
    console.error = original;
  }
  assertEquals(capture.deletes.length, 1);
  assertEquals(capture.deletes[0].filters, { id: "att-1" });
});

Deno.test("verifyVolunteer reject retries a row delete after the object was already removed", async () => {
  const capture = newCapture();
  const client = sb({ capture, attachments: [identityDoc], failRowDeletes: 1 });
  const storage = memoryStorage({ order: capture.order });
  const original = console.error;
  console.error = () => {};
  try {
    const first = await verifyVolunteer(
      client,
      claims(),
      { volunteerId: "vol1", decision: "reject", reason: "Cropped" },
      storage,
    );
    assertEquals(first, { status: "rejected", identityDocumentRemoved: false });
    assertEquals(capture.deletes.length, 1);

    const second = await verifyVolunteer(
      client,
      claims(),
      { volunteerId: "vol1", decision: "reject", reason: "Cropped" },
      storage,
    );
    assertEquals(second, { status: "rejected", identityDocumentRemoved: true });
  } finally {
    console.error = original;
  }
  assertEquals(capture.deletes.length, 2);
  assertEquals(storage.deleted, ["volunteer/vol1/att-1.pdf", "volunteer/vol1/att-1.pdf"]);
});

Deno.test("verifyVolunteer reject deletes a leftover object when the attachment row is already gone", async () => {
  const capture = newCapture();
  const storage = memoryStorage({ orphans: ["volunteer/vol1/old-scan.pdf"] });
  const result = await verifyVolunteer(
    sb({ capture, attachments: [] }),
    claims(),
    { volunteerId: "vol1", decision: "reject", reason: "Wrong document" },
    storage,
  );
  assertEquals(result.identityDocumentRemoved, true);
  assertEquals(storage.deleted, ["volunteer/vol1/old-scan.pdf"]);
  assertEquals(capture.deletes.length, 0);
});

Deno.test("verifyVolunteer reject uses storage remove when no object client is passed", async () => {
  const capture = newCapture();
  const result = await verifyVolunteer(
    sb({ capture, attachments: [identityDoc] }),
    claims(),
    { volunteerId: "vol1", decision: "reject", reason: "Glare" },
  );
  assertEquals(result, { status: "rejected", identityDocumentRemoved: true });
  assertEquals(capture.order[0], "storage:identity-docs:volunteer/vol1/att-1.pdf");
  assertEquals(capture.deletes.length, 1);
});

Deno.test("verifyVolunteer reject without a reason throws reason_required", async () => {
  const capture = newCapture();
  await assertRejects(
    () => verifyVolunteer(sb({ capture }), claims(), { volunteerId: "vol1", decision: "reject" }),
    Error,
    "reason_required",
  );
  await assertRejects(
    () => verifyVolunteer(sb({ capture }), claims(), { volunteerId: "vol1", decision: "reject", reason: "   " }),
    Error,
    "reason_required",
  );
  assertEquals(capture.update, undefined);
  assertEquals(capture.deletes.length, 0);
});

Deno.test("verifyVolunteer throws bad_decision for an unrecognized decision without touching the DB", async () => {
  const capture = newCapture();
  await assertRejects(
    () =>
      verifyVolunteer(sb({ capture }), claims(), {
        volunteerId: "vol1",
        decision: "bogus",
      } as unknown as Parameters<typeof verifyVolunteer>[2]),
    Error,
    "bad_decision",
  );
  assertEquals(capture.deletes.length, 0);
  assertEquals(capture.logs.length, 0);
  assertEquals(capture.update, undefined);

  // Empty string must not fall through to the reject path either.
  const capture2 = newCapture();
  await assertRejects(
    () =>
      verifyVolunteer(sb({ capture: capture2 }), claims(), {
        volunteerId: "vol1",
        decision: "",
      } as unknown as Parameters<typeof verifyVolunteer>[2]),
    Error,
    "bad_decision",
  );
  assertEquals(capture2.deletes.length, 0);
  assertEquals(capture2.logs.length, 0);
});

Deno.test("verifyVolunteer throws not_found for an unknown volunteerId", async () => {
  await assertRejects(
    () => verifyVolunteer(sb({ volunteer: null }), claims(), { volunteerId: "missing", decision: "verify" }),
    Error,
    "not_found",
  );
});

Deno.test("verifyVolunteer physical verification allows an org lead with identity:verify_physical, purges pending docs, and logs YR ID", async () => {
  const capture = newCapture();
  const storage = memoryStorage({ order: capture.order });
  const leadClaims = claims({
    staffId: "lead-1",
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [
      { organizationId: "org-1", module: "youth-republic", permissions: ["identity:verify_physical"] },
    ],
  });

  const result = await verifyVolunteer(
    sb({
      capture,
      volunteer: { id: "vol1", status: "pending_verification", volunteer_code: "YR-2026-000099" },
      attachments: [identityDoc],
    }),
    leadClaims,
    { volunteerId: "vol1", decision: "verify", method: "physical", organizationId: "org-1" },
    storage,
  );

  assertEquals(result, { status: "active", identityDocumentRemoved: true });
  assertEquals(capture.update, { status: "active", identity_rejection_reason: null });
  assertEquals(capture.logs.length, 1);
  assertEquals(capture.logs[0].staff_id, "lead-1");
  assertEquals(capture.logs[0].action, "volunteer_identity_verified");
  assertEquals(capture.logs[0].organization_id, "org-1");
  assertEquals(capture.logs[0].metadata, {
    method: "physical",
    volunteer_code: "YR-2026-000099",
  });
  assertEquals(storage.deleted, ["volunteer/vol1/att-1.pdf"]);
  assertEquals(capture.deletes, [{ table: "attachments", filters: { id: "att-1" } }]);
});

Deno.test("verifyVolunteer physical verification blocks reject, missing permission, impersonation, and already active volunteers", async () => {
  const leadClaims = claims({
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: "org-1" }],
    moduleAccess: [
      { organizationId: "org-1", module: "youth-republic", permissions: ["identity:verify_physical"] },
    ],
  });

  await assertRejects(
    () =>
      verifyVolunteer(sb(), leadClaims, {
        volunteerId: "vol1",
        decision: "reject",
        reason: "Not allowed",
        method: "physical",
        organizationId: "org-1",
      }),
    Error,
    "bad_decision",
  );

  await assertRejects(
    () =>
      verifyVolunteer(
        sb(),
        claims({ canVerifyIdentity: false, moduleAccess: [{ organizationId: "org-1", module: "youth-republic", permissions: ["opportunities:read"] }] }),
        { volunteerId: "vol1", decision: "verify", method: "physical", organizationId: "org-1" },
      ),
    Error,
    "forbidden",
  );

  await assertRejects(
    () =>
      verifyVolunteer(
        sb(),
        { ...leadClaims, impersonating: true, writesBlocked: true },
        { volunteerId: "vol1", decision: "verify", method: "physical", organizationId: "org-1" },
      ),
    Error,
    "forbidden",
  );

  await assertRejects(
    () =>
      verifyVolunteer(
        sb({ volunteer: { id: "vol1", status: "active", volunteer_code: "YR-2026-000099" } }),
        leadClaims,
        { volunteerId: "vol1", decision: "verify", method: "physical", organizationId: "org-1" },
      ),
    Error,
    "already_verified",
  );
});
