import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  computeOpportunityStatus,
  listOpportunities,
  listOpportunitiesPublic,
} from "./handler.ts";
import type { StaffClaims } from "../_shared/verifyStaffToken.ts";

type Row = Record<string, unknown>;

function splitTopLevel(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of expr) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

function matchesOrExpr(expr: string, row: Row): boolean {
  return splitTopLevel(expr).some((part) => {
    const isNullMatch = part.match(/^([a-z_]+)\.is\.null$/);
    if (isNullMatch) {
      return (row[isNullMatch[1]] ?? null) === null;
    }
    const notInMatch = part.match(/^([a-z_]+)\.not\.in\.\((.*)\)$/);
    if (notInMatch) {
      const cell = row[notInMatch[1]];
      if (cell === null || cell === undefined) return false;
      const vals = notInMatch[2] === "" ? [] : notInMatch[2].split(",");
      return !vals.includes(String(cell));
    }
    const inMatch = part.match(/^([a-z_]+)\.in\.\((.*)\)$/);
    if (inMatch) {
      const cell = row[inMatch[1]];
      if (cell === null || cell === undefined) return false;
      const vals = inMatch[2] === "" ? [] : inMatch[2].split(",");
      return vals.includes(String(cell));
    }
    const eqMatch = part.match(/^([a-z_]+)\.eq\.(.*)$/);
    if (eqMatch) {
      const cell = row[eqMatch[1]];
      return cell !== null && cell !== undefined && String(cell) === eqMatch[2];
    }
    const ilike = part.match(/^([a-z_]+)\.ilike\.%([\s\S]*)%$/i);
    if (ilike) {
      return String(row[ilike[1]] ?? "").toLowerCase().includes(ilike[2].toLowerCase());
    }
    return false;
  });
}

// In-memory fake of the PostgREST query builder — enough of the surface that
// runOpportunityQuery / computeFacets exercise (select+count, eq, is, ilike,
// or, order, range, in), resolved lazily on await or .range().
function makeDb(tables: Record<string, Row[]>) {
  function builder(tableName: string) {
    const source = () => [...(tables[tableName] ?? [])];
    const filters: ((r: Row) => boolean)[] = [];
    let sortSpec: { col: string; asc: boolean } | null = null;
    let rangeSpec: { from: number; to: number } | null = null;
    let wantCount = false;

    const resolve = () => {
      let out = source().filter((r) => filters.every((f) => f(r)));
      const count = out.length;
      if (sortSpec) {
        const { col, asc } = sortSpec;
        out = [...out].sort((a, b) => {
          const av = a[col] ?? null;
          const bv = b[col] ?? null;
          if (av === bv) return 0;
          if (av === null) return 1;
          if (bv === null) return -1;
          return (av > bv ? 1 : -1) * (asc ? 1 : -1);
        });
      }
      if (rangeSpec) out = out.slice(rangeSpec.from, rangeSpec.to + 1);
      return { data: out, error: null, count: wantCount ? count : null };
    };

    // deno-lint-ignore no-explicit-any
    const api: any = {
      select(_sel: string, opts?: { count?: string }) {
        if (opts?.count) wantCount = true;
        return api;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return api;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (r[col] ?? null) === val);
        return api;
      },
      ilike(col: string, pattern: string) {
        const needle = pattern.replace(/%/g, "").toLowerCase();
        filters.push((r) => String(r[col] ?? "").toLowerCase().includes(needle));
        return api;
      },
      or(expr: string) {
        filters.push((r) => matchesOrExpr(expr, r));
        return api;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return api;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        sortSpec = { col, asc: opts?.ascending !== false };
        return api;
      },
      range(from: number, to: number) {
        rangeSpec = { from, to };
        return Promise.resolve(resolve());
      },
      then(onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) {
        return Promise.resolve(resolve()).then(onF, onR);
      },
    };
    return api;
  }
  return { from: (t: string) => builder(t) } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

function greenOrg() {
  return { name: "Green Org", logo_url: "https://cdn/green.png" };
}
function edOrg() {
  return { name: "Ed Org", logo_url: "https://cdn/ed.png" };
}

