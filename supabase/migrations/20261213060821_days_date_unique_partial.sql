-- The plain unique(trip_id, date) from init_schema.sql doesn't exempt
-- soft-deleted rows: if a day's delete flow ever becomes soft-delete
-- (deleted_at set, like every other table here) instead of today's hard
-- delete, a removed day would permanently block its date from being
-- reused. Switch to a partial index, matching the places index above it
-- in docs/schema.sql.
alter table days drop constraint days_trip_id_date_key;
create unique index days_trip_id_date_key on days (trip_id, date) where deleted_at is null;
