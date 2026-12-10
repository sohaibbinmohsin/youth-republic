# Org-Scoped Chapter Affiliation & ZahraOS Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sync chapters from ZahraOS to Youth Republic and capture org-scoped chapter affiliation ("Yes" + dynamic chapter dropdown / "Other", or "No") in `ApplyForm` when an organization has active chapters.

**Architecture:** ZahraOS pushes chapter creates/updates to Youth Republic via a new `sync-chapter` Edge Function (mirroring `sync-organization`). Youth Republic exposes active org chapters on `OpportunityDetailRow`, renders a conditional chapter affiliation section in `ApplyForm`, and persists both `applications.chapter_affiliation` and `volunteer_chapter_link` in `apply-to-opportunity`.

**Tech Stack:** TypeScript, Deno (Supabase Edge Functions), PostgreSQL (Supabase Migrations), Next.js / React / Vitest (`youth-republic/frontend`).

**Spec:** `docs/superpowers/specs/2026-12-10-org-chapter-affiliation-design.md`

## Global Constraints
- Never hardcode organization names (e.g., "Rizq") in `ApplyForm` or backend validation; always use `organization.name` and `chapters` scoped by `organization_id`.
- Always use `CustomSelect` (`@/components/CustomSelect`) in `youth-republic/frontend` (never native `<select>`).
- Keep all changes isolated in dedicated git worktrees (`../.worktrees/zahraos-chapter-sync` and `../.worktrees/youth-republic-chapter-affiliation`), committing with `Sohaib Bin Mohsin <62615453+sohaibbinmohsin@users.noreply.github.com>`.
- Organizations with zero active chapters must see zero UI or validation changes in `ApplyForm` or `apply-to-opportunity`.

## Review Focus
1. **Cross-org chapter spoofing:** Submitting a `chapterId` that belongs to a different `organization_id` or an `inactive` chapter must be rejected with `422 invalid_chapter` in `apply-to-opportunity`.
2. **Switching from listed chapter to "No" or "Other":** Re-applying or updating an existing draft/application from a listed chapter to `No` or `"Other"` must delete the old `volunteer_chapter_link` row for `(volunteer_id, organization_id)` so stale links do not remain.
3. **Selecting "Other" with blank/whitespace name:** Submitting `affiliated: true` with `chapterId: null` and empty `otherChapterName` must fail validation on both frontend and backend (`invalid_chapter`).
4. **ZahraOS sync resilience:** If `YOUTH_REPUBLIC_BACKEND_FUNCTIONS_URL` is unset or a chapter is created for an org without `youth-republic` enabled, `create-chapter` / `update-chapter` in ZahraOS must still succeed without throwing.
5. **Pre-filling returning volunteers:** If a volunteer already has a `volunteer_chapter_link` for `opportunity.organization_id`, `ApplyForm` must pre-select `Yes` and that `chapterId` (unless the chapter became inactive, in which case it must not pre-select an invalid option).

---

### Task 1: Youth Republic `sync-chapter` Edge Function
**Repo:** `youth-republic` (`../.worktrees/youth-republic-chapter-affiliation`)

**Files:**
- Create: `backend/supabase/functions/sync-chapter/handler.ts`
- Create: `backend/supabase/functions/sync-chapter/index.ts`
- Create: `backend/supabase/functions/sync-chapter/handler.test.ts`

**Interfaces:**
- Consumes: `verifyStaffToken` (`backend/supabase/functions/_shared/verifyStaffToken.ts`), `getAdminClient`, `corsHeaders`, `handleCorsPreflight`.
- Produces: `POST /sync-chapter` accepting `{ chapterId: string; organizationId: string; name: string; city?: string | null; status?: "active" | "inactive" }` and returning `{ chapterId: string }`.

- [ ] **Step 1: Write the failing test**
  In `backend/supabase/functions/sync-chapter/handler.test.ts`, test:
  1. `syncChapter` upserts `{ id, organization_id, name, city, status }` into `chapters` and returns `{ chapterId }`.
  2. `syncChapter` rejects missing `chapterId`, `organizationId`, or `name`, and rejects invalid `status` values.
- [ ] **Step 2: Run test to verify it fails**
  Run: `deno test backend/supabase/functions/sync-chapter/handler.test.ts`
  Expected: FAIL (`Module not found`).
- [ ] **Step 3: Implement `syncChapter` and `index.ts`**
  - Create `handler.ts` with `SyncChapterInput` and `syncChapter(supabase, input)` validating required fields and upserting into `chapters` (`onConflict: "id"`).
  - Create `index.ts` verifying `claims.platformOwner` via `verifyStaffToken` (mirroring `sync-organization/index.ts`).
