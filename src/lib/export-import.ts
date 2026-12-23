import { Prisma } from "@prisma/client";
import * as XLSX from "xlsx";

export type ExportFormat = "csv" | "json" | "xlsx";

// UTF-8 BOM — without it, Microsoft Excel opens downloaded CSVs as the
// system ANSI codepage and Gujarati/Unicode text renders as garbage.
export const CSV_BOM = "\uFEFF";

// Bulk-import caps — the bundled `xlsx` (SheetJS CE) is unpatched upstream, so
// every parse entry point must be bounded: 5 MB uploads, first sheet only,
// max 5,000 data rows.
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5_000;
// Server-side payload ceiling — an uncompressed CSV/JSON body inflates beyond
// the compressed .xlsx it came from, so allow headroom over the 5 MB file cap.
export const MAX_IMPORT_DATA_CHARS = 15 * 1024 * 1024;

// Data-row count from a parsed worksheet's !ref range (row 0 = header).
export function countXlsxDataRows(worksheet: XLSX.WorkSheet): number {
  const ref = worksheet["!ref"];
  if (!ref) return 0;
  return Math.max(0, XLSX.utils.decode_range(ref).e.r);
}

export interface ModuleExportConfig {
  label: string;
  model: string;
  excludedFields: string[];
  dateFields: string[];
  decimalFields: string[];
  intFields: string[];
  enumFields: Record<string, string[]>;
  relationFields: string[];
  booleanFields?: string[];
  /** Legacy/alias values that map onto enum entries (normalized lowercase) */
  enumAliases?: Record<string, Record<string, string>>;
}

