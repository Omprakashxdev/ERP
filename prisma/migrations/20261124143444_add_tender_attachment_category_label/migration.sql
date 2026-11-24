-- AlterTable
ALTER TABLE "TenderAttachment" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'ATTACHMENT_COPY',
ADD COLUMN     "label" TEXT;

-- CreateIndex
CREATE INDEX "TenderAttachment_tenderId_category_idx" ON "TenderAttachment"("tenderId", "category");

