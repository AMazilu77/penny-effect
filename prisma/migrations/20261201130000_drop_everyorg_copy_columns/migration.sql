-- Remove step for 20261201120000_stop_storing_everyorg_data (add-then-remove).
-- These columns held copies of Every.org data, which we may no longer store
-- (Every.org's terms, 2026-12-01). Since that migration's deployment, nothing
-- reads or writes them: "can receive donations" is asked live, and the other
-- three were emptied. Merge this only after that deployment is live, so the
-- deployment still serving while this runs never reads them.
--
-- No data is lost that we may keep: nteeCode, coverImageUrl and lastSyncedAt
-- are already empty; isDisbursable is a stale copy of Every.org's answer.
BEGIN;

ALTER TABLE "Organization" DROP COLUMN IF EXISTS "isDisbursable";
ALTER TABLE "Organization" DROP COLUMN IF EXISTS "nteeCode";
ALTER TABLE "Organization" DROP COLUMN IF EXISTS "coverImageUrl";
ALTER TABLE "Organization" DROP COLUMN IF EXISTS "lastSyncedAt";

COMMIT;
