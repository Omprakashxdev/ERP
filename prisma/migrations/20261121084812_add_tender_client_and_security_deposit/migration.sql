-- AlterTable
ALTER TABLE "Tender" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "securityDepositAmount" DECIMAL(19,2),
ADD COLUMN     "securityDepositAmountDate" TIMESTAMP(3),
ADD COLUMN     "securityDepositDate" TIMESTAMP(3),
ADD COLUMN     "securityDepositMode" TEXT;

-- CreateIndex
CREATE INDEX "Tender_clientId_idx" ON "Tender"("clientId");

-- AddForeignKey
ALTER TABLE "Tender" ADD CONSTRAINT "Tender_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
