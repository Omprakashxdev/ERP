import { describe, it, expect, vi, beforeEach } from "vitest";
import { runReport, dateFilter } from "../reports";
import { prisma } from "../prisma";

vi.mock("../prisma", () => ({
  prisma: {
    journeyLog: { findMany: vi.fn() },
    task: { findMany: vi.fn() },
  },
}));

const FROM = new Date("2026-12-01");
const TO = new Date("2026-12-31");
const params = { dateFrom: FROM, dateTo: TO };

function lastFindManyWhere(model: "journeyLog" | "task") {
  const calls = vi.mocked(prisma[model].findMany).mock.calls;
  return calls[calls.length - 1][0]?.where as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.journeyLog.findMany).mockResolvedValue([] as any);
  vi.mocked(prisma.task.findMany).mockResolvedValue([] as any);
});

describe("dateFilter", () => {
  it("builds { field: { gte, lt } } with +1 day exclusive upper bound", () => {
    const f = dateFilter(params, "journeyDate");
    expect(f.journeyDate).toBeDefined();
    expect(f.createdAt).toBeUndefined();
    const range = f.journeyDate as { gte: Date; lt: Date };
    expect(range.gte).toEqual(FROM);
    expect(range.lt).toEqual(new Date("2027-01-01"));
  });

  it("defaults to createdAt when no field given", () => {
    expect(dateFilter(params).createdAt).toBeDefined();
  });

  it("returns {} when no range provided", () => {
    expect(dateFilter(undefined, "journeyDate")).toEqual({});
    expect(dateFilter({} , "journeyDate")).toEqual({});
  });
});

describe("Vehicle Log Book reports filter by journeyDate", () => {
  it.each(["vehicle-km", "vehicle-expense", "vehicle-travelling"])(
    "%s applies journeyDate range, not createdAt",
    async (key) => {
      await runReport(key, params);
      const where = lastFindManyWhere("journeyLog");
      expect(where.journeyDate).toEqual({ gte: FROM, lt: new Date("2027-01-01") });
      expect(where.createdAt).toBeUndefined();
    }
  );

  it("vehicle reports return all rows when no range selected", async () => {
    await runReport("vehicle-km");
    expect(lastFindManyWhere("journeyLog")).toEqual({});
    await runReport("vehicle-travelling");
    expect(lastFindManyWhere("journeyLog")).toEqual({});
  });
});

describe("Task reports filter by business date", () => {
  it("task-completion filters completedAt with range merged into { not: null }", async () => {
    await runReport("task-completion", params);
    const where = lastFindManyWhere("task");
    expect(where.completedAt).toEqual({ not: null, gte: FROM, lt: new Date("2027-01-01") });
    expect(where.createdAt).toBeUndefined();
  });

  it.each(["task-status", "task-employee", "task-department", "task-priority", "task-assignment", "task-project-wise", "task-wise-employee", "task-rework"])(
    "%s filters by dueDate, not createdAt",
    async (key) => {
      await runReport(key, params);
      const where = lastFindManyWhere("task");
      expect(where.dueDate).toBeDefined();
      expect(where.createdAt).toBeUndefined();
    }
  );

  it("task-overdue merges dueDate range with lt(now)", async () => {
    await runReport("task-overdue", params);
    const where = lastFindManyWhere("task");
    const dd = where.dueDate as { gte: Date; lt: Date };
    expect(dd.gte).toEqual(FROM);
    expect(dd.lt).toBeInstanceOf(Date); // still bounded by "now"
  });

  it("task reports pass empty where keys when no range selected (null dueDate not excluded)", async () => {
    await runReport("task-status");
    expect(lastFindManyWhere("task")).toEqual({});
  });
});
