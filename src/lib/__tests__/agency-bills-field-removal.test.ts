import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Decimal } from "@prisma/client/runtime/library";
import {
  dueBillCreateSchema,
  dueBillUpdateSchema,
} from "@/lib/schemas/due-bill";
import { createDueBill, updateDueBill } from "../actions/due-bill";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";

vi.mock("../actions/wrapper", () => ({
  withPermission: vi.fn(),
  checkRateLimit: vi.fn(),
  audit: vi.fn(),
  sanitizeForAudit: vi
    .fn()
    .mockImplementation(async (input: Record<string, unknown>) => input),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    dueBill: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      aggregate: vi.fn(),
    },
    fundFlow: {
      update: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const ROOT = path.resolve(__dirname, "..", "..", "..");
function readSrc(rel: string): string {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const PROJECT_ID = "c1234567890123456789012345";
const BILL_ID = "c1234567890123456789012346";

function dec(value: string | number): Decimal {
  return new Decimal(String(value));
}

function mockWithPermission() {
  vi.mocked(withPermission).mockImplementation(
    async (_resource, _action, fn) => {
      try {
        return {
          success: true,
          data: await fn({ id: "user-1", role: "ADMIN" }),
        };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Action failed",
        };
      }
    }
  );
}

describe("agency bills schema — Status/Gross/GST/Net optional (CR3 P14-15)", () => {
  it("create schema accepts a payload with status/gross/sgst/cgst fully omitted", () => {
    const parsed = dueBillCreateSchema.parse({
      projectId: PROJECT_ID,
      scheme: "1st RA",
    });
    expect(parsed.grossAmount).toBeUndefined();
    expect(parsed.sgst).toBeUndefined();
    expect(parsed.cgst).toBeUndefined();
    expect(parsed.status).toBeUndefined();
  });

  it("create schema still accepts explicit values (import/backward compat)", () => {
    const parsed = dueBillCreateSchema.parse({
      projectId: PROJECT_ID,
      scheme: "1st RA",
      grossAmount: "100000",
      sgst: "9000",
      cgst: "9000",
      status: "ON_HOLD",
    });
    expect(String(parsed.grossAmount)).toBe("100000");
    expect(String(parsed.sgst)).toBe("9000");
    expect(parsed.status).toBe("ON_HOLD");
  });

  it("update schema emits no removed fields when omitted", () => {
    const parsed = dueBillUpdateSchema.parse({ id: BILL_ID });
    for (const k of ["grossAmount", "sgst", "cgst", "status", "billAmount"]) {
      expect(k in parsed).toBe(false);
    }
  });

  it("update schema accepts partial edits without emitting removed fields", () => {
    const parsed = dueBillUpdateSchema.parse({
      id: BILL_ID,
      remarks: "note",
      receiveDate: "2026-01-15",
    });
    expect(parsed.remarks).toBe("note");
    expect("grossAmount" in parsed).toBe(false);
    expect("sgst" in parsed).toBe(false);
    expect("cgst" in parsed).toBe(false);
    expect("status" in parsed).toBe(false);
  });

  it("still rejects negative amounts when provided", () => {
    expect(() =>
      dueBillCreateSchema.parse({
        projectId: PROJECT_ID,
        scheme: "X",
        grossAmount: "-5",
      })
    ).toThrow();
  });
});

describe("due-bill actions — safe create defaults and edit preservation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockWithPermission();
  });

  it("createDueBill applies 0/PENDING defaults when fields are omitted", async () => {
    vi.mocked(prisma.dueBill.create).mockResolvedValue({
      id: BILL_ID,
      projectId: PROJECT_ID,
    } as never);

    const res = await createDueBill({
      projectId: PROJECT_ID,
      scheme: "Scheme A",
    } as never);

    expect(res.success).toBe(true);
    const data = vi.mocked(prisma.dueBill.create).mock.calls[0][0].data;
    expect(String(data.grossAmount)).toBe("0");
    expect(String(data.sgst)).toBe("0");
    expect(String(data.cgst)).toBe("0");
    expect(String(data.billAmount)).toBe("0");
    expect(data.status).toBe("PENDING");
  });

  it("updateDueBill preserves stored gross/GST/status when fields are omitted", async () => {
    vi.mocked(prisma.dueBill.findUnique).mockResolvedValue({
      id: BILL_ID,
      projectId: PROJECT_ID,
      grossAmount: dec("100000"),
      sgst: dec("9000"),
      cgst: dec("9000"),
      igst: dec("0"),
      chequeAmount: dec("50000"),
      sd: dec("0"),
      itTds: dec("0"),
      receivedAmount: dec("50000"),
      billAmount: dec("118000"),
      status: "ON_HOLD",
      billDate: new Date("2026-01-10"),
      receiveDate: new Date("2026-01-15"),
      remarks: null,
    } as never);
    vi.mocked(prisma.dueBill.update).mockResolvedValue({
      id: BILL_ID,
      projectId: PROJECT_ID,
    } as never);

    const res = await updateDueBill({
      id: BILL_ID,
      remarks: "updated note",
    } as never);

    expect(res.success).toBe(true);
    const data = vi.mocked(prisma.dueBill.update).mock.calls[0][0].data;
    expect("grossAmount" in data).toBe(false);
    expect("sgst" in data).toBe(false);
    expect("cgst" in data).toBe(false);
    // defaulted money fields not sent by the caller must not clobber either
    expect("chequeAmount" in data).toBe(false);
    // stored ON_HOLD must survive — never reset to PENDING on unrelated edits
    expect(data.status).toBe("ON_HOLD");
    // computed columns still reconcile from stored components
    expect(String(data.billAmount)).toBe("118000");
    expect(data.remarks).toBe("updated note");
  });

  it("existing bills load for editing without error (schema tolerates stored values)", () => {
    const parsed = dueBillUpdateSchema.parse({
      id: BILL_ID,
      receiveDate: "2026-01-15",
      remarks: "historical bill has gross=100000 in DB",
    });
    expect(parsed.id).toBe(BILL_ID);
  });
});

describe("agency bills UI — removed fields absent from form/table/filters", () => {
  it("form has no Gross/GST/Net/Status inputs or auto-calc leftovers", () => {
    const src = readSrc("src/app/dashboard/due-bills/due-bill-form.tsx");
    expect(src).not.toMatch(
      /grossAmount|calcNinePercentGst|form\.status|htmlFor="status"|id="status"/
    );
    expect(src).not.toMatch(/billAmount|pendingAmount/);
    // remaining fields still present
    expect(src).toContain('htmlFor="scheme"');
    expect(src).toContain('htmlFor="receiveDate"');
    expect(src).toContain('htmlFor="chequeAmount"');
  });

  it("table has no Gross/GST/Bill Amt/Status columns or status badge", () => {
    const src = readSrc("src/app/dashboard/due-bills/due-bills-table.tsx");
    for (const key of ["gross", "sgst", "cgst", "billAmt", "status"]) {
      expect(src).not.toContain(`isVisible("${key}")`);
      expect(src).not.toContain(`key: "${key}"`);
    }
    expect(src).not.toMatch(/statusVariantMap|<Badge|filter\.status/);
    // remaining columns still wired
    for (const key of ["received", "cheque", "sd", "itTds", "rcvDate"]) {
      expect(src).toContain(`isVisible("${key}")`);
    }
  });

  it("filters have no Status control", () => {
    const src = readSrc("src/app/dashboard/due-bills/due-bills-filters.tsx");
    expect(src).not.toMatch(
      /due-bills-status|DueBillStatus|setStatus|initialFilter\.status|params\.set\("status"/
    );
  });
});
