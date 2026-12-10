// finalize-attachment/handler.test.ts
import { assertEquals, assertRejects } from "jsr:@std/assert";
import { finalizeAttachment } from "./handler.ts";

const row = { id: "att-1", uploaded_by: "u", bucket: "session-photos", storage_path: "p", size_bytes: 100, status: "pending" };

function sb(objInfo: { size: number } | null, updateOk = true) {
  return {
    from() {
      return {
        select() { return this; }, eq() { return this; },
        async single() { return { data: row, error: null }; },
        update() { return { eq() { return { async then(res: (v: unknown) => void) { res({ error: updateOk ? null : new Error("x") }); } }; } }; },
      };
    },
    storage: { from() { return { async info() { return objInfo ? { data: { size: objInfo.size }, error: null } : { data: null, error: new Error("missing") }; } }; } },
  } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

Deno.test("rejects when the storage object is missing", async () => {
  await assertRejects(() => finalizeAttachment(sb(null), { authUserId: "u" }, { attachmentId: "att-1" }), Error, "object_missing");
});

Deno.test("rejects when requester is not the uploader", async () => {
  await assertRejects(() => finalizeAttachment(sb({ size: 100 }), { authUserId: "other" }, { attachmentId: "att-1" }), Error, "forbidden");
});

Deno.test("happy path flips status to ready", async () => {
  const r = await finalizeAttachment(sb({ size: 100 }), { authUserId: "u" }, { attachmentId: "att-1" });
  assertEquals(r.ok, true);
});

Deno.test("uses R2 client when provided", async () => {
  const fakeR2 = {
    async putSignedUrl() { return ""; },
    async getSignedUrl() { return ""; },
    async headObject() { return { size: 100 }; },
    async deleteObject() {},
    async listKeys() { return []; },
  };
  const r = await finalizeAttachment(sb(null), { authUserId: "u" }, { attachmentId: "att-1" }, fakeR2);
  assertEquals(r.ok, true);
});

function identityFinalizeClient(opts: {
  attachment: Record<string, unknown>;
  others: Array<Record<string, unknown>>;
  volunteer: { id: string; status: string } | null;
}) {
  const deleted: Record<string, string>[] = [];
  const statusUpdates: Array<{ id: string; status: string; identity_rejection_reason?: string | null }> = [];
  const client = {
    from(table: string) {
      if (table === "volunteers") {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle() {
                    return Promise.resolve({ data: opts.volunteer, error: null });
                  },
                };
              },
            };
          },
          update(patch: { status: string; identity_rejection_reason?: string | null }) {
            return {
              eq(_col: string, id: string) {
                return {
                  then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
                    statusUpdates.push({
                      id,
                      status: patch.status,
                      ...("identity_rejection_reason" in patch
                        ? { identity_rejection_reason: patch.identity_rejection_reason }
                        : {}),
                    });
                    return Promise.resolve({ error: null }).then(onF, onR);
                  },
                };
              },
            };
          },
        };
      }
      return {
        select() {
          const filters: Record<string, unknown> = {};
          let excludedId: string | null = null;
          const api = {
            eq(col: string, val: unknown) {
              filters[col] = val;
              return api;
            },
            neq(col: string, val: unknown) {
              if (col === "id") excludedId = String(val);
              return api;
            },
            single() {
              return Promise.resolve({ data: opts.attachment, error: null });
            },
            then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
              const rows = opts.others.filter((row) => {
                if (excludedId && row.id === excludedId) return false;
                return Object.entries(filters).every(([key, value]) => row[key] === value);
              });
              return Promise.resolve({ data: rows, error: null }).then(onF, onR);
            },
          };
          return api;
        },
        update() {
          return {
            eq() {
              return {
                then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
                  return Promise.resolve({ error: null }).then(onF, onR);
                },
              };
            },
          };
        },
        delete() {
          const filters: Record<string, string> = {};
          const api = {
            eq(col: string, val: string) {
              filters[col] = val;
              return api;
            },
            neq(col: string, val: string) {
              filters[`neq:${col}`] = val;
              return api;
            },
            then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
              deleted.push({ ...filters });
              return Promise.resolve({ error: null }).then(onF, onR);
            },
          };
          return api;
        },
      };
    },
    storage: {
      from() {
        return {
          async info() { return { data: { size: 100 }, error: null }; },
          async remove(paths: string[]) { return { data: paths, error: null }; },
          async list() { return { data: [], error: null }; },
        };
      },
    },
  } as unknown as import("@supabase/supabase-js").SupabaseClient;
  return { client, deleted, statusUpdates };
}

const replacementAttachment = {
  id: "att-new",
  uploaded_by: "u",
  bucket: "identity-docs",
  storage_path: "volunteer/v-real/att-new.pdf",
  size_bytes: 100,
  status: "pending",
  domain: "identity_doc",
  owner_type: "volunteer",
  owner_id: "v-real",
};

