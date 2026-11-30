-- Platform-owner "View as" audit for a Youth Republic volunteer.
--
-- Staff accounts live in the ZahraOS project, so actor_staff_id is a bare
-- uuid (same pattern as opportunities.created_by). The row stores no
-- passwords, tokens, or secrets. The volunteer credential is never read or
-- written by the functions that insert and update this table.
--
-- Only the service role writes. Platform owners can read the log through
-- the staff JWT claim platform_owner, which is_platform_owner() already
-- reads. There is no insert, update, or delete policy.

create table volunteer_impersonation_log (
  id uuid primary key default gen_random_uuid(),
  actor_staff_id uuid not null,
  volunteer_id uuid not null references volunteers(id),
  reason text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  expires_at timestamptz not null,
  ip text,
  user_agent text,
  constraint volunteer_impersonation_reason_not_blank check (char_length(btrim(reason)) > 0),
  constraint volunteer_impersonation_reason_length check (char_length(reason) <= 1000),
  constraint volunteer_impersonation_expires_after_start check (expires_at > started_at),
  constraint volunteer_impersonation_ended_after_start check (ended_at is null or ended_at >= started_at)
);

create index volunteer_impersonation_log_actor_open_idx
  on volunteer_impersonation_log (actor_staff_id, expires_at)
  where ended_at is null;

create index volunteer_impersonation_log_volunteer_idx
  on volunteer_impersonation_log (volunteer_id, started_at desc);

alter table volunteer_impersonation_log enable row level security;

revoke all on table volunteer_impersonation_log from public, anon, authenticated;
grant select on table volunteer_impersonation_log to authenticated;
grant select, insert, update on table volunteer_impersonation_log to service_role;

create policy volunteer_impersonation_log_select on volunteer_impersonation_log
  for select to authenticated
  using (is_platform_owner());
