-- AlterTable
ALTER TABLE "ProgressSite" ADD COLUMN     "serviceType" TEXT,
ADD COLUMN     "workType" TEXT;

-- AlterTable
ALTER TABLE "ProgressRoomActivity" ADD COLUMN     "editWindowAnchorAt" TIMESTAMP(3),
ADD COLUMN     "lastFieldUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "lastFieldUpdatedById" TEXT;

-- AlterTable
ALTER TABLE "ProgressSiteAssignment" ADD COLUMN     "accessRole" TEXT NOT NULL DEFAULT 'SITE_ENGINEER';

-- AddForeignKey
ALTER TABLE "ProgressRoomActivity" ADD CONSTRAINT "ProgressRoomActivity_lastFieldUpdatedById_fkey" FOREIGN KEY ("lastFieldUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

