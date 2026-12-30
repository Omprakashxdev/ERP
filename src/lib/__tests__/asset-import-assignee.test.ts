import { describe, it, expect, vi, beforeEach } from "vitest";
import { importModule } from "@/lib/actions/export-import";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/authz", () => ({ hasPermissionWithOverrides: async () => true }));

vi.mock("@/lib/register-serial", () => ({
  issueRegisterSerialNo: async () => "TEST-001",
  bumpRegisterSerialCounter: async () => {},
}));

vi.mock("@/lib/actions/wrapper", () => ({
  withPermission: async (_res: string, _act: string, fn: (user: { id: string }) => Promise<unknown>) => {
    try {
      const data = await fn({ id: "test-admin" });
      return { success: true, data };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  },
  checkRateLimit: async () => {},
  audit: async () => {},
  sanitizeForAudit: async (x: unknown) => x,
}));

const STAFF = [
  { id: "staff-ketan-id", name: "Ketan Makadiya", isActive: true },
  { id: "staff-nehal-id", name: "Nehalkumar Sata", isActive: true },
  { id: "staff-prakash-id", name: "Prakash Chudasama", isActive: true },
];

// Interprets the where-clause shapes used by the asset resolvers.
function staffMatches(where: any, s: (typeof STAFF)[number]): boolean {
  if (where?.isActive === true && !s.isActive) return false;
  if (where?.OR) {
    return where.OR.some((clause: any) =>
      staffMatches({ ...clause, isActive: where.isActive }, s)
    );
  }
  const n = where?.name;
  if (n === undefined) return true;
  if (typeof n === "string") return s.name === n;
  if (n.equals !== undefined) {
    return n.mode === "insensitive"
      ? s.name.toLowerCase() === n.equals.toLowerCase()
      : s.name === n.equals;
  }
  if (n.contains !== undefined) {
    return n.mode === "insensitive"
      ? s.name.toLowerCase().includes(n.contains.toLowerCase())
      : s.name.includes(n.contains);
  }
  return false;
}

const HEADER =
  "name,category,make,model,yearOfPurchase,quantity,securityCode,assigneeType,assignee,assignedQuantity,responsiblePerson,currentHolder,status,remarks";

function csv(header: string, row: string) {
  return `${header}\n${row}`;
}

describe("Asset bulk import — assignee fields", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (vi.spyOn(prisma.asset, "findMany") as any).mockResolvedValue([]);
    (vi.spyOn(prisma.asset, "count") as any).mockResolvedValue(0);
    (vi.spyOn(prisma.asset, "create") as any).mockImplementation(async (args: any) => ({
      id: "asset-1",
      ...args.data,
    }));
    (vi.spyOn(prisma.staff, "findFirst") as any).mockImplementation(
      async (args: any) => STAFF.find((s) => staffMatches(args?.where, s)) ?? null
    );
  });

  it("stores assignee + auto-corrects STAFF -> PERSON with a correction note", async () => {
    const res = await importModule({
      module: "assets",
      format: "csv",
      data: csv(HEADER, "HP Laptop,Electronics,HP,Lq 5520,2025-01-10,1,SC-001,STAFF,Prakash C,1,Nehalkumar Sata,Ketan Makadi,ASSIGNED,"),
    });
    expect(res.success).toBe(true);
    const data = (prisma.asset.create as any).mock.calls[0][0].data;
    expect(data.assignee).toBe("Prakash C");
    expect(data.assigneeType).toBe("PERSON");
    expect(res.data!.corrections.some((c: string) => c.includes("assigneeType"))).toBe(true);
  });

  it("resolves currentHolder by partial name and links responsiblePerson", async () => {
    const res = await importModule({
      module: "assets",
      format: "csv",
      data: csv(HEADER, "HP Laptop,Electronics,HP,Lq 5520,2025-01-10,1,SC-001,PERSON,Prakash C,1,Nehalkumar Sata,Ketan Makadi,ASSIGNED,"),
    });
    expect(res.success).toBe(true);
    const data = (prisma.asset.create as any).mock.calls[0][0].data;
    expect(data.currentHolderId).toBe("staff-ketan-id"); // "Ketan Makadi" contains-matched
    expect(data.responsiblePersonId).toBe("staff-nehal-id");
    expect(data.responsiblePerson).toBe("Nehalkumar Sata");
  });

  it("trims header whitespace so assignee is not silently dropped", async () => {
    const res = await importModule({
      module: "assets",
      format: "csv",
      data: csv(HEADER.replace(",assignee,", ", assignee ,"), "HP Laptop,Electronics,HP,Lq 5520,2025-01-10,1,SC-001,PERSON,Prakash C,1,,,ASSIGNED,"),
    });
    expect(res.success).toBe(true);
    const data = (prisma.asset.create as any).mock.calls[0][0].data;
    expect(data.assignee).toBe("Prakash C");
  });

  it("reports unrecognized columns instead of dropping them silently", async () => {
    const res = await importModule({
      module: "assets",
      format: "csv",
      data: csv(`${HEADER},assigneee`, "HP Laptop,Electronics,HP,Lq 5520,2025-01-10,1,SC-001,PERSON,Prakash C,1,,,ASSIGNED,,x"),
    });
    expect(res.success).toBe(true);
    expect(res.data!.corrections.some((c: string) => c.includes("assigneee"))).toBe(true);
  });

  it("warns on an invalid assigneeType value and still imports", async () => {
    const res = await importModule({
      module: "assets",
      format: "csv",
      data: csv(HEADER, "HP Laptop,Electronics,HP,Lq 5520,2025-01-10,1,SC-001,TEAM,Prakash C,1,,,ASSIGNED,"),
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.corrections.some((c: string) => c.includes("assigneeType"))).toBe(true);
    expect(prisma.asset.create).toHaveBeenCalled();
  });

  it("warns on an unresolvable currentHolder name and still imports", async () => {
    const res = await importModule({
      module: "assets",
      format: "csv",
      data: csv(HEADER, "HP Laptop,Electronics,HP,Lq 5520,2025-01-10,1,SC-001,PERSON,Prakash C,1,,Nobody Here,ASSIGNED,"),
    });
    expect(res.success).toBe(true);
    expect(res.data!.imported).toBe(1);
    expect(res.data!.corrections.some((c: string) => c.includes("Staff master"))).toBe(true);
  });
});
