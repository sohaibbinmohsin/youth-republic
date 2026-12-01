import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { create, getNumericDate } from "https://deno.land/x/djwt@v3.0.2/mod.ts";
import { verifyVolunteerAuthUser, verifyVolunteerToken } from "./verifyVolunteerAuth.ts";
import {
  signVolunteerImpersonationToken,
  verifyVolunteerImpersonationToken,
  VOLUNTEER_IMPERSONATION_TTL_SECONDS,
  VOLUNTEER_SELECT_COLUMNS,
} from "./volunteerImpersonationToken.ts";
import { startVolunteerImpersonation } from "../start-volunteer-impersonation/handler.ts";
import { endVolunteerImpersonation } from "../end-volunteer-impersonation/handler.ts";

const secret = "test-shared-secret-32-characters!";

async function signStaffToken(claims: Record<string, unknown>): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return create({ alg: "HS256", typ: "JWT" }, { exp: getNumericDate(60), staff_id: "staff-1", ...claims }, key);
}

function sessionFake(options: {
  user?: { id: string } | null;
  volunteer?: { id: string; auth_user_id?: string; full_name?: string } | null;
}) {
  const calls = { getUser: 0 };
  const supabase = {
    calls,
    auth: {
      async getUser(_token: string) {
        calls.getUser += 1;
        return options.user
          ? { data: { user: options.user }, error: null }
          : { data: { user: null }, error: new Error("invalid token") };
      },
    },
    from(table: string) {
      return {
        select(columns: string) {
          assertEquals(columns === "id" || columns === VOLUNTEER_SELECT_COLUMNS, true, columns);
          assert(!columns.toLowerCase().includes("password"));
          return {
            eq(_column: string, _value: string) {
              return {
                async single() {
                  if (table !== "volunteers" || !options.volunteer) {
                    return { data: null, error: new Error("not found") };
                  }
                  return { data: options.volunteer, error: null };
                },
              };
            },
          };
        },
      };
    },
  };
  return supabase;
}

Deno.test("verifyVolunteerToken resolves a real volunteer session and ignores writes_blocked", async () => {
  const supabase = sessionFake({ user: { id: "user-1" }, volunteer: { id: "vol-1" } });
  const result = await verifyVolunteerToken(supabase as never, "Bearer good-token");
  assertEquals(result, { volunteerId: "vol-1", authUserId: "user-1", writesBlocked: false });
  assertEquals(supabase.calls.getUser, 1);
});

Deno.test("verifyVolunteerToken accepts a view-as read and rejects the same token on a mutation", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const { token } = await signVolunteerImpersonationToken({
    volunteerId: "vol-1",
    authUserId: "user-1",
    volunteerName: "Amina Khan",
    impersonatorStaffId: "staff-9",
    impersonationId: "log-1",
  });
  const supabase = sessionFake({
    user: { id: "should-not-be-used" },
    volunteer: { id: "vol-1", auth_user_id: "user-1", full_name: "Amina Khan" },
  });
  const read = await verifyVolunteerToken(supabase as never, `Bearer ${token}`, { read: true });
  assertEquals(read.volunteerId, "vol-1");
  assertEquals(read.authUserId, "user-1");
  assertEquals(read.writesBlocked, true);
  assertEquals(supabase.calls.getUser, 0);
  await assertRejects(
    () => verifyVolunteerToken(supabase as never, `Bearer ${token}`),
    Error,
    "writes_blocked",
  );
  assertEquals(supabase.calls.getUser, 0);
});

Deno.test("verifyVolunteerToken rejects an expired view-as token", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const { token } = await signVolunteerImpersonationToken({
    volunteerId: "vol-1",
    authUserId: "user-1",
    volunteerName: "Amina Khan",
    impersonatorStaffId: "staff-9",
    impersonationId: "log-1",
    now: new Date(Date.now() - (VOLUNTEER_IMPERSONATION_TTL_SECONDS + 60) * 1000),
  });
  const supabase = sessionFake({
    user: { id: "user-1" },
    volunteer: { id: "vol-1", auth_user_id: "user-1" },
  });
  await assertRejects(
    () => verifyVolunteerToken(supabase as never, `Bearer ${token}`, { read: true }),
    Error,
    "unauthorized",
  );
  assertEquals(supabase.calls.getUser, 0);
});

