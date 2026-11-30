-- Chapter leads list drives they created as well as drives in their chapter
-- scope. Staff accounts live in the platform project, so this is a bare uuid
-- (same pattern as opportunities.chapter_id). Backfill from the create audit
-- row so drives already on the volunteer noticeboard stay visible to the
-- lead who filed them. Idempotent: only fills a null created_by.

alter table opportunities add column if not exists created_by uuid;

create index if not exists opportunities_created_by_idx
  on opportunities (created_by)
  where created_by is not null;

update opportunities o
set created_by = sub.staff_id
from (
  select distinct on (target_id) target_id, staff_id
  from admin_action_log
  where action = 'opportunity_created'
    and target_type = 'opportunity'
    and staff_id is not null
  order by target_id, created_at asc
) sub
where o.id = sub.target_id
  and o.created_by is null;
