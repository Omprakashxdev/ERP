import { Decimal } from "@prisma/client/runtime/library";
import { Tender, TenderStatus } from "@prisma/client";

export type TenderListRow = Tender;

export type TenderWithComputed = TenderListRow & {
  client?: { id: string; name: string; abbreviation: string | null } | null;
  totalTenderFees: Decimal;
  totalEmd: Decimal;
  lowestQuotedAmount: Decimal | null;
};

export { TenderStatus };
