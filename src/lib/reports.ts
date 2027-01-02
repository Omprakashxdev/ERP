import { prisma } from "@/lib/prisma";
import { scopeTadaArgs, type TadaScope } from "@/lib/tada-scope";
import { Prisma } from "@prisma/client";
import {
  computeAgeInDaysIST,
  formatDateIST,
  toInputDateIST,
  getTodayISTDateString,
} from "@/lib/date-utils";

export type ReportCategory =
  | "in-out-register"
  | "vehicle-log-book"
  | "assets"
  | "due-bills"
  | "contractor-bills"
  | "fund-flow"
  | "tenders"
  | "payment-schedules"
  | "wip"
  | "tada-bills"
  | "tasks";

export interface ReportDefinition {
  id: string;
  category: ReportCategory;
  title: string;
  description: string;
  groupBy?: string[];
}

export const REPORT_DEFINITIONS: ReportDefinition[] = [
  // In-Out Register
  {
    id: "inout-general",
    category: "in-out-register",
    title: "General Inward-Outward Register",
    description: "Client wise, date wise, age wise (15/20/25 days due), staff member wise",
    groupBy: ["client", "date", "age", "staff"],
  },
  {
    id: "inout-outward",
    category: "in-out-register",
    title: "Outward Register Report",
    description: "Outward dispatches: client wise, date wise, age wise, staff member wise, department wise",
    groupBy: ["client", "date", "age", "staff", "department"],
  },
  {
    id: "inout-pending-reply",
    category: "in-out-register",
    title: "Pending for Reply",
    description: "Client wise, date wise, age wise, staff member + department wise",
    groupBy: ["client", "date", "age", "staff", "department"],
  },

  // Vehicle Log Book
  {
    id: "vehicle-km",
    category: "vehicle-log-book",
    title: "Vehicle Travelling KM Report",
    description: "Date wise, month wise, purpose wise (GPH, Morbi Nagarpalika)",
    groupBy: ["date", "month", "purpose"],
  },
  {
    id: "vehicle-travelling",
    category: "vehicle-log-book",
    title: "Vehicle Travelling Report",
    description: "Person wise, KM wise, city wise",
    groupBy: ["person", "km", "city"],
  },
  {
    id: "vehicle-expense",
    category: "vehicle-log-book",
    title: "Vehicle Expense Report",
    description: "Fuel, maintenance, tax, insurance, PUC, service expense wise",
    groupBy: ["fuel", "maintenance", "tax", "insurance", "puc", "service"],
  },
  {
    id: "vehicle-reminder",
    category: "vehicle-log-book",
    title: "Vehicle Reminder Report",
    description: "Tax renewal, insurance renewal, PUC renewal reminders",
    groupBy: ["tax", "insurance", "puc"],
  },

  // Assets
  {
    id: "asset-category",
    category: "assets",
    title: "Property List – Category Wise",
    description: "Furniture, electronics, computer, consumable products + service reminders",
    groupBy: ["category"],
  },
  {
    id: "asset-age",
    category: "assets",
    title: "Property List – Age Wise",
    description: "Age of assets by category (e.g. furniture 1yr 4mo, electronics 2yr 3mo)",
    groupBy: ["age"],
  },
  {
    id: "asset-office",
    category: "assets",
    title: "Property List – Office Wise",
    description: "Office-wise breakdown by category (e.g. Madhapar > furniture 5, electronics 6)",
    groupBy: ["office"],
  },
  {
    id: "asset-warranty",
    category: "assets",
    title: "Property List – Warranty Wise",
    description: "Warranty remaining by category (e.g. electronics 3/6 months, computer 2/1 year)",
    groupBy: ["warranty"],
  },
  {
    id: "asset-assignee",
    category: "assets",
    title: "Property List – Assign to Person",
    description: "Person-wise asset assignment (e.g. N D Sata > furniture 1, electronics 2, computer 1)",
    groupBy: ["assignee"],
  },

  // Agency Bills
  {
    id: "duebills-summary",
    category: "due-bills",
    title: "Agency Bills Summary Report",
    description: "Client wise, project wise, division wise, region wise",
    groupBy: ["client", "project", "division", "region"],
  },
{
    id: "contractorbills-summary",
    category: "contractor-bills",
    title: "Consultancy Bills Summary Report",
    description: "Client wise, project wise, division wise, region wise",
    groupBy: ["client", "project", "division", "region"],
  },
  {
    id: "duebills-outstanding",
    category: "due-bills",
    title: "Outstanding Bills Report",
    description: "Aging wise: 0-30 days, 31-60 days, 61-90 days, above 90 days",
    groupBy: ["aging"],
  },
{
    id: "contractorbills-outstanding",
    category: "contractor-bills",
    title: "Outstanding Bills Report",
    description: "Aging wise: 0-30 days, 31-60 days, 61-90 days, above 90 days",
    groupBy: ["aging"],
  },
  {
    id: "duebills-submission",
    category: "due-bills",
    title: "Bill Submission Report",
    description: "Date wise, month wise, client wise, project wise",
    groupBy: ["date", "month", "client", "project"],
  },
{
    id: "contractorbills-submission",
    category: "contractor-bills",
    title: "Bill Submission Report",
    description: "Date wise, month wise, client wise, project wise",
    groupBy: ["date", "month", "client", "project"],
  },
  {
    id: "duebills-collection",
    category: "due-bills",
    title: "Bill Collection Report",
    description: "Received amount, pending amount, collection date wise",
    groupBy: ["date"],
  },
{
    id: "contractorbills-collection",
    category: "contractor-bills",
    title: "Bill Collection Report",
    description: "Received amount, pending amount, collection date wise",
    groupBy: ["date"],
  },
  {
    id: "duebills-client-outstanding",
    category: "due-bills",
    title: "Client Outstanding Report",
    description: "Client wise pending receivable amount",
    groupBy: ["client"],
  },
{
    id: "contractorbills-client-outstanding",
    category: "contractor-bills",
    title: "Client Outstanding Report",
    description: "Client wise pending receivable amount",
    groupBy: ["client"],
  },
  {
    id: "duebills-project-outstanding",
    category: "due-bills",
    title: "Project Outstanding Report",
    description: "Project wise pending receivable amount",
    groupBy: ["project"],
  },
{
    id: "contractorbills-project-outstanding",
    category: "contractor-bills",
    title: "Project Outstanding Report",
    description: "Project wise pending receivable amount",
    groupBy: ["project"],
  },
  {
    id: "duebills-division",
    category: "due-bills",
    title: "Division Wise Due Report",
    description: "Rajkot, Ahmedabad, Surat, Vadodara division wise",
    groupBy: ["division"],
  },
{
    id: "contractorbills-division",
    category: "contractor-bills",
    title: "Division Wise Due Report",
    description: "Rajkot, Ahmedabad, Surat, Vadodara division wise",
    groupBy: ["division"],
  },

  // Fund Flow
  {
    id: "fundflow-summary",
    category: "fund-flow",
    title: "Fund Flow Summary Report",
    description: "Month wise, quarter wise, year wise",
    groupBy: ["month", "quarter", "year"],
  },
  {
    id: "fundflow-region",
    category: "fund-flow",
    title: "Region Wise Fund Flow Report",
    description: "Region wise fund flow breakdown",
    groupBy: ["region"],
  },
  {
    id: "fundflow-project",
    category: "fund-flow",
    title: "Project Wise Fund Flow Report",
    description: "Project wise fund flow breakdown",
    groupBy: ["project"],
  },
  {
    id: "fundflow-department-expense",
    category: "fund-flow",
    title: "Department Wise Expense Report",
    description: "Department wise expense breakdown",
    groupBy: ["department"],
  },
  {
    id: "fundflow-monthly-cashflow",
    category: "fund-flow",
    title: "Monthly Cash Flow Report",
    description: "Monthly cash flow statement",
    groupBy: ["month"],
  },
  {
    id: "fundflow-quarterly-cashflow",
    category: "fund-flow",
    title: "Quarterly Cash Flow Report",
    description: "Quarterly cash flow statement",
    groupBy: ["quarter"],
  },
  {
    id: "fundflow-annual",
    category: "fund-flow",
    title: "Annual Cash Flow Report",
    description: "Annual cash flow statement",
    groupBy: ["year"],
  },
  {
    id: "fundflow-forecast",
    category: "fund-flow",
    title: "Forecast Fund Flow Report",
    description: "Next month, next quarter, next financial year forecast",
    groupBy: ["forecast"],
  },

  // Tenders
  {
    id: "tender-applied",
    category: "tenders",
    title: "Tender Applied Report",
    description: "Date wise, month wise, city wise, state wise, platform wise, service type wise",
    groupBy: ["date", "month", "city", "state", "platform", "serviceType"],
  },
  {
    id: "tender-fee-emd",
    category: "tenders",
    title: "Tender Fee – EMD Wise Report",
    description: "EMD deposits, refund status (refunded/pending), draft/bank instrument details",
    groupBy: ["date", "month", "client"],
  },
  {
    id: "tender-status",
    category: "tenders",
    title: "Tender Status Report",
    description: "Open, close, assigned, not assigned, with reason",
    groupBy: ["status"],
  },
  {
    id: "tender-security-deposit",
    category: "tenders",
    title: "Security Deposit Report",
    description: "Security deposit amount, mode, deposit date and amount date wise tracking",
    groupBy: ["date", "client"],
  },

  // Payment Schedules
  {
    id: "pmt-by-type",
    category: "payment-schedules",
    title: "Payment by Type Report",
    description: "Scheduled date, tenure, due payment",
    groupBy: ["paymentType"],
  },
  {
    id: "pmt-by-category",
    category: "payment-schedules",
    title: "Payment by Category Report",
    description: "GST, TDS, Vehicle Loan category wise",
    groupBy: ["category"],
  },
  {
    id: "pmt-by-amount",
    category: "payment-schedules",
    title: "Payment by Amount Report",
    description: "Amount wise breakdown by GST, TDS, Vehicle Loan",
    groupBy: ["amount"],
  },

  // WIP
  {
    id: "wip-work-order",
    category: "wip",
    title: "Work Order Report",
    description: "Date wise, amount wise, security deposit wise, status",
    groupBy: ["date", "amount", "securityDeposit", "status"],
  },
  {
    id: "wip-staff-allocation",
    category: "wip",
    title: "Staff Allocation Report",
    description: "Date wise, staff wise, post wise — dynamic",
    groupBy: ["date", "staff", "post"],
  },
  {
    id: "wip-ra-bill",
    category: "wip",
    title: "RA Bill Report",
    description: "Date, work order, customer, amount wise — agency + Savjani",
    groupBy: ["date", "workOrder", "customer", "amount"],
  },
  {
    id: "wip-final-progress",
    category: "wip",
    title: "Final Progress Report",
    description: "Work order - RA bill 1 - RA bill 2 - RA bill 3 = balance",
    groupBy: ["progress"],
  },

  // TADA Bills
  {
    id: "tada-claim",
    category: "tada-bills",
    title: "TADA Claim Report",
    description: "Date wise, month wise, employee wise, department wise, project wise",
    groupBy: ["date", "month", "employee", "department", "project"],
  },
  {
    id: "tada-expense",
    category: "tada-bills",
    title: "TADA Expense Report",
    description: "Travel, lodging, food, local conveyance, miscellaneous expense wise",
    groupBy: ["travel", "lodging", "food", "localConveyance", "miscellaneous"],
  },
  {
    id: "tada-pending-approval",
    category: "tada-bills",
    title: "Pending Approval Report",
    description: "Manager approval pending, accounts verification pending, finance approval pending",
    groupBy: ["approvalStage"],
  },
  {
    id: "tada-rejected",
    category: "tada-bills",
    title: "Rejected Claims Report",
    description: "Employee wise, department wise, reason wise",
    groupBy: ["employee", "department", "reason"],
  },
  {
    id: "tada-approved",
    category: "tada-bills",
    title: "Approved Claims Report",
    description: "Date wise, employee wise, project wise, amount wise",
    groupBy: ["date", "employee", "project", "amount"],
  },
  {
    id: "tada-advance-adjustment",
    category: "tada-bills",
    title: "Advance Adjustment Report",
    description: "Advance given, adjusted amount, balance recovery amount",
    groupBy: ["advance", "adjusted", "balance"],
  },
  {
    id: "tada-payment",
    category: "tada-bills",
    title: "Payment Report",
    description: "Payment date wise, employee wise, project wise, amount wise",
    groupBy: ["paymentDate", "employee", "project", "amount"],
  },
  {
    id: "tada-travel-summary",
    category: "tada-bills",
    title: "Travel Summary Report",
    description: "City wise, project wise, client wise, purpose wise",
    groupBy: ["city", "project", "client", "purpose"],
  },
  {
    id: "tada-budget-vs-actual",
    category: "tada-bills",
    title: "Budget vs Actual TADA Report",
    description: "Department wise, project wise, month wise",
    groupBy: ["department", "project", "month"],
  },
  {
    id: "tada-employee-ledger",
    category: "tada-bills",
    title: "Employee TADA Ledger Report",
    description: "Opening balance, claim amount, approved amount, paid amount",
    groupBy: ["employee"],
  },
  {
    id: "tada-overdue-claim",
    category: "tada-bills",
    title: "Overdue Claim Submission Report",
    description: "Tour completed but claim not submitted within prescribed period",
    groupBy: ["overdue"],
  },

  // Tasks
  {
    id: "task-status",
    category: "tasks",
    title: "Task Status Report",
    description: "Open, in progress, on hold, pending review, completed, cancelled",
    groupBy: ["status"],
  },
  {
    id: "task-employee",
    category: "tasks",
    title: "Employee Task Report",
    description: "Employee wise assigned, completed, pending, overdue tasks",
    groupBy: ["employee"],
  },
  {
    id: "task-department",
    category: "tasks",
    title: "Department Task Report",
    description: "Department wise task allocation and completion",
    groupBy: ["department"],
  },
  {
    id: "task-priority",
    category: "tasks",
    title: "Task Priority Report",
    description: "Low, medium, high, critical priority wise",
    groupBy: ["priority"],
  },
  {
    id: "task-completion",
    category: "tasks",
    title: "Task Completion Report",
    description: "Date wise, month wise, employee wise",
    groupBy: ["date", "month", "employee"],
  },
  {
    id: "task-overdue",
    category: "tasks",
    title: "Overdue Task Report",
    description: "Employee wise, department wise, project wise",
    groupBy: ["employee", "department", "project"],
  },
  {
    id: "task-aging",
    category: "tasks",
    title: "Task Aging Report",
    description: "0-7 days, 8-15 days, 16-30 days, above 30 days pending",
    groupBy: ["aging"],
  },
  {
    id: "task-assignment",
    category: "tasks",
    title: "Task Assignment Report",
    description: "Assigned by wise, assigned to wise",
    groupBy: ["assignedBy", "assignedTo"],
  },
  {
    id: "task-project-wise",
    category: "tasks",
    title: "Project Wise Task Report",
    description: "Project wise open, completed, pending tasks",
    groupBy: ["project"],
  },
  {
    id: "task-rework",
    category: "tasks",
    title: "Task Rework Report",
    description: "Returned for correction, employee wise, department wise",
    groupBy: ["employee", "department"],
  },
  {
    id: "task-wise-employee",
    category: "tasks",
    title: "Task-wise Employee Summary",
    description: "Task wise summary with employee allocation, status and due date",
    groupBy: ["task", "employee"],
  },
];

