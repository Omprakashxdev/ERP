import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerRecipients, validateRecipients, importRecipient } from "@/lib/in-out-recipients";
import { createInOutRegisterLinkedTasks } from "@/lib/actions/task-linking";
import { approveRegistration, createUser } from "@/lib/actions/user-management";
import { prisma } from "@/lib/prisma";
import { hasPermissionWithOverrides } from "@/lib/authz";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn() } }));
vi.mock("@/lib/authz", () => ({ hasPermissionWithOverrides: vi.fn() }));
vi.mock("@/lib/actions/wrapper", () => ({
  withAuth: (fn: (user: { id: string }) => unknown) => fn({ id: "admin" }),
  audit: vi.fn(), checkRateLimit: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    staff: { findMany: vi.fn(), create: vi.fn() },
    user: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(async () => ({ id: "login" })) },
    registrationRequest: { findUnique: vi.fn(), update: vi.fn() },
    task: { findFirst: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(async () => ({ id: "task" })) },
    notification: { create: vi.fn() },
    $transaction: (fn: (tx: typeof prisma) => unknown) => fn(prisma),
  },
}));

const old = { id: "old", name: "Sam", employeeCode: "E1", email: null, isActive: true };
const linked = { ...old, id: "linked", employeeCode: "E2", email: "sam@example.org" };
const entry = { inOutRegisterId: "reg", documentRefNo: "062", direction: "INWARD", actionSuggestedStaffId: "linked" };

describe("register recipient delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.staff.findMany).mockResolvedValue([old, linked] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "login", email: "SAM@example.org", role: "STAFF" }] as never);
    vi.mocked(hasPermissionWithOverrides).mockImplementation(async (_, resource) => resource !== "taskManagement");
  });

  it("rejects the offline namesake on save and never guesses on import", async () => {
    const directory = await registerRecipients();
    expect(() => validateRecipients(directory, ["old"])).toThrow(/employee code/);
    const row = { actionSuggestedStaffId: "old" };
    const warn = vi.fn();
    importRecipient(directory, "Sam", row, warn);
    expect(row).not.toHaveProperty("actionSuggestedStaffId");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("ambiguous"));
    importRecipient(directory, "e2", row, warn);
    expect(row.actionSuggestedStaffId).toBe("linked");
  });

  it("does not route to a login without register access", async () => {
    vi.mocked(hasPermissionWithOverrides).mockResolvedValue(false);
    const directory = await registerRecipients();
    expect(() => validateRecipients(directory, ["linked"])).toThrow(/missing access/);
  });

  it("alerts the right login once, even without Tasks permission", async () => {
    const directory = await registerRecipients();
    await createInOutRegisterLinkedTasks(entry, prisma, directory);
    vi.mocked(prisma.task.findFirst).mockResolvedValueOnce({ id: "task" } as never);
    await createInOutRegisterLinkedTasks(entry, prisma, directory, false);
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
    expect(prisma.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      userId: "login", module: "inOutRegister", entityId: "reg",
    }) });
  });

  it("notifies for informative assignments without making a task or spamming on edits", async () => {
    const directory = await registerRecipients();
    const info = { ...entry, inwardType: "INFORMATIVE" };
    await createInOutRegisterLinkedTasks(info, prisma, directory);
    await createInOutRegisterLinkedTasks(info, prisma, directory, false);
    expect(prisma.task.create).not.toHaveBeenCalled();
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
  });

  it("propagates notification failures to the transaction", async () => {
    vi.mocked(prisma.notification.create).mockRejectedValueOnce(new Error("notification failed"));
    await expect(createInOutRegisterLinkedTasks(entry, prisma, await registerRecipients())).rejects.toThrow("notification failed");
  });

  it("stops direct creation when an offline employee must be verified", async () => {
    vi.mocked(prisma.staff.findMany).mockResolvedValue([old] as never);
    await expect(createUser({ name: linked.name, email: linked.email, password: "test-only", role: "STAFF" }))
      .rejects.toThrow(/Staff Master/);
    expect(prisma.staff.create).not.toHaveBeenCalled();
  });

  it("reuses an email and name match on administrator approval", async () => {
    vi.mocked(prisma.registrationRequest.findUnique).mockResolvedValue({ ...linked, status: "PENDING" } as never);
    await expect(approveRegistration("request")).resolves.toMatchObject({ staffId: linked.id });
    expect(prisma.staff.create).not.toHaveBeenCalled();
  });
});
