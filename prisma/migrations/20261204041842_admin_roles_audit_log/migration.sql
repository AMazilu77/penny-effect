-- Role-based admin (D-030): the OWNER role, disabling accounts, last sign-in,
-- the admin welcome note, unpublishing news, the audit log and admin settings.
--
-- Additive only, so it is safe while the previous deployment is still live:
-- new nullable columns and new tables, nothing renamed, retyped or dropped.
-- No row gets the new OWNER value here: the owner sets their own account by
-- hand AFTER this deployment is live (SQL in the PR). The previous
-- deployment's Prisma client doesn't know OWNER, so it must not see one.
--
-- IF NOT EXISTS everywhere, so a retry can finish a half-applied database.
-- ADD VALUE inside a transaction is fine on Postgres 12+ as long as the new
-- value isn't used in the same transaction (it isn't).
BEGIN;

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'OWNER';

ALTER TABLE "NewsItem" ADD COLUMN IF NOT EXISTS "unpublishedAt" TIMESTAMP(3);

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "adminWelcomeDismissedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "disabledAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastSignInAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "AuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "targetLabel" TEXT,
    "details" JSONB,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AppSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_targetType_targetId_idx" ON "AuditLog"("targetType", "targetId");
CREATE INDEX IF NOT EXISTS "AuditLog_actorId_idx" ON "AuditLog"("actorId");
CREATE INDEX IF NOT EXISTS "User_createdAt_idx" ON "User"("createdAt");

COMMIT;