export const REPORT_CATEGORIES: { id: ReportCategory; label: string; icon: string }[] = [
  { id: "in-out-register", label: "In-Out Register", icon: "ArrowLeftRight" },
  { id: "vehicle-log-book", label: "Vehicle Log Book", icon: "Car" },
  { id: "assets", label: "Property", icon: "Box" },
  { id: "due-bills", label: "Agency Bills", icon: "FileText" },
  { id: "contractor-bills", label: "Consultancy Bills", icon: "FileText" },
  { id: "fund-flow", label: "Fund Flow", icon: "Landmark" },
  { id: "tenders", label: "Tenders", icon: "ClipboardList" },
  { id: "payment-schedules", label: "Payment Schedules", icon: "CalendarDays" },
  { id: "wip", label: "WIP", icon: "Hammer" },
  { id: "tada-bills", label: "TADA Bills", icon: "ReceiptText" },
  { id: "tasks", label: "Tasks", icon: "CheckSquare" },
];

// Maps each report category to the RBAC resource that gates it.
export const REPORT_CATEGORY_RESOURCES: Record<ReportCategory, string> = {
  "in-out-register": "inOutRegister",
  "vehicle-log-book": "vehicleLogBook",
  assets: "assets",
  "due-bills": "dueBills",
  "contractor-bills": "contractorBills",
  "fund-flow": "fundFlow",
  tenders: "tenders",
  "payment-schedules": "paymentSchedules",
  wip: "wip",
  "tada-bills": "tadaBills",
  tasks: "taskManagement",
};

// Report categories the user may view, given their effective module access map.
export function allowedReportCategories(
  access: Record<string, string[]>
): typeof REPORT_CATEGORIES {
  return REPORT_CATEGORIES.filter((c) =>
    (access[REPORT_CATEGORY_RESOURCES[c.id]] ?? []).includes("read")
  );
}

// RBAC resource required to run a given report id, or null when unknown.
export function resourceForReportId(reportId: string): string | null {
  const def = REPORT_DEFINITIONS.find((r) => r.id === reportId);
  return def ? REPORT_CATEGORY_RESOURCES[def.category] : null;
}

export interface ReportFilterParams {
  dateFrom?: Date;
  dateTo?: Date;
  groupBy?: string;
  clientId?: string;
  staffId?: string;
  department?: string;
  ageDue?: "15" | "20" | "25" | string;
}

// Server-resolved row-level scopes; never populated from client params.
export interface ReportScope {
  tada?: TadaScope | null;
}


async function runTenderSecurityDeposit(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const tenders = await prisma.tender.findMany({
    where: { securityDepositAmount: { not: null } },
    include: { client: { select: { id: true, name: true, abbreviation: true } } },
    take: 500,
    orderBy: { tenderDate: "desc" },
  });
  return {
    columns: ["Date", "Tender Name", "Client", "Security Deposit Amount (₹)", "Security Deposit Date", "Security Deposit Mode", "Security Deposit EMD Return & Collection Date", "Tender Status"],
    rows: tenders.map((t) => ({
      Date: t.tenderDate,
      "Tender Name": t.name,
      Client: t.client?.name ?? "—",
      "Security Deposit Amount (₹)": t.securityDepositAmount ? Number(t.securityDepositAmount) : "—",
      "Security Deposit Date": t.securityDepositDate ?? "—",
      "Security Deposit Mode": t.securityDepositMode ?? "—",
      "Security Deposit EMD Return & Collection Date": t.securityDepositAmountDate ?? "—",
      "Tender Status": t.status,
    })),
    summary: {
      "Tenders with security deposit": tenders.length,
      "Total security deposits": tenders.reduce((s, t) => s + (t.securityDepositAmount ? Number(t.securityDepositAmount) : 0), 0),
    },
  };
}

export async function runReport(
  reportId: string,
  params?: ReportFilterParams,
  scope?: ReportScope
): Promise<{ columns: string[]; rows: Record<string, unknown>[]; summary?: Record<string, number> }> {
  switch (reportId) {
    case "inout-general":
      return runInOutGeneral(params);
    case "inout-outward":
      return runInOutOutward(params);
    case "inout-pending-reply":
      return runInOutPendingReply(params);
    case "vehicle-km":
      return runVehicleKm(params);
    case "vehicle-expense":
      return runVehicleExpense(params);
    case "vehicle-reminder":
      return runVehicleReminder(params);
    case "asset-category":
      return runAssetCategory(params);
    case "asset-warranty":
      return runAssetWarranty(params);
    case "duebills-summary":
      return runDueBillsSummary(params);
    case "contractorbills-summary":
      return runContractorBillsSummary(params);
    case "duebills-outstanding":
      return runDueBillsOutstanding(params);
    case "contractorbills-outstanding":
      return runContractorBillsOutstanding(params);
    case "duebills-client-outstanding":
      return runDueBillsClientOutstanding(params);
    case "contractorbills-client-outstanding":
      return runContractorBillsClientOutstanding(params);
    case "fundflow-summary":
      return runFundFlowSummary(params);
    case "tender-applied":
      return runTenderApplied(params);
    case "tender-status":
      return runTenderStatus(params);
    case "pmt-by-type":
      return runPmtByType(params);
    case "pmt-by-category":
      return runPmtByCategory(params);
    case "tada-claim":
      return runTadaClaim(params, scope?.tada);
    case "tada-pending-approval":
      return runTadaPendingApproval(params, scope?.tada);
    case "task-status":
      return runTaskStatus(params);
    case "task-overdue":
      return runTaskOverdue(params);
    case "task-aging":
      return runTaskAging(params);
    case "vehicle-travelling":
      return runVehicleTravelling(params);
    case "asset-age":
      return runAssetAge(params);
    case "asset-office":
      return runAssetOffice(params);
    case "asset-assignee":
      return runAssetAssignee(params);
    case "duebills-submission":
      return runDueBillsSubmission(params);
    case "contractorbills-submission":
      return runContractorBillsSubmission(params);
    case "duebills-collection":
      return runDueBillsCollection(params);
    case "contractorbills-collection":
      return runContractorBillsCollection(params);
    case "duebills-project-outstanding":
      return runDueBillsProjectOutstanding(params);
    case "contractorbills-project-outstanding":
      return runContractorBillsProjectOutstanding(params);
    case "duebills-division":
      return runDueBillsDivision(params);
    case "contractorbills-division":
      return runContractorBillsDivision(params);
    case "fundflow-region":
      return runFundFlowRegion(params);
    case "fundflow-project":
      return runFundFlowProject(params);
    case "fundflow-department-expense":
      return runFundFlowDeptExpense(params);
    case "fundflow-monthly-cashflow":
      return runFundFlowMonthlyCashflow(params);
    case "fundflow-quarterly-cashflow":
      return runFundFlowQuarterlyCashflow(params);
    case "fundflow-annual":
      return runFundFlowAnnual(params);
    case "fundflow-forecast":
      return runFundFlowForecast(params);
    case "tender-fee-emd":
      return runTenderFeeEmd(params);
    case "tender-security-deposit":
      return runTenderSecurityDeposit(params);
    case "pmt-by-amount":
      return runPmtByAmount(params);
    case "wip-work-order":
      return runWipWorkOrder(params);
    case "wip-staff-allocation":
      return runWipStaffAllocation(params);
    case "wip-ra-bill":
      return runWipRaBill(params);
    case "wip-final-progress":
      return runWipFinalProgress(params);
    case "tada-expense":
      return runTadaExpense(params, scope?.tada);
    case "tada-rejected":
      return runTadaRejected(params, scope?.tada);
    case "tada-approved":
      return runTadaApproved(params, scope?.tada);
    case "tada-advance-adjustment":
      return runTadaAdvanceAdjustment(params, scope?.tada);
    case "tada-payment":
      return runTadaPayment(params, scope?.tada);
    case "tada-travel-summary":
      return runTadaTravelSummary(params, scope?.tada);
    case "tada-budget-vs-actual":
      return runTadaBudgetVsActual(params, scope?.tada);
    case "tada-employee-ledger":
      return runTadaEmployeeLedger(params, scope?.tada);
    case "tada-overdue-claim":
      return runTadaOverdueClaim(params, scope?.tada);
    case "task-employee":
      return runTaskEmployee(params);
    case "task-department":
      return runTaskDepartment(params);
    case "task-priority":
      return runTaskPriority(params);
    case "task-completion":
      return runTaskCompletion(params);
    case "task-assignment":
      return runTaskAssignment(params);
    case "task-project-wise":
      return runTaskProjectWise(params);
    case "task-rework":
      return runTaskRework(params);
    case "task-wise-employee":
      return runTaskWiseEmployee(params);
    default:
      return { columns: [], rows: [] };
  }
}

// --- Report implementations ---

export function dateFilter(
  params?: { dateFrom?: Date; dateTo?: Date },
  field = "createdAt"
): Record<string, { gte?: Date; lt?: Date }> {
  const filter: Record<string, { gte?: Date; lt?: Date }> = {};
  if (params?.dateFrom || params?.dateTo) {
    filter[field] = {};
    if (params?.dateFrom) filter[field].gte = params.dateFrom;
    if (params?.dateTo) {
      const to = new Date(params.dateTo);
      to.setDate(to.getDate() + 1);
      filter[field].lt = to;
    }
  }
  return filter;
}

function getAgeThresholdDate(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(23, 59, 59, 999);
  return d;
}

