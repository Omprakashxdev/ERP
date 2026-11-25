"use server";

import { revalidatePath } from "next/cache";
import { Decimal } from "@prisma/client/runtime/library";
import { DueBillStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  contractorBillCreateSchema,
  contractorBillUpdateSchema,
  contractorBillFilterSchema,
  ContractorBillCreateInput,
  ContractorBillUpdateInput,
  ContractorBillFilterInput,
} from "@/lib/schemas/contractor-bill";
import { buildContractorBillsWhere } from "@/lib/queries/contractor-bills";
import {
  withPermission,
  checkRateLimit,
  audit,
  sanitizeForAudit,
  ActionResult,
} from "./wrapper";

function computeBillAmounts(
  grossAmount: Decimal,
  sgst: Decimal,
  cgst: Decimal,
  igst: Decimal,
  chequeAmount: Decimal,
  sd: Decimal,
  itTds: Decimal
) {
  const billAmount = new Decimal(grossAmount.toString())
    .plus(sgst.toString())
    .plus(cgst.toString())
    .plus(igst.toString());
  const receivedAmount = new Decimal(chequeAmount.toString())
    .plus(sd.toString())
    .plus(itTds.toString());
  return { billAmount, receivedAmount };
}

function computeStatus(
  billAmount: Decimal,
  receivedAmount: Decimal,
  explicitStatus?: DueBillStatus
): DueBillStatus {
  if (explicitStatus && explicitStatus !== DueBillStatus.PENDING) {
    return explicitStatus;
  }
  if (receivedAmount.greaterThanOrEqualTo(billAmount) && billAmount.greaterThan(0)) {
    return DueBillStatus.PAID;
  }
  if (receivedAmount.greaterThan(0)) {
    return DueBillStatus.PARTIAL;
  }
  return DueBillStatus.PENDING;
}

// FF-01C: Automatic sync to FundFlow.feeReceived disabled.
// chequeAmount is recorded cheque value, not verified cash.
// Historical FundFlow.feeReceived values are preserved.
// Use FF-01A/FF-01B reconciliation for read-only cheque and settlement totals.
export async function syncFundFlowFeeReceived(_projectId: string): Promise<void> {
  // no-op — unverified automatic writes to feeReceived are unsafe
}

export async function createContractorBill(
  input: ContractorBillCreateInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission("contractorBills", "create", async (user) => {
    const parsed = contractorBillCreateSchema.parse(input);
    await checkRateLimit(user.id);

    const { billAmount, receivedAmount } = computeBillAmounts(
      parsed.grossAmount ?? new Decimal(0),
      parsed.sgst ?? new Decimal(0),
      parsed.cgst ?? new Decimal(0),
      parsed.igst ?? new Decimal(0),
      parsed.chequeAmount,
      parsed.sd,
      parsed.itTds
    );
    const status = computeStatus(billAmount, receivedAmount, parsed.status);

    const contractorBill = await prisma.contractorBill.create({
      data: {
        projectId: parsed.projectId,
        scheme: parsed.scheme,
        raBillNumber: parsed.raBillNumber,
        grossAmount: parsed.grossAmount ?? new Decimal(0),
        sgst: parsed.sgst ?? new Decimal(0),
        cgst: parsed.cgst ?? new Decimal(0),
        igst: parsed.igst ?? new Decimal(0),
        billAmount,
        chequeAmount: parsed.chequeAmount,
        sd: parsed.sd,
        itTds: parsed.itTds,
        receivedAmount,
        totalBillAmount: parsed.totalBillAmount ?? null,
        billDate: parsed.billDate,
        receiveDate: parsed.receiveDate,
        status,
        remarks: parsed.remarks,
      },
    });

    await audit(user.id, "create", "ContractorBill", contractorBill.id, {
      input: await sanitizeForAudit(parsed as Record<string, unknown>),
    });

    revalidatePath("/dashboard/contractor-bills");
    revalidatePath("/dashboard/fund-flow");
    return { id: contractorBill.id };
  });
}