export const MODULE_EXPORT_CONFIGS: Record<string, ModuleExportConfig> = {
  fundFlow: {
    label: "Fund Flow",
    model: "fundFlow",
    excludedFields: [],
    dateFields: [],
    decimalFields: [
      "miscExp",
      "staffExp",
      "totalProjectCost",
      "completedWorkAmt",
      "proposedDueBillAmount",
      "feeReceived",
    ],
    intFields: [],
    enumFields: {},
    relationFields: ["project"],
  },
  dueBills: {
    label: "Agency Bills",
    model: "dueBill",
    excludedFields: [],
    dateFields: ["billDate", "receiveDate"],
    decimalFields: [
      "grossAmount",
      "sgst",
      "cgst",
      "igst",
      "billAmount",
      "chequeAmount",
      "sd",
      "itTds",
      "receivedAmount",
    ],
    intFields: [],
    enumFields: {
      status: ["PENDING", "PARTIAL", "PAID", "ON_HOLD", "CANCELLED"],
    },
    relationFields: ["project"],
  },
  contractorBills: {
    label: "Consultancy Bills",
    model: "contractorBill",
    excludedFields: [],
    dateFields: ["billDate", "receiveDate"],
    decimalFields: [
      "grossAmount",
      "sgst",
      "cgst",
      "igst",
      "billAmount",
      "chequeAmount",
      "sd",
      "itTds",
      "receivedAmount",
    ],
    intFields: [],
    enumFields: {
      status: ["PENDING", "PARTIAL", "PAID", "ON_HOLD", "CANCELLED"],
    },
    relationFields: ["project"],
  },
  wip: {
    label: "WIP",
    model: "workInProgress",
    excludedFields: [],
    dateFields: [
      "loiReceiptDate",
      "agreementDate",
      "workOrderDate",
      "stipulatedCompletionDate",
      "targetCompletionDate",
      "securityDepositReturnDate",
      "raBill1Date",
      "raBill2Date",
      "raBill3Date",
      "raBill4Date",
      "completionDate",
    ],
    decimalFields: [
      "timeLimitMonths",
      "securityDepositAmount",
      "amountOfWorkDone",
      "finalProgressAmount",
      "raBill1Amount",
      "raBill1SaecFee",
      "raBill1ProjectExpense",
      "raBill2Amount",
      "raBill2SaecFee",
      "raBill2ProjectExpense",
      "raBill3Amount",
      "raBill3SaecFee",
      "raBill3ProjectExpense",
      "raBill4Amount",
      "raBill4SaecFee",
      "raBill4ProjectExpense",
    ],
    intFields: [],
    enumFields: {
      status: ["NOT_STARTED", "IN_PROGRESS", "ON_HOLD", "COMPLETED", "CANCELLED"],
    },
    relationFields: ["project", "hoCoordinator", "roCoordinator"],
  },
  projects: {
    label: "Projects",
    model: "project",
    excludedFields: [],
    dateFields: [
      "agreementDate",
      "workOrderDate",
      "stipulatedCompletionDate",
      "targetCompletionDate",
    ],
    decimalFields: [
      "timeLimitMonths",
      "additionalTimeMonths",
      "targetTimeLimitMonths",
      "estimatedCost",
      "totalFee",
      "totalConsultancyFeeApproved",
      "consultancyFeePercentage",
    ],
    intFields: [],
    enumFields: {
      status: ["ACTIVE", "COMPLETED", "ON_HOLD", "CANCELLED"],
    },
    enumAliases: {
      status: {
        open: "ACTIVE",
        closed: "COMPLETED",
        close: "COMPLETED",
        complete: "COMPLETED",
        done: "COMPLETED",
        hold: "ON_HOLD",
        "on hold": "ON_HOLD",
        on_hold: "ON_HOLD",
        cancel: "CANCELLED",
      },
    },
    relationFields: ["region", "client", "contractor"],
  },
  contractors: {
    label: "Contractors",
    model: "contractor",
    excludedFields: [],
    dateFields: ["agreementDate", "workOrderDate"],
    decimalFields: ["contractAmount", "scheduleBAmount", "finalProgressAmount", "finalProgressProjectExpense"],
    intFields: [],
    enumFields: {},
    relationFields: ["projects"],
  },
  tenders: {
    label: "Tenders",
    model: "tender",
    excludedFields: [],
    dateFields: [
      "tenderDate",
      "preBidMeetingDate",
      "biddingLastDate",
      "dateOfOpening",
      "tenderFeeDate",
      "emdDate",
      "emdReturnCollectionDate",
      "negotiationMeetingDate",
    ],
    decimalFields: ["tenderFeeAmount", "emdAmount", "l1Amount", "l2Amount", "l3Amount"],
    intFields: [],
    booleanFields: ["preBidMeetingAttended", "negotiationMeetingAttended"],
    enumFields: {
      status: ["UNDER_PREPARATION", "SUBMITTED", "UNDER_EVALUATION", "WON", "LOST", "WITHDRAWN", "CANCELLED"],
    },
    relationFields: ["concernAuthority"],
  },
  paymentSchedules: {
    label: "Payment Schedules",
    model: "paymentSchedule",
    excludedFields: [],
    dateFields: ["date", "dueDate"],
    decimalFields: ["amount"],
    intFields: [],
    enumFields: {
      category: ["EXCISE", "GST", "TDS", "VEHICLE_LOAN"],
      status: ["PENDING", "PAID", "OVERDUE", "CANCELLED"],
    },
    relationFields: [],
  },
  vehicleLogBook: {
    label: "Vehicle Log Book",
    model: "vehicle",
    excludedFields: [],
    dateFields: [
      "rcExpiryDate",
      "insuranceExpiryDate",
      "pucExpiryDate",
      "tyreWarrantyExpiryDate",
      "batteryWarrantyExpiryDate",
    ],
    decimalFields: [],
    intFields: ["year"],
    enumFields: {
      status: ["ACTIVE", "INACTIVE", "SOLD"],
    },
    relationFields: ["journeyLogs"],
  },
  assets: {
    label: "Property",
    model: "asset",
    excludedFields: [],
    dateFields: [],
    decimalFields: ["quantity", "assignedQuantity"],
    intFields: ["quantity", "assignedQuantity", "yearOfPurchase"],
    enumFields: {
      status: ["AVAILABLE", "ASSIGNED", "UNDER_MAINTENANCE", "DISPOSED"],
      assigneeType: ["PERSON", "OFFICE"],
    },
    relationFields: ["currentHolder"],
  },
  inOutRegister: {
    label: "In-Out Register",
    model: "inOutRegister",
    excludedFields: ["letterPad"],
    dateFields: ["documentDate", "receivedDate", "replyDueDate"],
    decimalFields: [],
    intFields: [],
    enumFields: {
      direction: ["INWARD", "OUTWARD"],
    },
    booleanFields: [],
    relationFields: ["client", "actionSuggestedStaff", "receivedByStaff", "mode", "documents", "ccStaff", "parentInward", "replies", "project"],
  },
  auditLogs: {
    label: "Audit Logs",
    model: "auditLog",
    excludedFields: ["metadata"],
    dateFields: ["createdAt"],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: ["user"],
  },
  tadaBills: {
    label: "TADA Bills",
    model: "tadaClaim",
    excludedFields: [],
    dateFields: [
      "fromDate",
      "toDate",
      "managerApprovedAt",
      "accountsVerifiedAt",
      "financeApprovedAt",
      "paidAt",
    ],
    decimalFields: [
      "travelExpense",
      "accommodationExp",
      "foodExpense",
      "localConveyance",
      "otherExpense",
      "totalClaimAmount",
      "approvedAmount",
      "advanceAmount",
      "adjustedAmount",
      "balanceAmount",
    ],
    intFields: [],
    enumFields: {
      status: ["DRAFT", "SUBMITTED", "MANAGER_APPROVED", "MANAGER_REJECTED", "ACCOUNTS_VERIFIED", "ACCOUNTS_QUERY", "FINANCE_APPROVED", "PAID"],
    },
    relationFields: ["staff"],
  },
  tasks: {
    label: "Tasks",
    model: "task",
    excludedFields: [],
    dateFields: ["dueDate", "completedAt"],
    decimalFields: [],
    intFields: ["reworkCount"],
    enumFields: {
      status: ["OPEN", "IN_PROGRESS", "PENDING_REVIEW", "COMPLETED", "ON_HOLD", "CANCELLED"],
      priority: ["CRITICAL", "HIGH", "MEDIUM", "LOW"],
    },
    relationFields: ["assignedTo", "assignedBy", "project"],
  },
  clients: {
    label: "Clients",
    model: "client",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: ["contacts"],
  },
  staff: {
    label: "Staff",
    model: "staff",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: ["region", "reportingManager"],
    booleanFields: ["isActive"],
  },
  masters_region: {
    label: "Master - Region",
    model: "region",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_department: {
    label: "Master - Department",
    model: "department",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_designation: {
    label: "Master - Designation",
    model: "designation",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_state: {
    label: "Master - State",
    model: "state",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_city: {
    label: "Master - City",
    model: "city",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: ["state"],
  },
  masters_platform: {
    label: "Master - Platform",
    model: "platform",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_paymentType: {
    label: "Master - Payment Type",
    model: "paymentType",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_assetCategory: {
    label: "Master - Asset Category",
    model: "assetCategory",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_assetMake: {
    label: "Master - Asset Make",
    model: "assetMake",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_assetModel: {
    label: "Master - Asset Model",
    model: "assetModel",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: ["make"],
  },
  masters_orderMaster: {
    label: "Master - Order Master",
    model: "orderMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_workMaster: {
    label: "Master - Work Master",
    model: "workMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_dprMaster: {
    label: "Master - DPR Master",
    model: "dprMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_tsAaMaster: {
    label: "Master - TS/AA Master",
    model: "tsAaMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_typeMaster: {
    label: "Master - Type Master",
    model: "typeMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_workOrderMaster: {
    label: "Master - Work Order Master",
    model: "workOrderMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_drawingMaster: {
    label: "Master - Drawing Master",
    model: "drawingMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_contactMaster: {
    label: "Master - Contact Master",
    model: "contactMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
  },
  masters_modeMaster: {
    label: "Master - Mode Master",
    model: "modeMaster",
    excludedFields: [],
    dateFields: [],
    decimalFields: [],
    intFields: [],
    enumFields: {},
    relationFields: [],
    booleanFields: ["isActive"],
  },
};

export const EXPORTABLE_MODULES = Object.keys(MODULE_EXPORT_CONFIGS);

function flattenRow(
  row: Record<string, unknown>,
  config: ModuleExportConfig
): Record<string, string> {
  const flat: Record<string, string> = {};

  for (const [key, value] of Object.entries(row)) {
    if (config.excludedFields.includes(key)) continue;
    if (config.relationFields.includes(key)) {
      if (value === null) {
        flat[key] = "";
      } else if (typeof value === "object" && value !== null) {
        if (Array.isArray(value)) {
          flat[key] = `[${value.length} items]`;
        } else {
          const obj = value as Record<string, unknown>;
          flat[key] = String(obj.name ?? obj.id ?? JSON.stringify(obj));
        }
      } else {
        flat[key] = String(value ?? "");
      }
      continue;
    }
    if (config.dateFields.includes(key) && value instanceof Date) {
      flat[key] = value.toISOString().split("T")[0];
      continue;
    }
    if (
      config.decimalFields.includes(key) &&
      (value instanceof Prisma.Decimal || typeof value === "object")
    ) {
      flat[key] = String(value);
      continue;
    }
    if (config.booleanFields?.includes(key) && typeof value === "boolean") {
      flat[key] = value ? "Active" : "Inactive";
      continue;
    }
    if (value === null || value === undefined) {
      flat[key] = "";
    } else if (typeof value === "object") {
      flat[key] = JSON.stringify(value);
    } else {
      flat[key] = String(value);
    }
  }

  return flat;
}

// Cells Excel could interpret as formulas (after trimming whitespace, which
// Excel does on CSV import) get a leading apostrophe so they stay literal
// text. A stored value already starting with an apostrophe gets it doubled,
// so parseCsv can unambiguously tell an export-added guard from a
// user-authored apostrophe. Plain numbers ("-500", "+2.5") stay untouched.
const FORMULA_START = /^\s*[=+\-@]/;
const PLAIN_NUMBER = /^[-+]?\d*\.?\d+([eE][-+]?\d+)?$/;

function escapeCsvField(value: string): string {
  if (value.startsWith("'") || (FORMULA_START.test(value) && !PLAIN_NUMBER.test(value.trim()))) {
    value = `'${value}`;
  }
  if (value.includes(",") || value.includes('"') || value.includes("\n") || value.includes("\r")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

// Reverses escapeCsvField: drop one leading apostrophe only when the
// remainder marks it as export-added (starts with another apostrophe or a
// formula char). A user-supplied apostrophe before ordinary text survives.
// Known limitation: an externally authored cell like "'=SUM(A1:A2)" is
// indistinguishable from our guarded export and will un-escape to
// "=SUM(A1:A2)". Resolving that ambiguity would require corrupting real
// exports, so the rule stays — XLSX is the preferred Excel interchange.
function unescapeCsvField(value: string): string {
  if (value.startsWith("'")) {
    const rest = value.slice(1);
    if (rest.startsWith("'") || (FORMULA_START.test(rest) && !PLAIN_NUMBER.test(rest.trim()))) {
      return rest;
    }
  }
  return value;
}

export function rowsToCsv(rows: Record<string, unknown>[], config: ModuleExportConfig): string {
  if (rows.length === 0) {
    return "";
  }

  const flatRows = rows.map((row) => flattenRow(row, config));
  const headers = Object.keys(flatRows[0]);

  const lines: string[] = [headers.join(",")];

  for (const row of flatRows) {
    const values = headers.map((h) => escapeCsvField(row[h] ?? ""));
    lines.push(values.join(","));
  }

  return CSV_BOM + lines.join("\n");
}

export function rowsToJson(rows: Record<string, unknown>[], config: ModuleExportConfig): string {
  const flatRows = rows.map((row) => flattenRow(row, config));
  return JSON.stringify(flatRows, null, 2);
}

export function rowsToXlsx(rows: Record<string, unknown>[], config: ModuleExportConfig): Buffer {
  const flatRows = rows.map((row) => flattenRow(row, config));
  const ws = XLSX.utils.json_to_sheet(flatRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, config.label.slice(0, 31));
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function exportData(
  rows: Record<string, unknown>[],
  moduleKey: string,
  format: ExportFormat
): string | Buffer {
  const config = MODULE_EXPORT_CONFIGS[moduleKey];
  if (!config) throw new Error(`Unknown module: ${moduleKey}`);

  if (format === "json") {
    return rowsToJson(rows, config);
  }
  if (format === "xlsx") {
    return rowsToXlsx(rows, config);
  }
  return rowsToCsv(rows, config);
}

export function parseCsv(csvContent: string): Record<string, string>[] {
  // Strip a UTF-8 BOM so it never becomes part of the first header.
  if (csvContent.startsWith(CSV_BOM)) {
    csvContent = csvContent.slice(CSV_BOM.length);
  }
  const grid = parseCsvGrid(csvContent);
  if (grid.length === 0) return [];

  const headers = grid[0].map((h) => h.trim());
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < grid.length; i++) {
    const values = grid[i];
    const row: Record<string, string> = {};
    headers.forEach((header, idx) => {
      row[header] = unescapeCsvField(values[idx] ?? "");
    });
    const isEmpty = Object.values(row).every((v) => v.trim() === "");
    if (!isEmpty) {
      rows.push(row);
    }
  }

  return rows;
}

// Character-level CSV scanner: honors quoted commas, doubled quotes and
// newlines embedded inside quoted fields, plus CRLF line endings.
function parseCsvGrid(content: string): string[][] {
  const grid: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const flushRow = () => {
    row.push(field);
    field = "";
    if (row.some((f) => f.trim() !== "")) grid.push(row);
    row = [];
  };

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && content[i + 1] === "\n") i++;
      flushRow();
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) flushRow();
  return grid;
}

export function parseJson(jsonContent: string): Record<string, unknown>[] {
  const parsed = JSON.parse(jsonContent);
  if (!Array.isArray(parsed)) {
    throw new Error("JSON content must be an array of objects");
  }
  return parsed as Record<string, unknown>[];
}

export function getExportFilename(moduleKey: string, format: ExportFormat): string {
  const config = MODULE_EXPORT_CONFIGS[moduleKey];
  const date = new Date().toISOString().split("T")[0];
  const ext = format === "csv" ? "csv" : format === "json" ? "json" : "xlsx";
  return `${config.label.toLowerCase().replace(/\s+/g, "-")}-${date}.${ext}`;
}

// ---------- Bulk import safety: Unassigned sentinel + dry-run preview ----------

// Blank relation cells in bulk imports resolve to these dedicated sentinel
// master records — never to the first real record in the table.
export const UNASSIGNED_REGION_NAME = "Unassigned";
export const UNASSIGNED_CLIENT_NAME = "Unassigned";

export interface BulkImportPreviewRow {
  rowNumber: number;
  data: Record<string, string>;
  warnings: string[];
  error?: string;
}

export interface BulkImportPreviewResult {
  totalRows: number;
  validRows: number;
  errorRows: number;
  unrecognizedColumns: string[];
  defaultFillWarnings: string[];
  previewRows: BulkImportPreviewRow[];
}

// Maps every exportable/importable module key to its RBAC resource so the
// export/import server actions can enforce per-module access. masters_* keys
// resolve to "masters" via resourceForExportImportModule.
export const IMPORT_EXPORT_MODULE_RESOURCES: Record<string, string> = {
  fundFlow: "fundFlow",
  dueBills: "dueBills",
  contractorBills: "contractorBills",
  wip: "wip",
  projects: "projectManagement",
  contractors: "contractors",
  tenders: "tenders",
  paymentSchedules: "paymentSchedules",
  vehicleLogBook: "vehicleLogBook",
  assets: "assets",
  inOutRegister: "inOutRegister",
  auditLogs: "auditLog",
  tadaBills: "tadaBills",
  tasks: "taskManagement",
  clients: "clientManagement",
  staff: "staffManagement",
};

export function resourceForExportImportModule(module: string): string | null {
  if (module.startsWith("masters_")) return "masters";
  return IMPORT_EXPORT_MODULE_RESOURCES[module] ?? null;
}