Deno.test("verifyVolunteerToken does not treat a ZahraOS staff JWT as a volunteer session", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const token = await signStaffToken({
    actor_type: "staff",
    platform_owner: true,
    org_roles: [],
    module_access: [],
  });
  const supabase = sessionFake({ user: { id: "user-1" }, volunteer: { id: "vol-1" } });
  await assertRejects(() => verifyVolunteerToken(supabase as never, `Bearer ${token}`), Error, "unauthorized");
  await assertRejects(
    () => verifyVolunteerToken(supabase as never, `Bearer ${token}`, { read: true }),
    Error,
    "unauthorized",
  );
  assertEquals(supabase.calls.getUser, 0);
});

Deno.test("verifyVolunteerToken does not treat a ZahraOS platform access token as a volunteer session", async () => {
  Deno.env.set("SUPABASE_URL", "https://kbotpktgojpvkotigrjh.supabase.co");
  try {
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })).replace(/=+$/, "");
    const body = btoa(JSON.stringify({
      iss: "https://zahraos-project.supabase.co/auth/v1",
      sub: "platform-user",
      role: "authenticated",
      app_metadata: { platform_owner: true },
    })).replace(/=+$/, "");
    const token = `${header}.${body}.sig`;
    const supabase = sessionFake({ user: { id: "platform-user" }, volunteer: { id: "vol-1" } });
    await assertRejects(() => verifyVolunteerToken(supabase as never, `Bearer ${token}`, { read: true }), Error, "unauthorized");
    assertEquals(supabase.calls.getUser, 0);
  } finally {
    Deno.env.delete("SUPABASE_URL");
  }
});

Deno.test("verifyVolunteerAuthUser rejects a volunteer view-as token instead of opening a session", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const { token } = await signVolunteerImpersonationToken({
    volunteerId: "vol-1",
    authUserId: "user-1",
    volunteerName: "Amina Khan",
    impersonatorStaffId: "staff-9",
    impersonationId: "log-1",
  });
  const supabase = sessionFake({ user: { id: "user-1" }, volunteer: { id: "vol-1", auth_user_id: "user-1" } });
  await assertRejects(() => verifyVolunteerAuthUser(supabase as never, `Bearer ${token}`), Error, "writes_blocked");
  assertEquals(supabase.calls.getUser, 0);
});

Deno.test("a minted volunteer view-as token expires in 30 minutes and blocks writes", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const now = new Date("2026-11-30T08:00:00.000Z");
  const { token, expiresAt } = await signVolunteerImpersonationToken({
    volunteerId: "vol-1",
    authUserId: "user-1",
    volunteerName: "Amina Khan",
    impersonatorStaffId: "staff-9",
    impersonationId: "log-1",
    now,
  });
  assertEquals(expiresAt, "2026-11-30T08:30:00.000Z");
  const claims = await verifyVolunteerImpersonationToken(token, { now });
  assertEquals(claims.writes_blocked, true);
  assertEquals(claims.impersonating, true);
  assertEquals(claims.actor_type, "impersonation");
  assertEquals(claims.exp, Math.floor(now.getTime() / 1000) + VOLUNTEER_IMPERSONATION_TTL_SECONDS);
  assertEquals("staff_id" in claims, false);
});

interface Op {
  op: string;
  table: string;
  payload?: Record<string, unknown>;
  filters: unknown[];
}