export async function updateContractorBill(
  input: ContractorBillUpdateInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission("contractorBills", "update", async (user) => {
    const parsed = contractorBillUpdateSchema.parse(input);
    const { id } = parsed;
    // contractorBillUpdateSchema derives via .partial(), but Zod keeps
    // .default() values (money fields → 0.00) — absent keys would be spread
    // into the update and clobber stored values. Keep only sent keys.
    const data: Partial<Omit<typeof parsed, "id">> = {};
    for (const k of Object.keys(input as Record<string, unknown>)) {
      const key = k as keyof typeof data;
      if (
        (key as string) !== "id" &&
        parsed[key as keyof typeof parsed] !== undefined
      ) {
        (data as Record<string, unknown>)[key] =
          parsed[key as keyof typeof parsed];
      }
    }
    await checkRateLimit(user.id);

    const existing = await prisma.contractorBill.findUnique({ where: { id } });
    if (!existing) {
      throw new Error("Consultancy bill not found");
    }

    const grossAmount = data.grossAmount ?? existing.grossAmount;
    const sgst = data.sgst ?? existing.sgst;
    const cgst = data.cgst ?? existing.cgst;
    const igst = data.igst ?? existing.igst;
    const chequeAmount = data.chequeAmount ?? existing.chequeAmount;
    const sd = data.sd ?? existing.sd;
    const itTds = data.itTds ?? existing.itTds;

    const { billAmount, receivedAmount } = computeBillAmounts(
      grossAmount,
      sgst,
      cgst,
      igst,
      chequeAmount,
      sd,
      itTds
    );
    const status = computeStatus(
      billAmount,
      receivedAmount,
      data.status ?? existing.status
    );

    const contractorBill = await prisma.contractorBill.update({
      where: { id },
      data: {
        ...data,
        billAmount,
        receivedAmount,
        status,
      },
    });

    await audit(user.id, "update", "ContractorBill", contractorBill.id, {
      input: await sanitizeForAudit(parsed as Record<string, unknown>),
    });

    revalidatePath("/dashboard/contractor-bills");
    revalidatePath("/dashboard/fund-flow");
    return { id: contractorBill.id };
  });
}

export async function deleteContractorBill(
  id: string
): Promise<ActionResult<{ id: string }>> {
  return withPermission("contractorBills", "delete", async (user) => {
    await checkRateLimit(user.id);

    const contractorBill = await prisma.contractorBill.delete({ where: { id } });

    await audit(user.id, "delete", "ContractorBill", contractorBill.id, {});

    revalidatePath("/dashboard/contractor-bills");
    revalidatePath("/dashboard/fund-flow");
    return { id: contractorBill.id };
  });
}

