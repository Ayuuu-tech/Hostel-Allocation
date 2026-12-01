-- CreateTable
CREATE TABLE "complaint_updates" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "message" TEXT,
    "fromStatus" "ComplaintStatus",
    "toStatus" "ComplaintStatus",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaint_updates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "complaint_updates_ticketId_createdAt_idx" ON "complaint_updates"("ticketId", "createdAt");

-- AddForeignKey
ALTER TABLE "complaint_updates" ADD CONSTRAINT "complaint_updates_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "complaint_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_updates" ADD CONSTRAINT "complaint_updates_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An update must say something: a message, a status change, or both.
ALTER TABLE "complaint_updates"
  ADD CONSTRAINT "complaint_update_not_empty" CHECK ("message" IS NOT NULL OR "toStatus" IS NOT NULL);
