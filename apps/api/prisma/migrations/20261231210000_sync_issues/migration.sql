-- CreateTable
CREATE TABLE "sync_issues" (
    "id" SERIAL NOT NULL,
    "step" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "repository" TEXT,
    "service_id" TEXT,
    "messages" TEXT[],
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sync_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sync_issues_step_subject_reason_key" ON "sync_issues"("step", "subject", "reason");
