-- Wayfare schema. The canonical sketch — supabase/migrations/*_init_schema.sql
-- is generated from this file, so keep them in sync if either one changes.
-- Every trip-scoped table needs a matching local SQLite mirror in
-- src/db/schema.ts once it's wired into the hand-rolled offline/sync layer
-- (see PLAN.md's Offline and sync) -- `trips` is the only one done so far.

create extension if not exists "pgcrypto";
create schema if not exists app;

-- USAGE on a non-public schema is not granted to PUBLIC by default. Without
-- this, every RLS policy below that calls app.is_member()/app.can_edit()
-- fails for real users with "permission denied for schema app" -- SECURITY
-- DEFINER only changes whose privileges the function body runs with, it
-- doesn't exempt the caller from needing to resolve/invoke the function at
-- all, which is a schema-level check that happens first.
grant usage on schema app to authenticated, anon;

-- ---------------------------------------------------------------- enums

create type member_role     as enum ('owner','editor','viewer');
create type day_slot        as enum ('morning','afternoon','evening','transport','food');
create type item_kind       as enum ('plan','suggestion');
create type row_origin      as enum ('user','ai','import');
create type place_category  as enum ('stay','sight','food','night','daytrip','transit','shop','other','tech');
create type booking_kind    as enum ('flight','train','bus','ferry','hotel','tour','ticket','other');
create type flag_severity   as enum ('info','warn','blocker');

-- ---------------------------------------------------------------- identity

create table profiles (
  id          uuid primary key references auth.users on delete cascade,
  display_name text,
  avatar_path  text,
  home_city    text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------- trip root

create table trips (
  id          uuid primary key,
  owner_id    uuid not null references profiles on delete restrict,
  title       text not null,
  subtitle    text,
  start_date  date not null,
  end_date    date not null,
  timezone    text not null default 'UTC',
  created_by  uuid not null references profiles,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  constraint trip_dates check (end_date >= start_date)
);

create table trip_members (
  trip_id    uuid not null references trips on delete cascade,
  user_id    uuid not null references profiles on delete cascade,
  role       member_role not null default 'editor',
  invited_by uuid references profiles,
  joined_at  timestamptz not null default now(),
  primary key (trip_id, user_id)
);

-- Never client-readable. Redeemed through an Edge Function with the service role.
create table trip_invites (
  id          uuid primary key,
  trip_id     uuid not null references trips on delete cascade,
  code        text not null unique,
  role        member_role not null default 'editor',
  email       text,
  expires_at  timestamptz,
  max_uses    int not null default 1,
  use_count   int not null default 0,
  created_by  uuid not null references profiles,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- content

create table destinations (
  id           uuid primary key,
  trip_id      uuid not null references trips on delete cascade,
  parent_id    uuid references destinations on delete cascade,  -- set on a city nested under a country destination; null on the country row itself
  name         text not null,
  local_name   text,
  accent       text not null,            -- hex, drives day cards, pins, timeline
  country_code text,                     -- ISO 3166-1 alpha-2, from the country picker; drives the hero gradient
  sort         text not null,            -- fractional index
  created_by   uuid not null references profiles,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

create table places (
  id             uuid primary key,
  trip_id        uuid not null references trips on delete cascade,
  destination_id uuid references destinations on delete set null,
  name           text not null,
  local_name     text,
  category       place_category not null default 'other',
  note           text,
  lat            double precision,
  lng            double precision,
  maps_query     text,
  booking_hint   text,                   -- "Book now", "1-2 days ahead"
  external_url   text,
  origin         row_origin not null default 'user',
  created_by     uuid not null references profiles,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index on places (trip_id, destination_id) where deleted_at is null;

create table days (
  id             uuid primary key,
  trip_id        uuid not null references trips on delete cascade,
  destination_id uuid references destinations on delete set null,
  date           date not null,
  headline       text,                   -- "Pandas and the 1949 show"
  short_label    text,                   -- timeline strip label
  tag            text,                   -- "Day trip", "Travel day", "NYE"
  is_day_trip    boolean not null default false,
  notes          text,
  created_by     uuid not null references profiles,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
-- Partial, not a plain unique(trip_id, date): same reasoning as the places
-- index above -- a soft-deleted day must not permanently block its date
-- from being used again.
create unique index on days (trip_id, date) where deleted_at is null;

create table day_items (
  id         uuid primary key,
  trip_id    uuid not null references trips on delete cascade,
  day_id     uuid not null references days on delete cascade,
  slot       day_slot not null,
  place_id   uuid references places on delete set null,
  text       text,                       -- free text, or a note beside a place
  kind       item_kind not null default 'plan',
  origin     row_origin not null default 'user',
  rationale  text,                        -- why Claude suggested it; shown in review
  sort       text not null,               -- fractional index
  accepted_at timestamptz,
  accepted_by uuid references profiles,
  created_by uuid not null references profiles,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint item_has_content check (place_id is not null or text is not null)
);
create index on day_items (day_id, slot) where deleted_at is null;

create table checklist_items (
  id           uuid primary key,
  trip_id      uuid not null references trips on delete cascade,
  title        text not null,
  due_label    text,                     -- "Opens Sat 19 Dec, 11:00 China time"
  due_at       timestamptz,
  note         text,
  place_id     uuid references places on delete set null,
  external_url text,
  origin       row_origin not null default 'user',
  done_at      timestamptz,
  done_by      uuid references profiles,
  sort         text not null,
  created_by   uuid not null references profiles,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

create table bookings (
  id             uuid primary key,
  trip_id        uuid not null references trips on delete cascade,
  kind           booking_kind not null,
  title          text not null,           -- "CZ644 Melbourne to Guangzhou"
  operator       text,
  reference      text,
  starts_at      timestamptz,
  ends_at        timestamptz,
  from_label     text,
  to_label       text,
  place_id       uuid references places on delete set null,
  cost_cents     bigint,
  currency       char(3),
  for_member_ids uuid[] not null default '{}',   -- empty means everyone
  note           text,
  attachment_path text,
  origin         row_origin not null default 'user',
  created_by     uuid not null references profiles,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

create table ideas (
  id         uuid primary key,
  trip_id    uuid not null references trips on delete cascade,
  title      text not null,
  note       text,
  place_id   uuid references places on delete set null,
  origin     row_origin not null default 'user',
  sort       text not null,
  created_by uuid not null references profiles,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Problems Claude found. Renders as the inline "Heads up" banner on a day,
-- and as the trip-wide review list.
create table flags (
  id           uuid primary key,
  trip_id      uuid not null references trips on delete cascade,
  subject_type text not null,             -- 'day' | 'booking' | 'place' | 'trip'
  subject_id   uuid,
  severity     flag_severity not null default 'warn',
  title        text not null,
  body         text not null,
  origin       row_origin not null default 'ai',
  resolved_at  timestamptz,
  resolved_by  uuid references profiles,
  dismissed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

-- No ai_runs table. Nothing Claude-related — prompts, responses, token or
-- cost logs — is stored in Supabase. Usage tracking is device-local only.
-- See docs/supabase-plan.md for the full reasoning and the two-tier data map.

-- ---------------------------------------------------------------- rls

create or replace function app.is_member(p_trip uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from trip_members m
    where m.trip_id = p_trip and m.user_id = auth.uid()
  );
$$;

create or replace function app.can_edit(p_trip uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from trip_members m
    where m.trip_id = p_trip and m.user_id = auth.uid()
      and m.role in ('owner','editor')
  );
$$;

-- security definer bypasses RLS inside the function, which is what stops
-- trip_members policies recursing into themselves.

alter table trips           enable row level security;
alter table trip_members    enable row level security;
alter table trip_invites    enable row level security;
alter table destinations    enable row level security;
alter table places          enable row level security;
alter table days            enable row level security;
alter table day_items       enable row level security;
alter table checklist_items enable row level security;
alter table bookings        enable row level security;
alter table ideas           enable row level security;
alter table flags           enable row level security;
alter table profiles        enable row level security;

-- The `or owner_id = auth.uid()` isn't redundant with is_member(id): found
-- live (Phase 2 test) that the mutation queue's upsert -- insert ... on
-- conflict (id) do update, for retry safety -- needs this row SELECT-able
-- to even check for a conflict, and is_member(id) is false for a trip
-- that's never been inserted, since the owner's own trip_members row only
-- exists once trips_seed_owner (below) has already fired. Confirmed
-- directly against Postgres before writing this: plain insert succeeded
-- where the upsert shape failed, and this specific change (only this --
-- trip_write needed no change) fixed it.
create policy trip_read   on trips for select using (app.is_member(id) or owner_id = auth.uid());
create policy trip_write  on trips for update using (app.can_edit(id));
create policy trip_insert on trips for insert with check (owner_id = auth.uid());
create policy trip_delete on trips for delete using (owner_id = auth.uid());

create policy members_read   on trip_members for select using (app.is_member(trip_id));
create policy members_manage on trip_members for all
  using (exists (select 1 from trips t where t.id = trip_id and t.owner_id = auth.uid()));

-- trip_invites gets no client policy at all. Edge Function only.

-- Same read/write pair on every trip-scoped content table: anyone on the
-- trip can read, only an owner or editor can write. Enabling RLS on a table
-- with no policy default-denies everything, including to the owner, so this
-- pair has to exist for every single one of them, not just day_items.
create policy destinations_read  on destinations for select using (app.is_member(trip_id));
create policy destinations_write on destinations for all    using (app.can_edit(trip_id))
                                                             with check (app.can_edit(trip_id));

create policy places_read  on places for select using (app.is_member(trip_id));
create policy places_write on places for all    using (app.can_edit(trip_id))
                                                with check (app.can_edit(trip_id));

create policy days_read  on days for select using (app.is_member(trip_id));
create policy days_write on days for all    using (app.can_edit(trip_id))
                                            with check (app.can_edit(trip_id));

create policy dayitems_read  on day_items for select using (app.is_member(trip_id));
create policy dayitems_write on day_items for all    using (app.can_edit(trip_id))
                                                     with check (app.can_edit(trip_id));

create policy checklist_read  on checklist_items for select using (app.is_member(trip_id));
create policy checklist_write on checklist_items for all    using (app.can_edit(trip_id))
                                                             with check (app.can_edit(trip_id));

create policy bookings_read  on bookings for select using (app.is_member(trip_id));
create policy bookings_write on bookings for all    using (app.can_edit(trip_id))
                                                    with check (app.can_edit(trip_id));

create policy ideas_read  on ideas for select using (app.is_member(trip_id));
create policy ideas_write on ideas for all    using (app.can_edit(trip_id))
                                              with check (app.can_edit(trip_id));

create policy flags_read  on flags for select using (app.is_member(trip_id));
create policy flags_write on flags for all    using (app.can_edit(trip_id))
                                              with check (app.can_edit(trip_id));

create policy profile_self on profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy profile_peers on profiles for select using (
  exists (select 1 from trip_members a join trip_members b using (trip_id)
          where a.user_id = auth.uid() and b.user_id = profiles.id)
);

-- ---------------------------------------------------------------- triggers

create or replace function app.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- Every table with an updated_at column gets this. Missing one here means
-- that table's updated_at silently never changes.
do $$
declare t text;
begin
  foreach t in array array['profiles','trips','destinations','places','days',
                            'day_items','checklist_items','bookings','ideas','flags']
  loop
    execute format(
      'create trigger touch before update on %I for each row execute function app.touch()', t
    );
  end loop;
end $$;

-- Owner joins their own trip automatically. Security definer is load-bearing
-- here, not just a pattern match: as the inserting user (security invoker),
-- this insert's own RLS check (members_manage) needs to see the just-created
-- trips row via trip_read, which needs is_member(trip_id) true, which needs
-- the owner's trip_members row to already exist -- the row this trigger is
-- trying to create in the first place. The owner could never become their
-- trip's first member without the bypass. (The same bootstrap tension shows
-- up a second time in trip_read's own policy above, for a different
-- caller -- the client's own upsert, not this trigger -- fixed the same way:
-- let the owner in directly rather than only through trip_members.)
create or replace function app.seed_owner_membership() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into trip_members (trip_id, user_id, role) values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  return new;
end $$;
create trigger trips_seed_owner after insert on trips
  for each row execute function app.seed_owner_membership();

-- ---------------------------------------------------------------- realtime

-- postgres_changes fires nothing for a table until it's added here --
-- RLS still gates what any given connection actually receives (Realtime
-- enforces the same policies as a normal authenticated request), this is
-- the separate, easy-to-forget step that turns events on for the table at
-- all. Add every trip-scoped table as its local SQLite mirror gets built
-- (see src/db/sync.ts) -- trips, destinations, days, day_items, places,
-- checklist_items, bookings, ideas and flags are wired up so far.
alter publication supabase_realtime add table trips;
alter publication supabase_realtime add table destinations;
alter publication supabase_realtime add table days;
alter publication supabase_realtime add table day_items;
alter publication supabase_realtime add table places;
alter publication supabase_realtime add table checklist_items;
alter publication supabase_realtime add table bookings;
alter publication supabase_realtime add table ideas;
alter publication supabase_realtime add table flags;