function logFake(options: {
  volunteer?: { id: string; auth_user_id: string; full_name: string } | null;
  logRow?: Record<string, unknown> | null;
  insertError?: { message: string } | null;
}) {
  const ops: Op[] = [];
  const selects: string[] = [];
  const supabase = {
    ops,
    selects,
    from(table: string) {
      return {
        select(columns: string) {
          selects.push(`${table}:${columns}`);
          assert(!columns.toLowerCase().includes("password"));
          return {
            eq(column: string, value: unknown) {
              const filters = [[column, value]];
              return {
                async single() {
                  if (table === "volunteers") {
                    return options.volunteer
                      ? { data: options.volunteer, error: null }
                      : { data: null, error: { message: "not found" } };
                  }
                  return options.logRow
                    ? { data: options.logRow, error: null }
                    : { data: null, error: { message: "not found" } };
                },
                eq(column2: string, value2: unknown) {
                  filters.push([column2, value2]);
                  return this;
                },
              };
            },
          };
        },
        update(payload: Record<string, unknown>) {
          const filters: unknown[] = [];
          const chain = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return chain;
            },
            is(column: string, value: unknown) {
              filters.push([column, value]);
              return chain;
            },
            then(resolve: (value: { error: null }) => unknown, reject?: (reason: unknown) => unknown) {
              ops.push({ op: "update", table, payload, filters });
              return Promise.resolve({ error: null }).then(resolve, reject);
            },
          };
          return chain;
        },
        insert(payload: Record<string, unknown>) {
          ops.push({ op: "insert", table, payload, filters: [] });
          return {
            select(columns: string) {
              selects.push(`${table}:${columns}`);
              return {
                async single() {
                  if (options.insertError) return { data: null, error: options.insertError };
                  return { data: { id: "log-1" }, error: null };
                },
              };
            },
          };
        },
      };
    },
    auth: {
      async getUser() {
        throw new Error("volunteer credential read");
      },
      admin: {
        async updateUserById() {
          throw new Error("volunteer credential write");
        },
      },
    },
  };
  return supabase;
}

const owner = {
  staffId: "staff-9",
  platformOwner: true,
  impersonating: false,
  writesBlocked: false,
  actorType: "staff",
};

Deno.test("startVolunteerImpersonation requires a platform owner who is not already impersonating", async () => {
  const supabase = logFake({ volunteer: { id: "vol-1", auth_user_id: "user-1", full_name: "Amina" } });
  await assertRejects(
    () => startVolunteerImpersonation(supabase as never, { ...owner, platformOwner: false }, { volunteerId: "vol-1", reason: "support" }, { ip: null, userAgent: null }),
    Error,
    "forbidden",
  );
  await assertRejects(
    () => startVolunteerImpersonation(supabase as never, { ...owner, impersonating: true }, { volunteerId: "vol-1", reason: "support" }, { ip: null, userAgent: null }),
    Error,
    "forbidden",
  );
  await assertRejects(
    () => startVolunteerImpersonation(supabase as never, { ...owner, actorType: "impersonation" }, { volunteerId: "vol-1", reason: "support" }, { ip: null, userAgent: null }),
    Error,
    "forbidden",
  );
  assertEquals(supabase.ops, []);
});

Deno.test("startVolunteerImpersonation requires a reason and writes the log before minting", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const supabase = logFake({ volunteer: { id: "vol-1", auth_user_id: "user-1", full_name: "Amina Khan" } });
  await assertRejects(
    () => startVolunteerImpersonation(supabase as never, owner, { volunteerId: "vol-1", reason: "   " }, { ip: null, userAgent: null }),
    Error,
    "reason_required",
  );
  const now = new Date("2026-11-30T08:00:00.000Z");
  const order: string[] = [];
  const result = await startVolunteerImpersonation(
    supabase as never,
    owner,
    { volunteerId: "vol-1", reason: "  Checking a stuck application  " },
    { ip: "203.0.113.8", userAgent: "ZahraOS" },
    {
      now: () => now,
      mint: (input) => {
        order.push("mint");
        assertEquals(supabase.ops.some((op) => op.op === "insert"), true);
        return signVolunteerImpersonationToken({ ...input, now });
      },
    },
  );
  assertEquals(order, ["mint"]);
  assertEquals(supabase.ops.map((op) => op.op), ["update", "insert"]);
  const inserted = supabase.ops[1].payload!;
  assertEquals(inserted.actor_staff_id, "staff-9");
  assertEquals(inserted.volunteer_id, "vol-1");
  assertEquals(inserted.reason, "Checking a stuck application");
  assertEquals(inserted.ip, "203.0.113.8");
  assertEquals(inserted.user_agent, "ZahraOS");
  assertEquals(inserted.started_at, now.toISOString());
  assertEquals(inserted.expires_at, "2026-11-30T08:30:00.000Z");
  assertEquals(Object.keys(inserted).includes("password"), false);
  assertEquals(supabase.selects[0], `volunteers:${VOLUNTEER_SELECT_COLUMNS}`);
  assertEquals(result.impersonationId, "log-1");
  assertEquals(result.volunteer.fullName, "Amina Khan");
  const claims = await verifyVolunteerImpersonationToken(result.token, { now });
  assertEquals(claims.writes_blocked, true);
  assertEquals(claims.volunteer_id, "vol-1");
});

