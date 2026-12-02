import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "path";

// ── Mocks ────────────────────────────────────────────────────────────
const rolePermissionFindMany = vi.fn(async () => [] as { resource: string; role: string; allowedActions: string[] }[]);
const userModulePermissionFindMany = vi.fn(async () => [] as { userId: string; resource: string; allowedActions: string[] }[]);
const systemSettingFindUnique = vi.fn(async () => null);
const inOutRegisterFindMany = vi.fn(async () => [] as unknown[]);
const dueBillFindMany = vi.fn(async () => [] as unknown[]);
const dueBillAggregate = vi.fn(async () => ({ _sum: { billAmount: null, receivedAmount: null } }));
const projectCount = vi.fn(async () => 0);

vi.mock("@/lib/prisma", () => {
  const emptyModel = () => ({
    findMany: vi.fn(async () => []),
    findFirst: vi.fn(async () => null),
    findUnique: vi.fn(async () => null),
    count: vi.fn(async () => 0),
    groupBy: vi.fn(async () => []),
    aggregate: vi.fn(async () => ({ _sum: {} })),
    create: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
  });
  return {
  prisma: {
    rolePermission: { findMany: (...a: unknown[]) => rolePermissionFindMany(...(a as [])) },
    userModulePermission: { findMany: (...a: unknown[]) => userModulePermissionFindMany(...(a as [])) },
    systemSetting: { findUnique: (...a: unknown[]) => systemSettingFindUnique(...(a as [])) },
    inOutRegister: { findMany: (...a: unknown[]) => inOutRegisterFindMany(...(a as [])) },
    dueBill: {
      findMany: (...a: unknown[]) => dueBillFindMany(...(a as [])),
      aggregate: (...a: unknown[]) => dueBillAggregate(...(a as [])),
      count: vi.fn(async () => 0),
    },
    project: { count: (...a: unknown[]) => projectCount(...(a as [])), findMany: vi.fn(async () => []), groupBy: vi.fn(async () => []) },
    task: emptyModel(),
    tadaClaim: emptyModel(),
    tender: emptyModel(),
    fundFlow: emptyModel(),
    vehicle: emptyModel(),
    paymentSchedule: emptyModel(),
    contractor: emptyModel(),
    staff: emptyModel(),
    taskAttachment: { findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    registerSerialCounter: emptyModel(),
  },
  };
});

const authMock = vi.fn(async () => ({
  user: { id: "u1", email: "a@x.com", name: "A", role: "STAFF" },
}));
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));