async function runInOutGeneral(params?: ReportFilterParams) {
  const where: Prisma.InOutRegisterWhereInput = {};

  if (params?.clientId) {
    where.clientId = params.clientId;
  }
  if (params?.staffId) {
    where.actionSuggestedStaffId = params.staffId;
  }
  if (params?.department?.trim()) {
    where.department = { contains: params.department.trim(), mode: "insensitive" };
  }

  // Date range and age filter on receivedDate
  const dateFilterObj: Prisma.DateTimeFilter = {};
  if (params?.dateFrom) {
    dateFilterObj.gte = params.dateFrom;
  }
  if (params?.dateTo) {
    const to = new Date(params.dateTo);
    to.setDate(to.getDate() + 1);
    dateFilterObj.lt = to;
  }
  if (params?.ageDue) {
    const days = Number(params.ageDue);
    if (!Number.isNaN(days)) {
      dateFilterObj.lte = getAgeThresholdDate(days);
    }
  }
  if (Object.keys(dateFilterObj).length > 0) {
    where.receivedDate = dateFilterObj;
  }

  const rows = await prisma.inOutRegister.findMany({
    where,
    include: {
      client: { select: { name: true } },
      actionSuggestedStaff: { select: { name: true } },
      project: { select: { name: true } },
      parentInward: { select: { project: { select: { name: true } } } },
    },
    orderBy: { receivedDate: "desc" },
    take: 500,
  });

  return {
    columns: ["Direction", "Doc Date", "Received/Sent Date", "Doc Ref No", "Client", "Project", "Department", "Details", "Reply Due Date", "Action Staff", "Age (days)"],
    rows: rows.map((r) => ({
      Direction: r.direction === "OUTWARD" ? "Outward" : r.direction === "INWARD" ? "Inward" : "Unclassified",
      "Doc Date": r.documentDate,
      "Received/Sent Date": r.receivedDate,
      "Doc Ref No": r.documentRefNo,
      Client: r.client.name,
      Project: r.project?.name ?? r.parentInward?.project?.name ?? "—",
      Department: r.department ?? "—",
      Details: r.details ?? "",
      "Reply Due Date": r.replyDueDate ? formatDateIST(r.replyDueDate) : "—",
      "Action Staff": r.actionSuggestedStaff?.name ?? "—",
      "Age (days)": computeAgeInDaysIST(r.receivedDate),
    })),
    summary: { "Total records": rows.length },
  };
}

async function runInOutOutward(params?: ReportFilterParams) {
  const where: Prisma.InOutRegisterWhereInput = {
    direction: "OUTWARD",
  };

  if (params?.clientId) {
    where.clientId = params.clientId;
  }
  if (params?.staffId) {
    where.actionSuggestedStaffId = params.staffId;
  }
  if (params?.department?.trim()) {
    where.department = { contains: params.department.trim(), mode: "insensitive" };
  }

  // Date range and age filter on receivedDate (sent/dispatched date)
  const dateFilterObj: Prisma.DateTimeFilter = {};
  if (params?.dateFrom) {
    dateFilterObj.gte = params.dateFrom;
  }
  if (params?.dateTo) {
    const to = new Date(params.dateTo);
    to.setDate(to.getDate() + 1);
    dateFilterObj.lt = to;
  }
  if (params?.ageDue) {
    const days = Number(params.ageDue);
    if (!Number.isNaN(days)) {
      dateFilterObj.lte = getAgeThresholdDate(days);
    }
  }
  if (Object.keys(dateFilterObj).length > 0) {
    where.receivedDate = dateFilterObj;
  }

  const rows = await prisma.inOutRegister.findMany({
    where,
    include: {
      client: { select: { name: true } },
      actionSuggestedStaff: { select: { name: true } },
      parentInward: { select: { project: { select: { name: true } } } },
    },
    orderBy: { receivedDate: "desc" },
    take: 500,
  });

  return {
    columns: [
      "Doc Date",
      "Dispatched Date",
      "Outward Ref No",
      "Client",
      "Project",
      "Department",
      "Details",
      "Action Staff",
      "Age (days)",
    ],
    rows: rows.map((r) => ({
      "Doc Date": r.documentDate,
      "Dispatched Date": r.receivedDate,
      "Outward Ref No": r.documentRefNo,
      Client: r.client.name,
      Project: r.parentInward?.project?.name ?? "—",
      Department: r.department ?? "—",
      Details: r.details ?? "",
      "Action Staff": r.actionSuggestedStaff?.name ?? "—",
      "Age (days)": computeAgeInDaysIST(r.receivedDate),
    })),
    summary: { "Total outward records": rows.length },
  };
}

async function runInOutPendingReply(params?: ReportFilterParams) {
  const where: Prisma.InOutRegisterWhereInput = {
    direction: "INWARD",
    replyDueDate: { not: null },
  };

  if (params?.clientId) {
    where.clientId = params.clientId;
  }
  if (params?.staffId) {
    where.actionSuggestedStaffId = params.staffId;
  }
  if (params?.department?.trim()) {
    where.department = { contains: params.department.trim(), mode: "insensitive" };
  }

  // Date range and age filter on receivedDate
  const dateFilterObj: Prisma.DateTimeFilter = {};
  if (params?.dateFrom) {
    dateFilterObj.gte = params.dateFrom;
  }
  if (params?.dateTo) {
    const to = new Date(params.dateTo);
    to.setDate(to.getDate() + 1);
    dateFilterObj.lt = to;
  }
  if (params?.ageDue) {
    const days = Number(params.ageDue);
    if (!Number.isNaN(days)) {
      dateFilterObj.lte = getAgeThresholdDate(days);
    }
  }
  if (Object.keys(dateFilterObj).length > 0) {
    where.receivedDate = dateFilterObj;
  }

  const rows = await prisma.inOutRegister.findMany({
    where,
    include: {
      client: { select: { name: true } },
      actionSuggestedStaff: { select: { name: true } },
      project: { select: { name: true } },
    },
    orderBy: [{ replyDueDate: "asc" }, { receivedDate: "asc" }],
    take: 500,
  });

  const nowStr = getTodayISTDateString();
  const [ny, nm, nd] = nowStr.split("-").map(Number);
  const nowUtc = Date.UTC(ny, nm - 1, nd);

  return {
    columns: ["Received Date", "Doc Ref No", "Client", "Project", "Department", "Details", "Reply Due Date", "Due Status", "Action Staff", "Age (days)"],
    rows: rows.map((r) => {
      let dueStatus = "Pending";
      if (r.replyDueDate) {
        const dueStr = toInputDateIST(r.replyDueDate);
        const [dy, dm, dd] = dueStr.split("-").map(Number);
        const dueUtc = Date.UTC(dy, dm - 1, dd);
        const diff = Math.round((dueUtc - nowUtc) / 86400000);
        if (diff < 0) {
          dueStatus = `Overdue (${Math.abs(diff)}d)`;
        } else if (diff === 0) {
          dueStatus = "Due Today";
        } else {
          dueStatus = `Due in ${diff}d`;
        }
      }
      return {
        "Received Date": r.receivedDate,
        "Doc Ref No": r.documentRefNo,
        Client: r.client.name,
        Project: r.project?.name ?? "—",
        Department: r.department ?? "—",
        Details: r.details ?? "",
        "Reply Due Date": r.replyDueDate ? formatDateIST(r.replyDueDate) : "—",
        "Due Status": dueStatus,
        "Action Staff": r.actionSuggestedStaff?.name ?? "—",
        "Age (days)": computeAgeInDaysIST(r.receivedDate),
      };
    }),
    summary: { "Total pending": rows.length },
  };
}

async function runVehicleKm(params?: { dateFrom?: Date; dateTo?: Date }) {
  const where = dateFilter(params, "journeyDate");
  const logs = await prisma.journeyLog.findMany({
    where,
    include: { vehicle: { select: { registrationNumber: true, make: true } } },
    orderBy: { journeyDate: "desc" },
    take: 500,
  });

  return {
    columns: ["Date", "Vehicle", "From", "To", "KM", "Purpose", "Driver"],
    rows: logs.map((l) => ({
      Date: l.journeyDate,
      Vehicle: l.vehicle.registrationNumber,
      From: l.fromLocation,
      To: l.toLocation,
      KM: Number(l.totalKm),
      Purpose: l.purpose ?? "—",
      Driver: l.driverName ?? "—",
    })),
    summary: { "Total KM": logs.reduce((s, l) => s + Number(l.totalKm), 0) },
  };
}

async function runVehicleExpense(params?: { dateFrom?: Date; dateTo?: Date }) {
  const where = dateFilter(params, "journeyDate");
  const logs = await prisma.journeyLog.findMany({
    where,
    include: { vehicle: { select: { registrationNumber: true, make: true, model: true } } },
    orderBy: { journeyDate: "desc" },
    take: 1000,
  });

  const byVehicle: Record<string, { make: string; model: string; fuel: number; service: number; maintenance: number; tax: number; total: number }> = {};
  for (const l of logs) {
    const key = l.vehicle.registrationNumber;
    if (!byVehicle[key]) {
      byVehicle[key] = { make: l.vehicle.make ?? "—", model: l.vehicle.model ?? "—", fuel: 0, service: 0, maintenance: 0, tax: 0, total: 0 };
    }
    const fuel = Number(l.fuelExpense ?? 0);
    const service = Number(l.serviceExpense ?? 0);
    const maintenance = Number(l.maintenanceExpense ?? 0);
    const tax = Number(l.taxExpense ?? 0);
    byVehicle[key].fuel += fuel;
    byVehicle[key].service += service;
    byVehicle[key].maintenance += maintenance;
    byVehicle[key].tax += tax;
    byVehicle[key].total += fuel + service + maintenance + tax;
  }

  const rows = Object.entries(byVehicle).map(([vehicleNo, v]) => ({
    "Vehicle No": vehicleNo,
    Make: v.make,
    Model: v.model,
    Fuel: v.fuel,
    Service: v.service,
    Maintenance: v.maintenance,
    Tax: v.tax,
    Total: v.total,
  }));

  return {
    columns: ["Vehicle No", "Make", "Model", "Fuel", "Service", "Maintenance", "Tax", "Total"],
    rows,
    summary: {
      "Total fuel": rows.reduce((s, r) => s + Number(r.Fuel), 0),
      "Total service": rows.reduce((s, r) => s + Number(r.Service), 0),
      "Total maintenance": rows.reduce((s, r) => s + Number(r.Maintenance), 0),
      "Total tax": rows.reduce((s, r) => s + Number(r.Tax), 0),
      "Grand total": rows.reduce((s, r) => s + Number(r.Total), 0),
    },
  };
}

async function runVehicleReminder(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const now = new Date();
  const vehicles = await prisma.vehicle.findMany({
    where: {
      OR: [
        { rcExpiryDate: { lte: new Date(now.getTime() + 30 * 86400000) } },
        { insuranceExpiryDate: { lte: new Date(now.getTime() + 30 * 86400000) } },
        { pucExpiryDate: { lte: new Date(now.getTime() + 30 * 86400000) } },
      ],
    },
  });

  return {
    columns: ["Vehicle No", "Make", "RC Expiry", "Insurance Expiry", "PUC Expiry", "Alert"],
    rows: vehicles.map((v) => ({
      "Vehicle No": v.registrationNumber,
      Make: v.make ?? "—",
      "RC Expiry": v.rcExpiryDate,
      "Insurance Expiry": v.insuranceExpiryDate,
      "PUC Expiry": v.pucExpiryDate,
      Alert: [
        v.rcExpiryDate && new Date(v.rcExpiryDate) <= new Date(now.getTime() + 30 * 86400000) ? "RC" : null,
        v.insuranceExpiryDate && new Date(v.insuranceExpiryDate) <= new Date(now.getTime() + 30 * 86400000) ? "Insurance" : null,
        v.pucExpiryDate && new Date(v.pucExpiryDate) <= new Date(now.getTime() + 30 * 86400000) ? "PUC" : null,
      ].filter(Boolean).join(", "),
    })),
    summary: { "Total alerts": vehicles.length },
  };
}

async function runAssetCategory(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const assets = await prisma.asset.findMany({ take: 1000 });
  const byCategory: Record<string, number> = {};
  for (const a of assets) {
    const cat = a.category ?? "Uncategorized";
    byCategory[cat] = (byCategory[cat] ?? 0) + Number(a.quantity);
  }
  return {
    columns: ["Category", "Total Quantity"],
    rows: Object.entries(byCategory).map(([category, qty]) => ({ Category: category, "Total Quantity": qty })),
    summary: { "Total assets": assets.length },
  };
}

async function runAssetWarranty(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const assets = await prisma.asset.findMany({ take: 1000 });
  return {
    columns: ["Item Code", "Category", "Make", "Model", "Year", "Qty", "Security Code"],
    rows: assets.map((a) => ({
      "Item Code": a.itemCode,
      Category: a.category ?? "—",
      Make: a.make ?? "—",
      Model: a.model ?? "—",
      Year: a.yearOfPurchase ?? "—",
      Qty: Number(a.quantity),
      "Security Code": a.securityCode ?? "—",
    })),
    summary: { "Total assets": assets.length },
  };
}

