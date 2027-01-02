import { describe, it, expect, vi, beforeEach } from "vitest";
import { inOutRegisterUpdateSchema } from "../schemas/in-out-register";
import { updateInOutRegister } from "../actions/in-out-register";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";

vi.mock("@/lib/in-out-recipients", async (load) => ({
  ...await load<typeof import("@/lib/in-out-recipients")>(),
  registerRecipients: async () => [{ id: "s1", userId: null, blocked: false }],
}));

vi.mock("../actions/wrapper", () => ({
  withPermission: vi.fn(),
  checkRateLimit: vi.fn(),
  audit: vi.fn(),
  sanitizeForAudit: vi.fn(async (v: unknown) => v),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/authz", () => ({
  hasPermissionWithOverrides: async () => true,
}));

const mockUpdate = vi.fn(async (..._a: any[]) => ({
  id: "caaaaaaaaa",
  documentRefNo: "REF/1",
  serialNo: "INW/1",
  direction: "INWARD",
  inwardType: null,
  details: null,
  receivedDate: new Date(),
  replyDueDate: null,
  actionSuggestedStaffId: "s1",
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    inOutRegister: {
      findUnique: vi.fn(async () => ({
        id: "caaaaaaaaa",
        documentRefNo: "REF/1",
        actionSuggestedStaffId: "s1",
        modeId: null,
        receivedByStaffId: null,
        inwardType: null,
        clientId: "coldclient",
        documents: [],
        ccStaff: [],
      })),
      findFirst: vi.fn(async () => null),
      update: (...a: unknown[]) => mockUpdate(...a),
    },
    staff: { findUnique: vi.fn(async () => ({ id: "s1" })) },
    modeMaster: { findUnique: vi.fn(async () => null) },
    client: { findUnique: vi.fn(async () => ({ id: "cbbbbbbbbb" })) },
    project: { findUnique: vi.fn(async () => null) },
    branchCode: { findUnique: vi.fn(async () => null) },
    inOutRegisterDocument: {
      deleteMany: vi.fn(async () => ({})),
      createMany: vi.fn(async () => ({})),
    },
    inOutRegisterCcStaff: {
      deleteMany: vi.fn(async () => ({})),
      createMany: vi.fn(async () => ({})),
    },
    $transaction: (fn: (db: typeof prisma) => unknown) => fn(prisma),
    task: { findFirst: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(async () => ({})) },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(withPermission).mockImplementation(async (_r, _a, fn) => {
    try {
      return {
        success: true,
        data: await fn({ id: "u1", role: "ADMIN" } as never),
      };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : "Action failed",
      };
    }
  });
});

describe("inOutRegisterUpdateSchema", () => {
  it("preserves clientId — changing client on edit must not be silently dropped", () => {
    const parsed = inOutRegisterUpdateSchema.parse({
      id: "caaaaaaaaa",
      clientId: "cbbbbbbbbb",
    });
    expect(parsed.clientId).toBe("cbbbbbbbbb");
  });
});

describe("updateInOutRegister", () => {
  it("writes a changed clientId to the database", async () => {
    const res = await updateInOutRegister({
      id: "caaaaaaaaa",
      clientId: "cbbbbbbbbb",
    } as never);
    expect(res.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "caaaaaaaaa" },
        data: expect.objectContaining({ clientId: "cbbbbbbbbb" }),
      })
    );
  });
});

describe("client change vs linked project", () => {
  it("rejects a client change to a client that does not exist", async () => {
    const prismaMock = prisma as unknown as {
      client: { findUnique: ReturnType<typeof vi.fn> };
    };
    prismaMock.client.findUnique.mockResolvedValueOnce(null as never);

    const res = await updateInOutRegister({
      id: "caaaaaaaaa",
      clientId: "cmissing000",
    } as never);
    expect(res.success).toBe(false);
    expect(res.error).toContain("does not exist");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("keeps an untouched project link when only the client changes", async () => {
    const prismaMock = prisma as unknown as {
      inOutRegister: { findUnique: ReturnType<typeof vi.fn> };
    };
    prismaMock.inOutRegister.findUnique.mockResolvedValueOnce({
      id: "caaaaaaaaa",
      documentRefNo: "REF/1",
      actionSuggestedStaffId: "s1",
      modeId: null,
      receivedByStaffId: null,
      inwardType: null,
      direction: "INWARD",
      clientId: "coldclient",
      projectId: "proj1",
      documents: [],
      ccStaff: [],
    } as never);

    const res = await updateInOutRegister({
      id: "caaaaaaaaa",
      clientId: "cbbbbbbbbb",
    } as never);
    expect(res.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ clientId: "cbbbbbbbbb" }),
      })
    );
  });
});
