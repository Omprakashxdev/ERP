-- AlterTable
ALTER TABLE "DueBill" ADD COLUMN     "raBillNumber" TEXT;

-- CreateIndex
CREATE INDEX "DueBill_projectId_raBillNumber_idx" ON "DueBill"("projectId", "raBillNumber");
