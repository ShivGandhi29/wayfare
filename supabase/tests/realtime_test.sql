-- Catches the easy-to-forget half of turning on Realtime for a table:
-- RLS policies are necessary but not sufficient, a table also has to be
-- added to the supabase_realtime publication before postgres_changes
-- fires anything for it at all.
--
-- One result-set check covers every table at once, rather than one ok()
-- per table -- add a row to the `values` list the same day a table gets
-- its local SQLite mirror in src/db/sync.ts, not before.
begin;
select plan(1);

select results_eq(
  $$ select tablename::text collate "C" from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public'
     order by tablename $$,
  $$ values ('day_items'::text collate "C"), ('days'), ('destinations'), ('trips') $$,
  'trips, destinations, days and day_items are all in the supabase_realtime publication'
);

select * from finish();
rollback;