function seedDb() {
  const opportunities: Row[] = [
    {
      id: "o1", name: "Beach Cleanup", type: "environment", description: "Clean the shore",
      location: "Karachi", is_online: false, status_override: null, capacity: 40,
      application_open_at: null, application_deadline: "2099-03-01T00:00:00Z",
      activity_start_at: "2099-03-10T00:00:00Z", activity_end_at: "2099-03-12T00:00:00Z",
      created_at: "2026-01-03T00:00:00Z", deactivated_at: null,
      organization_id: "org-1", organizations: greenOrg(),
    },
    {
      id: "o2", name: "Health Camp", type: "health", description: "Free medical checkup",
      location: "Lahore", is_online: false, status_override: null,
      application_open_at: null, application_deadline: null,
      activity_start_at: null, activity_end_at: null,
      created_at: "2026-01-02T00:00:00Z", deactivated_at: null,
      organization_id: "org-1", organizations: greenOrg(),
    },
    {
      id: "o3", name: "Archived Drive", type: "environment", description: "old drive",
      location: "Karachi", is_online: false, status_override: null,
      application_open_at: null, application_deadline: null,
      activity_start_at: null, activity_end_at: null,
      created_at: "2026-01-01T00:00:00Z", deactivated_at: "2026-02-01T00:00:00Z",
      organization_id: "org-1", organizations: greenOrg(),
    },
    {
      id: "o4", name: "Coding Mentor", type: "education", description: "Teach kids to code",
      location: "Islamabad", is_online: true, status_override: null,
      application_open_at: null, application_deadline: null,
      activity_start_at: null, activity_end_at: null,
      created_at: "2026-01-04T00:00:00Z", deactivated_at: null,
      organization_id: "org-2", organizations: edOrg(),
    },
  ];
  const organizations: Row[] = [
    { id: "org-1", name: "Green Org" },
    { id: "org-2", name: "Ed Org" },
  ];
  // Two confirmed volunteers on o1, none elsewhere — drives filledCount.
  const participation: Row[] = [
    { opportunity_id: "o1", volunteer_id: "v1" },
    { opportunity_id: "o1", volunteer_id: "v2" },
  ];
  return makeDb({ opportunities, organizations, participation });
}

function claims(orgId: string): StaffClaims {
  return {
    actorType: "staff", staffId: "staff-1", platformOwner: false, canVerifyIdentity: false, orgRoles: [],
    moduleAccess: [{ organizationId: orgId, module: "youth-republic", permissions: ["opportunities:read"] }],
  };
}

Deno.test("computeOpportunityStatus prefers a manual override over every date-derived status", () => {
  assertEquals(computeOpportunityStatus({
    statusOverride: "closed", applicationOpenAt: null, applicationDeadline: null,
    activityStartAt: null, activityEndAt: null, deactivatedAt: null,
  }), "closed");
});

Deno.test("computeOpportunityStatus is 'closed' once deactivated, with no override", () => {
  assertEquals(computeOpportunityStatus({
    statusOverride: null, applicationOpenAt: null, applicationDeadline: null,
    activityStartAt: null, activityEndAt: null, deactivatedAt: "2026-01-01T00:00:00Z",
  }), "closed");
});

Deno.test("computeOpportunityStatus is 'coming_soon' before applications open", () => {
  const future = new Date(Date.now() + 86400000).toISOString();
  assertEquals(computeOpportunityStatus({
    statusOverride: null, applicationOpenAt: future, applicationDeadline: null,
    activityStartAt: null, activityEndAt: null, deactivatedAt: null,
  }), "coming_soon");
});

Deno.test("computeOpportunityStatus stays open at 23:59 PKT and closes after that instant", () => {
  const deadline = "2026-12-14T18:59:00.000Z";
  const inputs = {
    statusOverride: null,
    applicationOpenAt: null,
    applicationDeadline: deadline,
    activityStartAt: null,
    activityEndAt: null,
    deactivatedAt: null,
  };
  const realNow = Date.now;
  try {
    Date.now = () => Date.parse(deadline);
    assertEquals(computeOpportunityStatus(inputs), "open");
    Date.now = () => Date.parse(deadline) + 1;
    assertEquals(computeOpportunityStatus(inputs), "closed");
    assertEquals(computeOpportunityStatus({ ...inputs, statusOverride: "open" }), "closed");
  } finally {
    Date.now = realNow;
  }
});

Deno.test("computeOpportunityStatus is 'open' with no other signal", () => {
  assertEquals(computeOpportunityStatus({
    statusOverride: null, applicationOpenAt: null, applicationDeadline: null,
    activityStartAt: null, activityEndAt: null, deactivatedAt: null,
  }), "open");
});

Deno.test("listOpportunitiesPublic filters by type and maps each card", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { type: "environment" });

  assertEquals(result.opportunities.length, 1);
  assertEquals(result.opportunities[0].id, "o1");
  assertEquals(result.opportunities[0].orgName, "Green Org");
  assertEquals(result.opportunities[0].orgLogoUrl, "https://cdn/green.png");
  assertEquals(result.opportunities[0].city, "Karachi");
  assertEquals(result.opportunities[0].computedStatus, "open");
});