Deno.test("finalizing a replacement identity document retires the previous ready file and reopens verification", async () => {
  const { client, deleted, statusUpdates } = identityFinalizeClient({
    attachment: replacementAttachment,
    others: [
      { id: "att-old", owner_type: "volunteer", owner_id: "v-real", domain: "identity_doc", status: "ready" },
      { id: "att-abandoned", owner_type: "volunteer", owner_id: "v-real", domain: "identity_doc", status: "pending" },
    ],
    volunteer: { id: "v-real", status: "active" },
  });
  const r = await finalizeAttachment(client, { authUserId: "u" }, { attachmentId: "att-new" });
  assertEquals(r.ok, true);
  assertEquals(deleted, [{ id: "att-old" }, { id: "att-abandoned" }]);
  assertEquals(statusUpdates, [{ id: "v-real", status: "pending_verification" }]);
});

Deno.test("finalizing a replacement leaves a pending volunteer pending", async () => {
  const { client, deleted, statusUpdates } = identityFinalizeClient({
    attachment: replacementAttachment,
    others: [
      { id: "att-old", owner_type: "volunteer", owner_id: "v-real", domain: "identity_doc", status: "ready" },
    ],
    volunteer: { id: "v-real", status: "pending_verification" },
  });
  const r = await finalizeAttachment(client, { authUserId: "u" }, { attachmentId: "att-new" });
  assertEquals(r.ok, true);
  assertEquals(deleted.length, 1);
  assertEquals(statusUpdates, []);
});

Deno.test("finalizing a new identity document moves a rejected volunteer back to pending and clears the reason", async () => {
  const { client, deleted, statusUpdates } = identityFinalizeClient({
    attachment: replacementAttachment,
    others: [],
    volunteer: { id: "v-real", status: "rejected" },
  });
  const r = await finalizeAttachment(client, { authUserId: "u" }, { attachmentId: "att-new" });
  assertEquals(r.ok, true);
  assertEquals(deleted, []);
  assertEquals(statusUpdates, [{
    id: "v-real",
    status: "pending_verification",
    identity_rejection_reason: null,
  }]);
});

Deno.test("finalizing a replacement for a rejected volunteer retires the old file and clears the rejection", async () => {
  const { client, deleted, statusUpdates } = identityFinalizeClient({
    attachment: replacementAttachment,
    others: [
      {
        id: "att-old",
        owner_type: "volunteer",
        owner_id: "v-real",
        domain: "identity_doc",
        status: "ready",
        bucket: "identity-docs",
        storage_path: "volunteer/v-real/att-old.pdf",
      },
    ],
    volunteer: { id: "v-real", status: "rejected" },
  });
  const r = await finalizeAttachment(client, { authUserId: "u" }, { attachmentId: "att-new" });
  assertEquals(r.ok, true);
  assertEquals(deleted, [{ id: "att-old" }]);
  assertEquals(statusUpdates, [{
    id: "v-real",
    status: "pending_verification",
    identity_rejection_reason: null,
  }]);
});

Deno.test("finalizing the first identity document does not change volunteer status", async () => {
  const { client, deleted, statusUpdates } = identityFinalizeClient({
    attachment: replacementAttachment,
    others: [],
    volunteer: { id: "v-real", status: "active" },
  });
  const r = await finalizeAttachment(client, { authUserId: "u" }, { attachmentId: "att-new" });
  assertEquals(r.ok, true);
  assertEquals(deleted, []);
  assertEquals(statusUpdates, []);
});

Deno.test("finalizing an identity document clears physical_verification_requested when previously opted in", async () => {
  const patches: Array<Record<string, unknown>> = [];
  const client = {
    from(table: string) {
      if (table === "volunteers") {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle() {
                    return Promise.resolve({
                      data: { id: "v-real", status: "pending_verification", physical_verification_requested: true },
                      error: null,
                    });
                  },
                };
              },
            };
          },
          update(patch: Record<string, unknown>) {
            patches.push(patch);
            return {
              eq() {
                return {
                  then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
                    return Promise.resolve({ error: null }).then(onF, onR);
                  },
                };
              },
            };
          },
        };
      }
      return identityFinalizeClient({
        attachment: replacementAttachment,
        others: [],
        volunteer: null,
      }).client.from(table);
    },
    storage: identityFinalizeClient({
      attachment: replacementAttachment,
      others: [],
      volunteer: null,
    }).client.storage,
  } as unknown as import("@supabase/supabase-js").SupabaseClient;

  const r = await finalizeAttachment(client, { authUserId: "u" }, { attachmentId: "att-new" });
  assertEquals(r.ok, true);
  assertEquals(patches, [{ physical_verification_requested: false }]);
});