- [ ] **Step 4: Run test to verify it passes**
  Run: `deno test backend/supabase/functions/sync-chapter/handler.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add backend/supabase/functions/sync-chapter && git commit --author="Sohaib Bin Mohsin <62615453+sohaibbinmohsin@users.noreply.github.com>" -m "feat: add sync-chapter edge function"`

---

### Task 2: ZahraOS `pushChapterSync` in `create-chapter` & `update-chapter`
**Repo:** `zahraos` (`../.worktrees/zahraos-chapter-sync`)

**Files:**
- Modify: `supabase/functions/_shared/moduleBackends.ts`
- Modify: `supabase/functions/create-chapter/index.ts`
- Modify: `supabase/functions/update-chapter/index.ts`
- Create: `supabase/functions/_shared/moduleBackends.test.ts`

**Interfaces:**
- Consumes: `sync-chapter` contract from Task 1 (`{ chapterId, organizationId, name, city, status }`).
- Produces: `pushChapterSync(moduleKey, staffToken, chapter)` in `moduleBackends.ts`.

- [ ] **Step 1: Write the failing test**
  In `supabase/functions/_shared/moduleBackends.test.ts`, test:
  1. `pushChapterSync("youth-republic", token, chapter)` sends `POST ${baseUrl}/sync-chapter` with Bearer token and `{ chapterId, organizationId, name, city, status }`.
  2. `pushChapterSync` is a no-op when `YOUTH_REPUBLIC_BACKEND_FUNCTIONS_URL` is unset or `moduleKey !== "youth-republic"`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `deno test --allow-env supabase/functions/_shared/moduleBackends.test.ts`
  Expected: FAIL (`pushChapterSync` not exported).
- [ ] **Step 3: Implement `pushChapterSync` and wire into `create-chapter/index.ts` and `update-chapter/index.ts`**
  - In `moduleBackends.ts`, add `pushChapterSync` matching `pushOrganizationSync`.
  - In `create-chapter/index.ts` and `update-chapter/index.ts`, after the handler succeeds, query `chapters` (`id, organization_id, name, city, status`) and `org_modules` for enabled modules, mint `syncToken = await mintStaffToken(supabase, staffId, true)`, and call `pushChapterSync` in a `try/catch` (non-fatal if downstream is unreachable, or matching `update-organization/index.ts`).
- [ ] **Step 4: Run test to verify it passes**
  Run: `deno test --allow-env supabase/functions/_shared/moduleBackends.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add supabase/functions/_shared/moduleBackends.ts supabase/functions/_shared/moduleBackends.test.ts supabase/functions/create-chapter/index.ts supabase/functions/update-chapter/index.ts && git commit --author="Sohaib Bin Mohsin <62615453+sohaibbinmohsin@users.noreply.github.com>" -m "feat: sync chapters to module backends on create and update"`

---

### Task 3: Youth Republic Migration & `apply-to-opportunity` Chapter Affiliation
**Repo:** `youth-republic` (`../.worktrees/youth-republic-chapter-affiliation`)

**Files:**
- Create: `backend/supabase/migrations/0036_applications_chapter_affiliation.sql`
- Modify: `backend/supabase/functions/apply-to-opportunity/handler.ts`
- Modify: `backend/supabase/functions/apply-to-opportunity/index.ts`
- Modify: `backend/supabase/functions/get-opportunity-detail/handler.ts`
- Test: `backend/supabase/functions/apply-to-opportunity/handler.test.ts` (create or extend)

**Interfaces:**
- Produces:
  - `applications.chapter_affiliation jsonb` column.
  - `ApplyToOpportunityInput.chapterAffiliation?: { affiliated: boolean; chapterId?: string | null; otherChapterName?: string | null }`.
  - `OpportunityDetail.orgChapters: Array<{ id: string; name: string; city: string | null }>`.

- [ ] **Step 1: Write the failing tests**
  Test in `apply-to-opportunity`:
  1. When org has active chapters and `chapterAffiliation` is omitted -> throws `invalid_chapter` (`422`).
  2. When `chapterAffiliation = { affiliated: true, chapterId: validChapterId }` -> upserts `volunteer_chapter_link`, replaces any prior link for `(volunteer_id, organization_id)`, and stores `chapter_affiliation` on `applications`.
  3. When `chapterAffiliation = { affiliated: true, chapterId: otherOrgOrInactiveId }` -> throws `invalid_chapter` (`422`).
  4. When `chapterAffiliation = { affiliated: true, chapterId: null, otherChapterName: "   " }` -> throws `invalid_chapter` (`422`).
  5. When `chapterAffiliation = { affiliated: true, chapterId: null, otherChapterName: "Quetta Youth" }` or `{ affiliated: false }` -> deletes any prior `volunteer_chapter_link` for `(volunteer_id, organization_id)` and stores `chapter_affiliation` on `applications`.
  6. When org has 0 active chapters and `chapterAffiliation` is omitted -> succeeds normally.