Deno.test("card carries capacity, filledCount and the date fields", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { type: "environment" });
  const card = result.opportunities[0];
  assertEquals(card.id, "o1");
  assertEquals(card.capacity, 40);
  assertEquals(card.filledCount, 2);
  assertEquals(card.applicationDeadline, "2099-03-01T00:00:00Z");
  assertEquals(card.activityStartAt, "2099-03-10T00:00:00Z");
  assertEquals(card.activityEndAt, "2099-03-12T00:00:00Z");
});

Deno.test("filledCount is 0 for an opportunity with no participation", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { type: "health" });
  assertEquals(result.opportunities[0].filledCount, 0);
});

Deno.test("listOpportunitiesPublic filters by city", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { city: "Karachi" });

  // o3 shares the city but is deactivated, so only o1 comes back.
  assertEquals(result.opportunities.map((o) => o.id), ["o1"]);
});

Deno.test("listOpportunitiesPublic search matches the name (ilike)", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { search: "beach" });
  assertEquals(result.opportunities.map((o) => o.name), ["Beach Cleanup"]);
});

Deno.test("listOpportunitiesPublic search also matches the description (ilike)", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { search: "checkup" });
  assertEquals(result.opportunities.map((o) => o.name), ["Health Camp"]);
});

Deno.test("listOpportunitiesPublic sort 'az' orders by name ascending", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { sort: "az" });
  assertEquals(result.opportunities.map((o) => o.name), ["Beach Cleanup", "Coding Mentor", "Health Camp"]);
});

Deno.test("listOpportunitiesPublic excludes deactivated opportunities", async () => {
  const result = await listOpportunitiesPublic(seedDb(), {});
  assertEquals(result.total, 3);
  assertEquals(result.opportunities.some((o) => o.name === "Archived Drive"), false);
});

Deno.test("draft opportunities are hidden from the public listing but shown to staff", async () => {
  const rows: Row[] = [
    {
      id: "d1", name: "Live Drive", type: "environment", description: "live",
      location: "Karachi", is_online: false, status_override: null,
      application_open_at: null, application_deadline: null,
      activity_start_at: null, activity_end_at: null,
      created_at: "2026-01-02T00:00:00Z", deactivated_at: null,
      organization_id: "org-1", organizations: greenOrg(), chapter_id: null,
    },
    {
      id: "d2", name: "Unfinished Draft", type: "community", description: "wip",
      location: "Multan", is_online: false, status_override: "draft",
      application_open_at: null, application_deadline: null,
      activity_start_at: null, activity_end_at: null,
      created_at: "2026-01-03T00:00:00Z", deactivated_at: null,
      organization_id: "org-1", organizations: greenOrg(), chapter_id: null,
    },
  ];
  const dbFor = () => makeDb({
    opportunities: rows,
    organizations: [{ id: "org-1", name: "Green Org" }],
    participation: [],
  });

  const pub = await listOpportunitiesPublic(dbFor(), {});
  assertEquals(pub.opportunities.map((o) => o.id), ["d1"]);
  assertEquals(pub.facets.cities, ["Karachi"]); // Multan (draft-only city) is excluded

  const staff = await listOpportunities(dbFor(), claims("org-1"), { organizationId: "org-1" });
  assertEquals(staff.opportunities.map((o) => o.id).sort(), ["d1", "d2"]);
  assertEquals(staff.opportunities.find((o) => o.id === "d2")?.computedStatus, "draft");
});

Deno.test("facets.cities is the distinct city set of the unfiltered org scope (not the filtered page)", async () => {
  const result = await listOpportunitiesPublic(seedDb(), { city: "Karachi" });

  // page is filtered to Karachi, but facets still reflect every live opportunity
  assertEquals(result.opportunities.map((o) => o.id), ["o1"]);
  assertEquals(result.facets.cities, ["Islamabad", "Karachi", "Lahore"]);
  assertEquals(
    result.facets.orgs.sort((a, b) => a.id.localeCompare(b.id)),
    [{ id: "org-1", name: "Green Org" }, { id: "org-2", name: "Ed Org" }],
  );
});

Deno.test("facets are confined to the org when scoped", async () => {
  const result = await listOpportunities(seedDb(), claims("org-1"), { organizationId: "org-1" });
  assertEquals(result.facets.cities, ["Karachi", "Lahore"]);
  assertEquals(result.facets.orgs, [{ id: "org-1", name: "Green Org" }]);
});

Deno.test("staff variant sees deactivated opportunities in its org", async () => {
  const result = await listOpportunities(seedDb(), claims("org-1"), { organizationId: "org-1" });
  assertEquals(result.total, 3);
  assertEquals(result.opportunities.some((o) => o.name === "Archived Drive"), true);
});

