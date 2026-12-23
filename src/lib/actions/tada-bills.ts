"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  withPermission,
  checkRateLimit,
  audit,
  ActionResult,
} from "./wrapper";
import {
  tadaClaimCreateSchema,
  tadaClaimUpdateSchema,
  tadaClaimFilterSchema,
  tadaApprovalSchema,
  TadaClaimCreateInput,
  TadaClaimUpdateInput,
  TadaClaimFilterInput,
  TadaApprovalInput,
} from "@/lib/schemas/tada-bills";
import { z } from "zod";
import { buildTadaClaimWhere } from "@/lib/queries/tada-bills";
import {
  resolveTadaScope,
  withTadaScope,
  canAccessTadaClaim,
  canEditTadaClaim,
  canApproveTadaClaim,
  isTadaAdmin,
  requireLinkedStaff,
  notifyTadaApprover,
} from "@/lib/tada-visibility";

// Routing must never roll back a successful submit; a delivery failure is
// surfaced as a warning instead.
async function routeToApprover(claimId: string): Promise<string | undefined> {
  try {
    return (await notifyTadaApprover(claimId)).warning;
  } catch (error) {
    console.error("[TADA] approver notification failed:", error);
    return "Claim submitted, but the approver notification could not be delivered.";
  }
}
import { TadaClaimStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";

// Claims an employee may still edit or delete: drafts, plus claims returned
// for correction. Once any approval stage has passed (or the claim is merely
// submitted/in-payment), the record is locked server-side — the UI hiding the
// button is not the only enforcement.
const TADA_EMPLOYEE_EDITABLE: TadaClaimStatus[] = [
  TadaClaimStatus.DRAFT,
  TadaClaimStatus.MANAGER_REJECTED,
  TadaClaimStatus.ACCOUNTS_QUERY,
];

// balanceAmount convention (existing): advance - approved-or-claimed.
// Positive = Refundable to Company; negative = Net Payable to Employee.
function balanceFor(
  advance: Prisma.Decimal | null | undefined,
  basis: Prisma.Decimal
): Prisma.Decimal | null {
  if (advance === null || advance === undefined) return null;
  return new Prisma.Decimal((Number(advance) - Number(basis)).toFixed(2));
}

function computeTotal(data: TadaClaimCreateInput): Prisma.Decimal {
  const total = Number(data.travelExpense) + Number(data.accommodationExp) +
    Number(data.foodExpense) + Number(data.localConveyance) +
    Number(data.otherExpense);
  return new Prisma.Decimal(total.toFixed(2));
}

export async function createTadaClaim(
  input: TadaClaimCreateInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission("tadaBills", "create", async (user) => {
    const parsed = tadaClaimCreateSchema.parse(input);
    await checkRateLimit(user.id);

    // Non-admins may only file claims for their own linked Staff record —
    // any client-supplied staffId is ignored.
    const scope = await resolveTadaScope(user);
    if (scope) parsed.staffId = requireLinkedStaff(scope);

    const totalClaimAmount = computeTotal(parsed);
    let balanceAmount: Prisma.Decimal | null = null;
    if (parsed.advanceAmount) {
      balanceAmount = new Prisma.Decimal(
        (Number(parsed.advanceAmount) - Number(totalClaimAmount)).toFixed(2)
      );
    }

    const staffRecord = await prisma.staff.findUnique({
      where: { id: parsed.staffId },
      select: { reportingManagerId: true, isActive: true },
    });

    if (!staffRecord?.isActive) {
      throw new Error("Cannot create claim for an inactive staff member");
    }

    const claim = await prisma.tadaClaim.create({
      data: {
        ...parsed,
        totalClaimAmount,
        adjustedAmount: parsed.advanceAmount ? new Prisma.Decimal("0.00") : null,
        balanceAmount,
        // New claims always start as drafts — the employee reviews and
        // explicitly submits via submitTadaClaim, which performs the
        // manager auto-route.
        status: TadaClaimStatus.DRAFT,
      },
    });

    await audit(user.id, "create", "TadaClaim", claim.id, {
      staffId: parsed.staffId,
      totalClaimAmount: totalClaimAmount.toString(),
      autoRouted: false,
    });

    revalidatePath("/dashboard/tada-bills");
    return { id: claim.id };
  });
}

// Step 2 of the create flow: a saved DRAFT is explicitly submitted into
// the approval queue. Only DRAFT claims may be submitted — claims in any
// later stage stay untouched. The manager auto-route that previously ran
// at create time now runs here so drafts never reach approvers.
export async function submitTadaClaim(
  id: string
): Promise<ActionResult<{ id: string; status: string; warning?: string }>> {
  return withPermission("tadaBills", "create", async (user) => {
    if (!z.string().cuid().safeParse(id).success) {
      throw new Error("Invalid claim id");
    }
    await checkRateLimit(user.id);

    const existing = await prisma.tadaClaim.findUnique({
      where: { id },
      select: {
        status: true,
        staffId: true,
        staff: { select: { reportingManagerId: true } },
      },
    });
    if (!existing || !canEditTadaClaim(await resolveTadaScope(user), existing)) {
      throw new Error("TADA claim not found");
    }
    if (existing.status !== TadaClaimStatus.DRAFT) {
      throw new Error(
        `Only draft claims can be submitted — this claim is currently ` +
        `${existing.status.replace(/_/g, " ")}.`
      );
    }

    const claim = await prisma.tadaClaim.update({
      where: { id },
      data: { status: TadaClaimStatus.SUBMITTED },
    });

    // Auto-route to reporting manager
    if (existing.staff?.reportingManagerId) {
      await prisma.forwardRecord.create({
        data: {
          entityType: "TADA_CLAIM",
          entityId: claim.id,
          toStaffId: existing.staff.reportingManagerId,
          fromUserId: user.id,
          remarks: "Auto-routed to reporting manager",
          status: "PENDING",
        },
      });
    }

    const warning = await routeToApprover(claim.id);

    await audit(user.id, "update", "TadaClaim", claim.id, {
      action: "submit",
      status: claim.status,
      reportingManagerId: existing.staff?.reportingManagerId ?? null,
      routingWarning: warning ?? null,
    });

    revalidatePath("/dashboard/tada-bills");
    return { id: claim.id, status: claim.status, warning };
  });
}

export async function updateTadaClaim(
  input: TadaClaimUpdateInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission("tadaBills", "update", async (user) => {
    const parsed = tadaClaimUpdateSchema.parse(input);
    const { id, ...data } = parsed as { id: string } & Record<string, unknown>;
    await checkRateLimit(user.id);

    const existing = await prisma.tadaClaim.findUnique({ where: { id } });
    const scope = await resolveTadaScope(user);
    if (!existing || !canEditTadaClaim(scope, existing)) {
      throw new Error("TADA claim not found");
    }
    if (!TADA_EMPLOYEE_EDITABLE.includes(existing.status)) {
      throw new Error(
        `This claim is ${existing.status.replace(/_/g, " ")} ` +
        "and can no longer be edited."
      );
    }
    if (scope) data.staffId = requireLinkedStaff(scope);

    const expensesChanged =
      data.travelExpense || data.accommodationExp || data.foodExpense ||
      data.localConveyance || data.otherExpense;
    if (expensesChanged) {
      const travel = data.travelExpense as Prisma.Decimal ?? existing.travelExpense;
      const accom = data.accommodationExp as Prisma.Decimal ?? existing.accommodationExp;
      const food = data.foodExpense as Prisma.Decimal ?? existing.foodExpense;
      const local = data.localConveyance as Prisma.Decimal ?? existing.localConveyance;
      const other = data.otherExpense as Prisma.Decimal ?? existing.otherExpense;
      data.totalClaimAmount = new Prisma.Decimal(
        (Number(travel) + Number(accom) + Number(food) +
          Number(local) + Number(other)).toFixed(2)
      );
    }

    // Balance tracks the latest basis (claimed amount pre-approval) whenever
    // the expense fields or the advance change.
    if (expensesChanged || data.advanceAmount !== undefined) {
      const advance = data.advanceAmount !== undefined
        ? (data.advanceAmount as Prisma.Decimal | null)
        : existing.advanceAmount;
      data.balanceAmount = balanceFor(
        advance,
        (data.totalClaimAmount as Prisma.Decimal) ?? existing.totalClaimAmount
      );
    }

    // Returned claims (manager reject or accounts query) go back to the
    // queue when the employee corrects and saves them — matching the
    // workbook's "Return to Employee" loop. Any amount an approver had
    // previously settled is discarded along with the correction.
    if (
      existing.status === "MANAGER_REJECTED" ||
      existing.status === "ACCOUNTS_QUERY"
    ) {
      data.status = "SUBMITTED";
      data.approvedAmount = null;
    }

    const claim = await prisma.tadaClaim.update({
      where: { id },
      data: data as never,
    });

    // A corrected returned claim re-enters the queue — route it again.
    if (data.status === "SUBMITTED") await routeToApprover(claim.id);

    await audit(user.id, "update", "TadaClaim", claim.id, {});

    revalidatePath("/dashboard/tada-bills");
    return { id: claim.id };
  });
}

export async function deleteTadaClaim(
  id: string
): Promise<ActionResult<{ id: string }>> {
  return withPermission("tadaBills", "delete", async (user) => {
    const existing = await prisma.tadaClaim.findUnique({
      where: { id },
      select: { staffId: true, status: true },
    });
    if (!existing || !canEditTadaClaim(await resolveTadaScope(user), existing)) {
      throw new Error("TADA claim not found");
    }
    // Approved-or-paid claims are financial records and can never be deleted.
    // Admins may additionally remove a merely-submitted claim.
    const deletable = isTadaAdmin(user)
      ? [...TADA_EMPLOYEE_EDITABLE, TadaClaimStatus.SUBMITTED]
      : TADA_EMPLOYEE_EDITABLE;
    if (!deletable.includes(existing.status)) {
      throw new Error(
        `This claim is ${existing.status.replace(/_/g, " ")} ` +
        "and can no longer be deleted."
      );
    }
    await prisma.tadaClaim.delete({ where: { id } });

    await audit(user.id, "delete", "TadaClaim", id, {});

    revalidatePath("/dashboard/tada-bills");
    return { id };
  });
}

export async function getTadaClaims(
  filter?: TadaClaimFilterInput,
  page = 1,
  pageSize = 25
): Promise<ActionResult<{ rows: unknown[]; total: number }>> {
  return withPermission("tadaBills", "read", async (user) => {
    const parsed = filter ? tadaClaimFilterSchema.parse(filter) : undefined;
    const where = withTadaScope(buildTadaClaimWhere(parsed), await resolveTadaScope(user));

    const [rows, total] = await Promise.all([
      prisma.tadaClaim.findMany({
        where,
        include: {
          staff: { select: { id: true, name: true, email: true, designation: true, employeeCode: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.tadaClaim.count({ where }),
    ]);

    return { rows, total };
  });
}

export async function getTadaClaimById(
  id: string
): Promise<ActionResult<unknown>> {
  return withPermission("tadaBills", "read", async (user) => {
    const claim = await prisma.tadaClaim.findUnique({
      where: { id },
      include: {
        staff: true,
      },
    });
    if (!claim || !canAccessTadaClaim(await resolveTadaScope(user), claim)) {
      throw new Error("TADA claim not found");
    }
    return claim;
  });
}

// Workbook flowchart: Employee -> Submit -> Manager review ->
// Accounts verification -> Payment approval -> Paid.
// Every action is allowed only from its required current status —
// a claim can never skip a stage (e.g. a SUBMITTED claim cannot be
// marked PAID).
const TADA_STAGE_GATE: Record<string, TadaClaimStatus> = {
  manager_approve: TadaClaimStatus.SUBMITTED,
  manager_reject: TadaClaimStatus.SUBMITTED,
  accounts_verify: TadaClaimStatus.MANAGER_APPROVED,
  accounts_query: TadaClaimStatus.MANAGER_APPROVED,
  finance_approve: TadaClaimStatus.ACCOUNTS_VERIFIED,
  mark_paid: TadaClaimStatus.FINANCE_APPROVED,
};

export async function processTadaApproval(
  input: TadaApprovalInput
): Promise<ActionResult<{ id: string; status: string }>> {
  try {
    const { requireAuth } = await import("@/lib/authz");
    const user = await requireAuth();

    const parsed = tadaApprovalSchema.parse(input);
    const expectedStatus = TADA_STAGE_GATE[parsed.action];

    const existing = await prisma.tadaClaim.findUnique({
      where: { id: parsed.id },
      select: {
        status: true,
        staffId: true,
        totalClaimAmount: true,
        advanceAmount: true,
        approvedAmount: true,
        staff: { select: { reportingManagerId: true } },
      },
    });
    if (!existing) return { success: false, error: "TADA claim not found" };

    const isManagerAction =
      parsed.action === "manager_approve" || parsed.action === "manager_reject";

    // Authorization — manager stage: ADMIN, or the claimant's assigned
    // reporting manager (never self-approval). Accounts / finance / payment
    // stages stay ADMIN-only (no dedicated accounts role exists).
    let authorized = user.role === "ADMIN";
    if (!authorized && isManagerAction) {
      authorized = canApproveTadaClaim(await resolveTadaScope(user), {
        staffId: existing.staffId,
        reportingManagerId: existing.staff.reportingManagerId,
      });
    }
    if (!authorized) {
      return {
        success: false,
        error:
          "You are not authorized to perform this approval stage " +
          "on this claim.",
      };
    }

    // Stage gate — status must match the action's required current state.
    if (existing.status !== expectedStatus) {
      return {
        success: false,
        error:
          `This claim is currently ${existing.status.replace(/_/g, " ")} ` +
          `and cannot be processed with this action. Claims must move ` +
          `through each approval stage in order.`,
      };
    }

    const now = new Date();
    let status: TadaClaimStatus = TadaClaimStatus.DRAFT;
    const data: Record<string, unknown> = {};

    // Approving actions settle the payable amount: full claim by default,
    // optionally reduced by the approver (never below 0 or above claimed).
    // A reject or query returns the claim to the employee, so the settled
    // amount is discarded and the balance reverts to the claimed basis.
    const settlesAmount =
      parsed.action === "manager_approve" ||
      parsed.action === "accounts_verify" ||
      parsed.action === "finance_approve";
    const returnsToEmployee =
      parsed.action === "manager_reject" || parsed.action === "accounts_query";
    if (settlesAmount) {
      const approved = new Prisma.Decimal(
        Number(
          parsed.approvedAmount ??
            existing.approvedAmount ??
            existing.totalClaimAmount
        ).toFixed(2)
      );
      if (
        Number(approved) < 0 ||
        Number(approved) > Number(existing.totalClaimAmount)
      ) {
        return {
          success: false,
          error:
            `Approved amount must be between ₹0.00 and the claimed ` +
            `₹${Number(existing.totalClaimAmount).toFixed(2)}.`,
        };
      }
      data.approvedAmount = approved;
      data.balanceAmount = balanceFor(existing.advanceAmount, approved);
    } else if (returnsToEmployee) {
      data.approvedAmount = null;
      data.balanceAmount = balanceFor(
        existing.advanceAmount,
        existing.totalClaimAmount
      );
    }

    switch (parsed.action) {
      case "manager_approve":
        status = TadaClaimStatus.MANAGER_APPROVED;
        data.managerRemarks = parsed.remarks;
        data.managerApprovedAt = now;
        data.managerApprovedById = user.id;
        break;
      case "manager_reject":
        status = TadaClaimStatus.MANAGER_REJECTED;
        data.rejectedReason = parsed.remarks;
        data.managerApprovedAt = now;
        data.managerApprovedById = user.id;
        break;
      case "accounts_verify":
        status = TadaClaimStatus.ACCOUNTS_VERIFIED;
        data.accountsRemarks = parsed.remarks;
        data.accountsVerifiedAt = now;
        data.accountsVerifiedById = user.id;
        break;
      case "accounts_query":
        status = TadaClaimStatus.ACCOUNTS_QUERY;
        data.accountsRemarks = parsed.remarks;
        data.accountsVerifiedAt = now;
        data.accountsVerifiedById = user.id;
        break;
      case "finance_approve":
        status = TadaClaimStatus.FINANCE_APPROVED;
        data.financeApprovedAt = now;
        data.financeApprovedById = user.id;
        break;
      case "mark_paid":
        status = TadaClaimStatus.PAID;
        data.paidAt = now;
        data.paymentMode = parsed.paymentMode;
        break;
    }

    const claim = await prisma.tadaClaim.update({
      where: { id: parsed.id },
      data: { status, ...data },
    });

    await audit(user.id, "approve", "TadaClaim", claim.id, {
      action: parsed.action,
      status,
      approvedAmount: claim.approvedAmount?.toString() ?? null,
    });

    revalidatePath("/dashboard/tada-bills");
    return { success: true, data: { id: claim.id, status: claim.status } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return { success: false, error: message };
  }
}
