-- AlterTable
ALTER TABLE "InOutRegister" ADD COLUMN     "branchCodeId" TEXT;

-- CreateTable
CREATE TABLE "BranchCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BranchCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BranchCode_code_key" ON "BranchCode"("code");

-- CreateIndex
CREATE INDEX "BranchCode_name_idx" ON "BranchCode"("name");

-- CreateIndex
CREATE INDEX "InOutRegister_branchCodeId_idx" ON "InOutRegister"("branchCodeId");

-- AddForeignKey
ALTER TABLE "InOutRegister" ADD CONSTRAINT "InOutRegister_branchCodeId_fkey" FOREIGN KEY ("branchCodeId") REFERENCES "BranchCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
