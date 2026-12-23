-- Additive: Amount Approved (vs Amount Claimed) on TADA claims.
ALTER TABLE "TadaClaim" ADD COLUMN "approvedAmount" DECIMAL(19,2);

-- Backfill: claims already past the manager-approval stage were approved in
-- full historically, so approvedAmount = totalClaimAmount.
UPDATE "TadaClaim"
SET "approvedAmount" = "totalClaimAmount"
WHERE "status" IN ('MANAGER_APPROVED', 'ACCOUNTS_VERIFIED', 'FINANCE_APPROVED', 'PAID')
  AND "approvedAmount" IS NULL;

-- Recompute balanceAmount (advance - approved-or-claimed; positive = employee
-- refunds company) for every claim carrying an advance so historical rows stay
-- consistent with the new approval math.
UPDATE "TadaClaim"
SET "balanceAmount" = "advanceAmount" - COALESCE("approvedAmount", "totalClaimAmount")
WHERE "advanceAmount" IS NOT NULL;
