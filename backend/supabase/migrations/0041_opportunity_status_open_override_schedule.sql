-- backend/supabase/migrations/0041_opportunity_status_open_override_schedule.sql
--
-- Treat status_override = 'open' (used when publishing/approving a drive)
-- as schedule-driven rather than pinning the drive open forever after its
-- application_deadline or activity window passes.

create or replace function opportunity_status(o opportunities) returns text as $$
  select coalesce(
    nullif(o.status_override, 'open'),
    case
      when o.deactivated_at is not null then 'closed'
      when o.application_open_at is not null and now() < o.application_open_at then 'coming_soon'
      when o.activity_start_at is not null and now() >= o.activity_start_at
           and (o.activity_end_at is null or now() <= o.activity_end_at) then 'in_progress'
      when o.activity_end_at is not null and now() > o.activity_end_at then 'completed'
      when o.application_deadline is not null and now() > o.application_deadline then 'closed'
      else 'open'
    end
  );
$$ language sql stable;
