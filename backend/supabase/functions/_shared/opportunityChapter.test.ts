import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  resolveActivityHoursChapterId,
  resolveActivityHoursChapterMap,
} from "./opportunityChapter.ts";

interface MockDb {
  opportunities?: Array<{ id: string; chapter_id: string | null }>;
  applications?: Array<{
    volunteer_id: string;
    opportunity_id: string;
    chapter_affiliation: unknown;
  }>;
  volunteer_chapter_link?: Array<{
    volunteer_id: string;
    organization_id: string;
    chapter_id: string;
    linked_at: string;
  }>;
}

function makeMockSupabase(db: MockDb) {
  return {
    from(table: string) {
      let rows: Record<string, unknown>[] = [];
      if (table === "opportunities") rows = [...(db.opportunities ?? [])];
      if (table === "applications") rows = [...(db.applications ?? [])];
      if (table === "volunteer_chapter_link") rows = [...(db.volunteer_chapter_link ?? [])];

      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      let orderCol: string | null = null;
      let orderAsc = true;
      let maxRows: number | null = null;

      const exec = () => {
        let out = rows.filter((r) => filters.every((f) => f(r)));
        if (orderCol) {
          out = [...out].sort((a, b) => {
            const av = String(a[orderCol!] ?? "");
            const bv = String(b[orderCol!] ?? "");
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        if (maxRows !== null) out = out.slice(0, maxRows);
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
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return chain;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending ?? true;
          return chain;
        },
        limit(n: number) {
          maxRows = n;
          return chain;
        },
        single() {
          const out = exec();
          return Promise.resolve(
            out.length === 1
              ? { data: out[0], error: null }
              : { data: null, error: new Error("not_found") },
          );
        },
        maybeSingle() {
          const out = exec();
          return Promise.resolve({ data: out[0] ?? null, error: null });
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

Deno.test("resolveActivityHoursChapterId: chapter-owned drive takes precedence over volunteer chapter", async () => {
  const supabase = makeMockSupabase({
    opportunities: [{ id: "opp-1", chapter_id: "ch-drive" }],
    applications: [{ volunteer_id: "vol-1", opportunity_id: "opp-1", chapter_affiliation: { affiliated: true, chapterId: "ch-vol" } }],
    volunteer_chapter_link: [{ volunteer_id: "vol-1", organization_id: "org-1", chapter_id: "ch-vol", linked_at: "2026-01-01T00:00:00Z" }],
  });

  const chapterId = await resolveActivityHoursChapterId(supabase, {
    organizationId: "org-1",
    opportunityId: "opp-1",
    volunteerId: "vol-1",
  });
  assertEquals(chapterId, "ch-drive");
});

Deno.test("resolveActivityHoursChapterId: org-posted drive uses application chapter_affiliation.chapterId", async () => {
  const supabase = makeMockSupabase({
    opportunities: [{ id: "opp-org", chapter_id: null }],
    applications: [{ volunteer_id: "vol-1", opportunity_id: "opp-org", chapter_affiliation: { affiliated: true, chapterId: "ch-app" } }],
    volunteer_chapter_link: [{ volunteer_id: "vol-1", organization_id: "org-1", chapter_id: "ch-link", linked_at: "2026-02-01T00:00:00Z" }],
  });

  const chapterId = await resolveActivityHoursChapterId(supabase, {
    organizationId: "org-1",
    opportunityId: "opp-org",
    volunteerId: "vol-1",
  });
  assertEquals(chapterId, "ch-app");
});

Deno.test("resolveActivityHoursChapterId: org-posted drive with explicit No or Other returns null without falling back", async () => {
  const supabase = makeMockSupabase({
    opportunities: [{ id: "opp-org", chapter_id: null }],
    applications: [
      { volunteer_id: "vol-no", opportunity_id: "opp-org", chapter_affiliation: { affiliated: false } },
      { volunteer_id: "vol-other", opportunity_id: "opp-org", chapter_affiliation: { affiliated: true, chapterId: null, otherChapterName: "Quetta" } },
    ],
    volunteer_chapter_link: [
      { volunteer_id: "vol-no", organization_id: "org-1", chapter_id: "ch-stale", linked_at: "2026-01-01T00:00:00Z" },
      { volunteer_id: "vol-other", organization_id: "org-1", chapter_id: "ch-stale", linked_at: "2026-01-01T00:00:00Z" },
    ],
  });

  assertEquals(
    await resolveActivityHoursChapterId(supabase, { organizationId: "org-1", opportunityId: "opp-org", volunteerId: "vol-no" }),
    null,
  );
  assertEquals(
    await resolveActivityHoursChapterId(supabase, { organizationId: "org-1", opportunityId: "opp-org", volunteerId: "vol-other" }),
    null,
  );
});

Deno.test("resolveActivityHoursChapterId: legacy application or direct enrollment falls back to latest volunteer_chapter_link", async () => {
  const supabase = makeMockSupabase({
    opportunities: [{ id: "opp-org", chapter_id: null }],
    applications: [{ volunteer_id: "vol-legacy", opportunity_id: "opp-org", chapter_affiliation: null }],
    volunteer_chapter_link: [
      { volunteer_id: "vol-legacy", organization_id: "org-1", chapter_id: "ch-old", linked_at: "2026-01-01T00:00:00Z" },
      { volunteer_id: "vol-legacy", organization_id: "org-1", chapter_id: "ch-latest", linked_at: "2026-02-01T00:00:00Z" },
    ],
  });

  const chapterId = await resolveActivityHoursChapterId(supabase, {
    organizationId: "org-1",
    opportunityId: "opp-org",
    volunteerId: "vol-legacy",
  });
  assertEquals(chapterId, "ch-latest");
});

Deno.test("resolveActivityHoursChapterMap: resolves batch of org-posted and chapter-owned rows", async () => {
  const supabase = makeMockSupabase({
    applications: [
      { volunteer_id: "vol-1", opportunity_id: "opp-org", chapter_affiliation: { affiliated: true, chapterId: "ch-1" } },
      { volunteer_id: "vol-2", opportunity_id: "opp-org", chapter_affiliation: { affiliated: false } },
    ],
    volunteer_chapter_link: [
      { volunteer_id: "vol-3", organization_id: "org-1", chapter_id: "ch-3", linked_at: "2026-02-01T00:00:00Z" },
    ],
  });

  const map = await resolveActivityHoursChapterMap(supabase, "org-1", [
    { id: "h1", opportunityId: "opp-ch", opportunityChapterId: "ch-drive", volunteerId: "vol-1" },
    { id: "h2", opportunityId: "opp-org", opportunityChapterId: null, volunteerId: "vol-1" },
    { id: "h3", opportunityId: "opp-org", opportunityChapterId: null, volunteerId: "vol-2" },
    { id: "h4", opportunityId: "opp-org", opportunityChapterId: null, volunteerId: "vol-3" },
  ]);

  assertEquals(map.get("h1"), "ch-drive");
  assertEquals(map.get("h2"), "ch-1");
  assertEquals(map.get("h3"), null);
  assertEquals(map.get("h4"), "ch-3");
});
