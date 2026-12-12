-- Catches the easy-to-forget half of turning on Realtime for a table:
-- RLS policies are necessary but not sufficient, a table also has to be
-- added to the supabase_realtime publication before postgres_changes
-- fires anything for it at all.
begin;
select plan(2);

select ok(
  exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'trips'
  ),
  'trips is in the supabase_realtime publication'
);

select ok(
  exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'destinations'
  ),
  'destinations is in the supabase_realtime publication'
);

select * from finish();
rollback;
