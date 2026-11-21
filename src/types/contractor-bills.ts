import { Decimal } from "@prisma/client/runtime/library";
import {
  ContractorBill,
  DueBillStatus,
  Project,
  Client,
  Region,
} from "@prisma/client";

export type ContractorBillListRow = ContractorBill & {
  project: Project & {
    client: Client;
    region: Region;
  };
};

export type ContractorBillWithComputed = ContractorBillListRow & {
  pendingAmount: Decimal;
  computedStatus: DueBillStatus;
};

export { DueBillStatus };
