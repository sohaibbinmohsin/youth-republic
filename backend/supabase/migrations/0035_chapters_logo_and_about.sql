-- 0035_chapters_logo_and_about.sql
-- Mirror ZahraOS chapter branding columns so Youth Republic can display
-- chapter name and logo on chapter-scoped drives.
alter table chapters add column if not exists logo_url text;
alter table chapters add column if not exists about text;
