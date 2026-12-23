"use server";

import { generateText } from "ai";
import { getGroqChatModel } from "@/lib/ai/groq";
import { withPermission, checkRateLimit, ActionResult } from "./wrapper";
import { getUserModuleAccess, hasPermissionWithOverrides, requireAuth } from "@/lib/authz";
import { resolveTadaScope, withTadaScope } from "@/lib/tada-visibility";
import { prisma } from "@/lib/prisma";

async function checkAiAccess(role: string): Promise<boolean> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: "ai_allowed_roles" },
  });
  if (!setting) return true;
  return setting.value.split(",").includes(role);
}

export interface DashboardMetrics {
  projects?: { total: number; active: number; byStatus: Record<string, number> };
  dueBills?: {
    totalBilled: number;
    totalReceived: number;
    pendingCount: number;
    pendingAmount: number;
    overdueCount: number;
    largestPending: { projectName: string; amount: number; billDate: string }[];
  };
  tasks?: {
    open: number;
    overdue: number;
    highPriority: number;
    byStatus: Record<string, number>;
  };
  tadaClaims?: { pending: number; totalAmount: number };
  tenders?: {
    active: number;
    upcomingDeadlines: { name: string; biddingLastDate: string | null }[];
  };
  fundFlow?: {
    totalProjectCost: number;
    completedWorkAmt: number;
    feeReceived: number;
    /** Explicit label explaining that feeReceived is legacy and unverified. */
    feeReceivedLabel: string;
    topProjects: {
      name: string;
      cost: number;
      completed: number;
      /** Legacy FundFlow.feeReceived — unverified. */
      received: number;
      /** Label reminding that received is legacy and unverified. */
      receivedLabel: string;
    }[];
  };
  vehicles?: { active: number; insuranceExpiring: number };
  paymentSchedules?: {
    upcoming: { paymentType: string; amount: number; dueDate: string | null }[];
    overdue: number;
  };
  contractors?: { total: number; missingDocs: number };
}