async function runDueBillsSummary(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.dueBill.findMany({
    include: { project: { select: { name: true, region: { select: { name: true } } } } },
    take: 500,
  });
  return {
    columns: ["Project", "Region", "Scheme", "Agency RA Bill Number", "Gross Amount", "Cheque Amount", "Status"],
    rows: bills.map((b) => ({
      Project: b.project.name,
      Region: b.project.region.name,
      Scheme: b.scheme,
      "Agency RA Bill Number": b.raBillNumber ?? "—",
      "Gross Amount": Number(b.grossAmount),
      "Cheque Amount": Number(b.chequeAmount),
      Status: b.status,
    })),
    summary: {
      "Total gross": bills.reduce((s, b) => s + Number(b.grossAmount), 0),
      "Total cheque": bills.reduce((s, b) => s + Number(b.chequeAmount), 0),
    },
  };
}

async function runDueBillsOutstanding(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.dueBill.findMany({
    where: { status: { not: "PAID" } },
    include: { project: { select: { name: true } } },
    take: 500,
  });
  const now = new Date();
  const buckets = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
  for (const b of bills) {
    const billDate = b.billDate ? new Date(b.billDate) : now;
    const age = Math.floor((now.getTime() - billDate.getTime()) / 86400000);
    if (age <= 30) buckets["0-30"]++;
    else if (age <= 60) buckets["31-60"]++;
    else if (age <= 90) buckets["61-90"]++;
    else buckets["90+"]++;
  }
  return {
    columns: ["Aging Bucket", "Count"],
    rows: Object.entries(buckets).map(([bucket, count]) => ({ "Aging Bucket": bucket, Count: count })),
    summary: { "Total outstanding": bills.length },
  };
}

async function runDueBillsClientOutstanding(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.dueBill.findMany({
    where: { status: { not: "PAID" } },
    include: { project: { select: { name: true, client: { select: { name: true } } } } },
    take: 500,
  });
  const byClient: Record<string, number> = {};
  for (const b of bills) {
    const name = b.project.client.name;
    byClient[name] = (byClient[name] ?? 0) + Number(b.chequeAmount);
  }
  return {
    columns: ["Client", "Outstanding Amount"],
    rows: Object.entries(byClient).map(([client, amount]) => ({ Client: client, "Outstanding Amount": amount })),
  };
}

async function runFundFlowSummary(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const flows = await prisma.fundFlow.findMany({
    include: { project: { select: { name: true } } },
    take: 500,
  });
  return {
    columns: ["Project", "Misc Exp", "Staff Exp", "Total Cost", "Completed Amt", "Fee Received"],
    rows: flows.map((f) => ({
      Project: f.project.name,
      "Misc Exp": Number(f.miscExp),
      "Staff Exp": Number(f.staffExp),
      "Total Cost": Number(f.totalProjectCost),
      "Completed Amt": Number(f.completedWorkAmt),
      "Fee Received": Number(f.feeReceived),
    })),
    summary: {
      "Total cost": flows.reduce((s, f) => s + Number(f.totalProjectCost), 0),
      "Total fee received": flows.reduce((s, f) => s + Number(f.feeReceived), 0),
    },
  };
}

function yesNoLabel(value: boolean | null | undefined): string {
  return value ? "Yes" : "No";
}

function fileDisplayName(path: string | null | undefined): string {
  if (!path) return "\u2014";
  const base = path.split("/").filter(Boolean).pop();
  return base ?? "\u2014";
}

function tenderAttachmentList(
  attachments:
    | { category: string; fileName: string; label: string | null }[]
    | null
    | undefined,
  category: "ATTACHMENT_COPY" | "DOCUMENT"
): string {
  const names = (attachments ?? [])
    .filter((a) => a.category === category)
    .map((a) => (category === "DOCUMENT" ? a.label || a.fileName : a.fileName));
  return names.length > 0 ? names.join(", ") : "\u2014";
}

async function runTenderApplied(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const tenders = await prisma.tender.findMany({
    include: {
      client: { select: { id: true, name: true, abbreviation: true } },
      concernAuthority: { select: { name: true } },
      attachments: {
        select: { category: true, fileName: true, label: true },
      },
    },
    take: 500,
    orderBy: { tenderDate: "desc" },
  });
  return {
    columns: [
      "Tender Date",
      "Tender Name",
      "Tender ID",
      "Tender Status",
      "Department",
      "Client",
      "State",
      "City",
      "Platform",
      "Concerned Authority",
      "Work Name",
      "Work Type",
      "Service Type",
      "Pre-bid Meeting Date",
      "Pre-bid Meeting Attended",
      "Pre-bid Meeting Details",
      "Bidding Last Date",
      "Date of Opening",
      "Tender Fee Amount (\u20B9)",
      "Tender Fee Date",
      "Tender Fee Mode",
      "Tender Fee Instrument Number",
      "EMD Amount (\u20B9)",
      "EMD Date",
      "EMD Mode",
      "EMD Instrument Number",
      "EMD Return & Collection Date",
      "Security Deposit Amount (\u20B9)",
      "Security Deposit Date",
      "Security Deposit Mode",
      "Security Deposit Instrument Number",
      "Security Deposit EMD Return & Collection Date",
      "Attachment Copy",
      "Advertisement Copy",
      "Rates Copy",
      "Additional Documents",
      "Remarks",
      "L1 Contractor",
      "L1 City",
      "L1 Amount (\u20B9)",
      "L1 Stage Document",
      "L2 Contractor",
      "L2 City",
      "L2 Amount (\u20B9)",
      "L2 Stage Document",
      "L3 Contractor",
      "L3 City",
      "L3 Amount (\u20B9)",
      "L3 Stage Document",
      "Price Comparison",
      "Negotiation Meeting Date",
      "Negotiation Meeting Attended",
      "Negotiation Meeting Details",
    ],
    rows: tenders.map((t) => ({
      "Tender Date": t.tenderDate,
      "Tender Name": t.name,
      "Tender ID": t.tenderId ?? "\u2014",
      "Tender Status": t.status,
      Department: t.department ?? "\u2014",
      Client: t.client?.name ?? "\u2014",
      State: t.state ?? "\u2014",
      City: t.city ?? "\u2014",
      Platform: t.platform ?? "\u2014",
      "Concerned Authority": t.concernAuthority?.name ?? "\u2014",
      "Work Name": t.workName ?? "\u2014",
      "Work Type": t.workType ?? "\u2014",
      "Service Type": t.serviceType ?? "\u2014",
      "Pre-bid Meeting Date": t.preBidMeetingDate ?? "\u2014",
      "Pre-bid Meeting Attended": yesNoLabel(t.preBidMeetingAttended),
      "Pre-bid Meeting Details": t.preBidMeetingDetails ?? "\u2014",
      "Bidding Last Date": t.biddingLastDate ?? "\u2014",
      "Date of Opening": t.dateOfOpening ?? "\u2014",
      "Tender Fee Amount (\u20B9)":
        t.tenderFeeAmount != null ? Number(t.tenderFeeAmount) : "\u2014",
      "Tender Fee Date": t.tenderFeeDate ?? "\u2014",
      "Tender Fee Mode": t.tenderFeeMode ?? "\u2014",
      "Tender Fee Instrument Number": t.tenderFeeInstrumentNumber ?? "\u2014",
      "EMD Amount (\u20B9)": t.emdAmount != null ? Number(t.emdAmount) : "\u2014",
      "EMD Date": t.emdDate ?? "\u2014",
      "EMD Mode": t.emdMode ?? "\u2014",
      "EMD Instrument Number": t.emdInstrumentNumber ?? "\u2014",
      "EMD Return & Collection Date": t.emdReturnCollectionDate ?? "\u2014",
      "Security Deposit Amount (\u20B9)":
        t.securityDepositAmount != null
          ? Number(t.securityDepositAmount)
          : "\u2014",
      "Security Deposit Date": t.securityDepositDate ?? "\u2014",
      "Security Deposit Mode": t.securityDepositMode ?? "\u2014",
      "Security Deposit Instrument Number":
        t.securityDepositInstrumentNumber ?? "\u2014",
      "Security Deposit EMD Return & Collection Date":
        t.securityDepositAmountDate ?? "\u2014",
      "Attachment Copy": tenderAttachmentList(t.attachments, "ATTACHMENT_COPY"),
      "Advertisement Copy": fileDisplayName(t.advertisementCopyPath),
      "Rates Copy": fileDisplayName(t.ratesCopyPath),
      "Additional Documents": tenderAttachmentList(t.attachments, "DOCUMENT"),
      Remarks: t.remarks ?? "\u2014",
      "L1 Contractor": t.l1ContractorName ?? "\u2014",
      "L1 City": t.l1City ?? "\u2014",
      "L1 Amount (\u20B9)": t.l1Amount != null ? Number(t.l1Amount) : "\u2014",
      "L1 Stage Document": fileDisplayName(t.l1DocumentPath),
      "L2 Contractor": t.l2ContractorName ?? "\u2014",
      "L2 City": t.l2City ?? "\u2014",
      "L2 Amount (\u20B9)": t.l2Amount != null ? Number(t.l2Amount) : "\u2014",
      "L2 Stage Document": fileDisplayName(t.l2DocumentPath),
      "L3 Contractor": t.l3ContractorName ?? "\u2014",
      "L3 City": t.l3City ?? "\u2014",
      "L3 Amount (\u20B9)": t.l3Amount != null ? Number(t.l3Amount) : "\u2014",
      "L3 Stage Document": fileDisplayName(t.l3DocumentPath),
      "Price Comparison": t.priceComparison ?? "\u2014",
      "Negotiation Meeting Date": t.negotiationMeetingDate ?? "\u2014",
      "Negotiation Meeting Attended": yesNoLabel(t.negotiationMeetingAttended),
      "Negotiation Meeting Details": t.negotiationMeeting ?? "\u2014",
    })),
    summary: { "Total tenders": tenders.length },
  };
}

async function runTenderStatus(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const tenders = await prisma.tender.findMany({ take: 500 });
  const byStatus: Record<string, number> = {};
  for (const t of tenders) {
    const s = t.status ?? "UNKNOWN";
    byStatus[s] = (byStatus[s] ?? 0) + 1;
  }
  return {
    columns: ["Status", "Count"],
    rows: Object.entries(byStatus).map(([status, count]) => ({ Status: status, Count: count })),
  };
}

async function runPmtByType(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const schedules = await prisma.paymentSchedule.findMany({ take: 500, orderBy: { dueDate: "asc" } });
  return {
    columns: ["Date", "Payment Type", "Category", "Detail", "Amount", "Due Date", "Status"],
    rows: schedules.map((s) => ({
      Date: s.date,
      "Payment Type": s.paymentType,
      Category: s.category,
      Detail: s.detail ?? "—",
      Amount: Number(s.amount),
      "Due Date": s.dueDate,
      Status: s.status,
    })),
    summary: { "Total amount": schedules.reduce((s, p) => s + Number(p.amount), 0) },
  };
}

async function runPmtByCategory(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const schedules = await prisma.paymentSchedule.findMany({ take: 500 });
  const byCat: Record<string, { count: number; total: number }> = {};
  for (const s of schedules) {
    const cat = s.category;
    if (!byCat[cat]) byCat[cat] = { count: 0, total: 0 };
    byCat[cat].count++;
    byCat[cat].total += Number(s.amount);
  }
  return {
    columns: ["Category", "Count", "Total Amount"],
    rows: Object.entries(byCat).map(([category, v]) => ({
      Category: category,
      Count: v.count,
      "Total Amount": v.total,
    })),
  };
}

async function runTadaClaim(params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const where: Record<string, unknown> = {};
  if (params?.dateFrom || params?.dateTo) {
    const and: Record<string, unknown>[] = [];
    if (params.dateFrom) {
      and.push({ toDate: { gte: params.dateFrom } });
    }
    if (params.dateTo) {
      const to = new Date(params.dateTo);
      to.setDate(to.getDate() + 1);
      and.push({ fromDate: { lt: to } });
    }
    where.AND = and;
  }
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    where,
    include: { staff: { select: { name: true, designation: true } } },
    orderBy: { fromDate: "desc" },
    take: 500,
  }));
  return {
    columns: ["Employee", "Designation", "From", "To", "Location", "Exp Summary", "Claimed ₹", "Approved ₹", "Status"],
    rows: claims.map((c) => ({
      Employee: c.staff.name,
      Designation: c.staff.designation ?? "—",
      From: c.fromDate,
      To: c.toDate,
      Location: c.location,
      "Exp Summary": c.tourPurpose,
      "Claimed ₹": Number(c.totalClaimAmount),
      "Approved ₹": c.approvedAmount != null ? Number(c.approvedAmount) : "—",
      Status: c.status,
    })),
    summary: {
      "Total claims": claims.length,
      "Total claimed": claims.reduce((s, c) => s + Number(c.totalClaimAmount), 0),
      "Total approved": claims.reduce((s, c) => s + Number(c.approvedAmount ?? c.totalClaimAmount), 0),
    },
  };
}

