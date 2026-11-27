import { describe, it, expect, vi, beforeEach } from "vitest";
import { updateClient } from "../actions/client";
import { withAuth } from "../actions/wrapper";

const fns = vi.hoisted(() => {
  const tx = {
    client: { update: vi.fn() },
    clientContact: {
      createMany: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
  };
  return { tx, transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
});

vi.mock("../actions/wrapper", () => ({
  withAuth: vi.fn(),
  checkRateLimit: vi.fn(),
  audit: vi.fn(),
  sanitizeForAudit: vi.fn().mockImplementation(async (i: unknown) => i),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: fns.transaction },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const CLIENT_ID = "clkrn1z3p000008l2g8p3e1a1";
const KEEP_ID = "clkrn1z3p000008l2g8p3e1a2";
const NEW_NAME = "Fresh Contact";

function mockWithAuth() {
  vi.mocked(withAuth).mockImplementation(async (fn) => {
    try {
      return { success: true, data: await fn({ id: "user-1", role: "ADMIN" }) };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Action failed",
      };
    }
  });
}

describe("updateClient contact deletion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWithAuth();
    fns.tx.client.update.mockResolvedValue({ id: CLIENT_ID });
  });

  it("deletes contacts that were removed from the form (keeps submitted ids)", async () => {
    const res = await updateClient({
      id: CLIENT_ID,
      name: "Client A",
      contacts: [{ id: KEEP_ID, name: "Keep Me", email: null, phone: null }],
    } as never);
    expect(res.success).toBe(true);
    expect(fns.tx.clientContact.deleteMany).toHaveBeenCalledWith({
      where: { clientId: CLIENT_ID, id: { notIn: [KEEP_ID] } },
    });
    expect(fns.tx.clientContact.update).toHaveBeenCalledWith({
      where: { id: KEEP_ID },
      data: { name: "Keep Me", email: null, phone: null },
    });
  });

  it("deletes ALL contacts when the submitted array is empty", async () => {
    const res = await updateClient({
      id: CLIENT_ID,
      name: "Client A",
      contacts: [],
    } as never);
    expect(res.success).toBe(true);
    expect(fns.tx.clientContact.deleteMany).toHaveBeenCalledWith({
      where: { clientId: CLIENT_ID, id: { notIn: [] } },
    });
  });

  it("does not touch contacts when the field is omitted (partial update)", async () => {
    const res = await updateClient({ id: CLIENT_ID, name: "Renamed" } as never);
    expect(res.success).toBe(true);
    expect(fns.tx.clientContact.deleteMany).not.toHaveBeenCalled();
    expect(fns.tx.clientContact.createMany).not.toHaveBeenCalled();
  });

  it("creates new contacts while deleting everything else (all-new list)", async () => {
    const res = await updateClient({
      id: CLIENT_ID,
      name: "Client A",
      contacts: [{ name: NEW_NAME, email: "a@b.com", phone: null }],
    } as never);
    expect(res.success).toBe(true);
    expect(fns.tx.clientContact.deleteMany).toHaveBeenCalledWith({
      where: { clientId: CLIENT_ID, id: { notIn: [] } },
    });
    expect(fns.tx.clientContact.createMany).toHaveBeenCalledWith({
      data: [{ clientId: CLIENT_ID, name: NEW_NAME, email: "a@b.com", phone: null }],
    });
  });
});