Deno.test("staff variant rejects a caller with no youth-republic access for this org", async () => {
  const noPerm: StaffClaims = {
    actorType: "staff", staffId: "staff-1", platformOwner: false, canVerifyIdentity: false, orgRoles: [], moduleAccess: [],
  };
  await assertRejects(
    () => listOpportunities(seedDb(), noPerm, { organizationId: "org-1" }),
    Error,
    "forbidden",
  );
});

Deno.test("staff listOpportunities: a chapter read-scope confines results to those chapters", async () => {
  const db = makeDb({
    organizations: [{ id: "org-1", name: "Org One", slug: "org-one" }],
    opportunities: [
      { id: "o-lums", organization_id: "org-1", name: "LUMS Drive", type: "community", chapter_id: "lums", deactivated_at: null, created_at: "2026-01-03" },
      { id: "o-nust", organization_id: "org-1", name: "NUST Drive", type: "community", chapter_id: "nust", deactivated_at: null, created_at: "2026-01-02" },
      { id: "o-org", organization_id: "org-1", name: "Org Drive", type: "community", chapter_id: null, deactivated_at: null, created_at: "2026-01-01" },
    ],
    participation: [],
  });
  const scopedClaims: StaffClaims = {
    actorType: "staff", staffId: "s1", platformOwner: false, canVerifyIdentity: false, orgRoles: [],
    moduleAccess: [{
      organizationId: "org-1", module: "youth-republic", permissions: ["opportunities:read"],
      chapterScopes: { "opportunities:read": ["lums"] },
    }],
  };
  const scoped = await listOpportunities(db, scopedClaims, { organizationId: "org-1" });
  assertEquals(scoped.opportunities.map((o) => o.id).sort(), ["o-lums"]);

  const unrestricted = await listOpportunities(db, claims("org-1"), { organizationId: "org-1" });
  assertEquals(unrestricted.opportunities.length, 3);
});

Deno.test("listOpportunities rejects a caller with neither read nor write", async () => {
  const noDrivePerm: StaffClaims = {
    actorType: "staff",
    staffId: "s1",
    platformOwner: false,
    canVerifyIdentity: false,
    orgRoles: [],
    moduleAccess: [{
      organizationId: "org-1",
      module: "youth-republic",
      permissions: ["applications:read"],
    }],
  };
  await assertRejects(
    () => listOpportunities(seedDb(), noDrivePerm, { organizationId: "org-1" }),
    Error,
    "forbidden",
  );
});

Deno.test("staff listOpportunities: a write-only chapter lead sees in-scope drives and drives they created", async () => {
  const db = makeDb({
    organizations: [{ id: "org-1", name: "Org One", slug: "org-one" }],
    opportunities: [
      { id: "o-lums", organization_id: "org-1", name: "LUMS Drive", type: "community", location: "Lahore", chapter_id: "lums", created_by: "someone-else", deactivated_at: null, created_at: "2026-01-03" },
      { id: "o-nust", organization_id: "org-1", name: "NUST Drive", type: "community", location: "Karachi", chapter_id: "nust", created_by: "someone-else", deactivated_at: null, created_at: "2026-01-02" },
      { id: "o-mine", organization_id: "org-1", name: "My Org-wide Drive", type: "community", location: "Multan", chapter_id: null, created_by: "lead-1", deactivated_at: null, created_at: "2026-01-04" },
      { id: "o-other", organization_id: "org-1", name: "Other Org Drive", type: "community", location: "Islamabad", chapter_id: null, created_by: "someone-else", deactivated_at: null, created_at: "2026-01-01" },
    ],
    participation: [],
  });
  // Live Chapter Lead tokens have opportunities:write scoped to their chapter
  // and no opportunities:read (platform 0013 Operations Lead, renamed in 0018).
  const chapterLead: StaffClaims = {
    actorType: "staff", staffId: "lead-1", platformOwner: false, canVerifyIdentity: false, orgRoles: [],
    moduleAccess: [{
      organizationId: "org-1", module: "youth-republic", permissions: ["opportunities:write"],
      chapterScopes: { "opportunities:write": ["lums"] },
    }],
  };
  const result = await listOpportunities(db, chapterLead, { organizationId: "org-1" });
  assertEquals(result.opportunities.map((o) => o.id).sort(), ["o-lums", "o-mine"]);
  assertEquals(result.facets.cities, ["Lahore", "Multan"]);
});

