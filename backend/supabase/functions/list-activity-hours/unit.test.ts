import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { listActivityHours } from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

interface SeedDb {
  opportunities: Array<{ id: string; organization_id: string; name: string; type: string; chapter_id: string | null; city?: string | null }>;
  volunteers: Array<{ id: string; full_name: string; volunteer_code: string; email: string; city: string | null }>;
  applications: Array<{ volunteer_id: string; opportunity_id: string; chapter_affiliation: unknown }>;
  volunteer_chapter_link: Array<{ volunteer_id: string; organization_id: string; chapter_id: string; linked_at: string }>;
  activity_hours: Array<{
    id: string;
    organization_id: string;
    opportunity_id: string;
    volunteer_id: string;
    role: string | null;
    activity_date: string;
    hours_submitted: number;
    hours_verified: number | null;
    verification_status: string;
    note: string | null;
    admin_notes: string | null;
  }>;
}

function makeMockSupabase(db: SeedDb) {
  return {
    from(table: string) {
      let rows: Record<string, unknown>[] = [];
      if (table === "opportunities") rows = db.opportunities.map((o) => ({ ...o }));
      if (table === "applications") rows = db.applications.map((a) => ({ ...a }));
      if (table === "volunteer_chapter_link") rows = db.volunteer_chapter_link.map((l) => ({ ...l }));
      if (table === "activity_hours") {
        rows = db.activity_hours.map((h) => ({
          ...h,
          volunteers: db.volunteers.find((v) => v.id === h.volunteer_id) ?? null,
          opportunities: db.opportunities.find((o) => o.id === h.opportunity_id) ?? null,
        }));
      }

      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      let orderCol: string | null = null;
      let orderAsc = true;

      const evalOrExpr = (expr: string, row: Record<string, unknown>): boolean => {
        // Split top-level commas outside parentheses
        const parts: string[] = [];
        let depth = 0;
        let start = 0;
        for (let i = 0; i < expr.length; i++) {
          if (expr[i] === "(") depth++;
          else if (expr[i] === ")") depth--;
          else if (expr[i] === "," && depth === 0) {
            parts.push(expr.slice(start, i));
            start = i + 1;
          }
        }
        parts.push(expr.slice(start));

        return parts.some((part) => evalSingleExpr(part.trim(), row));
      };

      const evalSingleExpr = (part: string, row: Record<string, unknown>): boolean => {
        if (part.startsWith("and(") && part.endsWith(")")) {
          const inner = part.slice(4, -1);
          const subParts: string[] = [];
          let depth = 0;
          let start = 0;
          for (let i = 0; i < inner.length; i++) {
            if (inner[i] === "(") depth++;
            else if (inner[i] === ")") depth--;
            else if (inner[i] === "," && depth === 0) {
              subParts.push(inner.slice(start, i));
              start = i + 1;
            }
          }
          subParts.push(inner.slice(start));
          return subParts.every((sp) => evalSingleExpr(sp.trim(), row));
        }
        const eqMatch = part.match(/^([a-z0-9_]+)\.eq\.(.+)$/);
        if (eqMatch) return String(row[eqMatch[1]]) === eqMatch[2];
        const inMatch = part.match(/^([a-z0-9_]+)\.in\.\((.+)\)$/);
        if (inMatch) {
          const vals = inMatch[2].split(",");
          return vals.includes(String(row[inMatch[1]]));
        }
        return false;
      };

      const exec = () => {
        let out = rows.filter((r) => filters.every((f) => f(r)));
        if (orderCol) {
          out = [...out].sort((a, b) => {
            const av = String(a[orderCol!] ?? "");
            const bv = String(b[orderCol!] ?? "");
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        return out;
      };

      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return chain;
        },
        is(col: string, val: unknown) {
          filters.push((r) => (val === null ? r[col] === null : r[col] === val));
          return chain;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return chain;
        },
        or(expr: string) {
          filters.push((r) => evalOrExpr(expr, r));
          return chain;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending ?? true;
          return chain;
        },
        range(from: number, to: number) {
          const all = exec();
          return Promise.resolve({ data: all.slice(from, to + 1), error: null, count: all.length });
        },
        then(resolve: (v: { data: Record<string, unknown>[]; error: null }) => void) {
          resolve({ data: exec(), error: null });
        },
      };
      return chain;
    },
  // deno-lint-ignore no-explicit-any
  } as any;
}

function chapterLeadReadClaims(orgId: string, chapterIds: string[]): StaffClaims {
  return {
    actorType: "staff",
    staffId: "lead-1",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [{ organizationId: orgId }],
    moduleAccess: [
      {
        organizationId: orgId,
        module: "youth-republic",
        permissions: ["hours:read"],
        chapterScopes: { "hours:read": chapterIds },
      },
    ],
  };
}

Deno.test("listActivityHours: chapter lead sees chapter-owned drive hours AND org-posted drive hours for their chapter, with resolved chapterId", async () => {
  const supabase = makeMockSupabase({
    opportunities: [
      { id: "opp-ch-lhr", organization_id: "org-1", name: "Lahore Drive", type: "food", chapter_id: "ch-lhr" },
      { id: "opp-org", organization_id: "org-1", name: "National Drive", type: "food", chapter_id: null },
      { id: "opp-ch-khi", organization_id: "org-1", name: "Karachi Drive", type: "food", chapter_id: "ch-khi" },
    ],
    volunteers: [
      { id: "vol-lhr", full_name: "Ali", volunteer_code: "YR-1", email: "ali@example.com", city: "Lahore" },
      { id: "vol-khi", full_name: "Sara", volunteer_code: "YR-2", email: "sara@example.com", city: "Karachi" },
      { id: "vol-ind", full_name: "Zain", volunteer_code: "YR-3", email: "zain@example.com", city: "Lahore" },
      { id: "vol-link", full_name: "Hina", volunteer_code: "YR-4", email: "hina@example.com", city: "Lahore" },
    ],
    applications: [
      { volunteer_id: "vol-lhr", opportunity_id: "opp-org", chapter_affiliation: { affiliated: true, chapterId: "ch-lhr" } },
      { volunteer_id: "vol-khi", opportunity_id: "opp-org", chapter_affiliation: { affiliated: true, chapterId: "ch-khi" } },
      { volunteer_id: "vol-ind", opportunity_id: "opp-org", chapter_affiliation: { affiliated: false } },
    ],
    volunteer_chapter_link: [
      { volunteer_id: "vol-ind", organization_id: "org-1", chapter_id: "ch-lhr", linked_at: "2026-01-01T00:00:00Z" },
      { volunteer_id: "vol-link", organization_id: "org-1", chapter_id: "ch-lhr", linked_at: "2026-01-01T00:00:00Z" },
    ],
    activity_hours: [
      { id: "h-ch-lhr", organization_id: "org-1", opportunity_id: "opp-ch-lhr", volunteer_id: "vol-khi", role: null, activity_date: "2026-03-01", hours_submitted: 2, hours_verified: null, verification_status: "pending", note: null, admin_notes: null },
      { id: "h-org-lhr", organization_id: "org-1", opportunity_id: "opp-org", volunteer_id: "vol-lhr", role: null, activity_date: "2026-03-02", hours_submitted: 3, hours_verified: null, verification_status: "pending", note: null, admin_notes: null },
      { id: "h-org-link", organization_id: "org-1", opportunity_id: "opp-org", volunteer_id: "vol-link", role: null, activity_date: "2026-03-03", hours_submitted: 4, hours_verified: null, verification_status: "pending", note: null, admin_notes: null },
      { id: "h-org-khi", organization_id: "org-1", opportunity_id: "opp-org", volunteer_id: "vol-khi", role: null, activity_date: "2026-03-04", hours_submitted: 5, hours_verified: null, verification_status: "pending", note: null, admin_notes: null },
      { id: "h-org-ind", organization_id: "org-1", opportunity_id: "opp-org", volunteer_id: "vol-ind", role: null, activity_date: "2026-03-05", hours_submitted: 6, hours_verified: null, verification_status: "pending", note: null, admin_notes: null },
      { id: "h-ch-khi", organization_id: "org-1", opportunity_id: "opp-ch-khi", volunteer_id: "vol-lhr", role: null, activity_date: "2026-03-06", hours_submitted: 7, hours_verified: null, verification_status: "pending", note: null, admin_notes: null },
    ],
  });

  const res = await listActivityHours(supabase, chapterLeadReadClaims("org-1", ["ch-lhr"]), {
    organizationId: "org-1",
  });

  assertEquals(res.total, 3);
  assertEquals(res.activity.map((a) => a.id), ["h-ch-lhr", "h-org-lhr", "h-org-link"]);
  assertEquals(res.activity.map((a) => a.chapterId), ["ch-lhr", "ch-lhr", "ch-lhr"]);
});
