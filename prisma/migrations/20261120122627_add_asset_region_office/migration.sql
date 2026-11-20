-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "office" TEXT,
ADD COLUMN     "regionId" TEXT;

-- CreateIndex
CREATE INDEX "Asset_regionId_idx" ON "Asset"("regionId");

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;
