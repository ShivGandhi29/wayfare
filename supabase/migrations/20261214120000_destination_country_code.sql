-- Nullable so existing destinations (added before the country picker existed)
-- stay valid -- the hero falls back to the destination's own accent colour
-- when this is unset. See src/design/country-colors.ts.
alter table destinations add column country_code text;
