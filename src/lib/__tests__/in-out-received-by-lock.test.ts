import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { createInOutRegister, updateInOutRegister } from "@/lib/actions/in-out-register";
import { withPermission } from "@/lib/actions/wrapper";

vi.mock("@/lib/authz", () => ({ hasPermissionWithOverrides: async () => true }));

vi.mock("@/lib/actions/wrapper", () => ({
  withPermission: vi.fn(),
  checkRateLimit: vi.fn(),
  audit: vi.fn(),
  sanitizeForAudit: vi.fn(async (v: unknown) => v),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/in-out-recipients", async (load) => ({
  ...(await load<typeof import("@/lib/in-out-recipients")>()),
  registerRecipients: async () => [
    { id: "csta000000000000000000001", userId: null, blocked: false },
  ],
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    inOutRegister: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(async (a: { data: unknown }) => ({ id: "centry1", ...(a.data as object) })),
      update: vi.fn(async (a: { data: unknown }) => ({ id: "centry1", ...(a.data as object) })),
      delete: vi.fn(),
    },
    inOutRegisterDocument: { deleteMany: vi.fn(), createMany: vi.fn() },
    inOutRegisterCcStaff: { deleteMany: vi.fn(), createMany: vi.fn() },
    staff: { findUnique: vi.fn(), findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
    client: { findUnique: vi.fn(async () => ({ id: "cclt000000000000000000001" })) },
    modeMaster: { findUnique: vi.fn(async () => null) },
    branchCode: { findUnique: vi.fn(async () => null) },
    project: { findUnique: vi.fn(async () => null) },
    pendingInOutUpload: { findMany: vi.fn(async () => []), deleteMany: vi.fn() },
    task: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []), create: vi.fn(), count: vi.fn(async () => 0) },
    notification: { create: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(async () => [{ lastSeq: 6 }]),
    $executeRaw: vi.fn(async () => 1),
  },
}));

const prismaMock = prisma as unknown as {
  inOutRegister: { findUnique: any; findFirst: any; create: any; update: any };
  staff: { findUnique: any; findFirst: any };
  user: { findUnique: any };
  $transaction: any;
  [k: string]: any;
};

const ACTION_STAFF = "csta000000000000000000001";
const MY_STAFF = "cstme00000000000000000002";
const OTHER_STAFF = "cstb000000000000000000003";
const CLIENT_ID = "cclt000000000000000000001";

function mockSession(role = "ADMIN") {
  vi.mocked(withPermission).mockImplementation(async (_r: any, _a: any, fn: any) => {
    try {
      return { success: true, data: await fn({ id: "user-1", role }) };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : "Action failed" };
    }
  });
}

const baseCreate = {
  direction: "INWARD" as const,
  documentRefNo: "TEST/DOC/1",
  documentDate: new Date("2026-10-01"),
  receivedDate: new Date("2026-10-01"),
  clientId: CLIENT_ID,
  actionSuggestedStaffId: ACTION_STAFF,
  inwardType: "INFORMATIVE" as const,
};

describe("Received by (employee) — role enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession("ADMIN");
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
    prismaMock.inOutRegister.findFirst.mockResolvedValue(null);
    prismaMock.staff.findUnique.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      isActive: true,
    }));
    prismaMock.staff.findFirst.mockResolvedValue({ id: MY_STAFF, name: "Me Staff" });
    prismaMock.user.findUnique.mockResolvedValue({ email: "me@saec.com", name: "Me" });
  });

  it("non-admin create ignores payload receivedByStaffId and links own staff", async () => {
    mockSession("STAFF");
    const res = await createInOutRegister({ ...baseCreate, receivedByStaffId: OTHER_STAFF });
    expect(res.success).toBe(true);
    const created = prismaMock.inOutRegister.create.mock.calls[0][0].data;
    expect(created.receivedByStaffId).toBe(MY_STAFF);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "user-1" } })
    );
  });

  it("non-admin create with no linked staff stores null", async () => {
    mockSession("STAFF");
    prismaMock.staff.findFirst.mockResolvedValue(null);
    const res = await createInOutRegister({ ...baseCreate, receivedByStaffId: OTHER_STAFF });
    expect(res.success).toBe(true);
    const created = prismaMock.inOutRegister.create.mock.calls[0][0].data;
    expect(created.receivedByStaffId).toBeNull();
  });

  it("admin create accepts any valid receivedByStaffId", async () => {
    const res = await createInOutRegister({ ...baseCreate, receivedByStaffId: OTHER_STAFF });
    expect(res.success).toBe(true);
    const created = prismaMock.inOutRegister.create.mock.calls[0][0].data;
    expect(created.receivedByStaffId).toBe(OTHER_STAFF);
  });

  it("non-admin update preserves existing receivedByStaffId", async () => {
    mockSession("STAFF");
    prismaMock.inOutRegister.findUnique.mockResolvedValue({
      id: "centry1",
      documentRefNo: "TEST/DOC/1",
      direction: "INWARD",
      inwardType: "INFORMATIVE",
      actionSuggestedStaffId: ACTION_STAFF,
      receivedByStaffId: MY_STAFF,
      clientId: CLIENT_ID,
      modeId: null,
      documents: [],
      ccStaff: [],
    });
    const res = await updateInOutRegister({
      id: "centry1",
      documentRefNo: "TEST/DOC/1",
      receivedByStaffId: OTHER_STAFF,
    } as never);
    expect(res.success).toBe(true);
    const updated = prismaMock.inOutRegister.update.mock.calls[0][0].data;
    expect(updated.receivedByStaffId).toBeUndefined();
    expect(prismaMock.staff.findUnique).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: OTHER_STAFF } })
    );
  });

  it("admin update can reassign receivedByStaffId", async () => {
    prismaMock.inOutRegister.findUnique.mockResolvedValue({
      id: "centry1",
      documentRefNo: "TEST/DOC/1",
      direction: "INWARD",
      inwardType: "INFORMATIVE",
      actionSuggestedStaffId: ACTION_STAFF,
      receivedByStaffId: MY_STAFF,
      clientId: CLIENT_ID,
      modeId: null,
      documents: [],
      ccStaff: [],
    });
    const res = await updateInOutRegister({
      id: "centry1",
      documentRefNo: "TEST/DOC/1",
      receivedByStaffId: OTHER_STAFF,
    } as never);
    expect(res.success).toBe(true);
    const updated = prismaMock.inOutRegister.update.mock.calls[0][0].data;
    expect(updated.receivedByStaffId).toBe(OTHER_STAFF);
  });
});
