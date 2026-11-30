-- Identity rejection is its own volunteer status. The reason is stored on the
-- volunteer row so the volunteer can read it (admin_action_log is staff-only).
-- A later verify, or a new finalized identity document, clears the reason.

alter table volunteers drop constraint if exists volunteers_status_check;

alter table volunteers add constraint volunteers_status_check
  check (status in ('pending_verification', 'active', 'inactive', 'rejected'));

alter table volunteers add column if not exists identity_rejection_reason text;

comment on column volunteers.identity_rejection_reason is
  'Shown to the volunteer when status is rejected. Cleared when identity is verified or a new identity document is finalized.';

-- Reject used to leave the volunteer at pending_verification and delete only
-- the attachment row. Anyone still in that state, with no replacement
-- document, becomes rejected and keeps the reason from the latest decision.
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
