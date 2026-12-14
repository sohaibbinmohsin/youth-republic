-- Application deadlines with no time were stored as midnight UTC, which is
-- 05:00 Asia/Karachi on the deadline date. Volunteers therefore saw the drive
-- close at 5:00 AM PKT instead of at the end of that day.
--
-- A deadline whose UTC clock time is exactly 00:00:00 is that date-only
-- value. Move it to 23:59:00 Asia/Karachi (UTC+5) on the same UTC date, which
-- is 18:59:00Z. "Rizq at Soulfest: Community Partner Stall"
-- (2026-12-14 00:00:00+00) becomes 2026-12-14 23:59:00+05 and accepts
-- applications until that instant.
--
-- Deadlines that already carry any other time are left unchanged.
-- The trigger applies the same rule to later inserts and updates, including
-- writes from the Edge Function build that still stores the raw date-input
-- value. Applying this migration is what reopens Soulfest; it does not deploy
-- application code.
--
-- Activity open, start, and end timestamps are not changed.

create or replace function application_deadline_with_default_pkt_end(deadline timestamptz)
returns timestamptz
language sql
stable
as $$
  select case
    when deadline is null then null
    when (deadline at time zone 'UTC')::time = time '00:00:00'
      then ((deadline at time zone 'UTC')::date + time '23:59:00') at time zone 'Asia/Karachi'
    else deadline
  end;
$$;

comment on function application_deadline_with_default_pkt_end(timestamptz) is
  'Date-only application deadlines (midnight UTC) become 23:59 Asia/Karachi on that UTC date. Any other instant is unchanged.';

create or replace function opportunities_set_deadline_end_of_pkt()
returns trigger
language plpgsql
as $$
begin
  new.application_deadline := application_deadline_with_default_pkt_end(new.application_deadline);
  return new;
end;
$$;

drop trigger if exists opportunities_deadline_end_of_pkt on opportunities;
create trigger opportunities_deadline_end_of_pkt
  before insert or update of application_deadline on opportunities
  for each row
  execute function opportunities_set_deadline_end_of_pkt();

-- One-time rewrite of rows already stored as midnight UTC. Idempotent:
-- 23:59 PKT is not midnight UTC, so a second run changes nothing. The
-- trigger also sees the assigned value and leaves the rewritten instant as-is.
update opportunities
set application_deadline = application_deadline_with_default_pkt_end(application_deadline)
where application_deadline is distinct from application_deadline_with_default_pkt_end(application_deadline);
