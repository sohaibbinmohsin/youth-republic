-- Re-runnable backfill for volunteers rejected before status 'rejected' existed.
-- Migration 0033 applies the same update. Use this to preview the rows, or to
-- fill anyone still pending whose latest identity decision is a rejection and
-- who has not uploaded a replacement document.
--
-- The status check and identity_rejection_reason column must already exist
-- (apply 0033 first).
--
-- This script does not delete storage objects. Attachment rows for those
-- historical rejects were already removed, so the object key is not in the
-- database. verify-volunteer reject is idempotent: calling it again for one
-- of these volunteers retries storage cleanup, including leftover objects
-- under volunteer/{id}/ once no attachment row remains.
--
-- Preview (default):
--   psql "$SUPABASE_POOLER_URL" -v ON_ERROR_STOP=1 -f backend/supabase/scripts/backfill-rejected-identity.sql
-- Apply:
--   psql "$SUPABASE_POOLER_URL" -v ON_ERROR_STOP=1 -v apply=1 -f backend/supabase/scripts/backfill-rejected-identity.sql

\if :{?apply}
\else
  \set apply 0
\endif

\echo '== Volunteers still pending whose latest identity decision is a rejection, with no identity document row =='
select v.id,
       v.volunteer_code,
       v.full_name,
       v.status,
       latest.reason as will_set_identity_rejection_reason
from volunteers v
join (
  select distinct on (target_id)
    target_id,
    action,
    nullif(trim(metadata->>'reason'), '') as reason
  from admin_action_log
  where target_type = 'volunteer'
    and action in ('volunteer_identity_rejected', 'volunteer_identity_verified')
  order by target_id, created_at desc
) latest on latest.target_id = v.id
where v.status = 'pending_verification'
  and latest.action = 'volunteer_identity_rejected'
  and not exists (
    select 1
    from attachments a
    where a.owner_type = 'volunteer'
      and a.owner_id = v.id
      and a.domain = 'identity_doc'
  )
order by v.volunteer_code;

select count(*) as volunteers_to_mark_rejected
from volunteers v
join (
  select distinct on (target_id)
    target_id,
    action
  from admin_action_log
  where target_type = 'volunteer'
    and action in ('volunteer_identity_rejected', 'volunteer_identity_verified')
  order by target_id, created_at desc
) latest on latest.target_id = v.id
where v.status = 'pending_verification'
  and latest.action = 'volunteer_identity_rejected'
  and not exists (
    select 1
    from attachments a
    where a.owner_type = 'volunteer'
      and a.owner_id = v.id
      and a.domain = 'identity_doc'
  );

\if :apply
update volunteers v
set
  status = 'rejected',
  identity_rejection_reason = latest.reason
from (
  select distinct on (target_id)
    target_id,
    action,
    nullif(trim(metadata->>'reason'), '') as reason
  from admin_action_log
  where target_type = 'volunteer'
    and action in ('volunteer_identity_rejected', 'volunteer_identity_verified')
  order by target_id, created_at desc
) latest
where v.id = latest.target_id
  and v.status = 'pending_verification'
  and latest.action = 'volunteer_identity_rejected'
  and not exists (
    select 1
    from attachments a
    where a.owner_type = 'volunteer'
      and a.owner_id = v.id
      and a.domain = 'identity_doc'
  );

\echo 'Applied rejected-identity backfill. Storage objects are not deleted here.'
\else
\echo 'Preview only. Re-run with  -v apply=1  to set status rejected and store the reason.'
\endif
