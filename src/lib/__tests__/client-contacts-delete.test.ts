import { describe, it, expect, vi, beforeEach } from "vitest";
import { updateClient, deleteClient } from "../actions/client";
import { withAuth } from "../actions/wrapper";

const fns = vi.hoisted(() => {
  const tx = {
    client: { update: vi.fn(), delete: vi.fn() },
    clientContact: {
      createMany: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
  };
  return {
    tx,
    transaction: vi.fn(async (cb: (t: unknown) => unknown) => cb(tx)),
    clientFindUnique: vi.fn(),
  };
});

vi.mock("../actions/wrapper", () => ({
  withAuth: vi.fn(),
  checkRateLimit: vi.fn(),
  audit: vi.fn(),
  sanitizeForAudit: vi.fn().mockImplementation(async (i: unknown) => i),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: fns.transaction,
    client: {
      findUnique: fns.clientFindUnique,
    },
  },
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

describe("deleteClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWithAuth();
  });

  it("refuses to delete a client linked to projects", async () => {
    fns.clientFindUnique.mockResolvedValue({
      _count: { projects: 3, inOutRegisters: 0 },
    });
    const res = await deleteClient({ id: CLIENT_ID });
    expect(res.success).toBe(false);
    expect(res.error).toContain("3 project(s)");
    expect(fns.tx.client.delete).not.toHaveBeenCalled();
    expect(fns.tx.clientContact.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses to delete a client linked to in/out register entries", async () => {
    fns.clientFindUnique.mockResolvedValue({
      _count: { projects: 0, inOutRegisters: 2 },
    });
    const res = await deleteClient({ id: CLIENT_ID });
    expect(res.success).toBe(false);
    expect(res.error).toContain("in/out register");
    expect(fns.tx.client.delete).not.toHaveBeenCalled();
  });

  it("deletes contacts then the client when nothing blocks", async () => {
    fns.clientFindUnique.mockResolvedValue({
      _count: { projects: 0, inOutRegisters: 0 },
    });
    fns.tx.client.delete.mockResolvedValue({ id: CLIENT_ID });
    const res = await deleteClient({ id: CLIENT_ID });
    expect(res.success).toBe(true);
    expect(fns.tx.clientContact.deleteMany).toHaveBeenCalledWith({
      where: { clientId: CLIENT_ID },
    });
    expect(fns.tx.client.delete).toHaveBeenCalledWith({ where: { id: CLIENT_ID } });
  });

  it("errors when the client does not exist", async () => {
    fns.clientFindUnique.mockResolvedValue(null);
    const res = await deleteClient({ id: CLIENT_ID });
    expect(res.success).toBe(false);
    expect(res.error).toContain("not found");
  });
});
