# Org-Scoped Chapter Affiliation & ZahraOS Sync Design

**Date:** 2026-12-10
**Repositories:** `sohaibbinmohsin/zahraos` (producer) & `sohaibbinmohsin/youth-republic` (consumer & apply flow)

## Intent & Why
Organizations with local chapters (such as Rizq) need to distinguish between **chapter-affiliated volunteers**, **unlisted ("Other") chapter volunteers**, and **independent volunteers** during volunteer onboarding/application, without hardcoding organization-specific questions into Youth Republic's global registration form (`RegisterForm.tsx`).

Because `volunteers` in Youth Republic is global and org-agnostic, while `chapters` and `volunteer_chapter_link` are `organization_id`-scoped, capturing chapter affiliation **org-scoped inside the Apply flow (`ApplyForm.tsx`)** keeps global registration clean and works automatically for any organization that manages chapters in ZahraOS.

## Goals
1. **Dynamic Chapter Sync (`zahraos` → `youth-republic`):** Creating or updating a chapter in ZahraOS automatically syncs `(id, organization_id, name, city, status)` to Youth Republic's `chapters` table.
2. **Multi-Org Safe Apply Flow:** Whenever an opportunity's organization has at least one active chapter in `chapters`, `ApplyForm` automatically asks:
   - *"Are you currently associated with a **[Org Name]** Chapter?"* (`Yes` / `No`, required).
   - If `Yes`: *"Which chapter are you associated with?"* — a `CustomSelect` dropdown populated dynamically with the org's active chapters + `"Other"`.
   - If `"Other"`: a required text input *"Please specify your chapter / community name"*.
3. **Zero Impact on Orgs Without Chapters:** If an organization has zero active chapters, no chapter affiliation questions are shown or required.
4. **Structured Storage & Reporting:**
   - Selecting a listed chapter upserts `volunteer_chapter_link` for `(volunteer_id, organization_id)` and stores `{ affiliated: true, chapterId, chapterName }` on the application.
   - Selecting `"Other"` clears any stale `volunteer_chapter_link` for `(volunteer_id, organization_id)` and stores `{ affiliated: true, chapterId: null, otherChapterName }` on the application.
   - Selecting `No` clears any stale `volunteer_chapter_link` for `(volunteer_id, organization_id)` and stores `{ affiliated: false }` on the application.
   - Returning volunteers have their existing `volunteer_chapter_link` for that organization pre-filled.

## Non-Goals
- Modifying global `/register` (`RegisterForm.tsx`) or adding `organization_id` to `volunteers`.
- Moving `chapters` ownership out of ZahraOS (ZahraOS retains `chapters` for `staff_role_assignments` FK and `mint-staff-token` `chapter_scopes`).

## Approaches Considered
1. **Org-scoped in `ApplyForm.tsx` (Selected):** Driven by active `chapters` for `opportunity.organization_id`. Zero hardcoding, works for any org, preserves clean global signup.
2. **Global `/register` (`RegisterForm.tsx`):** Rejected because volunteers haven't chosen an organization at bare `/register`, and hardcoding Rizq blocks multi-org expansion.
3. **Manual per-opportunity `FormDefinition` (`forms.ts`):** Rejected because `FieldDef` only supports static options, lacks conditional `Yes` → dropdown visibility, doesn't auto-sync with ZahraOS chapters, and wouldn't populate `volunteer_chapter_link`.

## Architecture & Interfaces

### 1. ZahraOS (`zahraos`)
- `supabase/functions/_shared/moduleBackends.ts`: Add `pushChapterSync(moduleKey, staffToken, chapter)` calling `${baseUrl}/sync-chapter` (matching `pushOrganizationSync`).
- `supabase/functions/create-chapter/index.ts` & `update-chapter/index.ts`: After DB mutation succeeds, mint a platform-owner staff token (or pass `mintStaffToken(supabase, staffId, true)`) and push chapter sync to enabled modules (best-effort / matching `update-organization`).

### 2. Youth Republic Backend (`youth-republic/backend`)
- `supabase/functions/sync-chapter/index.ts` & `handler.ts`: Staff-token-authenticated (`platformOwner` required, matching `sync-organization`) endpoint that upserts `(id, organization_id, name, city, status)` into `chapters`.
- `supabase/migrations/0036_applications_chapter_affiliation.sql`: Add `chapter_affiliation jsonb` column to `applications` (nullable, stores `{ affiliated: boolean, chapterId?: string | null, chapterName?: string | null, otherChapterName?: string | null }`).
- `supabase/functions/get-opportunity-detail/handler.ts`: Include `orgChapters: Array<{ id: string; name: string; city: string | null }>` (active chapters for `opp.organization_id` ordered by `name`).
- `supabase/functions/apply-to-opportunity/handler.ts`:
  - Accept optional `chapterAffiliation?: { affiliated: boolean; chapterId?: string | null; otherChapterName?: string | null }`.
  - Query active `chapters` for `opp.organization_id`.
  - If active chapters exist for `opp.organization_id`:
    - Require `chapterAffiliation` with boolean `affiliated`.
    - If `affiliated === true`: require either a valid active `chapterId` belonging to `opp.organization_id`, or `chapterId == null` with non-empty `otherChapterName`.
    - Upsert `volunteer_chapter_link` (replacing any prior link for `(volunteer_id, organization_id)`) when `chapterId` is provided; delete any prior link for `(volunteer_id, organization_id)` when `affiliated === false` or `chapterId` is null (`"Other"`).
    - Persist `chapter_affiliation` on `applications`.

### 3. Youth Republic Frontend (`youth-republic/frontend`)
- `lib/opportunityData.ts`: Add `org_chapters?: Array<{ id: string; name: string; city: string | null }>` to `OpportunityDetailRow` and populate it in `fetchOpportunityClient` (querying active `chapters` for `row.organization_id` ordered by `name`).
- `lib/edgeFunctions.ts`: Add `chapterAffiliation` to `ApplyToOpportunityPayload`.
- `components/ApplyForm.tsx`:
  - Accept `orgChapters` (falling back to `opportunity?.org_chapters ?? []`) and `initialChapterId?: string | null` (or fetch from `volunteer_chapter_link` if not provided).
  - When `orgChapters.length > 0`, render the **Chapter Affiliation** section above or with the application questions, validate before submit, and include `chapterAffiliation` in `applyToOpportunity(...)`.
