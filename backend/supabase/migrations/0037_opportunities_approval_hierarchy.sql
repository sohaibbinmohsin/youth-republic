-- backend/supabase/migrations/0037_opportunities_approval_hierarchy.sql
--
-- Add drive approval hierarchy states ('pending_approval', 'rejected') and
-- submission/review tracking columns to opportunities, and tighten public RLS
-- so non-public states ('draft', 'pending_approval', 'rejected') are never
-- visible to anonymous or volunteer queries.

alter table opportunities
  drop constraint if exists opportunities_status_override_check;

alter table opportunities
  add constraint opportunities_status_override_check
  check (status_override in (
    'draft',
    'pending_approval',
    'rejected',
    'coming_soon',
    'open',
    'closed',
    'in_progress',
    'completed'
  ));

alter table opportunities
  add column if not exists submitted_by_staff_id uuid,
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_by_staff_id uuid,
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

-- Ensure anonymous and volunteer queries never see non-public drives.
-- Staff with opportunities:read still see them via opportunities_staff_select.
drop policy if exists opportunities_public_select on opportunities;
create policy opportunities_public_select on opportunities
  for select using (
    deactivated_at is null
    and (
      status_override is null
      or status_override not in ('draft', 'pending_approval', 'rejected')
    )
  );
