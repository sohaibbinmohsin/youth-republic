# Chapter & City Lead Hours Verification on Org-Posted Drives Design

**Date:** 2026-12-11
**Repository:** `sohaibbinmohsin/youth-republic` (`backend/supabase`)

## Intent & Why
Organizations can post org-wide drives (`opportunities.chapter_id IS NULL`) in which volunteers from multiple chapters participate. Chapter Leads and City Leads know their own chapter members' attendance best and need to see and verify hours submitted by their chapter's volunteers on those org-posted drives—without opening applications to chapter leads or letting chapter leads verify independent / other-chapter volunteers.

## Scope
- **Included:** `list-activity-hours`, `verify-hours`, and shared helper `_shared/opportunityChapter.ts` in `youth-republic/backend`.
- **Excluded:** `list-applications`, `decide-application` (applications remain scoped to `opportunities.chapter_id`), and `zahraos` (already authorizes Chapter/City Leads via the `chapterId` returned by `list-activity-hours`).

## Effective Chapter Resolution Rule
For any `activity_hours` row `(volunteer_id, opportunity_id, organization_id)`:
1. If `opportunities.chapter_id` is non-null (chapter-owned drive), `effectiveChapterId = opportunities.chapter_id`.
2. Otherwise (`opportunities.chapter_id IS NULL`, org-posted drive):
   - Check `applications` for `(volunteer_id, opportunity_id)`:
     - If `chapter_affiliation` is present (`!= null`):
       - If `chapter_affiliation.affiliated === true` and `chapter_affiliation.chapterId` is a non-empty string, `effectiveChapterId = chapter_affiliation.chapterId`.
       - Otherwise (explicit `affiliated: false` or `"Other"` with `chapterId: null`), `effectiveChapterId = null`.
   - If no application exists or `chapter_affiliation` is `null` (legacy application or direct enrollment), fall back to the latest `volunteer_chapter_link.chapter_id` for `(volunteer_id, organization_id)` ordered by `linked_at DESC`.

## Behavior
- **`verify-hours`:** Resolves `targetChapter` using the effective chapter rule above and checks `staffHasPermission(staffClaims, row.organization_id, "youth-republic", "hours:update", targetChapter)`.
- **`list-activity-hours`:**
  - Enriches every returned `ActivityListRow.chapterId` with the resolved `effectiveChapterId` (so `zahraos`'s `hours-approval` receives the volunteer's chapter on org-posted drives).
  - When the caller has a chapter-scoped `hours:read` permission (`chapterIds`), returns hours from:
    - chapter-owned drives (`opportunities.chapter_id IN chapterIds`), **plus**
    - org-posted drives (`opportunities.chapter_id IS NULL`) where the volunteer/application resolves to a chapter in `chapterIds`.
