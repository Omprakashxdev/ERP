-- CreateTable
CREATE TABLE "DueBillAttachment" (
    "id" TEXT NOT NULL,
    "dueBillId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DueBillAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DueBillAttachment_dueBillId_idx" ON "DueBillAttachment"("dueBillId");

-- AddForeignKey
ALTER TABLE "DueBillAttachment" ADD CONSTRAINT "DueBillAttachment_dueBillId_fkey" FOREIGN KEY ("dueBillId") REFERENCES "DueBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;
