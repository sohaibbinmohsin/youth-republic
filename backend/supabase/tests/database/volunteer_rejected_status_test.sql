begin;
set constraints all deferred;
select plan(4);

select has_column(
  'public',
  'volunteers',
  'identity_rejection_reason',
  'volunteers store the identity rejection reason the volunteer can read'
);

insert into volunteers (
  auth_user_id, full_name, email, phone, dob, gender, city, province, country,
  institution, degree_program, status, identity_rejection_reason
) values (
  gen_random_uuid(), 'Rejected Volunteer', 'rejected-status@example.com', '0300-0000099',
  '2000-01-01', 'female', 'Lahore', 'Punjab', 'Pakistan', 'Test School', 'BSCS',
  'rejected', 'Photo was too dark to read'
);

select is(
  (select status from volunteers where email = 'rejected-status@example.com'),
  'rejected',
  'rejected is a valid volunteer status'
);

select is(
  (select identity_rejection_reason from volunteers where email = 'rejected-status@example.com'),
  'Photo was too dark to read',
  'the rejection reason is stored on the volunteer'
);

select throws_ok(
  $$ insert into volunteers (
       auth_user_id, full_name, email, phone, dob, gender, city, province, country,
       institution, degree_program, status
     ) values (
       gen_random_uuid(), 'Bad Status', 'bad-status@example.com', '0300-0000098',
       '2000-01-01', 'female', 'Lahore', 'Punjab', 'Pakistan', 'Test School', 'BSCS',
       'not_a_status'
     ) $$,
  '23514',
  null,
  'a status outside pending_verification, active, inactive, and rejected is refused'
);

select * from finish();
rollback;
