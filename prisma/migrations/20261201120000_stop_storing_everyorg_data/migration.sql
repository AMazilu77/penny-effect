-- Stop storing Every.org data (Every.org's terms, 2026-12-01): of their data
-- we may keep only their id, slug and EIN. Names, logos, cover images,
-- descriptions, websites and "can receive donations" are now fetched from
-- their API when shown (src/lib/org-display.ts).
--
-- Safe while the previous deployment is still serving: it only empties
-- nullable columns it already handles being empty, and adds one nullable
-- column it doesn't know. "isDisbursable" is left as it is here, because the
-- previous deployment still uses it to decide what users see; the new code
-- never reads it, and a later migration drops it with the other unused
-- columns (add-then-remove).
--
-- One transaction and IF NOT EXISTS, so a failed or retried run can't leave
-- the database half migrated (Prisma 7 doesn't roll back on its own).
-- Running it twice changes nothing more.
BEGIN;

-- 1. When the name and address were last filled from the IRS exempt-
--    organization file (the new source for them, with admin entry).
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "irsCheckedAt" TIMESTAMP(3);

-- 2. Every.org's copied details on organizations linked to Every.org. An
--    organization with no Every.org id or slug was entered by an admin, so
--    its details are ours and stay.
UPDATE "Organization"
SET "description"   = NULL,
    "website"       = NULL,
    "logoUrl"       = NULL,
    "coverImageUrl" = NULL,
    "nteeCode"      = NULL,
    "lastSyncedAt"  = NULL
WHERE ("everyOrgId" IS NOT NULL OR "everyOrgSlug" IS NOT NULL)
  AND ("description" IS NOT NULL OR "website" IS NOT NULL OR "logoUrl" IS NOT NULL
       OR "coverImageUrl" IS NOT NULL OR "nteeCode" IS NOT NULL OR "lastSyncedAt" IS NOT NULL);

-- 3. City, state and ZIP that came from Every.org's address (import or the
--    weekly refresh). An admin's own entry ("locationManual") stays. County,
--    service area and volunteering were always entered by an admin and stay.
--    Admins refill name and address from the IRS file afterwards
--    (/admin/organizations → "Fill names and addresses from IRS records").
UPDATE "Organization"
SET "locationCity"    = NULL,
    "locationState"   = NULL,
    "locationZip"     = NULL,
    "locationCountry" = NULL
WHERE ("everyOrgId" IS NOT NULL OR "everyOrgSlug" IS NOT NULL)
  AND "locationManual" = false
  AND ("locationCity" IS NOT NULL OR "locationState" IS NOT NULL
       OR "locationZip" IS NOT NULL OR "locationCountry" IS NOT NULL);

COMMIT;