async function runTadaPendingApproval(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    where: {
      status: { in: ["SUBMITTED", "MANAGER_APPROVED", "ACCOUNTS_VERIFIED", "FINANCE_APPROVED"] },
    },
    include: { staff: { select: { name: true } } },
    take: 500,
  }));
  return {
    columns: ["Employee", "Exp Summary", "Claimed ₹", "Status", "Submitted"],
    rows: claims.map((c) => ({
      Employee: c.staff.name,
      "Exp Summary": c.tourPurpose,
      "Claimed ₹": Number(c.totalClaimAmount),
      Status: c.status,
      Submitted: c.createdAt,
    })),
    summary: { "Pending count": claims.length },
  };
}

async function runTaskStatus(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({ where: dateFilter(params, "dueDate"), take: 1000 });
  const byStatus: Record<string, number> = {};
  for (const t of tasks) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  }
  return {
    columns: ["Status", "Count"],
    rows: Object.entries(byStatus).map(([status, count]) => ({ Status: status, Count: count })),
    summary: { "Total tasks": tasks.length },
  };
}

async function runTaskOverdue(params?: { dateFrom?: Date; dateTo?: Date }) {
  const now = new Date();
  const tasks = await prisma.task.findMany({
    where: {
      status: { notIn: ["COMPLETED", "CANCELLED"] },
      dueDate: { ...dateFilter(params, "dueDate").dueDate, lt: now },
    },
    include: {
      assignedTo: { select: { name: true, designation: true } },
      project: { select: { name: true } },
    },
    take: 500,
  });
  return {
    columns: ["Title", "Assigned To", "Priority", "Due Date", "Days Overdue", "Project"],
    rows: tasks.map((t) => ({
      Title: t.title,
      "Assigned To": t.assignedTo.name,
      Priority: t.priority,
      "Due Date": t.dueDate,
      "Days Overdue": t.dueDate ? Math.floor((now.getTime() - new Date(t.dueDate).getTime()) / 86400000) : 0,
      Project: t.project?.name ?? "—",
    })),
    summary: { "Overdue count": tasks.length },
  };
}

async function runTaskAging(params?: { dateFrom?: Date; dateTo?: Date }) {
  const now = new Date();
  const tasks = await prisma.task.findMany({
    where: { ...dateFilter(params, "dueDate"), status: { notIn: ["COMPLETED", "CANCELLED"] } },
    take: 1000,
  });
  const buckets = { "0-7": 0, "8-15": 0, "16-30": 0, "30+": 0 };
  for (const t of tasks) {
    const age = Math.floor((now.getTime() - new Date(t.createdAt).getTime()) / 86400000);
    if (age <= 7) buckets["0-7"]++;
    else if (age <= 15) buckets["8-15"]++;
    else if (age <= 30) buckets["16-30"]++;
    else buckets["30+"]++;
  }
  return {
    columns: ["Aging Bucket", "Count"],
    rows: Object.entries(buckets).map(([bucket, count]) => ({ "Aging Bucket": bucket, Count: count })),
  };
}

// --- Vehicle Travelling Report (person wise, KM wise, city wise) ---

async function runVehicleTravelling(params?: { dateFrom?: Date; dateTo?: Date }) {
  const logs = await prisma.journeyLog.findMany({
    where: dateFilter(params, "journeyDate"),
    include: { vehicle: { select: { registrationNumber: true } } },
    orderBy: { journeyDate: "desc" },
    take: 500,
  });
  const byPerson: Record<string, { km: number; trips: number }> = {};
  const byCity: Record<string, { km: number; trips: number }> = {};
  for (const l of logs) {
    const person = l.driverName ?? "Unknown";
    const city = l.toLocation;
    if (!byPerson[person]) byPerson[person] = { km: 0, trips: 0 };
    if (!byCity[city]) byCity[city] = { km: 0, trips: 0 };
    byPerson[person].km += Number(l.totalKm);
    byPerson[person].trips++;
    byCity[city].km += Number(l.totalKm);
    byCity[city].trips++;
  }
  return {
    columns: ["Person", "Total KM", "Trips"],
    rows: Object.entries(byPerson).map(([person, v]) => ({ Person: person, "Total KM": v.km, Trips: v.trips })),
    summary: { "Total persons": Object.keys(byPerson).length, "Total cities": Object.keys(byCity).length },
  };
}

// --- Asset Age Report ---

async function runAssetAge(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const assets = await prisma.asset.findMany({ take: 1000 });
  return {
    columns: ["Item Code", "Name", "Category", "Year", "Age (years)", "Qty"],
    rows: assets.map((a) => {
      const isFutureYear = a.yearOfPurchase != null && a.yearOfPurchase > currentYear;
      const age = a.yearOfPurchase
        ? Math.max(0, currentYear - a.yearOfPurchase)
        : 0;
      return {
        "Item Code": a.itemCode,
        Name: a.name,
        Category: a.category ?? "—",
        Year: isFutureYear ? `${a.yearOfPurchase} ⚠ Invalid` : (a.yearOfPurchase ?? "—"),
        "Age (years)": isFutureYear ? "Invalid year" : age,
        Qty: Number(a.quantity),
      };
    }),
    summary: { "Total assets": assets.length },
  };
}

// --- Asset Office Wise Report ---

async function runAssetOffice(_params?: { dateFrom?: Date; dateTo?: Date }) {
  // Only fetch assets assigned to an OFFICE (not to a person), plus unassigned ones
  const assets = await prisma.asset.findMany({
    where: {
      OR: [
        { assigneeType: "OFFICE" },
        { assigneeType: null },
        { assignee: null },
      ],
    },
    take: 1000,
  });
  const byOffice: Record<string, Record<string, number>> = {};
  for (const a of assets) {
    // Only group by office name; skip person-assigned assets
    if (a.assigneeType === "PERSON") continue;
    const office = a.assignee ?? "Unassigned";
    const cat = a.category ?? "Uncategorized";
    if (!byOffice[office]) byOffice[office] = {};
    byOffice[office][cat] = (byOffice[office][cat] ?? 0) + Number(a.quantity);
  }
  const rows: Record<string, unknown>[] = [];
  for (const [office, cats] of Object.entries(byOffice)) {
    for (const [category, qty] of Object.entries(cats)) {
      rows.push({ Office: office, Category: category, Qty: qty });
    }
  }
  return {
    columns: ["Office", "Category", "Qty"],
    rows,
    summary: { "Total offices": Object.keys(byOffice).filter((k) => k !== "Unassigned").length },
  };
}

// --- Asset Assignee Report ---

async function runAssetAssignee(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const assets = await prisma.asset.findMany({ take: 1000 });
  const byPerson: Record<string, Record<string, number>> = {};
  for (const a of assets) {
    const person = a.responsiblePerson ?? a.assignee ?? "Unassigned";
    const cat = a.category ?? "Uncategorized";
    if (!byPerson[person]) byPerson[person] = {};
    byPerson[person][cat] = (byPerson[person][cat] ?? 0) + Number(a.quantity);
  }
  const rows: Record<string, unknown>[] = [];
  for (const [person, cats] of Object.entries(byPerson)) {
    for (const [category, qty] of Object.entries(cats)) {
      rows.push({ Person: person, Category: category, Qty: qty });
    }
  }
  return {
    columns: ["Person", "Category", "Qty"],
    rows,
    summary: { "Total persons": Object.keys(byPerson).length },
  };
}

// --- Agency Bills Submission Report ---

async function runDueBillsSubmission(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.dueBill.findMany({
    include: { project: { select: { name: true, client: { select: { name: true } } } } },
    orderBy: { billDate: "desc" },
    take: 500,
  });
  return {
    columns: ["Bill Date", "Client", "Project", "Scheme", "Agency RA Bill Number", "Gross Amount", "Bill Amount", "Status"],
    rows: bills.map((b) => ({
      "Bill Date": b.billDate ?? "—",
      Client: b.project.client.name,
      Project: b.project.name,
      Scheme: b.scheme,
      "Agency RA Bill Number": b.raBillNumber ?? "—",
      "Gross Amount": Number(b.grossAmount),
      "Bill Amount": Number(b.billAmount),
      Status: b.status,
    })),
    summary: { "Total bills": bills.length, "Total gross": bills.reduce((s, b) => s + Number(b.grossAmount), 0) },
  };
}

// --- Agency Bills Collection Report ---

async function runDueBillsCollection(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.dueBill.findMany({
    where: { receivedAmount: { gt: 0 } },
    include: { project: { select: { name: true } } },
    orderBy: { receiveDate: "desc" },
    take: 500,
  });
  return {
    columns: ["Receive Date", "Project", "Scheme", "Agency RA Bill Number", "Received Amount", "Cheque Amount", "Pending"],
    rows: bills.map((b) => ({
      "Receive Date": b.receiveDate ?? "—",
      Project: b.project.name,
      Scheme: b.scheme,
      "Agency RA Bill Number": b.raBillNumber ?? "—",
      "Received Amount": Number(b.receivedAmount),
      "Cheque Amount": Number(b.chequeAmount),
      Pending: Number(b.billAmount) - Number(b.receivedAmount),
    })),
    summary: {
      "Total received": bills.reduce((s, b) => s + Number(b.receivedAmount), 0),
      "Total pending": bills.reduce((s, b) => s + (Number(b.billAmount) - Number(b.receivedAmount)), 0),
    },
  };
}

// --- Agency Bills Project Outstanding Report ---

async function runDueBillsProjectOutstanding(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.dueBill.findMany({
    where: { status: { not: "PAID" } },
    include: { project: { select: { name: true } } },
    take: 500,
  });
  const byProject: Record<string, number> = {};
  for (const b of bills) {
    byProject[b.project.name] = (byProject[b.project.name] ?? 0) + (Number(b.billAmount) - Number(b.receivedAmount));
  }
  return {
    columns: ["Project", "Outstanding Amount"],
    rows: Object.entries(byProject).map(([project, amount]) => ({ Project: project, "Outstanding Amount": amount })),
  };
}

// --- Agency Bills Division Wise Report ---

async function runDueBillsDivision(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.dueBill.findMany({
    include: { project: { select: { region: { select: { name: true } } } } },
    take: 500,
  });
  const byRegion: Record<string, { count: number; amount: number }> = {};
  for (const b of bills) {
    const region = b.project.region.name;
    if (!byRegion[region]) byRegion[region] = { count: 0, amount: 0 };
    byRegion[region].count++;
    byRegion[region].amount += Number(b.billAmount);
  }
  return {
    columns: ["Division/Region", "Bill Count", "Total Amount"],
    rows: Object.entries(byRegion).map(([region, v]) => ({ "Division/Region": region, "Bill Count": v.count, "Total Amount": v.amount })),
  };
}

async function runContractorBillsSummary(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.contractorBill.findMany({
    include: { project: { select: { name: true, region: { select: { name: true } } } } },
    take: 500,
  });
  return {
    columns: ["Project", "Region", "Scheme", "Consultancy Bill Number", "Gross Amount", "Cheque Amount", "Status"],
    rows: bills.map((b) => ({
      Project: b.project.name,
      Region: b.project.region.name,
      Scheme: b.scheme,
      "Consultancy Bill Number": b.raBillNumber ?? "—",
      "Gross Amount": Number(b.grossAmount),
      "Cheque Amount": Number(b.chequeAmount),
      Status: b.status,
    })),
    summary: {
      "Total gross": bills.reduce((s, b) => s + Number(b.grossAmount), 0),
      "Total cheque": bills.reduce((s, b) => s + Number(b.chequeAmount), 0),
    },
  };
}

async function runContractorBillsOutstanding(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.contractorBill.findMany({
    where: { status: { not: "PAID" } },
    include: { project: { select: { name: true } } },
    take: 500,
  });
  const now = new Date();
  const buckets = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 };
  for (const b of bills) {
    const billDate = b.billDate ? new Date(b.billDate) : now;
    const age = Math.floor((now.getTime() - billDate.getTime()) / 86400000);
    if (age <= 30) buckets["0-30"]++;
    else if (age <= 60) buckets["31-60"]++;
    else if (age <= 90) buckets["61-90"]++;
    else buckets["90+"]++;
  }
  return {
    columns: ["Aging Bucket", "Count"],
    rows: Object.entries(buckets).map(([bucket, count]) => ({ "Aging Bucket": bucket, Count: count })),
    summary: { "Total outstanding": bills.length },
  };
}

async function runContractorBillsClientOutstanding(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.contractorBill.findMany({
    where: { status: { not: "PAID" } },
    include: { project: { select: { name: true, client: { select: { name: true } } } } },
    take: 500,
  });
  const byClient: Record<string, number> = {};
  for (const b of bills) {
    const name = b.project.client.name;
    byClient[name] = (byClient[name] ?? 0) + Number(b.chequeAmount);
  }
  return {
    columns: ["Client", "Outstanding Amount"],
    rows: Object.entries(byClient).map(([client, amount]) => ({ Client: client, "Outstanding Amount": amount })),
  };
}

