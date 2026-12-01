import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const sql = await Deno.readTextFile(
  new URL("../../migrations/0034_volunteer_impersonation_log.sql", import.meta.url),
);

Deno.test("volunteer_impersonation_log migration records the view-as audit and no secrets", () => {
  assert(sql.includes("create table volunteer_impersonation_log"));
  for (const column of [
    "actor_staff_id uuid not null",
    "volunteer_id uuid not null references volunteers(id)",
    "reason text not null",
    "started_at timestamptz not null",
    "ended_at timestamptz",
    "expires_at timestamptz not null",
    "ip text",
    "user_agent text",
  ]) {
    assert(sql.includes(column), column);
  }
  assert(sql.includes("enable row level security"));
  assert(sql.includes("is_platform_owner()"));
  const body = sql.replace(/--.*$/gm, "");
  assert(!/for insert/i.test(body));
  assert(!/for update/i.test(body));
  assert(!/for delete/i.test(body));
  assert(!body.includes("references staff"));
  assert(!/\bpassword\b/i.test(body));
  assert(!/\btoken\b/i.test(body));
  assertEquals(sql.includes("grant select, insert, update on table volunteer_impersonation_log to service_role"), true);
});
