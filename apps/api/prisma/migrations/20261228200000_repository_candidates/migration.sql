-- CreateTable
CREATE TABLE "repository_candidates" (
    "repository" TEXT NOT NULL,
    "description" TEXT,
    "language" TEXT,
    "topics" TEXT[],
    "fork" BOOLEAN NOT NULL,
    "private" BOOLEAN NOT NULL,
    "pushed_at" TIMESTAMP(3),
    "suggested_id" TEXT NOT NULL,
    "suggested_name" TEXT NOT NULL,
    "suggested_owner_slug" TEXT,
    "owner_checked_at" TIMESTAMP(3),
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_candidates_pkey" PRIMARY KEY ("repository")
);

