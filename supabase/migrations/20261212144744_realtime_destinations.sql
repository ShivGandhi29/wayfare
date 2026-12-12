-- Turns on postgres_changes events for destinations, the second table
-- wired into the hand-rolled offline/sync layer (src/db/). See
-- 20261212141758_realtime_trips.sql for why this is a separate step from
-- RLS.
alter publication supabase_realtime add table destinations;
