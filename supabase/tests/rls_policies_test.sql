-- RLS coverage for the init_schema migration.
--
-- Fixture inserts (auth.users, profiles, the trip itself) run as the role
-- `supabase test db` connects with, which bypasses RLS like any table
-- owner/superuser does in Postgres. Everything that's actually meant to
-- prove a policy switches to `authenticated` with a specific
-- request.jwt.claims sub first, exactly like a real PostgREST request would.
begin;
select plan(20);

-- ---------------------------------------------------------------- fixture

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'alice@test.wayfare.app'),
  ('22222222-2222-2222-2222-222222222222', 'bob@test.wayfare.app'),
  ('33333333-3333-3333-3333-333333333333', 'carol@test.wayfare.app');

insert into profiles (id, display_name) values
  ('11111111-1111-1111-1111-111111111111', 'Alice'),
  ('22222222-2222-2222-2222-222222222222', 'Bob'),
  ('33333333-3333-3333-3333-333333333333', 'Carol');

-- ---------------------------------------------------------------- as Alice (owner)

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111"}';

select lives_ok(
  $$ insert into trips (id, owner_id, title, start_date, end_date, created_by)
     values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
             'Test trip', '2027-01-01', '2027-01-05', '11111111-1111-1111-1111-111111111111') $$,
  'owner can create a trip'
);

-- The offline sync layer never plain-inserts, it upserts (retry-safe): this
-- is the shape that broke on a brand-new row until trip_read's policy let
-- the owner in directly -- is_member(id) alone is false here, since
-- trips_seed_owner hasn't run yet for a trip that doesn't exist until this
-- statement finishes. A plain insert never exercised this path; only
-- on conflict do update does, because it needs to SELECT first to check for
-- a conflict at all.
select lives_ok(
  $$ insert into trips (id, owner_id, title, start_date, end_date, created_by)
     values ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111',
             'Upserted trip', '2027-02-01', '2027-02-05', '11111111-1111-1111-1111-111111111111')
     on conflict (id) do update set title = excluded.title $$,
  'owner can upsert (insert-or-update) a trip that does not exist yet -- the shape the sync queue actually uses'
);

select is(
  (select role from trip_members
   where trip_id = 'aaaaaaaa-0000-0000-0000-000000000001'
     and user_id = '11111111-1111-1111-1111-111111111111')::text,
  'owner',
  'trips_seed_owner trigger auto-adds the creator as owner'
);

select lives_ok(
  $$ insert into trip_members (trip_id, user_id, role)
     values ('aaaaaaaa-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'editor') $$,
  'owner can add another member'
);

select lives_ok(
  $$ insert into destinations (id, trip_id, name, accent, sort, created_by)
     values ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
             'Tokyo', '#c4161f', '1', '11111111-1111-1111-1111-111111111111') $$,
  'owner can insert a destination -- regression test: this table had RLS enabled with zero policies before the fix, which default-denies everyone'
);

select lives_ok(
  $$ insert into flags (id, trip_id, subject_type, title, body)
     values ('cccccccc-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
             'trip', 'Two overlapping hotel bookings', 'Details here.') $$,
  'owner can insert a flag -- same regression as destinations'
);

update trips set title = 'Renamed trip', updated_at = '2000-01-01' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select ok(
  (select updated_at from trips where id = 'aaaaaaaa-0000-0000-0000-000000000001') > '2000-01-01'::timestamptz,
  'app.touch() trigger overwrites a manually-set updated_at on every update'
);

select is(
  (select count(*) from trips where id = 'aaaaaaaa-0000-0000-0000-000000000001')::int, 1,
  'owner can read their own trip'
);

-- ---------------------------------------------------------------- as Bob (editor)

set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222"}';

select ok(app.is_member('aaaaaaaa-0000-0000-0000-000000000001'), 'is_member() is true for an editor');
select ok(app.can_edit('aaaaaaaa-0000-0000-0000-000000000001'), 'can_edit() is true for an editor');

select is(
  (select count(*) from destinations where trip_id = 'aaaaaaaa-0000-0000-0000-000000000001')::int, 1,
  'editor can read the destination alice added'
);

select lives_ok(
  $$ insert into places (id, trip_id, destination_id, name, created_by)
     values ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
             'bbbbbbbb-0000-0000-0000-000000000001', 'Senso-ji Temple', '22222222-2222-2222-2222-222222222222') $$,
  'editor can write trip content, not just read it'
);

select is(
  (select display_name from profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Alice',
  'a trip member can read a fellow member''s profile (profile_peers policy)'
);

select is(
  (select count(*) from trip_invites where trip_id = 'aaaaaaaa-0000-0000-0000-000000000001')::int, 0,
  'trip_invites has no client policy at all, so even a member sees nothing -- Edge Function only, by design'
);

-- ---------------------------------------------------------------- as Carol (stranger)

set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333"}';

select ok(not app.is_member('aaaaaaaa-0000-0000-0000-000000000001'), 'is_member() is false for a stranger');
select ok(not app.can_edit('aaaaaaaa-0000-0000-0000-000000000001'), 'can_edit() is false for a stranger');

select is(
  (select count(*) from trips where id = 'aaaaaaaa-0000-0000-0000-000000000001')::int, 0,
  'a stranger cannot see the trip at all -- it just isn''t in the result set, not an error'
);

select is(
  (select count(*) from destinations where trip_id = 'aaaaaaaa-0000-0000-0000-000000000001')::int, 0,
  'a stranger cannot see trip content either'
);

select throws_ok(
  $$ insert into destinations (id, trip_id, name, accent, sort, created_by)
     values ('eeeeeeee-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
             'Osaka', '#e0761c', '2', '33333333-3333-3333-3333-333333333333') $$,
  '42501',
  null,
  'a stranger cannot write into someone else''s trip'
);

select is(
  (select display_name from profiles where id = '11111111-1111-1111-1111-111111111111'),
  null,
  'a stranger cannot read a profile of someone they share no trip with'
);

select * from finish();
rollback;