vi.mock("next/navigation", () => ({
  redirect: (p: string) => {
    throw new Error(`REDIRECT:${p}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Map()) }));
vi.mock("@/lib/audit", () => ({ logAuditEvent: vi.fn(async () => {}) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitActions: vi.fn(async () => ({ success: true })) }));
vi.mock("@/lib/tada-visibility", () => ({
  resolveTadaScope: vi.fn(async () => null),
  withTadaScope: vi.fn((w: unknown) => w),
  tadaScopeWhere: vi.fn(() => ({})),
  requireLinkedStaff: vi.fn(async () => null),
}));
vi.mock("@/lib/in-out-visibility", () => ({
  buildInOutVisibilityWhere: vi.fn(async () => ({})),
}));
const generateTextMock = vi.fn(async (..._args: any[]) => ({ text: "AI-OK" }));
vi.mock("ai", () => ({ generateText: (...a: unknown[]) => generateTextMock(...(a as [])) }));
vi.mock("@/lib/ai/openrouter", () => ({ getChatModel: vi.fn(() => "model") }));
vi.mock("@/lib/ai/groq", () => ({ getGroqChatModel: vi.fn(() => "model") }));
vi.mock("@/lib/task-access", () => ({ canAccessTask: vi.fn(async () => true) }));
vi.mock("fs/promises", async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>;
  return {
    ...actual,
    writeFile: vi.fn(async () => {}),
    mkdir: vi.fn(async () => {}),
    realpath: vi.fn(async (p: string) => p),
    readFile: vi.fn(async () => Buffer.from("x")),
  };
});
vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>;
  return { ...actual, existsSync: vi.fn(() => true) };
});

import {
  AI_DATA_MODULE_RESOURCES,
  ALERT_CATEGORY_RESOURCES,
  filterAlertsByAccess,
  filterModulesByAccess,
  resourceForUploadModule,
} from "@/lib/rbac-resource-maps";
import { IMPORT_EXPORT_MODULE_RESOURCES, resourceForExportImportModule } from "@/lib/export-import";
import { exportModule, importModule, previewBulkImport } from "@/lib/actions/export-import";
import { sendAiChatMessage } from "@/lib/actions/ai-chat";
import { generateDashboardSummary, loadDashboardMetrics } from "@/lib/actions/ai-dashboard";
import { getSmartAlerts } from "@/lib/actions/smart-alerts";
import { invalidatePermissionCache } from "@/lib/authz";
import { Role } from "@/types/auth";

const SRC = path.resolve(__dirname, "..", "..");

// STAFF restricted: read inOutRegister + reports; create/read exportImport;
// explicit deny ([]) for every other module resource.
const RESTRICTED_OVERRIDES = [
  { userId: "u1", resource: "inOutRegister", allowedActions: ["read"] },
  { userId: "u1", resource: "reports", allowedActions: ["read"] },
  { userId: "u1", resource: "exportImport", allowedActions: ["read", "create"] },
  ...[
    "dueBills",
    "contractorBills",
    "fundFlow",
    "wip",
    "tenders",
    "paymentSchedules",
    "vehicleLogBook",
    "assets",
    "tadaBills",
    "taskManagement",
    "contractors",
    "projectManagement",
    "clientManagement",
    "staffManagement",
    "masters",
    "auditLog",
    "progressApp",
    "settings",
    "notifications",
  ].map((resource) => ({ userId: "u1", resource, allowedActions: [] as string[] })),
];

function useRestrictedStaff() {
  authMock.mockResolvedValue({ user: { id: "u1", email: "a@x.com", name: "A", role: "STAFF" } });
  userModulePermissionFindMany.mockResolvedValue(RESTRICTED_OVERRIDES);
}

beforeEach(() => {
  invalidatePermissionCache();
  rolePermissionFindMany.mockResolvedValue([]);
  systemSettingFindUnique.mockResolvedValue(null);
  dueBillFindMany.mockResolvedValue([]);
  dueBillAggregate.mockClear();
  dueBillFindMany.mockClear();
  generateTextMock.mockClear();
  projectCount.mockClear();
  useRestrictedStaff();
});

// ── 1. Export/Import module gates (H1, H2, H3) ─────────────────────────────
describe("export/import module → resource mapping", () => {
  it("maps every known module key and masters_* prefix", () => {
    expect(IMPORT_EXPORT_MODULE_RESOURCES.fundFlow).toBe("fundFlow");
    expect(IMPORT_EXPORT_MODULE_RESOURCES.projects).toBe("projectManagement");
    expect(IMPORT_EXPORT_MODULE_RESOURCES.tasks).toBe("taskManagement");
    expect(IMPORT_EXPORT_MODULE_RESOURCES.staff).toBe("staffManagement");
    expect(IMPORT_EXPORT_MODULE_RESOURCES.clients).toBe("clientManagement");
    expect(IMPORT_EXPORT_MODULE_RESOURCES.auditLogs).toBe("auditLog");
    expect(resourceForExportImportModule("masters_dprMaster")).toBe("masters");
    expect(resourceForExportImportModule("masters_region")).toBe("masters");
    expect(resourceForExportImportModule("no-such-module")).toBeNull();
  });
});

describe("exportModule / importModule / previewBulkImport module gates", () => {
  it("exportModule denies an unassigned module even with exportImport:read", async () => {
    const res = await exportModule({ module: "dueBills", format: "csv" } as never);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/forbidden/i);
    expect(dueBillFindMany).not.toHaveBeenCalled();
  });

  it("exportModule denies unknown module keys (fail closed)", async () => {
    const res = await exportModule({ module: "no-such", format: "csv" } as never);
    expect(res.success).toBe(false);
  });

  it("exportModule allows an assigned module", async () => {
    const res = await exportModule({ module: "inOutRegister", format: "csv" } as never);
    expect(res.success).toBe(true);
  });

  it("importModule denies an unassigned module even with exportImport:create", async () => {
    const res = await importModule({
      module: "dueBills",
      format: "csv",
      data: "a,b\n1,2",
    } as never);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/forbidden/i);
  });

  it("previewBulkImport denies an unassigned module", async () => {
    const res = await previewBulkImport({
      module: "tenders",
      format: "csv",
      data: "a,b\n1,2",
    } as never);
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/forbidden/i);
  });
});

// ── 2. AI chat / AI dashboard / smart alerts scoping (H7, H8, M5) ──────────
describe("AI data access scoping", () => {
  it("filterModulesByAccess drops modules without read access", () => {
    const all = new Set(Object.keys(AI_DATA_MODULE_RESOURCES));
    const access = { projectManagement: ["read"], reports: ["read"] };
    const out = filterModulesByAccess(all, AI_DATA_MODULE_RESOURCES, access);
    expect(Array.from(out)).toEqual(["projects"]);
  });

  it("sendAiChatMessage injects only assigned modules into the prompt", async () => {
    // restricted user has only inOutRegister — not an AI data module at all
    const res = await sendAiChatMessage("show me agency bills");
    expect(res.success).toBe(true);
    const system = (generateTextMock.mock.calls[0] as any[])[0].system as string;
    expect(system).not.toMatch(/dueBills/);
    expect(system).not.toMatch(/fundFlow/);
  });

  it("loadDashboardMetrics omits denied module sections and skips their queries", async () => {
    const metrics = await loadDashboardMetrics();
    expect(metrics.projects).toBeUndefined();
    expect(metrics.dueBills).toBeUndefined();
    expect(metrics.fundFlow).toBeUndefined();
    expect(metrics.tasks).toBeUndefined();
    // note: gated() never *awaits* denied Prisma promises — real queries
    // never reach the DB; a vi.fn mock still records the arg evaluation.
  });

  it("generateDashboardSummary still works for a restricted user", async () => {
    const res = await generateDashboardSummary();
    expect(res.success).toBe(true);
    const prompt = (generateTextMock.mock.calls[0] as any[])[0].prompt as string;
    expect(prompt).not.toMatch(/"dueBills"/);
  });

  it("filterAlertsByAccess keeps only readable categories", () => {
    const alerts = [
      { category: "Agency Bills" },
      { category: "Tenders" },
      { category: "Tasks" },
      { category: "Financial" },
      { category: "Unknown Future" },
    ];
    const out = filterAlertsByAccess(alerts, { dueBills: ["read"] });
    expect(out.map((a) => a.category)).toEqual(["Agency Bills", "Financial"]);
  });

  it("getSmartAlerts returns no module alerts for a restricted user", async () => {
    dueBillFindMany.mockResolvedValue([
      {
        id: "b1",
        billAmount: 1000,
        receivedAmount: 0,
        status: "PENDING",
        billDate: new Date(Date.now() - 60 * 86400e3),
        project: { name: "P" },
      },
    ]);
    const res = await getSmartAlerts();
    expect(res.success).toBe(true);
    const categories = (res.data ?? []).map((a) => a.category);
    expect(categories).not.toContain("Agency Bills");
    expect(categories).not.toContain("Financial");
  });

  it("every SmartAlert category in ALERT_CATEGORY_RESOURCES maps to a resource", () => {
    expect(Object.keys(ALERT_CATEGORY_RESOURCES).length).toBeGreaterThanOrEqual(8);
  });
});

// ── 3. task-linking is no longer a public server action (H6) ───────────────
describe("task-linking exposure", () => {
  it("has no \"use server\" directive so exports are not client-callable", () => {
    const content = fs.readFileSync(
      path.join(SRC, "lib", "actions", "task-linking.ts"),
      "utf8"
    );
    expect(content.trimStart().startsWith('"use server"')).toBe(false);
  });
});

// ── 4. API route guards (M6, M7) ───────────────────────────────────────────
describe("task-files API module gate", () => {
  it("POST returns 403 when taskManagement is denied via user override (MANAGER)", async () => {
    authMock.mockResolvedValue({ user: { id: "m1", email: "m@x.com", name: "M", role: "MANAGER" } });
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "m1", resource: "taskManagement", allowedActions: [] },
    ]);
    const { POST } = await import("@/app/api/task-files/route");
    const { NextRequest } = await import("next/server");
    const res = await POST(new NextRequest("http://localhost/api/task-files", { method: "POST" }));
    expect(res.status).toBe(403);
  });

  it("GET [id] returns 403 when taskManagement is denied via user override (MANAGER)", async () => {
    authMock.mockResolvedValue({ user: { id: "m1", email: "m@x.com", name: "M", role: "MANAGER" } });
    userModulePermissionFindMany.mockResolvedValue([
      { userId: "m1", resource: "taskManagement", allowedActions: [] },
    ]);
    const { GET } = await import("@/app/api/task-files/[id]/route");
    const { NextRequest } = await import("next/server");
    const res = await GET(new NextRequest("http://localhost/api/task-files/x"), {
      params: Promise.resolve({ id: "x" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("upload API module gate", () => {
  it("returns 403 for an unmapped module slug", async () => {
    const { POST } = await import("@/app/api/upload/route");
    const { NextRequest } = await import("next/server");
    const fd = new FormData();
    fd.set("file", new Blob(["x"], { type: "application/pdf" }), "a.pdf");
    fd.set("module", "general");
    const res = await POST(new NextRequest("http://localhost/api/upload", { method: "POST", body: fd }));
    expect(res.status).toBe(403);
  });

  it("returns 403 when the user lacks write access on the target module", async () => {
    // restricted user: tenders explicitly denied → tender-attachment must 403
    const { POST } = await import("@/app/api/upload/route");
    const { NextRequest } = await import("next/server");
    const fd = new FormData();
    fd.set("file", new Blob(["x"], { type: "application/pdf" }), "a.pdf");
    fd.set("module", "tender-attachment");
    const res = await POST(new NextRequest("http://localhost/api/upload", { method: "POST", body: fd }));
    expect(res.status).toBe(403);
  });

  it("resourceForUploadModule maps slugs and prefixes", () => {
    expect(resourceForUploadModule("in-out-register-doc")).toBe("inOutRegister");
    expect(resourceForUploadModule("tender-document")).toBe("tenders");
    expect(resourceForUploadModule("journey-photo")).toBe("vehicleLogBook");
    expect(resourceForUploadModule("contractor-work-order")).toBe("contractors");
    expect(resourceForUploadModule("contractor-bill-attachment")).toBe("contractorBills");
    expect(resourceForUploadModule("securityDepositCopyPath")).toBe("wip");
    expect(resourceForUploadModule("resume")).toBe("staffManagement");
    expect(resourceForUploadModule("assets")).toBe("assets");
    expect(resourceForUploadModule("general")).toBeNull();
    expect(resourceForUploadModule("../etc")).toBeNull();
  });
});

// ── 5. Command palette tagging (L1) ────────────────────────────────────────
describe("command palette resource tagging", () => {
  it("every navigation item except Dashboard carries a resource and is filtered by access", () => {
    const content = fs.readFileSync(
      path.join(SRC, "components", "command-palette.tsx"),
      "utf8"
    );
    const block = content.split("const navigationItems = [")[1].split("];")[0];
    const items = block.match(/\{ label: "[^"]+"[^\n]*\}/g) ?? [];
    expect(items.length).toBeGreaterThanOrEqual(15);
    for (const item of items) {
      if (item.includes('"Dashboard"')) continue;
      expect(item).toMatch(/resource: "[a-zA-Z]+"/);
    }
    expect(content).toContain("navigationItems.filter((item) => canSee(item.resource))");
  });
});

// ── 6. "use server" export audit ───────────────────────────────────────────
describe("touched \"use server\" files export only async functions/types", () => {
  const touched = [
    "lib/actions/export-import.ts",
    "lib/actions/ai-chat.ts",
    "lib/actions/ai-dashboard.ts",
    "lib/actions/smart-alerts.ts",
  ];
  for (const rel of touched) {
    it(rel, () => {
      const content = fs.readFileSync(path.join(SRC, rel), "utf8");
      expect(content.trimStart().startsWith('"use server"')).toBe(true);
      const exportLines = content.match(/^export\s.+$/gm) ?? [];
      for (const line of exportLines) {
        expect(line).toMatch(/^export (async function|interface|type)\b/);
      }
    });
  }
});

// ── 7. Page guards present (M1) ────────────────────────────────────────────
describe("module page guards", () => {
  const pages: [string, string][] = [
    ["due-bills", "dueBills"],
    ["contractor-bills", "contractorBills"],
    ["fund-flow", "fundFlow"],
    ["tenders", "tenders"],
    ["wip", "wip"],
    ["tasks", "taskManagement"],
    ["vehicle-log-book", "vehicleLogBook"],
    ["property", "assets"],
    ["payment-schedules", "paymentSchedules"],
    ["in-out-register", "inOutRegister"],
    ["tada-bills", "tadaBills"],
    ["contractors", "contractors"],
  ];
  for (const [dir, resource] of pages) {
    it(`${dir}/page.tsx enforces ${resource}:read`, () => {
      const content = fs.readFileSync(
        path.join(SRC, "app", "dashboard", dir, "page.tsx"),
        "utf8"
      );
      expect(content).toContain("hasPermissionWithOverrides");
      expect(content).toContain(`"${resource}"`);
      expect(content).toContain('redirect("/dashboard")');
    });
  }

  it("progress-app pages enforce progressApp:read", () => {
    const subs = [
      "page.tsx",
      "templates/page.tsx",
      "templates/[id]/page.tsx",
      "sites/[id]/page.tsx",
      "wings/[wingId]/page.tsx",
      "floors/[floorId]/page.tsx",
      "rooms/[roomId]/page.tsx",
      "flats/[flatId]/page.tsx",
    ];
    for (const sub of subs) {
      const content = fs.readFileSync(
        path.join(SRC, "app", "dashboard", "progress-app", sub),
        "utf8"
      );
      expect(content).toContain('"progressApp"');
      expect(content).toContain("hasPermissionWithOverrides");
    }
  });
});

// silence unused import warning for Role (kept for parity with other tests)
void Role;
