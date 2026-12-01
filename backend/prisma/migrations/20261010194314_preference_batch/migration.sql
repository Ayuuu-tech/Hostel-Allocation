-- CreateEnum
CREATE TYPE "PreferenceOutcome" AS ENUM ('allocated', 'no_capacity', 'not_eligible', 'already_allocated', 'inactive', 'withdrawn');

-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('running', 'completed', 'failed');

-- AlterTable
ALTER TABLE "preferences" ADD COLUMN     "allocationId" UUID,
ADD COLUMN     "outcome" "PreferenceOutcome",
ADD COLUMN     "processedAt" TIMESTAMP(3),
ADD COLUMN     "runId" UUID;

-- CreateTable
CREATE TABLE "allocation_runs" (
    "id" UUID NOT NULL,
    "triggeredById" UUID,
    "status" "RunStatus" NOT NULL DEFAULT 'running',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "considered" INTEGER NOT NULL DEFAULT 0,
    "allocated" INTEGER NOT NULL DEFAULT 0,
    "unallocated" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "allocation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "allocation_runs_startedAt_idx" ON "allocation_runs"("startedAt");

-- AddForeignKey
ALTER TABLE "preferences" ADD CONSTRAINT "preferences_runId_fkey" FOREIGN KEY ("runId") REFERENCES "allocation_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_runs" ADD CONSTRAINT "allocation_runs_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One open (unprocessed) preference per student.
CREATE UNIQUE INDEX "preference_one_open_per_student" ON "preferences" ("studentId") WHERE "processed" = false;

-- Only one batch allocation run at a time.
CREATE UNIQUE INDEX "allocation_run_one_running" ON "allocation_runs" ((true)) WHERE "status" = 'running';