export async function loadDashboardMetrics(): Promise<DashboardMetrics> {
  // Exported from a "use server" module, so the TADA scope is derived from the
  // session here rather than accepted as a (client-forgeable) argument. A
  // missing session yields a deny-all scope.
  const sessionUser = await requireAuth();
  const tadaScope = sessionUser
    ? await resolveTadaScope(sessionUser)
    : { staffId: null, teamStaffIds: [] };

  // Batch-1 hardening: only query/include metrics for modules the user can
  // actually read (per-user overrides respected). Prisma promises are lazy —
  // a gated query that is never awaited never reaches the database.
  const moduleAccess = sessionUser
    ? await getUserModuleAccess(sessionUser.id, sessionUser.role)
    : {};
  const canRead = (resource: string) =>
    (moduleAccess[resource] ?? []).includes("read");
  const gated = <T>(resource: string, query: Promise<T>, empty: T): Promise<T> =>
    canRead(resource) ? query : Promise.resolve(empty);
  const now = new Date();
  const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    projectCount,
    activeProjects,
    projectStatusCounts,
    dueBillsPendingAgg,
    dueBillsTotalAgg,
    dueBillsReceivedAgg,
    overdueBillsCount,
    largestPendingBills,
    openTasks,
    overdueTasks,
    taskStatusCounts,
    highPriorityTasks,
    pendingTadaClaims,
    tadaTotalAmount,
    activeTenders,
    upcomingTenderDeadlines,
    fundFlows,
    activeVehicles,
    expiringInsuranceVehicles,
    upcomingPayments,
    overduePayments,
    contractorsCount,
    contractorsMissingDocs,
  ] = await Promise.all([
    gated("projectManagement", prisma.project.count(), 0),
    gated("projectManagement", prisma.project.count({ where: { status: "ACTIVE" } }), 0),
    gated("projectManagement", prisma.project.groupBy({ by: ["status"], _count: true }), []),
    gated("dueBills", prisma.dueBill.aggregate({
      _sum: { billAmount: true, receivedAmount: true },
      where: { status: { in: ["PENDING", "PARTIAL"] } },
    }), { _sum: { billAmount: null, receivedAmount: null } }),
    gated("dueBills", prisma.dueBill.aggregate({ _sum: { billAmount: true } }), { _sum: { billAmount: null } }),
    gated("dueBills", prisma.dueBill.aggregate({ _sum: { receivedAmount: true } }), { _sum: { receivedAmount: null } }),
    gated("dueBills", prisma.dueBill.count({
      where: {
        status: { in: ["PENDING", "PARTIAL"] },
        billDate: { lt: thirtyDaysAgo },
      },
    }), 0),
    gated("dueBills", prisma.dueBill.findMany({
      where: { status: { in: ["PENDING", "PARTIAL"] } },
      include: { project: { select: { name: true } } },
      orderBy: { billAmount: "desc" },
      take: 5,
    }), []),
    gated("taskManagement", prisma.task.count({ where: { status: { in: ["OPEN", "IN_PROGRESS", "PENDING_REVIEW", "ON_HOLD"] } } }), 0),
    gated("taskManagement", prisma.task.count({
      where: {
        status: { in: ["OPEN", "IN_PROGRESS", "PENDING_REVIEW", "ON_HOLD"] },
        dueDate: { lt: now },
      },
    }), 0),
    gated("taskManagement", prisma.task.groupBy({ by: ["status"], _count: true }), []),
    gated("taskManagement", prisma.task.count({ where: { priority: "HIGH", status: { in: ["OPEN", "IN_PROGRESS"] } } }), 0),
    gated("tadaBills", prisma.tadaClaim.count({ where: withTadaScope({ status: { in: ["DRAFT", "SUBMITTED", "MANAGER_APPROVED", "ACCOUNTS_VERIFIED", "FINANCE_APPROVED"] } }, tadaScope) }), 0),
    gated("tadaBills", prisma.tadaClaim.findMany({
      where: withTadaScope({ status: { in: ["DRAFT", "SUBMITTED", "MANAGER_APPROVED", "ACCOUNTS_VERIFIED", "FINANCE_APPROVED"] } }, tadaScope),
      select: { totalClaimAmount: true, approvedAmount: true },
    }), [] as { totalClaimAmount: unknown; approvedAmount: unknown }[]),
    gated("tenders", prisma.tender.count({ where: { status: { in: ["UNDER_PREPARATION", "SUBMITTED", "UNDER_EVALUATION"] } } }), 0),
    gated("tenders", prisma.tender.findMany({
      where: {
        status: { in: ["UNDER_PREPARATION", "SUBMITTED", "UNDER_EVALUATION"] },
        biddingLastDate: { gte: now, lte: thirtyDaysFromNow },
      },
      select: { name: true, biddingLastDate: true },
      take: 5,
      orderBy: { biddingLastDate: "asc" },
    }), []),
    gated("fundFlow", prisma.fundFlow.findMany({
      include: { project: { select: { name: true } } },
      take: 10,
    }), []),
    gated("vehicleLogBook", prisma.vehicle.count({ where: { status: "ACTIVE" } }), 0),
    gated("vehicleLogBook", prisma.vehicle.count({
      where: {
        status: "ACTIVE",
        insuranceExpiryDate: { lte: thirtyDaysFromNow },
      },
    }), 0),
    gated("paymentSchedules", prisma.paymentSchedule.findMany({
      where: {
        status: { in: ["PENDING", "OVERDUE"] },
        dueDate: { gte: now, lte: thirtyDaysFromNow },
      },
      orderBy: { dueDate: "asc" },
      take: 5,
    }), []),
    gated("paymentSchedules", prisma.paymentSchedule.count({
      where: {
        status: { in: ["PENDING", "OVERDUE"] },
        dueDate: { lt: now },
      },
    }), 0),
    gated("contractors", prisma.contractor.count(), 0),
    gated("contractors", prisma.contractor.count({
      where: {
        OR: [
          { workOrderCopyPath: null },
          { completionCertificatePath: null },
        ],
      },
    }), 0),
  ]);

  const projectStatusMap: Record<string, number> = {};
  projectStatusCounts.forEach((s) => { projectStatusMap[s.status] = s._count; });

  const taskStatusMap: Record<string, number> = {};
  taskStatusCounts.forEach((s) => { taskStatusMap[s.status] = s._count; });

  const legacyFeeReceivedLabel =
    "LEGACY — FundFlow.feeReceived is a legacy unverified field. Auto-sync from DueBills was disabled in FF-01C. This does NOT represent verified bank receipts or confirmed client payments.";

  const metrics: DashboardMetrics = {
    projects: {
      total: projectCount,
      active: activeProjects,
      byStatus: projectStatusMap,
    },
    dueBills: {
      totalBilled: Number(dueBillsTotalAgg._sum.billAmount ?? 0),
      totalReceived: Number(dueBillsReceivedAgg._sum.receivedAmount ?? 0),
      pendingCount: canRead("dueBills") ? await prisma.dueBill.count({ where: { status: { in: ["PENDING", "PARTIAL"] } } }) : 0,
      pendingAmount: Number(dueBillsPendingAgg._sum.billAmount ?? 0) - Number(dueBillsPendingAgg._sum.receivedAmount ?? 0),
      overdueCount: overdueBillsCount,
      largestPending: largestPendingBills.map((b) => ({
        projectName: b.project.name,
        amount: Number(b.billAmount) - Number(b.receivedAmount),
        billDate: b.billDate?.toISOString() ?? "",
      })),
    },
    tasks: {
      open: openTasks,
      overdue: overdueTasks,
      highPriority: highPriorityTasks,
      byStatus: taskStatusMap,
    },
    tadaClaims: {
      pending: pendingTadaClaims,
      totalAmount: tadaTotalAmount.reduce(
        (s, c) => s + Number(c.approvedAmount ?? c.totalClaimAmount),
        0
      ),
    },
    tenders: {
      active: activeTenders,
      upcomingDeadlines: upcomingTenderDeadlines.map((t) => ({
        name: t.name,
        biddingLastDate: t.biddingLastDate?.toISOString() ?? null,
      })),
    },
    fundFlow: {
      totalProjectCost: fundFlows.reduce((sum, f) => sum + Number(f.totalProjectCost), 0),
      completedWorkAmt: fundFlows.reduce((sum, f) => sum + Number(f.completedWorkAmt), 0),
      feeReceived: fundFlows.reduce((sum, f) => sum + Number(f.feeReceived), 0),
      feeReceivedLabel: legacyFeeReceivedLabel,
      topProjects: fundFlows.map((f) => ({
        name: f.project.name,
        cost: Number(f.totalProjectCost),
        completed: Number(f.completedWorkAmt),
        received: Number(f.feeReceived),
        receivedLabel: "Legacy unverified — see feeReceivedLabel",
      })),
    },
    vehicles: {
      active: activeVehicles,
      insuranceExpiring: expiringInsuranceVehicles,
    },
    paymentSchedules: {
      upcoming: upcomingPayments.map((p) => ({
        paymentType: p.paymentType ?? p.category,
        amount: Number(p.amount),
        dueDate: p.dueDate?.toISOString() ?? null,
      })),
      overdue: overduePayments,
    },
    contractors: {
      total: contractorsCount,
      missingDocs: contractorsMissingDocs,
    },
  };

  if (!canRead("projectManagement")) delete metrics.projects;
  if (!canRead("dueBills")) delete metrics.dueBills;
  if (!canRead("taskManagement")) delete metrics.tasks;
  if (!canRead("tadaBills")) delete metrics.tadaClaims;
  if (!canRead("tenders")) delete metrics.tenders;
  if (!canRead("fundFlow")) delete metrics.fundFlow;
  if (!canRead("vehicleLogBook")) delete metrics.vehicles;
  if (!canRead("paymentSchedules")) delete metrics.paymentSchedules;
  if (!canRead("contractors")) delete metrics.contractors;
  return metrics;
}