async function runContractorBillsSubmission(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.contractorBill.findMany({
    include: { project: { select: { name: true, client: { select: { name: true } } } } },
    orderBy: { billDate: "desc" },
    take: 500,
  });
  return {
    columns: ["Bill Date", "Client", "Project", "Scheme", "Consultancy Bill Number", "Gross Amount", "Bill Amount", "Status"],
    rows: bills.map((b) => ({
      "Bill Date": b.billDate ?? "—",
      Client: b.project.client.name,
      Project: b.project.name,
      Scheme: b.scheme,
      "Consultancy Bill Number": b.raBillNumber ?? "—",
      "Gross Amount": Number(b.grossAmount),
      "Bill Amount": Number(b.billAmount),
      Status: b.status,
    })),
    summary: { "Total bills": bills.length, "Total gross": bills.reduce((s, b) => s + Number(b.grossAmount), 0) },
  };
}

async function runContractorBillsCollection(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.contractorBill.findMany({
    where: { receivedAmount: { gt: 0 } },
    include: { project: { select: { name: true } } },
    orderBy: { receiveDate: "desc" },
    take: 500,
  });
  return {
    columns: ["Receive Date", "Project", "Scheme", "Consultancy Bill Number", "Received Amount", "Cheque Amount", "Pending"],
    rows: bills.map((b) => ({
      "Receive Date": b.receiveDate ?? "—",
      Project: b.project.name,
      Scheme: b.scheme,
      "Consultancy Bill Number": b.raBillNumber ?? "—",
      "Received Amount": Number(b.receivedAmount),
      "Cheque Amount": Number(b.chequeAmount),
      Pending: Number(b.billAmount) - Number(b.receivedAmount),
    })),
    summary: {
      "Total received": bills.reduce((s, b) => s + Number(b.receivedAmount), 0),
      "Total pending": bills.reduce((s, b) => s + (Number(b.billAmount) - Number(b.receivedAmount)), 0),
    },
  };
}

async function runContractorBillsProjectOutstanding(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.contractorBill.findMany({
    where: { status: { not: "PAID" } },
    include: { project: { select: { name: true } } },
    take: 500,
  });
  const byProject: Record<string, number> = {};
  for (const b of bills) {
    byProject[b.project.name] = (byProject[b.project.name] ?? 0) + (Number(b.billAmount) - Number(b.receivedAmount));
  }
  return {
    columns: ["Project", "Outstanding Amount"],
    rows: Object.entries(byProject).map(([project, amount]) => ({ Project: project, "Outstanding Amount": amount })),
  };
}

async function runContractorBillsDivision(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const bills = await prisma.contractorBill.findMany({
    include: { project: { select: { region: { select: { name: true } } } } },
    take: 500,
  });
  const byRegion: Record<string, { count: number; amount: number }> = {};
  for (const b of bills) {
    const region = b.project.region.name;
    if (!byRegion[region]) byRegion[region] = { count: 0, amount: 0 };
    byRegion[region].count++;
    byRegion[region].amount += Number(b.billAmount);
  }
  return {
    columns: ["Division/Region", "Bill Count", "Total Amount"],
    rows: Object.entries(byRegion).map(([region, v]) => ({ "Division/Region": region, "Bill Count": v.count, "Total Amount": v.amount })),
  };
}


// --- Fund Flow Region Wise Report ---

async function runFundFlowRegion(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const flows = await prisma.fundFlow.findMany({
    include: { project: { select: { region: { select: { name: true } } } } },
    take: 500,
  });
  const byRegion: Record<string, { cost: number; fee: number }> = {};
  for (const f of flows) {
    const r = f.project.region.name;
    if (!byRegion[r]) byRegion[r] = { cost: 0, fee: 0 };
    byRegion[r].cost += Number(f.totalProjectCost);
    byRegion[r].fee += Number(f.feeReceived);
  }
  return {
    columns: ["Region", "Total Cost", "Fee Received"],
    rows: Object.entries(byRegion).map(([region, v]) => ({ Region: region, "Total Cost": v.cost, "Fee Received": v.fee })),
  };
}

// --- Fund Flow Project Wise Report ---

async function runFundFlowProject(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const flows = await prisma.fundFlow.findMany({
    include: { project: { select: { name: true, totalFee: true } } },
    take: 500,
  });
  return {
    columns: ["Project", "Total Cost", "Completed Amt", "Remaining Work", "Total Fee", "Fee Received", "Remaining Fee"],
    rows: flows.map((f) => ({
      Project: f.project.name,
      "Total Cost": Number(f.totalProjectCost),
      "Completed Amt": Number(f.completedWorkAmt),
      "Remaining Work": Number(f.totalProjectCost) - Number(f.completedWorkAmt),
      "Total Fee": Number(f.project.totalFee),
      "Fee Received": Number(f.feeReceived),
      "Remaining Fee": Number(f.project.totalFee) - Number(f.feeReceived),
    })),
  };
}

// --- Fund Flow Department Wise Expense Report ---

async function runFundFlowDeptExpense(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const flows = await prisma.fundFlow.findMany({
    include: { project: { select: { name: true, assignments: { include: { staff: { select: { designation: true } } } } } } },
    take: 500,
  });
  const byDept: Record<string, { misc: number; staff: number }> = {};
  for (const f of flows) {
    const depts = f.project.assignments.map((a) => a.staff.designation ?? "General");
    const dept = depts[0] ?? "General";
    if (!byDept[dept]) byDept[dept] = { misc: 0, staff: 0 };
    byDept[dept].misc += Number(f.miscExp);
    byDept[dept].staff += Number(f.staffExp);
  }
  return {
    columns: ["Department/Role", "Misc Exp", "Staff Exp", "Total"],
    rows: Object.entries(byDept).map(([dept, v]) => ({ "Department/Role": dept, "Misc Exp": v.misc, "Staff Exp": v.staff, Total: v.misc + v.staff })),
  };
}

// --- Fund Flow Monthly Cash Flow Report ---

async function runFundFlowMonthlyCashflow(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const [bills, flows] = await Promise.all([
    prisma.dueBill.findMany({
      where: { status: { not: "CANCELLED" } },
      select: {
        billAmount: true,
        receivedAmount: true,
        chequeAmount: true,
        billDate: true,
        receiveDate: true,
      },
      take: 5000,
    }),
    prisma.fundFlow.findMany({
      include: { project: { select: { workOrderDate: true } } },
      take: 500,
    }),
  ]);

  // Actual figures from DueBills by real transaction dates
  const actualInvoiced: Record<string, number> = {};
  const actualSettled: Record<string, number> = {};
  const actualCheque: Record<string, number> = {};

  for (const bill of bills) {
    if (bill.billDate != null) {
      const d = bill.billDate;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      actualInvoiced[key] = (actualInvoiced[key] ?? 0) + Number(bill.billAmount);
    }
    if (bill.receiveDate != null) {
      const d = bill.receiveDate;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      actualSettled[key] = (actualSettled[key] ?? 0) + Number(bill.receivedAmount);
      actualCheque[key] = (actualCheque[key] ?? 0) + Number(bill.chequeAmount);
    }
  }

  // Legacy figures from FundFlow grouped by project work-order date (inherently inaccurate)
  const legacyInflow: Record<string, number> = {};
  const legacyOutflow: Record<string, number> = {};
  for (const f of flows) {
    const d = f.project.workOrderDate;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    legacyInflow[key] = (legacyInflow[key] ?? 0) + Number(f.feeReceived);
    legacyOutflow[key] = (legacyOutflow[key] ?? 0) + Number(f.miscExp) + Number(f.staffExp);
  }

  const allKeys = new Set([
    ...Object.keys(actualInvoiced),
    ...Object.keys(actualSettled),
    ...Object.keys(actualCheque),
    ...Object.keys(legacyInflow),
    ...Object.keys(legacyOutflow),
  ]);
  const sortedKeys = Array.from(allKeys).sort();

  return {
    columns: [
      "Month",
      "Actual invoiced",
      "Recorded settlement",
      "Actual recorded cheque",
      "Legacy fee received (unverified)",
      "Legacy SAEC expenses (project total)",
      "Net cash flow",
      "Data quality note",
    ],
    rows: sortedKeys.map((month) => {
      const inv = actualInvoiced[month] ?? null;
      const set = actualSettled[month] ?? null;
      const chq = actualCheque[month] ?? null;
      const legIn = legacyInflow[month] ?? null;
      const legOut = legacyOutflow[month] ?? null;

      const hasActuals = inv != null || set != null || chq != null;

      // Net cash flow cannot be reliably computed:
      // - Invoiced is a receivable, not cash inflow
      // - Recorded settlement is entered by users, not verified bank cash
      // - No verified dated monthly SAEC expense source exists
      const net: null = null;

      let note = "";
      if (hasActuals && legIn != null) {
        note = "Actuals available; legacy figures shown for comparison only. Net cash flow unavailable — invoiced is not cash inflow, settlement is recorded not verified, and no dated monthly expense source exists.";
      } else if (hasActuals) {
        note = "Actuals available. Net cash flow unavailable — invoiced is not cash inflow, settlement is recorded not verified, and no dated monthly expense source exists.";
      } else if (legIn != null) {
        note = "Legacy only — grouped by project work-order date; not actual cash-flow timing. Net cash flow unavailable.";
      } else {
        note = "No data.";
      }

      return {
        Month: month,
        "Actual invoiced": inv ?? "Unavailable",
        "Recorded settlement": set ?? "Unavailable",
        "Actual recorded cheque": chq ?? "Unavailable",
        "Legacy fee received (unverified)": legIn ?? "Unavailable",
        "Legacy SAEC expenses (project total)": legOut ?? "Unavailable",
        "Net cash flow": "Unavailable",
        "Data quality note": note,
      };
    }),
  };
}

// --- Fund Flow Quarterly Cash Flow Report ---

async function runFundFlowQuarterlyCashflow(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const flows = await prisma.fundFlow.findMany({
    include: { project: { select: { workOrderDate: true } } },
    take: 500,
  });
  const byQ: Record<string, { inflow: number; outflow: number }> = {};
  for (const f of flows) {
    const d = f.project.workOrderDate;
    const q = Math.floor(d.getMonth() / 3) + 1;
    const qKey = `${d.getFullYear()}-Q${q}`;
    if (!byQ[qKey]) byQ[qKey] = { inflow: 0, outflow: 0 };
    byQ[qKey].inflow += Number(f.feeReceived);
    byQ[qKey].outflow += Number(f.miscExp) + Number(f.staffExp);
  }
  return {
    columns: ["Quarter", "Inflow", "Outflow", "Net"],
    rows: Object.entries(byQ).sort().map(([q, v]) => ({ Quarter: q, Inflow: v.inflow, Outflow: v.outflow, Net: v.inflow - v.outflow })),
  };
}

// --- Fund Flow Annual Cash Flow Report ---

async function runFundFlowAnnual(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const flows = await prisma.fundFlow.findMany({
    include: { project: { select: { workOrderDate: true } } },
    take: 500,
  });
  const byYear: Record<number, { inflow: number; outflow: number }> = {};
  for (const f of flows) {
    const y = f.project.workOrderDate.getFullYear();
    if (!byYear[y]) byYear[y] = { inflow: 0, outflow: 0 };
    byYear[y].inflow += Number(f.feeReceived);
    byYear[y].outflow += Number(f.miscExp) + Number(f.staffExp);
  }
  return {
    columns: ["Year", "Inflow", "Outflow", "Net"],
    rows: Object.entries(byYear).sort().map(([y, v]) => ({ Year: y, Inflow: v.inflow, Outflow: v.outflow, Net: v.inflow - v.outflow })),
  };
}

// --- Fund Flow Forecast Report ---

async function runFundFlowForecast(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const flows = await prisma.fundFlow.findMany({
    include: { project: { select: { name: true } } },
    take: 500,
  });
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextQuarter = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3 + 3, 1);
  const nextFY = new Date(now.getFullYear() + 1, 3, 1);
  return {
    columns: ["Period", "Expected Inflow", "Expected Outflow"],
    rows: [
      { Period: "Next Month", "Expected Inflow": flows.reduce((s, f) => s + Number(f.proposedDueBillAmount) * 0.1, 0), "Expected Outflow": flows.reduce((s, f) => s + Number(f.miscExp) * 0.1, 0) },
      { Period: "Next Quarter", "Expected Inflow": flows.reduce((s, f) => s + Number(f.proposedDueBillAmount) * 0.3, 0), "Expected Outflow": flows.reduce((s, f) => s + Number(f.miscExp) * 0.3, 0) },
      { Period: "Next Financial Year", "Expected Inflow": flows.reduce((s, f) => s + Number(f.proposedDueBillAmount), 0), "Expected Outflow": flows.reduce((s, f) => s + Number(f.miscExp) + Number(f.staffExp), 0) },
    ],
    summary: { "Forecast year": now.getFullYear() },
  };
}

