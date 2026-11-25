import { Decimal } from "@prisma/client/runtime/library";
import {
  ContractorBill,
  ContractorBillAttachment,
  DueBillStatus,
  Project,
  Client,
  Region,
} from "@prisma/client";

export type ContractorBillListRow = ContractorBill & {
  attachments: ContractorBillAttachment[];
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
