-- Adds the one category the artifact has that Wayfare's original 8 don't:
-- "Tech & robots" (Shenzhen's robot stores, DJI stores, etc). A new enum
-- value can't share a transaction with other DDL, so this migration does
-- nothing else.
alter type place_category add value 'tech';
