-- CreateTable
CREATE TABLE "ContractorBill" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "scheme" TEXT NOT NULL,
    "raBillNumber" TEXT,
    "grossAmount" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "sgst" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "cgst" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "billAmount" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "chequeAmount" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "sd" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "itTds" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "receivedAmount" DECIMAL(19,2) NOT NULL DEFAULT 0.00,
    "billDate" TIMESTAMP(3),
    "receiveDate" TIMESTAMP(3),
    "status" "DueBillStatus" NOT NULL DEFAULT 'PENDING',
    "remarks" TEXT,
    "billCopyPath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContractorBill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContractorBill_projectId_idx" ON "ContractorBill"("projectId");

-- CreateIndex
CREATE INDEX "ContractorBill_projectId_raBillNumber_idx" ON "ContractorBill"("projectId", "raBillNumber");

-- CreateIndex
CREATE INDEX "ContractorBill_status_idx" ON "ContractorBill"("status");

-- CreateIndex
CREATE INDEX "ContractorBill_billDate_idx" ON "ContractorBill"("billDate");

-- AddForeignKey
ALTER TABLE "ContractorBill" ADD CONSTRAINT "ContractorBill_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