- [ ] **Step 2: Run test to verify it fails**
  Run: `deno test backend/supabase/functions/apply-to-opportunity/handler.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Add migration & implement backend handlers**
  - Add `0036_applications_chapter_affiliation.sql`: `alter table applications add column if not exists chapter_affiliation jsonb;`
  - Update `get-opportunity-detail/handler.ts` to query active `chapters` for `opp.organization_id` ordered by `name` and return `orgChapters`.
  - Update `apply-to-opportunity/handler.ts` and `index.ts` (map `invalid_chapter` to HTTP `422` with `fieldErrors.chapterAffiliation`).
- [ ] **Step 4: Run test to verify it passes**
  Run: `deno test backend/supabase/functions/apply-to-opportunity/handler.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add backend/supabase/migrations/0036_applications_chapter_affiliation.sql backend/supabase/functions/apply-to-opportunity backend/supabase/functions/get-opportunity-detail && git commit --author="Sohaib Bin Mohsin <62615453+sohaibbinmohsin@users.noreply.github.com>" -m "feat: support org-scoped chapter affiliation in apply-to-opportunity"`

---

### Task 4: Youth Republic Frontend `ApplyForm` & Data Fetching
**Repo:** `youth-republic` (`../.worktrees/youth-republic-chapter-affiliation`)

**Files:**
- Modify: `frontend/lib/opportunityData.ts`
- Modify: `frontend/lib/edgeFunctions.ts`
- Modify: `frontend/components/ApplyForm.tsx`
- Modify: `frontend/components/ApplyForm.test.tsx`

**Interfaces:**
- Consumes: `OpportunityDetailRow.org_chapters`, `ApplyToOpportunityPayload.chapterAffiliation`.
- Produces: Dynamic org-branded chapter affiliation UI in `ApplyForm.tsx` using `CustomSelect`.

- [ ] **Step 1: Write the failing frontend tests**
  In `frontend/components/ApplyForm.test.tsx`, add tests:
  1. When `opportunity.org_chapters` is empty/undefined -> chapter affiliation question is NOT rendered and submit succeeds without it.
  2. When `opportunity.org_chapters` has chapters -> renders `"Are you currently associated with a <orgName> Chapter?"` (Yes/No); submitting without answering shows validation error.
  3. Selecting `Yes` reveals `CustomSelect` with all `org_chapters` + `"Other"`; selecting a chapter sends `chapterAffiliation: { affiliated: true, chapterId }`.
  4. Selecting `"Other"` reveals text input; submitting blank shows error; entering text sends `chapterAffiliation: { affiliated: true, chapterId: null, otherChapterName }`.
  5. Selecting `No` sends `chapterAffiliation: { affiliated: false }`.
  6. Pre-fills from `initialChapterId` when it matches an active chapter in `org_chapters`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run components/ApplyForm.test.tsx` (in `frontend/`)
  Expected: FAIL.
- [ ] **Step 3: Implement frontend changes**
  - Update `OpportunityDetailRow` & `fetchOpportunityClient` in `frontend/lib/opportunityData.ts` to fetch active `chapters` for `row.organization_id` into `org_chapters`.
  - Update `ApplyToOpportunityPayload` in `frontend/lib/edgeFunctions.ts` to include `chapterAffiliation`.
  - Update `ApplyForm.tsx` to accept `orgChapters` (defaulting to `opportunity?.org_chapters ?? []`) and `initialChapterId`, fetch `volunteer_chapter_link` for returning volunteers if `initialChapterId` is not passed, render the conditional Yes/No + `CustomSelect` + "Other" input, validate on submit, and pass `chapterAffiliation` to `applyToOpportunity`.
- [ ] **Step 4: Run tests & typecheck**
  Run: `npx vitest run components/ApplyForm.test.tsx && npx tsc --noEmit` (in `frontend/`)
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add frontend/lib/opportunityData.ts frontend/lib/edgeFunctions.ts frontend/components/ApplyForm.tsx frontend/components/ApplyForm.test.tsx && git commit --author="Sohaib Bin Mohsin <62615453+sohaibbinmohsin@users.noreply.github.com>" -m "feat: add org-scoped chapter affiliation to ApplyForm"`
