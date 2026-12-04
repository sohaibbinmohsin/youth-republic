-- Optional branch/campus for multi-branch schools, colleges, and universities.
alter table volunteers
  add column if not exists institution_branch text;

create index if not exists volunteers_institution_branch_idx
  on volunteers (institution, institution_branch);
