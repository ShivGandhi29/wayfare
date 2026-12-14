-- Nullable self-reference: a destination with parent_id set is a city
-- nested under the country destination parent_id points at. Top-level
-- (country, or a destination added before this existed) rows keep
-- parent_id null. On delete cascade so removing a country also removes its
-- nested cities rather than orphaning them.
alter table destinations add column parent_id uuid references destinations(id) on delete cascade;
create index destinations_parent_id on destinations (parent_id);
