# Chapter & City Lead Hours Verification on Org-Posted Drives Plan

**Goal:** Allow Chapter Leads and City Leads to view and verify hours submitted by their chapter's volunteers on org-posted drives (`opportunities.chapter_id IS NULL`), while keeping applications unchanged.

**Spec:** `docs/superpowers/specs/2026-12-11-chapter-lead-org-drive-hours-design.md`

## Tasks
1. **Shared helper (`backend/supabase/functions/_shared/opportunityChapter.ts` + `opportunityChapter.test.ts`):**
   - Add `resolveActivityHoursChapterId(supabase, { organizationId, opportunityId, volunteerId })` and batch `resolveActivityHoursChapterMap(supabase, rows)` implementing the effective chapter resolution rule.
   - Add offline unit tests covering: chapter-owned drive wins, org-posted drive uses `applications.chapter_affiliation.chapterId`, org-posted drive with explicit `No` or `"Other"` returns `null` (does not fall back), legacy/direct enrollment falls back to latest `volunteer_chapter_link`.
2. **`verify-hours` (`backend/supabase/functions/verify-hours/handler.ts` + `unit.test.ts`):**
   - Replace `opportunityChapterId(supabase, row.opportunity_id)` with `resolveActivityHoursChapterId(...)`.
   - Add offline unit tests verifying: chapter-scoped `hours:update` succeeds for org-posted drive when volunteer's application/link is in their chapter, and throws `forbidden` when volunteer is independent, `"Other"`, or in another chapter.
3. **`list-activity-hours` (`backend/supabase/functions/list-activity-hours/handler.ts` + `unit.test.ts`):**
   - When `chapterIds` is set for `hours:read`, include chapter-owned drives AND org-posted drives where the volunteer has a matching `applications.chapter_affiliation->>'chapterId'` or `volunteer_chapter_link` (excluding rows whose application explicitly overrode `chapter_affiliation` to `No`/`Other`/another chapter).
   - Enrich `ActivityListRow.chapterId` with `resolveActivityHoursChapterMap(...)` for org-posted drives.
   - Add offline unit tests covering chapter-scoped listing on org-posted drives and `chapterId` enrichment.
