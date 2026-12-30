-- AlterTable
ALTER TABLE "services" ADD COLUMN "imported_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "repository_candidates" ADD COLUMN "ignored_at" TIMESTAMP(3),
ADD COLUMN "other_owner_slugs" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CODEOWNERS is only read again after a push, so without this a quiet repository
-- would never have its other owners filled in.
UPDATE "repository_candidates" SET "owner_checked_at" = NULL;
