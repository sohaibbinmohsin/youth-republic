begin;
select plan(26);

-- fixture orgs (opportunities.organization_id -> organizations FK, migration 0022)
insert into organizations (id, name, slug) values
  ('11111111-1111-1111-1111-111111111111', 'pgTAP Org 1', 'pgtap-org-1'),
  ('22222222-2222-2222-2222-222222222222', 'pgTAP Org 2', 'pgtap-org-2')
on conflict (id) do nothing;

select has_table('public', 'opportunities', 'opportunities exists');
select has_column('public', 'opportunities', 'organization_id', 'org-scoped');

insert into opportunities (organization_id, name, type, application_open_at, activity_start_at, activity_end_at)
values ('11111111-1111-1111-1111-111111111111', 'Beach Cleanup', 'event', now() - interval '1 day', now() + interval '5 days', now() + interval '6 days')
returning id as opp_id \gset

select is((select opportunity_status(o) from opportunities o where id = :'opp_id'), 'open', 'open before activity start');

update opportunities set activity_start_at = now() - interval '1 hour' where id = :'opp_id';
select is((select opportunity_status(o) from opportunities o where id = :'opp_id'), 'in_progress', 'in_progress during activity window');

update opportunities set activity_end_at = now() - interval '1 hour' where id = :'opp_id';
select is((select opportunity_status(o) from opportunities o where id = :'opp_id'), 'completed', 'completed after activity end');

update opportunities set status_override = 'closed' where id = :'opp_id';
select is((select opportunity_status(o) from opportunities o where id = :'opp_id'), 'closed', 'manual override wins');

update opportunities set status_override = 'draft' where id = :'opp_id';
select is((select opportunity_status(o) from opportunities o where id = :'opp_id'), 'draft', 'draft is an accepted status_override');

select is(
  to_char(application_deadline_with_default_pkt_end('2026-12-14 00:00:00+00') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-14 18:59:00',
  'midnight UTC deadline becomes 23:59 Asia/Karachi the same date'
);

select is(
  to_char(application_deadline_with_default_pkt_end('2026-12-14 15:00:00+05') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-14 10:00:00',
  'an explicit closing time is kept'
);

select is(
  to_char(application_deadline_with_default_pkt_end('2026-12-14 18:59:00+00') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-14 18:59:00',
  '23:59 PKT is left unchanged'
);

insert into opportunities (organization_id, name, type, application_deadline)
values (
  '11111111-1111-1111-1111-111111111111',
  'Soulfest deadline',
  'event',
  '2026-12-14 00:00:00+00'
)
returning id as soulfest_id \gset

select is(
  (select to_char(application_deadline at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') from opportunities where id = :'soulfest_id'),
  '2026-12-14 18:59:00',
  'insert of midnight UTC is stored as 23:59 PKT'
);

update opportunities set
  status_override = null,
  deactivated_at = null,
  application_open_at = null,
  activity_start_at = null,
  activity_end_at = null,
  application_deadline = now()
where id = :'opp_id';
select is(
  (select opportunity_status(o) from opportunities o where id = :'opp_id'),
  'open',
  'still open at the exact application deadline instant'
);

update opportunities set application_deadline = timestamptz '2020-06-15 15:30:00+00' where id = :'opp_id';
select is(
  (select opportunity_status(o) from opportunities o where id = :'opp_id'),
  'closed',
  'closed after the application deadline instant'
);

select is(
  timestamptz_with_default_pkt_start(null) is null,
  true,
  'null schedule instant stays null'
);

select is(
  to_char(timestamptz_with_default_pkt_start('2026-12-14 00:00:00+00') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-13 19:00:00',
  'midnight UTC open or start becomes 00:00 Asia/Karachi the same date'
);

select is(
  to_char(timestamptz_with_default_pkt_start('2026-12-14 15:00:00+05') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-14 10:00:00',
  'an explicit start time is kept'
);

select is(
  to_char(timestamptz_with_default_pkt_start('2026-12-13 19:00:00+00') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-13 19:00:00',
  '00:00 PKT is left unchanged'
);

select is(
  to_char(timestamptz_with_default_pkt_end('2026-12-20 00:00:00+00') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-20 18:59:59',
  'midnight UTC drive end becomes 23:59:59 Asia/Karachi the same date'
);

select is(
  to_char(timestamptz_with_default_pkt_end('2026-12-20 18:00:00+05') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-20 13:00:00',
  'an explicit end time is kept'
);

select is(
  to_char(timestamptz_with_default_pkt_end('2026-12-20 18:59:59+00') at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  '2026-12-20 18:59:59',
  '23:59:59 PKT is left unchanged'
);

insert into opportunities (
  organization_id, name, type,
  application_open_at, activity_start_at, activity_end_at, application_deadline
)
values (
  '11111111-1111-1111-1111-111111111111',
  'Soulfest schedule',
  'event',
  '2026-12-10 00:00:00+00',
  '2026-12-18 00:00:00+00',
  '2026-12-20 00:00:00+00',
  '2026-12-14 18:59:00+00'
)
returning id as schedule_id \gset

select is(
  (select to_char(application_open_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') from opportunities where id = :'schedule_id'),
  '2026-12-09 19:00:00',
  'insert of midnight UTC applications open is stored as 00:00 PKT'
);

select is(
  (select to_char(activity_start_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') from opportunities where id = :'schedule_id'),
  '2026-12-17 19:00:00',
  'insert of midnight UTC drive start is stored as 00:00 PKT'
);

select is(
  (select to_char(activity_end_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') from opportunities where id = :'schedule_id'),
  '2026-12-20 18:59:59',
  'insert of midnight UTC drive end is stored as 23:59:59 PKT'
);

select is(
  (select to_char(application_deadline at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') from opportunities where id = :'schedule_id'),
  '2026-12-14 18:59:00',
  'schedule trigger does not move an existing 23:59 PKT deadline'
);

update opportunities set
  status_override = null,
  deactivated_at = null,
  application_open_at = now() + interval '1 hour',
  activity_start_at = null,
  activity_end_at = null,
  application_deadline = null
where id = :'opp_id';
select is(
  (select opportunity_status(o) from opportunities o where id = :'opp_id'),
  'coming_soon',
  'coming_soon before the applications-open instant'
);

update opportunities set application_open_at = now() where id = :'opp_id';
select is(
  (select opportunity_status(o) from opportunities o where id = :'opp_id'),
  'open',
  'open at the exact applications-open instant'
);

select * from finish();
rollback;
