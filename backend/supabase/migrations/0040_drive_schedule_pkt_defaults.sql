-- application_open_at, activity_start_at, and activity_end_at are already
-- timestamptz. This migration does not change their types. A date with no
-- time was stored as midnight UTC, which is 05:00 Asia/Karachi on that
-- calendar date.
--
-- A value whose UTC clock time is exactly 00:00:00 is that date-only
-- sentinel:
--   * applications open and drive start become 00:00:00 Asia/Karachi on the
--     same UTC date (19:00:00Z on the previous UTC date);
--   * drive end becomes 23:59:59 Asia/Karachi on the same UTC date
--     (18:59:59Z).
-- Any other instant is left unchanged. An explicit 05:00 Asia/Karachi is
-- the same instant as midnight UTC, so it is treated as "no time given".
--
-- application_deadline is not read or written here. The 0039 trigger still
-- owns that column (23:59:00 Asia/Karachi, not 23:59:59). Soulfest's
-- deadline stays 2026-12-14 18:59:00+00, so applications remain open until
-- 11:59 PM PKT on 14 Dec 2026.
--
-- Open versus closed uses the same comparisons as before, against the new
-- instants:
--   coming_soon when now() < application_open_at (the open instant itself
--   still accepts applications);
--   completed when now() > activity_end_at (the end instant itself is still
--   inside the drive);
--   closed when now() > application_deadline.
-- Moving open and start earlier, and end later, cannot close a drive that
-- is already past its open instant, and cannot reopen a drive whose end is
-- already past 23:59:59 PKT on its end date. The deadline column is
-- unchanged, so a drive that is open because that deadline is still ahead
-- stays open.

create or replace function timestamptz_with_default_pkt_start(instant timestamptz)
returns timestamptz
language sql
stable
as $$
  select case
    when instant is null then null
    when (instant at time zone 'UTC')::time = time '00:00:00'
      then ((instant at time zone 'UTC')::date + time '00:00:00') at time zone 'Asia/Karachi'
    else instant
  end;
$$;

comment on function timestamptz_with_default_pkt_start(timestamptz) is
  'Date-only instants (midnight UTC) become 00:00 Asia/Karachi on that UTC date. Any other instant is unchanged.';

create or replace function timestamptz_with_default_pkt_end(instant timestamptz)
returns timestamptz
language sql
stable
as $$
  select case
    when instant is null then null
    when (instant at time zone 'UTC')::time = time '00:00:00'
      then ((instant at time zone 'UTC')::date + time '23:59:59') at time zone 'Asia/Karachi'
    else instant
  end;
$$;

comment on function timestamptz_with_default_pkt_end(timestamptz) is
  'Date-only instants (midnight UTC) become 23:59:59 Asia/Karachi on that UTC date. Any other instant is unchanged. Distinct from application_deadline_with_default_pkt_end, which uses 23:59:00.';

create or replace function opportunities_set_schedule_pkt_defaults()
returns trigger
language plpgsql
as $$
begin
  new.application_open_at := timestamptz_with_default_pkt_start(new.application_open_at);
  new.activity_start_at := timestamptz_with_default_pkt_start(new.activity_start_at);
  new.activity_end_at := timestamptz_with_default_pkt_end(new.activity_end_at);
  return new;
end;
$$;

drop trigger if exists opportunities_schedule_pkt_defaults on opportunities;
create trigger opportunities_schedule_pkt_defaults
  before insert or update of application_open_at, activity_start_at, activity_end_at
  on opportunities
  for each row
  execute function opportunities_set_schedule_pkt_defaults();

-- One-time rewrite of rows already stored as midnight UTC. Idempotent:
-- 00:00 PKT and 23:59:59 PKT are not midnight UTC, so a second run changes
-- nothing. The trigger sees the assigned values and leaves them as-is.
-- Rows whose deadline is already 23:59 PKT are not updated unless one of
-- these three columns is still midnight UTC.
update opportunities
set
  application_open_at = timestamptz_with_default_pkt_start(application_open_at),
  activity_start_at = timestamptz_with_default_pkt_start(activity_start_at),
  activity_end_at = timestamptz_with_default_pkt_end(activity_end_at)
where application_open_at is distinct from timestamptz_with_default_pkt_start(application_open_at)
   or activity_start_at is distinct from timestamptz_with_default_pkt_start(activity_start_at)
   or activity_end_at is distinct from timestamptz_with_default_pkt_end(activity_end_at);
