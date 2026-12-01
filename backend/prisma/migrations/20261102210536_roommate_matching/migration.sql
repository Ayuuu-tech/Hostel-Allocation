-- CreateEnum
CREATE TYPE "RoommateRequestStatus" AS ENUM ('pending', 'accepted', 'declined', 'cancelled');

-- CreateTable
CREATE TABLE "lifestyle_profiles" (
    "userId" UUID NOT NULL,
    "answers" JSONB NOT NULL,
    "dealbreakers" TEXT[],
    "languages" TEXT[],
    "discoverable" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifestyle_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "roommate_groups" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roommate_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roommate_group_members" (
    "userId" UUID NOT NULL,
    "groupId" UUID NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roommate_group_members_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "roommate_requests" (
    "id" UUID NOT NULL,
    "fromId" UUID NOT NULL,
    "toId" UUID NOT NULL,
    "status" "RoommateRequestStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "roommate_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roommate_feedback" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "allocationId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roommate_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "roommate_group_members_groupId_idx" ON "roommate_group_members"("groupId");

-- CreateIndex
CREATE INDEX "roommate_requests_toId_status_idx" ON "roommate_requests"("toId", "status");

-- CreateIndex
CREATE INDEX "roommate_requests_fromId_status_idx" ON "roommate_requests"("fromId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "roommate_feedback_userId_allocationId_key" ON "roommate_feedback"("userId", "allocationId");

-- AddForeignKey
ALTER TABLE "lifestyle_profiles" ADD CONSTRAINT "lifestyle_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_group_members" ADD CONSTRAINT "roommate_group_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_group_members" ADD CONSTRAINT "roommate_group_members_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "roommate_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_requests" ADD CONSTRAINT "roommate_requests_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_requests" ADD CONSTRAINT "roommate_requests_toId_fkey" FOREIGN KEY ("toId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_feedback" ADD CONSTRAINT "roommate_feedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_feedback" ADD CONSTRAINT "roommate_feedback_allocationId_fkey" FOREIGN KEY ("allocationId") REFERENCES "allocations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