Deno.test("staff listOpportunities: a read-scoped lead still sees a drive they created outside that chapter", async () => {
  const db = makeDb({
    organizations: [{ id: "org-1", name: "Org One", slug: "org-one" }],
    opportunities: [
      { id: "o-lums", organization_id: "org-1", name: "LUMS Drive", type: "community", chapter_id: "lums", created_by: "other", deactivated_at: null, created_at: "2026-01-03" },
      { id: "o-mine", organization_id: "org-1", name: "Mine", type: "community", chapter_id: null, created_by: "lead-1", deactivated_at: null, created_at: "2026-01-04" },
      { id: "o-nust", organization_id: "org-1", name: "NUST Drive", type: "community", chapter_id: "nust", created_by: "other", deactivated_at: null, created_at: "2026-01-02" },
    ],
    participation: [],
  });
  const lead: StaffClaims = {
    actorType: "staff", staffId: "lead-1", platformOwner: false, canVerifyIdentity: false, orgRoles: [],
    moduleAccess: [{
      organizationId: "org-1", module: "youth-republic", permissions: ["opportunities:read", "opportunities:write"],
      chapterScopes: { "opportunities:read": ["lums"], "opportunities:write": ["lums"] },
    }],
  };
  const result = await listOpportunities(db, lead, { organizationId: "org-1" });
  assertEquals(result.opportunities.map((o) => o.id).sort(), ["o-lums", "o-mine"]);
});

Deno.test("staff listOpportunities: an unrestricted reader still sees org-wide drives", async () => {
  const db = makeDb({
    organizations: [{ id: "org-1", name: "Org One", slug: "org-one" }],
    opportunities: [
      { id: "o-lums", organization_id: "org-1", name: "LUMS Drive", type: "community", chapter_id: "lums", deactivated_at: null, created_at: "2026-01-03" },
      { id: "o-org", organization_id: "org-1", name: "Org Drive", type: "community", chapter_id: null, deactivated_at: null, created_at: "2026-01-01" },
    ],
    participation: [],
  });
  const result = await listOpportunities(db, claims("org-1"), { organizationId: "org-1" });
  assertEquals(result.opportunities.map((o) => o.id).sort(), ["o-lums", "o-org"]);
});

Deno.test("listOpportunitiesPublic excludes non-public statuses before range() so total and pagination are accurate", async () => {
  const db = makeDb({
    organizations: [{ id: "org-1", name: "Org One", slug: "org-one" }],
    opportunities: [
      { id: "o-draft", organization_id: "org-1", name: "Draft", type: "community", status_override: "draft", deactivated_at: null, created_at: "2026-01-05" },
      { id: "o-pending", organization_id: "org-1", name: "Pending", type: "community", status_override: "pending_approval", deactivated_at: null, created_at: "2026-01-04" },
      { id: "o-rejected", organization_id: "org-1", name: "Rejected", type: "community", status_override: "rejected", deactivated_at: null, created_at: "2026-01-03" },
      { id: "o-pub-1", organization_id: "org-1", name: "Public 1", type: "community", status_override: null, deactivated_at: null, created_at: "2026-01-02" },
      { id: "o-pub-2", organization_id: "org-1", name: "Public 2", type: "community", status_override: "open", deactivated_at: null, created_at: "2026-01-01" },
    ],
    participation: [],
  });
  const page1 = await listOpportunitiesPublic(db, { organizationId: "org-1", limit: 1, offset: 0 });
  assertEquals(page1.total, 2);
  assertEquals(page1.opportunities.map((o) => o.id), ["o-pub-1"]);

  const page2 = await listOpportunitiesPublic(db, { organizationId: "org-1", limit: 1, offset: 1 });
  assertEquals(page2.total, 2);
  assertEquals(page2.opportunities.map((o) => o.id), ["o-pub-2"]);
});

Deno.test("listOpportunities sorts pending_approval drives first before open drives", async () => {
  const db = makeDb({
    organizations: [{ id: "org-1", name: "Org One", slug: "org-one" }],
    opportunities: [
      { id: "o-open", organization_id: "org-1", name: "Open Drive", type: "community", status_override: "open", deactivated_at: null, created_at: "2026-01-05" },
      { id: "o-pending", organization_id: "org-1", name: "Pending Drive", type: "community", status_override: "pending_approval", deactivated_at: null, created_at: "2026-01-01" },
      { id: "o-draft", organization_id: "org-1", name: "Draft Drive", type: "community", status_override: "draft", deactivated_at: null, created_at: "2026-01-06" },
    ],
    participation: [],
  });

  const result = await listOpportunities(db, claims("org-1"), { organizationId: "org-1" });
  assertEquals(result.opportunities.map((o) => o.id), ["o-pending", "o-open", "o-draft"]);
});