// --- Tender Fee EMD Report ---

async function runTenderFeeEmd(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const tenders = await prisma.tender.findMany({
    where: { OR: [{ tenderFeeAmount: { not: null } }, { emdAmount: { not: null } }, { securityDepositAmount: { not: null } }] },
    include: { client: { select: { id: true, name: true, abbreviation: true } } },
    take: 500,
    orderBy: { tenderDate: "desc" },
  });
  const now = new Date();
  return {
    columns: ["Date", "Tender Name", "Client", "Tender Fee", "Fee Mode", "Tender Fee Instrument Number", "EMD Amount", "EMD Mode", "EMD Instrument Number", "EMD Date", "EMD Return Date", "Refund Status", "Security Deposit Amount (₹)", "Security Deposit Date", "Security Deposit Mode", "Security Deposit Instrument Number", "Security Deposit EMD Return & Collection Date", "Tender Status"],
    rows: tenders.map((t) => {
      let refundStatus = "—";
      if (t.emdAmount && Number(t.emdAmount) > 0) {
        if (t.emdReturnCollectionDate) {
          refundStatus = "Refunded";
        } else if (["WON", "LOST", "WITHDRAWN", "CANCELLED"].includes(t.status)) {
          refundStatus = "Pending Refund";
        } else {
          refundStatus = "Submitted (in process)";
        }
      }
      return {
        Date: t.tenderDate,
        "Tender Name": t.name,
        Client: t.client?.name ?? "—",
        "Tender Fee": t.tenderFeeAmount ? Number(t.tenderFeeAmount) : "—",
        "Fee Mode": t.tenderFeeMode ?? "—",
        "Tender Fee Instrument Number": t.tenderFeeInstrumentNumber ?? "—",
        "EMD Amount": t.emdAmount ? Number(t.emdAmount) : "—",
        "EMD Mode": t.emdMode ?? "—",
        "EMD Instrument Number": t.emdInstrumentNumber ?? "—",
        "EMD Date": t.emdDate ?? "—",
        "EMD Return Date": t.emdReturnCollectionDate ?? "—",
        "Refund Status": refundStatus,
        "Security Deposit Amount (₹)": t.securityDepositAmount ? Number(t.securityDepositAmount) : "—",
        "Security Deposit Date": t.securityDepositDate ?? "—",
        "Security Deposit Mode": t.securityDepositMode ?? "—",
        "Security Deposit Instrument Number": t.securityDepositInstrumentNumber ?? "—",
        "Security Deposit EMD Return & Collection Date": t.securityDepositAmountDate ?? "—",
        "Tender Status": t.status,
      };
    }),
    summary: {
      "Total tender fees": tenders.reduce((s, t) => s + (t.tenderFeeAmount ? Number(t.tenderFeeAmount) : 0), 0),
      "Total EMD deposited": tenders.reduce((s, t) => s + (t.emdAmount ? Number(t.emdAmount) : 0), 0),
      "Total security deposits": tenders.reduce((s, t) => s + (t.securityDepositAmount ? Number(t.securityDepositAmount) : 0), 0),
      "EMD refunded": tenders.filter((t) => t.emdReturnCollectionDate).reduce((s, t) => s + (t.emdAmount ? Number(t.emdAmount) : 0), 0),
      "EMD pending refund": tenders.filter((t) => !t.emdReturnCollectionDate && t.emdAmount && ["WON", "LOST", "WITHDRAWN", "CANCELLED"].includes(t.status)).reduce((s, t) => s + (t.emdAmount ? Number(t.emdAmount) : 0), 0),
    },
  };
}

// --- Payment by Amount Report ---

async function runPmtByAmount(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const schedules = await prisma.paymentSchedule.findMany({ take: 500, orderBy: { amount: "desc" } });
  return {
    columns: ["Date", "Category", "Detail", "Amount", "Due Date", "Status"],
    rows: schedules.map((s) => ({
      Date: s.date,
      Category: s.category,
      Detail: s.detail ?? "—",
      Amount: Number(s.amount),
      "Due Date": s.dueDate,
      Status: s.status,
    })),
    summary: {
      "GST total": schedules.filter((s) => s.category === "GST").reduce((sum, s) => sum + Number(s.amount), 0),
      "TDS total": schedules.filter((s) => s.category === "TDS").reduce((sum, s) => sum + Number(s.amount), 0),
      "Vehicle Loan total": schedules.filter((s) => s.category === "VEHICLE_LOAN").reduce((sum, s) => sum + Number(s.amount), 0),
    },
  };
}

// --- WIP Work Order Report ---

async function runWipWorkOrder(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const wips = await prisma.workInProgress.findMany({
    include: { project: { select: { name: true } } },
    take: 500,
  });
  return {
    columns: ["Project", "Work Order Date", "Amount of Work", "Security Deposit", "SD Status", "Status"],
    rows: wips.map((w) => ({
      Project: w.project.name,
      "Work Order Date": w.workOrderDate ?? "—",
      "Amount of Work": w.amountOfWorkDone ? Number(w.amountOfWorkDone) : "—",
      "Security Deposit": w.securityDepositAmount ? Number(w.securityDepositAmount) : "—",
      "SD Status": w.securityDepositStatus ?? "—",
      Status: w.status,
    })),
  };
}

// --- WIP Staff Allocation Report ---

async function runWipStaffAllocation(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const wips = await prisma.workInProgress.findMany({
    include: {
      project: { select: { name: true } },
      hoCoordinator: { select: { name: true, designation: true } },
      roCoordinator: { select: { name: true, designation: true } },
      assignments: { include: { staff: { select: { name: true, designation: true } } } },
    },
    take: 500,
  });
  const rows: Record<string, unknown>[] = [];
  for (const w of wips) {
    if (w.hoCoordinator) rows.push({ Project: w.project.name, Staff: w.hoCoordinator.name, Post: "HO Coordinator", Level: "—" });
    if (w.roCoordinator) rows.push({ Project: w.project.name, Staff: w.roCoordinator.name, Post: "RO Coordinator", Level: "—" });
    for (const a of w.assignments) {
      rows.push({ Project: w.project.name, Staff: a.staff.name, Post: a.staff.designation ?? "—", Level: a.level });
    }
  }
  return {
    columns: ["Project", "Staff", "Post", "Level"],
    rows,
    summary: { "Total allocations": rows.length },
  };
}

// --- WIP RA Bill Report ---

async function runWipRaBill(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const wips = await prisma.workInProgress.findMany({
    include: { project: { select: { name: true, client: { select: { name: true } } } } },
    take: 500,
  });
  const rows: Record<string, unknown>[] = [];
  for (const w of wips) {
    for (let i = 1; i <= 4; i++) {
      const amt = w[`raBill${i}Amount` as keyof typeof w] as unknown as { toNumber?: () => number } | null;
      const date = w[`raBill${i}Date` as keyof typeof w] as unknown as Date | null;
      const fee = w[`raBill${i}SaecFee` as keyof typeof w] as unknown as { toNumber?: () => number } | null;
      if (amt) {
        rows.push({
          Project: w.project.name,
          Client: w.project.client.name,
          "RA Bill": `RA Bill ${i}`,
          Date: date ?? "—",
          Amount: Number(amt),
          "SAEC Fee": fee ? Number(fee) : "—",
        });
      }
    }
  }
  return {
    columns: ["Project", "Client", "RA Bill", "Date", "Amount", "SAEC Fee"],
    rows,
    summary: { "Total RA bills": rows.length },
  };
}

// --- WIP Final Progress Report ---

async function runWipFinalProgress(_params?: { dateFrom?: Date; dateTo?: Date }) {
  const wips = await prisma.workInProgress.findMany({
    include: { project: { select: { name: true } } },
    take: 500,
  });
  return {
    columns: ["Project", "RA Bill 1", "RA Bill 2", "RA Bill 3", "RA Bill 4", "Final Progress", "Balance"],
    rows: wips.map((w) => {
      const r1 = w.raBill1Amount ? Number(w.raBill1Amount) : 0;
      const r2 = w.raBill2Amount ? Number(w.raBill2Amount) : 0;
      const r3 = w.raBill3Amount ? Number(w.raBill3Amount) : 0;
      const r4 = w.raBill4Amount ? Number(w.raBill4Amount) : 0;
      const total = r1 + r2 + r3 + r4;
      const final = w.finalProgressAmount ? Number(w.finalProgressAmount) : 0;
      return {
        Project: w.project.name,
        "RA Bill 1": r1,
        "RA Bill 2": r2,
        "RA Bill 3": r3,
        "RA Bill 4": r4,
        "Final Progress": final,
        Balance: final - total,
      };
    }),
  };
}

// --- TADA Expense Report ---

async function runTadaExpense(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, { take: 500 }));
  const totals = { travel: 0, accommodation: 0, food: 0, localConveyance: 0, other: 0 };
  for (const c of claims) {
    totals.travel += Number(c.travelExpense);
    totals.accommodation += Number(c.accommodationExp);
    totals.food += Number(c.foodExpense);
    totals.localConveyance += Number(c.localConveyance);
    totals.other += Number(c.otherExpense);
  }
  return {
    columns: ["Expense Type", "Amount"],
    rows: [
      { "Expense Type": "Travel", Amount: totals.travel },
      { "Expense Type": "Accommodation", Amount: totals.accommodation },
      { "Expense Type": "Food", Amount: totals.food },
      { "Expense Type": "Local Conveyance", Amount: totals.localConveyance },
      { "Expense Type": "Other", Amount: totals.other },
    ],
    summary: { "Grand total": Object.values(totals).reduce((a, b) => a + b, 0) },
  };
}

// --- TADA Rejected Claims Report ---

async function runTadaRejected(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    where: { status: "MANAGER_REJECTED" },
    include: { staff: { select: { name: true, designation: true } } },
    take: 500,
  }));
  return {
    columns: ["Employee", "Designation", "Exp Summary", "Claimed ₹", "Rejected Reason", "Date"],
    rows: claims.map((c) => ({
      Employee: c.staff.name,
      Designation: c.staff.designation ?? "—",
      "Exp Summary": c.tourPurpose,
      "Claimed ₹": Number(c.totalClaimAmount),
      "Rejected Reason": c.rejectedReason ?? "—",
      Date: c.createdAt,
    })),
    summary: { "Rejected count": claims.length },
  };
}

// --- TADA Approved Claims Report ---

async function runTadaApproved(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    where: { status: { in: ["MANAGER_APPROVED", "ACCOUNTS_VERIFIED", "FINANCE_APPROVED", "PAID"] } },
    include: { staff: { select: { name: true } } },
    take: 500,
    orderBy: { managerApprovedAt: "desc" },
  }));
  return {
    columns: ["Employee", "Exp Summary", "Claimed ₹", "Approved ₹", "Status", "Approved At"],
    rows: claims.map((c) => ({
      Employee: c.staff.name,
      "Exp Summary": c.tourPurpose,
      "Claimed ₹": Number(c.totalClaimAmount),
      "Approved ₹": Number(c.approvedAmount ?? c.totalClaimAmount),
      Status: c.status,
      "Approved At": c.managerApprovedAt ?? "—",
    })),
    summary: {
      "Approved count": claims.length,
      "Total claimed": claims.reduce((s, c) => s + Number(c.totalClaimAmount), 0),
      "Total approved": claims.reduce((s, c) => s + Number(c.approvedAmount ?? c.totalClaimAmount), 0),
    },
  };
}

// --- TADA Advance Adjustment Report ---

async function runTadaAdvanceAdjustment(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    where: { advanceAmount: { not: null } },
    include: { staff: { select: { name: true } } },
    take: 500,
  }));
  return {
    columns: ["Employee", "Exp Summary", "Advance", "Approved", "Adjusted", "Balance"],
    rows: claims.map((c) => ({
      Employee: c.staff.name,
      "Exp Summary": c.tourPurpose,
      Advance: c.advanceAmount ? Number(c.advanceAmount) : 0,
      Approved: c.approvedAmount != null ? Number(c.approvedAmount) : "—",
      Adjusted: c.adjustedAmount ? Number(c.adjustedAmount) : 0,
      Balance: c.balanceAmount != null
        ? Number(c.balanceAmount)
        : (c.advanceAmount
          ? Number(c.advanceAmount) - Number(c.approvedAmount ?? c.totalClaimAmount)
          : 0),
    })),
    summary: {
      "Total advance": claims.reduce((s, c) => s + (c.advanceAmount ? Number(c.advanceAmount) : 0), 0),
      "Total approved": claims.reduce((s, c) => s + Number(c.approvedAmount ?? c.totalClaimAmount), 0),
      "Total adjusted": claims.reduce((s, c) => s + (c.adjustedAmount ? Number(c.adjustedAmount) : 0), 0),
    },
  };
}

