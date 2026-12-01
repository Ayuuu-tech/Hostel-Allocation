-- AlterTable
ALTER TABLE "allocations" ADD COLUMN     "batchId" UUID;

-- CreateTable
CREATE TABLE "allocation_batches" (
    "id" UUID NOT NULL,
    "createdById" UUID NOT NULL,
    "fileName" TEXT,
    "total" INTEGER NOT NULL,
    "allocated" INTEGER NOT NULL,
    "errors" INTEGER NOT NULL,
    "newAccounts" INTEGER NOT NULL DEFAULT 0,
    "rows" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneById" UUID,

    CONSTRAINT "allocation_batches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "allocation_batches_createdById_createdAt_idx" ON "allocation_batches"("createdById", "createdAt");

-- CreateIndex
CREATE INDEX "allocations_batchId_idx" ON "allocations"("batchId");

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "allocation_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_batches" ADD CONSTRAINT "allocation_batches_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_batches" ADD CONSTRAINT "allocation_batches_undoneById_fkey" FOREIGN KEY ("undoneById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
