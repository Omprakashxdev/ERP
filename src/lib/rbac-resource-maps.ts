// Central RBAC resource-key maps for non-page namespaces: AI data modules,
// smart-alert categories, and upload field/module slugs. Plain .ts — safe to
// import from "use server" action files, API routes, and tests.

// AI chat data modules (getAiDataAccess keys) → RBAC resource.
export const AI_DATA_MODULE_RESOURCES: Record<string, string> = {
  projects: "projectManagement",
  dueBills: "dueBills",
  fundFlow: "fundFlow",
  tadaClaims: "tadaBills",
  tenders: "tenders",
  tasks: "taskManagement",
  vehicles: "vehicleLogBook",
  paymentSchedules: "paymentSchedules",
  contractors: "contractors",
};

// SmartAlert.category display labels → RBAC resource. "Financial" is derived
// purely from DueBill aggregates.
export const ALERT_CATEGORY_RESOURCES: Record<string, string> = {
  "Agency Bills": "dueBills",
  Tasks: "taskManagement",
  Vehicles: "vehicleLogBook",
  "TADA Bills": "tadaBills",
  Tenders: "tenders",
  "Payment Schedules": "paymentSchedules",
  Contractors: "contractors",
  Financial: "dueBills",
};

// Keep a module set (e.g. the AI data-access set) intersected with the user's
// effective module access. Modules without a mapped resource are dropped.
export function filterModulesByAccess<T>(
  modules: Set<T>,
  moduleResources: Record<string, string>,
  access: Record<string, string[]>
): Set<T> {
  const out = new Set<T>();
  for (const m of modules) {
    const resource = moduleResources[String(m)];
    if (resource && (access[resource] ?? []).includes("read")) out.add(m);
  }
  return out;
}

// Keep only alerts whose category's resource the user can read. Unmapped
// categories are dropped (fail closed — a future alert type must opt in).
export function filterAlertsByAccess<T extends { category: string }>(
  alerts: T[],
  access: Record<string, string[]>
): T[] {
  return alerts.filter((a) => {
    const resource = ALERT_CATEGORY_RESOURCES[a.category];
    return resource !== undefined && (access[resource] ?? []).includes("read");
  });
}

// ── Upload module slugs ──────────────────────────────────────────────────
// FileUploadField posts its field `id` as the module slug; the document
// uploaders post explicit constants. Exact slugs are checked first, then
// prefixes. Anything unmapped returns null → the API route returns 403.
const UPLOAD_MODULE_EXACT: Record<string, string> = {
  "in-out-register-doc": "inOutRegister",
  "due-bill-attachment": "dueBills",
  "contractor-bill-attachment": "contractorBills",
  "payment-schedules": "paymentSchedules",
  "tada-bills": "tadaBills",
  assets: "assets",
  // WIP form document fields (wip-form.tsx)
  securityDepositCopyPath: "wip",
  loiCopyPath: "wip",
  workOrderCopyPath: "wip",
  agreementCopyPath: "wip",
  annexure3aPath: "wip",
  completionCertificatePath: "wip",
  finalProgressPath: "wip",
  // Staff/employee document fields (employee/staff-table.tsx)
  dailyReporting: "staffManagement",
  officeTimeFrame: "staffManagement",
  addressProof: "staffManagement",
  degreeCertificate: "staffManagement",
  interviewForm: "staffManagement",
  leavePolicy: "staffManagement",
  letterOfGuarantee: "staffManagement",
  resume: "staffManagement",
  photoIdProof: "staffManagement",
};

const UPLOAD_MODULE_PREFIXES: [string, string][] = [
  ["contractor-bill-", "contractorBills"],
  ["due-bill-", "dueBills"],
  ["contractor-", "contractors"],
  ["in-out-register-", "inOutRegister"],
  ["tender-", "tenders"],
  ["journey-", "vehicleLogBook"],
  ["vehicle-", "vehicleLogBook"],
  ["payment-schedule", "paymentSchedules"],
  ["tada-", "tadaBills"],
  ["wip-", "wip"],
  ["raBill", "dueBills"],
];

export function resourceForUploadModule(slug: string): string | null {
  const exact = UPLOAD_MODULE_EXACT[slug];
  if (exact) return exact;
  for (const [prefix, resource] of UPLOAD_MODULE_PREFIXES) {
    if (slug.startsWith(prefix)) return resource;
  }
  return null;
}