// --- TADA Payment Report ---

async function runTadaPayment(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    where: { status: "PAID", paidAt: { not: null } },
    include: { staff: { select: { name: true } } },
    take: 500,
    orderBy: { paidAt: "desc" },
  }));
  return {
    columns: ["Payment Date", "Employee", "Exp Summary", "Claimed ₹", "Approved ₹", "Payment Mode"],
    rows: claims.map((c) => ({
      "Payment Date": c.paidAt ?? "—",
      Employee: c.staff.name,
      "Exp Summary": c.tourPurpose,
      "Claimed ₹": Number(c.totalClaimAmount),
      "Approved ₹": Number(c.approvedAmount ?? c.totalClaimAmount),
      "Payment Mode": c.paymentMode ?? "—",
    })),
    summary: { "Total paid": claims.reduce((s, c) => s + Number(c.approvedAmount ?? c.totalClaimAmount), 0) },
  };
}

// --- TADA Travel Summary Report ---

async function runTadaTravelSummary(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    include: { staff: { select: { name: true } } },
    take: 500,
  }));
  const byLocation: Record<string, { trips: number; amount: number }> = {};
  for (const c of claims) {
    const loc = c.location;
    if (!byLocation[loc]) byLocation[loc] = { trips: 0, amount: 0 };
    byLocation[loc].trips++;
    byLocation[loc].amount += Number(c.approvedAmount ?? c.totalClaimAmount);
  }
  return {
    columns: ["City/Location", "Trips", "Total Amount"],
    rows: Object.entries(byLocation).map(([loc, v]) => ({ "City/Location": loc, Trips: v.trips, "Total Amount": v.amount })),
    summary: { "Total cities": Object.keys(byLocation).length },
  };
}

// --- TADA Budget vs Actual Report ---

async function runTadaBudgetVsActual(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    include: { staff: { select: { name: true, designation: true } } },
    take: 500,
  }));
  const byDept: Record<string, { budget: number; actual: number }> = {};
  for (const c of claims) {
    const dept = c.staff.designation ?? "General";
    if (!byDept[dept]) byDept[dept] = { budget: 0, actual: 0 };
    byDept[dept].actual += Number(c.approvedAmount ?? c.totalClaimAmount);
    byDept[dept].budget += Number(c.advanceAmount ?? 0);
  }
  return {
    columns: ["Department/Role", "Budget (Advance)", "Actual (Approved)", "Variance"],
    rows: Object.entries(byDept).map(([dept, v]) => ({ "Department/Role": dept, "Budget (Advance)": v.budget, "Actual (Approved)": v.actual, Variance: v.budget - v.actual })),
  };
}

// --- TADA Employee Ledger Report ---

async function runTadaEmployeeLedger(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    include: { staff: { select: { name: true } } },
    take: 1000,
  }));
  const byEmp: Record<string, { opening: number; claimed: number; approved: number; paid: number }> = {};
  for (const c of claims) {
    const name = c.staff.name;
    if (!byEmp[name]) byEmp[name] = { opening: 0, claimed: 0, approved: 0, paid: 0 };
    byEmp[name].claimed += Number(c.totalClaimAmount);
    if (["MANAGER_APPROVED", "ACCOUNTS_VERIFIED", "FINANCE_APPROVED", "PAID"].includes(c.status)) {
      byEmp[name].approved += Number(c.approvedAmount ?? c.totalClaimAmount);
    }
    if (c.status === "PAID") byEmp[name].paid += Number(c.approvedAmount ?? c.totalClaimAmount);
  }
  return {
    columns: ["Employee", "Opening Balance", "Claimed", "Approved", "Paid", "Balance"],
    rows: Object.entries(byEmp).map(([emp, v]) => ({ Employee: emp, "Opening Balance": v.opening, Claimed: v.claimed, Approved: v.approved, Paid: v.paid, Balance: v.approved - v.paid })),
  };
}

// --- TADA Overdue Claim Submission Report ---

async function runTadaOverdueClaim(_params?: { dateFrom?: Date; dateTo?: Date }, tadaScope?: TadaScope | null) {
  const now = new Date();
  const limit = new Date(now.getTime() - 7 * 86400000);
  const claims = await prisma.tadaClaim.findMany(scopeTadaArgs(tadaScope, {
    where: {
      status: "DRAFT",
      toDate: { lt: limit },
    },
    include: { staff: { select: { name: true } } },
    take: 500,
  }));
  return {
    columns: ["Employee", "Exp Summary", "Tour End Date", "Days Since Tour", "Amount", "Status"],
    rows: claims.map((c) => ({
      Employee: c.staff.name,
      "Exp Summary": c.tourPurpose,
      "Tour End Date": c.toDate,
      "Days Since Tour": Math.floor((now.getTime() - new Date(c.toDate).getTime()) / 86400000),
      Amount: Number(c.totalClaimAmount),
      Status: c.status,
    })),
    summary: { "Overdue count": claims.length },
  };
}

// --- Task Employee Report ---

async function runTaskEmployee(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({
    where: dateFilter(params, "dueDate"),
    include: { assignedTo: { select: { name: true } } },
    take: 1000,
  });
  const byEmp: Record<string, { assigned: number; completed: number; pending: number; overdue: number }> = {};
  const now = new Date();
  for (const t of tasks) {
    const name = t.assignedTo.name;
    if (!byEmp[name]) byEmp[name] = { assigned: 0, completed: 0, pending: 0, overdue: 0 };
    byEmp[name].assigned++;
    if (t.status === "COMPLETED") byEmp[name].completed++;
    else if (t.status !== "CANCELLED") byEmp[name].pending++;
    if (t.dueDate && new Date(t.dueDate) < now && t.status !== "COMPLETED" && t.status !== "CANCELLED") byEmp[name].overdue++;
  }
  return {
    columns: ["Employee", "Assigned", "Completed", "Pending", "Overdue"],
    rows: Object.entries(byEmp).map(([emp, v]) => ({ Employee: emp, Assigned: v.assigned, Completed: v.completed, Pending: v.pending, Overdue: v.overdue })),
  };
}

// --- Task Department Report ---

async function runTaskDepartment(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({
    where: dateFilter(params, "dueDate"),
    include: { assignedTo: { select: { designation: true } } },
    take: 1000,
  });
  const byDept: Record<string, { total: number; completed: number; pending: number }> = {};
  for (const t of tasks) {
    const dept = t.assignedTo.designation ?? "General";
    if (!byDept[dept]) byDept[dept] = { total: 0, completed: 0, pending: 0 };
    byDept[dept].total++;
    if (t.status === "COMPLETED") byDept[dept].completed++;
    else if (t.status !== "CANCELLED") byDept[dept].pending++;
  }
  return {
    columns: ["Department/Role", "Total", "Completed", "Pending"],
    rows: Object.entries(byDept).map(([dept, v]) => ({ "Department/Role": dept, Total: v.total, Completed: v.completed, Pending: v.pending })),
  };
}

// --- Task Priority Report ---

async function runTaskPriority(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({ where: dateFilter(params, "dueDate"), take: 1000 });
  const byPriority: Record<string, number> = {};
  for (const t of tasks) {
    byPriority[t.priority] = (byPriority[t.priority] ?? 0) + 1;
  }
  return {
    columns: ["Priority", "Count"],
    rows: Object.entries(byPriority).map(([priority, count]) => ({ Priority: priority, Count: count })),
  };
}

// --- Task Completion Report ---

async function runTaskCompletion(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({
    where: { status: "COMPLETED", completedAt: { not: null, ...dateFilter(params, "completedAt").completedAt } },
    include: { assignedTo: { select: { name: true } } },
    take: 500,
    orderBy: { completedAt: "desc" },
  });
  return {
    columns: ["Title", "Assigned To", "Completed At", "Priority"],
    rows: tasks.map((t) => ({ Title: t.title, "Assigned To": t.assignedTo.name, "Completed At": t.completedAt ?? "—", Priority: t.priority })),
    summary: { "Completed count": tasks.length },
  };
}

// --- Task Assignment Report ---

async function runTaskAssignment(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({
    where: dateFilter(params, "dueDate"),
    include: {
      assignedTo: { select: { name: true } },
      assignedBy: { select: { name: true } },
    },
    take: 1000,
  });
  const byAssigner: Record<string, number> = {};
  const byAssignee: Record<string, number> = {};
  for (const t of tasks) {
    const assigner = t.assignedBy?.name ?? "System";
    const assignee = t.assignedTo.name;
    byAssigner[assigner] = (byAssigner[assigner] ?? 0) + 1;
    byAssignee[assignee] = (byAssignee[assignee] ?? 0) + 1;
  }
  return {
    columns: ["Assigned By", "Tasks Assigned", "Assigned To", "Tasks Received"],
    rows: (() => {
      const assigners = Object.entries(byAssigner).map(([by, count]) => ({
        "Assigned By": by,
        "Tasks Assigned": count,
        "Assigned To": "",
        "Tasks Received": "",
      }));
      const assignees = Object.entries(byAssignee).map(([to, count]) => ({
        "Assigned By": "",
        "Tasks Assigned": "",
        "Assigned To": to,
        "Tasks Received": count,
      }));
      const maxLen = Math.max(assigners.length, assignees.length);
      return Array.from({ length: maxLen }, (_, i) => ({
        "Assigned By": assigners[i]?.["Assigned By"] ?? "",
        "Tasks Assigned": assigners[i]?.["Tasks Assigned"] ?? "",
        "Assigned To": assignees[i]?.["Assigned To"] ?? "",
        "Tasks Received": assignees[i]?.["Tasks Received"] ?? "",
      }));
    })(),
    summary: {
      "Total assigners": Object.keys(byAssigner).length,
      "Total assignees": Object.keys(byAssignee).length,
    },
  };
}

// --- Task Project Wise Report ---

async function runTaskProjectWise(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({
    where: { ...dateFilter(params, "dueDate"), projectId: { not: null } },
    include: { project: { select: { name: true } } },
    take: 1000,
  });
  const byProject: Record<string, { open: number; completed: number; pending: number }> = {};
  for (const t of tasks) {
    const proj = t.project?.name ?? "Unknown";
    if (!byProject[proj]) byProject[proj] = { open: 0, completed: 0, pending: 0 };
    if (t.status === "COMPLETED") byProject[proj].completed++;
    else if (t.status === "OPEN") byProject[proj].open++;
    else if (t.status !== "CANCELLED") byProject[proj].pending++;
  }
  return {
    columns: ["Project", "Open", "Completed", "Pending"],
    rows: Object.entries(byProject).map(([proj, v]) => ({ Project: proj, Open: v.open, Completed: v.completed, Pending: v.pending })),
  };
}

// --- Task-wise Employee Summary ---

async function runTaskWiseEmployee(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({
    where: dateFilter(params, "dueDate"),
    include: {
      assignedTo: { select: { name: true, designation: true } },
      assignedBy: { select: { name: true } },
      project: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 1000,
  });

  return {
    columns: ["Task", "Employee", "Department", "Status", "Priority", "Due Date", "Project", "Assigned By"],
    rows: tasks.map((t) => ({
      Task: t.title,
      Employee: t.assignedTo.name,
      Department: t.assignedTo.designation ?? "—",
      Status: t.status,
      Priority: t.priority,
      "Due Date": t.dueDate ?? "—",
      Project: t.project?.name ?? "—",
      "Assigned By": t.assignedBy?.name ?? "—",
    })),
    summary: { "Total tasks": tasks.length },
  };
}

// --- Task Rework Report ---

async function runTaskRework(params?: { dateFrom?: Date; dateTo?: Date }) {
  const tasks = await prisma.task.findMany({
    where: { ...dateFilter(params, "dueDate"), reworkCount: { gt: 0 } },
    include: { assignedTo: { select: { name: true, designation: true } } },
    take: 500,
  });
  return {
    columns: ["Title", "Assigned To", "Department", "Rework Count", "Rework Reason", "Status"],
    rows: tasks.map((t) => ({
      Title: t.title,
      "Assigned To": t.assignedTo.name,
      Department: t.assignedTo.designation ?? "—",
      "Rework Count": t.reworkCount,
      "Rework Reason": t.reworkReason ?? "—",
      Status: t.status,
    })),
    summary: { "Total reworked": tasks.length, "Total rework cycles": tasks.reduce((s, t) => s + t.reworkCount, 0) },
  };
}