Deno.test("startVolunteerImpersonation closes the log row when minting fails", async () => {
  const supabase = logFake({ volunteer: { id: "vol-1", auth_user_id: "user-1", full_name: "Amina" } });
  await assertRejects(
    () => startVolunteerImpersonation(
      supabase as never,
      owner,
      { volunteerId: "vol-1", reason: "support" },
      { ip: null, userAgent: null },
      { mint: () => Promise.reject(new Error("token_mint_failed")) },
    ),
    Error,
    "token_mint_failed",
  );
  assertEquals(supabase.ops.map((op) => op.op), ["update", "insert", "update"]);
  assertEquals(supabase.ops[2].filters, [["id", "log-1"]]);
});

Deno.test("endVolunteerImpersonation stamps the log and is idempotent", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const now = new Date("2026-11-30T08:00:00.000Z");
  const { token } = await signVolunteerImpersonationToken({
    volunteerId: "vol-1",
    authUserId: "user-1",
    volunteerName: "Amina Khan",
    impersonatorStaffId: "staff-9",
    impersonationId: "log-1",
    now,
  });
  const open = logFake({
    logRow: { id: "log-1", actor_staff_id: "staff-9", volunteer_id: "vol-1", ended_at: null },
  });
  const endedAt = new Date("2026-11-30T08:10:00.000Z");
  const result = await endVolunteerImpersonation(open as never, `Bearer ${token}`, {}, { now: () => endedAt });
  assertEquals(result, { ended: true, impersonationId: "log-1", endedAt: endedAt.toISOString() });
  assertEquals(open.ops.length, 1);
  assertEquals(open.ops[0].payload?.ended_at, endedAt.toISOString());

  const already = logFake({
    logRow: { id: "log-1", actor_staff_id: "staff-9", volunteer_id: "vol-1", ended_at: "2026-11-30T08:05:00.000Z" },
  });
  const again = await endVolunteerImpersonation(already as never, `Bearer ${token}`, {}, { now: () => endedAt });
  assertEquals(again.endedAt, "2026-11-30T08:05:00.000Z");
  assertEquals(already.ops, []);
});

Deno.test("endVolunteerImpersonation still stamps an expired token and rejects a staff token", async () => {
  Deno.env.set("STAFF_JWT_SECRET", secret);
  const { token } = await signVolunteerImpersonationToken({
    volunteerId: "vol-1",
    authUserId: "user-1",
    volunteerName: "Amina Khan",
    impersonatorStaffId: "staff-9",
    impersonationId: "log-1",
    now: new Date(Date.now() - (VOLUNTEER_IMPERSONATION_TTL_SECONDS + 120) * 1000),
  });
  const supabase = logFake({
    logRow: { id: "log-1", actor_staff_id: "staff-9", volunteer_id: "vol-1", ended_at: null },
  });
  const result = await endVolunteerImpersonation(supabase as never, `Bearer ${token}`, {});
  assertEquals(result.ended, true);
  await assertRejects(
    () => verifyVolunteerImpersonationToken(token),
    Error,
    "unauthorized",
  );
  const staff = await signStaffToken({ actor_type: "staff", platform_owner: true });
  await assertRejects(
    () => endVolunteerImpersonation(supabase as never, `Bearer ${staff}`, {}),
    Error,
    "unauthorized",
  );
});
