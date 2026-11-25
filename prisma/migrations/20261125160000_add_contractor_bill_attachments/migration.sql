-- CreateTable
CREATE TABLE "ContractorBillAttachment" (
    "id" TEXT NOT NULL,
    "contractorBillId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractorBillAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContractorBillAttachment_contractorBillId_idx" ON "ContractorBillAttachment"("contractorBillId");

-- AddForeignKey
ALTER TABLE "ContractorBillAttachment" ADD CONSTRAINT "ContractorBillAttachment_contractorBillId_fkey" FOREIGN KEY ("contractorBillId") REFERENCES "ContractorBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
