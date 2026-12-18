-- CreateEnum
CREATE TYPE "ProgressVisualPlanLevel" AS ENUM ('SITE', 'WING', 'FLOOR', 'FLAT');

-- CreateEnum
CREATE TYPE "ProgressHotspotTargetType" AS ENUM ('WING', 'FLOOR', 'FLAT', 'ROOM');

-- CreateEnum
CREATE TYPE "ProgressHotspotShape" AS ENUM ('RECT', 'POLYGON');

-- NOTE: intentionally does NOT drop "Asset_responsiblePersonId_idx" —
-- same deliberate drift preservation as 20261027123143_progress_checklists.

-- AlterTable
ALTER TABLE "ProgressFlat" ADD COLUMN     "visualPlanId" TEXT;

-- AlterTable
ALTER TABLE "ProgressFloor" ADD COLUMN     "visualPlanId" TEXT;

-- AlterTable
ALTER TABLE "ProgressSite" ADD COLUMN     "visualPlanId" TEXT;

-- AlterTable
ALTER TABLE "ProgressWing" ADD COLUMN     "visualPlanId" TEXT;

-- CreateTable
CREATE TABLE "ProgressVisualPlan" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" "ProgressVisualPlanLevel" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgressVisualPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProgressPlanHotspot" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "targetType" "ProgressHotspotTargetType" NOT NULL,
    "wingId" TEXT,
    "floorId" TEXT,
    "flatId" TEXT,
    "roomId" TEXT,
    "shape" "ProgressHotspotShape" NOT NULL,
    "pointsText" TEXT NOT NULL,
    "labelX" DOUBLE PRECISION NOT NULL,
    "labelY" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgressPlanHotspot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProgressVisualPlan_storageKey_key" ON "ProgressVisualPlan"("storageKey");

-- CreateIndex
CREATE INDEX "ProgressVisualPlan_siteId_level_isActive_idx" ON "ProgressVisualPlan"("siteId", "level", "isActive");

-- CreateIndex
CREATE INDEX "ProgressVisualPlan_contentHash_idx" ON "ProgressVisualPlan"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "ProgressPlanHotspot_wingId_key" ON "ProgressPlanHotspot"("wingId");

-- CreateIndex
CREATE UNIQUE INDEX "ProgressPlanHotspot_floorId_key" ON "ProgressPlanHotspot"("floorId");

-- CreateIndex
CREATE UNIQUE INDEX "ProgressPlanHotspot_flatId_key" ON "ProgressPlanHotspot"("flatId");

-- CreateIndex
CREATE UNIQUE INDEX "ProgressPlanHotspot_roomId_key" ON "ProgressPlanHotspot"("roomId");

-- CreateIndex
CREATE INDEX "ProgressPlanHotspot_planId_idx" ON "ProgressPlanHotspot"("planId");

-- AddForeignKey
ALTER TABLE "ProgressSite" ADD CONSTRAINT "ProgressSite_visualPlanId_fkey" FOREIGN KEY ("visualPlanId") REFERENCES "ProgressVisualPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressWing" ADD CONSTRAINT "ProgressWing_visualPlanId_fkey" FOREIGN KEY ("visualPlanId") REFERENCES "ProgressVisualPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressFloor" ADD CONSTRAINT "ProgressFloor_visualPlanId_fkey" FOREIGN KEY ("visualPlanId") REFERENCES "ProgressVisualPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressFlat" ADD CONSTRAINT "ProgressFlat_visualPlanId_fkey" FOREIGN KEY ("visualPlanId") REFERENCES "ProgressVisualPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressVisualPlan" ADD CONSTRAINT "ProgressVisualPlan_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "ProgressSite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressVisualPlan" ADD CONSTRAINT "ProgressVisualPlan_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressPlanHotspot" ADD CONSTRAINT "ProgressPlanHotspot_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ProgressVisualPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressPlanHotspot" ADD CONSTRAINT "ProgressPlanHotspot_wingId_fkey" FOREIGN KEY ("wingId") REFERENCES "ProgressWing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressPlanHotspot" ADD CONSTRAINT "ProgressPlanHotspot_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES "ProgressFloor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressPlanHotspot" ADD CONSTRAINT "ProgressPlanHotspot_flatId_fkey" FOREIGN KEY ("flatId") REFERENCES "ProgressFlat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressPlanHotspot" ADD CONSTRAINT "ProgressPlanHotspot_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ProgressRoom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
