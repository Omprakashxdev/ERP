-- AlterTable
ALTER TABLE "ProgressActivityTemplateItem" ADD COLUMN     "defaultCheckItems" JSONB;

-- AlterTable
ALTER TABLE "ProgressRoomActivity" ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "quantity" DECIMAL(12,2),
ADD COLUMN     "startDate" TIMESTAMP(3),
ADD COLUMN     "unit" TEXT;

-- CreateTable
CREATE TABLE "ProgressActivityCheckItem" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isChecked" BOOLEAN NOT NULL DEFAULT false,
    "checkedAt" TIMESTAMP(3),
    "checkedById" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgressActivityCheckItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProgressActivityCheckItem_activityId_sortOrder_idx" ON "ProgressActivityCheckItem"("activityId", "sortOrder");

-- AddForeignKey
ALTER TABLE "ProgressActivityCheckItem" ADD CONSTRAINT "ProgressActivityCheckItem_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "ProgressRoomActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressActivityCheckItem" ADD CONSTRAINT "ProgressActivityCheckItem_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
