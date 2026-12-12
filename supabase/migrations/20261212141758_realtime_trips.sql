-- Turns on postgres_changes events for trips, the first table wired into
-- the hand-rolled offline/sync layer (src/db/). RLS still gates what an
-- authenticated connection actually receives; this is the separate step
-- that enables events on the table at all -- easy to forget, which is why
-- supabase/tests/realtime_test.sql now checks for it directly.
alter publication supabase_realtime add table trips;