const dashboardSystemPrompt = `You are an AI executive assistant for an infrastructure consultancy ERP system.
You analyze a snapshot of key business metrics across ALL modules and produce a concise executive summary.

Your response MUST be structured as follows:

## Priority Actions
List 3-5 most urgent items that need immediate attention. Format each as:
- **[SEVERITY]**: **Description with key figures bolded**

## Financial Health
2-3 sentences on overall financial position. **Bold all monetary amounts, percentages, and counts.**

## Operational Risks
2-3 bullet points on operational risks. **Bold all numbers, counts, and deadlines.**

## Recommendations
2-3 actionable recommendations. **Bold the action verb and key metric in each.**

Rules:
- All monetary values are in Indian Rupees (INR). Format with commas (e.g., ₹12,34,567).
- Be concise and actionable. No fluff.
- If data is sparse or empty, acknowledge it and suggest what to prioritize.
- Do not make up data not present in the metrics.
- Use severity levels: CRITICAL, HIGH, MEDIUM, LOW.
- Focus on what a CEO/COO would care about: cash flow, deadlines, compliance, risks.
- ALWAYS bold important numbers, amounts, percentages, and severity labels using **double asterisks**.
- Format priority actions as: - **[CRITICAL]**: **₹29,50,000** pending for **GUDM Kutiyana** project

CRITICAL FINANCIAL DATA RULE:
- fundFlow.feeReceived and fundFlow.topProjects[].received are LEGACY UNVERIFIED figures derived from FundFlow.feeReceived. Automatic synchronization from DueBills was disabled (FF-01C). These do NOT represent verified bank receipts or confirmed client payments. When referencing these figures, ALWAYS label them as "legacy unverified" (e.g., "legacy unverified fee received of ₹X"). Do NOT present them as confirmed cash.
- The authoritative settlement data is in dueBills.totalReceived (sum of DueBill chequeAmount + SD + TDS).`;

export async function buildDashboardPrompt(metrics: DashboardMetrics): Promise<string> {
  return `Analyze the following ERP dashboard metrics and provide an executive summary.

Current date: ${new Date().toISOString()}

${JSON.stringify(metrics, null, 2)}`;
}

export async function generateDashboardSummary(): Promise<ActionResult<string>> {
  try {
    const user = await requireAuth();
    if (!(await hasPermissionWithOverrides(user.role, "reports", "read", user.id))) {
      return { success: false, error: "You don't have permission to view reports." };
    }

    const hasAiAccess = await checkAiAccess(user.role);
    if (!hasAiAccess) {
      return { success: false, error: "AI assistant access is restricted. Contact your administrator." };
    }

    const metrics = await loadDashboardMetrics();
    const userPrompt = await buildDashboardPrompt(metrics);

    const { text } = await generateText({
      model: getGroqChatModel(),
      system: dashboardSystemPrompt,
      prompt: userPrompt,
      temperature: 0.3,
    });

    return { success: true, data: text };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[AI Dashboard] generateDashboardSummary failed:", message);
    return { success: false, error: message };
  }
}
