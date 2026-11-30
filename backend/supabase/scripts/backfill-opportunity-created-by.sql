-- Re-runnable backfill for opportunities.created_by.
-- Migration 0032 applies the same update. Use this to preview the rows, or
-- to fill any drive created after the column existed but before
-- create-opportunity started writing created_by.
--
-- The column must already exist (apply 0032 first).
--
-- Preview (default, rolls nothing — it only selects):
--   psql "$SUPABASE_POOLER_URL" -v ON_ERROR_STOP=1 -f backend/supabase/scripts/backfill-opportunity-created-by.sql
-- Apply:
--   psql "$SUPABASE_POOLER_URL" -v ON_ERROR_STOP=1 -v apply=1 -f backend/supabase/scripts/backfill-opportunity-created-by.sql

\if :{?apply}
\else
  \set apply 0
\endif

\echo '== Drives whose creator can be copied from opportunity_created =='
select o.id,
       o.name,
       o.chapter_id,
       o.created_by as created_by_now,
       sub.staff_id as will_set_created_by
from opportunities o
join (
  select distinct on (target_id) target_id, staff_id
  from admin_action_log
  where action = 'opportunity_created'
    and target_type = 'opportunity'
    and staff_id is not null
  order by target_id, created_at asc
) sub on sub.target_id = o.id
where o.created_by is null
order by o.name;

select count(*) as drives_missing_created_by
from opportunities o
join (
  select distinct on (target_id) target_id, staff_id
  from admin_action_log
  where action = 'opportunity_created'
    and target_type = 'opportunity'
    and staff_id is not null
  order by target_id, created_at asc
) sub on sub.target_id = o.id
where o.created_by is null;

\if :apply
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

\echo 'Applied created_by backfill.'
\else
\echo 'Preview only. Re-run with  -v apply=1  to write created_by.'
\endif
