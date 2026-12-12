-- Wayfare schema sketch. Not a migration yet: split into ordered files under
-- supabase/migrations/ at phase 1, and verify every default against what the
-- PowerSync client schema can reproduce locally.

create extension if not exists "pgcrypto";
create schema if not exists app;

-- ---------------------------------------------------------------- enums

create type member_role     as enum ('owner','editor','viewer');
create type day_slot        as enum ('morning','afternoon','evening','transport','food');
create type item_kind       as enum ('plan','suggestion');
create type row_origin      as enum ('user','ai','import');
create type place_category  as enum ('stay','sight','food','night','daytrip','transit','shop','other');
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
  id         uuid primary key,
  trip_id    uuid not null references trips on delete cascade,
  name       text not null,
  local_name text,
  accent     text not null,              -- hex, drives day cards, pins, timeline
  sort       text not null,              -- fractional index
  created_by uuid not null references profiles,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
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
  deleted_at     timestamptz,
  unique (trip_id, date)
);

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

-- ---------------------------------------------------------------- ai usage

create table ai_runs (
  id             uuid primary key,
  trip_id        uuid references trips on delete cascade,
  user_id        uuid not null references profiles on delete cascade,
  capability     text not null,            -- 'auditTrip' | 'draftDay' | ...
  model          text not null,
  input_tokens   int,
  cache_read_tokens int,
  output_tokens  int,
  cost_estimate_usd numeric(10,6),
  status         text not null,            -- 'ok' | 'error' | 'refusal'
  error          text,
  created_at     timestamptz not null default now()
);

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
alter table ai_runs         enable row level security;
alter table profiles        enable row level security;

create policy trip_read   on trips for select using (app.is_member(id));
create policy trip_write  on trips for update using (app.can_edit(id));
create policy trip_insert on trips for insert with check (owner_id = auth.uid());
create policy trip_delete on trips for delete using (owner_id = auth.uid());

create policy members_read   on trip_members for select using (app.is_member(trip_id));
create policy members_manage on trip_members for all
  using (exists (select 1 from trips t where t.id = trip_id and t.owner_id = auth.uid()));

-- trip_invites gets no client policy at all. Edge Function only.

-- Repeat this pair for every trip-scoped content table:
create policy dayitems_read  on day_items for select using (app.is_member(trip_id));
create policy dayitems_write on day_items for all    using (app.can_edit(trip_id))
                                                     with check (app.can_edit(trip_id));

create policy airuns_own on ai_runs for all using (user_id = auth.uid())
                                            with check (user_id = auth.uid());

create policy profile_self on profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy profile_peers on profiles for select using (
  exists (select 1 from trip_members a join trip_members b using (trip_id)
          where a.user_id = auth.uid() and b.user_id = profiles.id)
);

-- ---------------------------------------------------------------- triggers

create or replace function app.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
-- attach to every table with updated_at

-- Owner joins their own trip automatically.
create or replace function app.seed_owner_membership() returns trigger language plpgsql as $$
begin
  insert into trip_members (trip_id, user_id, role) values (new.id, new.owner_id, 'owner')
  on conflict do nothing;
  return new;
end $$;
create trigger trips_seed_owner after insert on trips
  for each row execute function app.seed_owner_membership();