export async function getContractorBills(
  filter?: ContractorBillFilterInput,
  page = 1,
  pageSize = 25
): Promise<ActionResult<{ rows: unknown[]; total: number }>> {
  return withPermission("contractorBills", "read", async () => {
    const parsed = filter ? contractorBillFilterSchema.parse(filter) : undefined;
    const where = buildContractorBillsWhere(parsed);

    const [rows, total] = await Promise.all([
      prisma.contractorBill.findMany({
        where,
        include: {
          project: {
            include: {
              client: true,
              region: true,
            },
          },
          attachments: true,
        },
        orderBy: { billDate: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.contractorBill.count({ where }),
    ]);

    const computedRows = rows.map((contractorBill) => {
      const pendingAmount = new Decimal(contractorBill.billAmount.toString()).minus(
        contractorBill.receivedAmount.toString()
      );
      const computedStatus = computeStatus(
        contractorBill.billAmount,
        contractorBill.receivedAmount,
        contractorBill.status
      );
      return {
        ...contractorBill,
        pendingAmount,
        computedStatus,
      };
    });

    return { rows: computedRows, total };
  });
}

export async function getContractorBillById(
  id: string
): Promise<ActionResult<unknown | null>> {
  return withPermission("contractorBills", "read", async () => {
    const contractorBill = await prisma.contractorBill.findUnique({
      where: { id },
      include: {
        project: {
          include: {
            client: true,
            region: true,
          },
        },
        attachments: true,
      },
    });

    if (!contractorBill) return null;

    const pendingAmount = new Decimal(contractorBill.billAmount.toString()).minus(
      contractorBill.receivedAmount.toString()
    );
    const computedStatus = computeStatus(
      contractorBill.billAmount,
      contractorBill.receivedAmount,
      contractorBill.status
    );

    return { ...contractorBill, pendingAmount, computedStatus };
  });
}

export async function getContractorBillsSummary(
  filter?: ContractorBillFilterInput
): Promise<ActionResult<unknown[]>> {
  return withPermission("contractorBills", "read", async () => {
    const parsed = filter ? contractorBillFilterSchema.parse(filter) : undefined;
    const where = buildContractorBillsWhere(parsed);

    const bills = await prisma.contractorBill.findMany({
      where,
      include: {
        project: {
          include: {
            client: true,
          },
        },
      },
      orderBy: { billDate: "desc" },
    });

    // Group by client
    const grouped = new Map<string, {
      clientId: string;
      clientName: string;
      bills: Array<{
        id: string;
        scheme: string;
        grossAmount: Decimal;
        sgst: Decimal;
        cgst: Decimal;
        billAmount: Decimal;
        receivedAmount: Decimal;
        chequeAmount: Decimal;
        sd: Decimal;
        itTds: Decimal;
        billDate: Date | null;
        receiveDate: Date | null;
        status: string;
        remarks: string | null;
      }>;
      totals: {
        grossAmount: Decimal;
        billAmount: Decimal;
        receivedAmount: Decimal;
        chequeAmount: Decimal;
        sd: Decimal;
        itTds: Decimal;
      };
    }>();

    for (const bill of bills) {
      const clientId = bill.project?.client?.id ?? "unknown";
      const clientName = bill.project?.client?.name ?? "Unknown Client";

      if (!grouped.has(clientId)) {
        grouped.set(clientId, {
          clientId,
          clientName,
          bills: [],
          totals: {
            grossAmount: new Decimal(0),
            billAmount: new Decimal(0),
            receivedAmount: new Decimal(0),
            chequeAmount: new Decimal(0),
            sd: new Decimal(0),
            itTds: new Decimal(0),
          },
        });
      }

      const group = grouped.get(clientId)!;
      group.bills.push({
        id: bill.id,
        scheme: bill.scheme,
        grossAmount: bill.grossAmount,
        sgst: bill.sgst,
        cgst: bill.cgst,
        billAmount: bill.billAmount,
        receivedAmount: bill.receivedAmount,
        chequeAmount: bill.chequeAmount,
        sd: bill.sd,
        itTds: bill.itTds,
        billDate: bill.billDate,
        receiveDate: bill.receiveDate,
        status: bill.status,
        remarks: bill.remarks,
      });

      group.totals.grossAmount = group.totals.grossAmount.plus(bill.grossAmount);
      group.totals.billAmount = group.totals.billAmount.plus(bill.billAmount);
      group.totals.receivedAmount = group.totals.receivedAmount.plus(bill.receivedAmount);
      group.totals.chequeAmount = group.totals.chequeAmount.plus(bill.chequeAmount);
      group.totals.sd = group.totals.sd.plus(bill.sd);
      group.totals.itTds = group.totals.itTds.plus(bill.itTds);
    }

    return Array.from(grouped.values());
  });
}

export async function getContractorBillProjectAmounts(): Promise<
  ActionResult<
    {
      id: string;
      projectId: string;
      totalBillAmount: unknown;
      billAmount: unknown;
    }[]
  >
> {
  return withPermission("contractorBills", "read", async () =>
    prisma.contractorBill.findMany({
      select: {
        id: true,
        projectId: true,
        totalBillAmount: true,
        billAmount: true,
      },
    })
  );
}
