-- CR Batch 3 Points 17, 18 & 23: Total Bill Amount on Agency + Consultancy Bills
ALTER TABLE "DueBill" ADD COLUMN "totalBillAmount" DECIMAL(19,2);
ALTER TABLE "ContractorBill" ADD COLUMN "totalBillAmount" DECIMAL(19,2);
