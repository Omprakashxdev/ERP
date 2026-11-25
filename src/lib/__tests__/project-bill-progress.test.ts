import { describe, expect, it } from "vitest";
import {
  calculateProjectBillProgress,
  resolveBillCertifiedAmount,
} from "@/lib/project-bill-progress";
import {
  dueBillCreateSchema,
  dueBillUpdateSchema,
} from "@/lib/schemas/due-bill";
import {
  contractorBillCreateSchema,
  contractorBillUpdateSchema,
} from "@/lib/schemas/contractor-bill";

const VALID_CUID = "clh1a2b3c4d5e6f7g8h9i0j1";

describe("resolveBillCertifiedAmount", () => {
  it("prefers explicit totalBillAmount", () => {
    expect(
      resolveBillCertifiedAmount({ totalBillAmount: "500.50", billAmount: "999" })
    ).toBe(500.5);
  });

  it("falls back to billAmount for legacy bills", () => {
    expect(
      resolveBillCertifiedAmount({ totalBillAmount: null, billAmount: "750" })
    ).toBe(750);
    expect(resolveBillCertifiedAmount({ billAmount: 250 })).toBe(250);
  });

  it("returns 0 when both are missing", () => {
    expect(
      resolveBillCertifiedAmount({ totalBillAmount: null, billAmount: null })
    ).toBe(0);
  });

  it("honours an explicit 0 totalBillAmount (does not fall back)", () => {
    expect(
      resolveBillCertifiedAmount({ totalBillAmount: 0, billAmount: "100" })
    ).toBe(0);
  });
});

describe("calculateProjectBillProgress", () => {
  const bills = [
    { id: "b1", projectId: "p1", totalBillAmount: "100.00", billAmount: "0" },
    { id: "b2", projectId: "p1", totalBillAmount: null, billAmount: "50.00" },
    { id: "b3", projectId: "p1", totalBillAmount: "25.00", billAmount: "0" },
  ];

  it("sums certified amounts and adds the live current amount for a new bill", () => {
    const p = calculateProjectBillProgress({
      baseEstimationCost: 1000,
      existingBills: bills,
      editingBillId: null,
      currentBillAmount: 200,
    });
    expect(p.totalEstimationCost).toBe(1000);
    expect(p.totalBillCertifiedAmount).toBe(375); // 100 + 50 + 25 + 200
    expect(p.remainingAmount).toBe(625);
    expect(p.progressPercentage).toBe(37.5);
  });

  it("excludes the edited bill so it never double-counts", () => {
    const p = calculateProjectBillProgress({
      baseEstimationCost: 1000,
      existingBills: bills,
      editingBillId: "b2",
      currentBillAmount: 80, // new live value replacing b2's stored 50
    });
    expect(p.totalBillCertifiedAmount).toBe(205); // 100 + 25 + 80
    expect(p.remainingAmount).toBe(795);
    expect(p.progressPercentage).toBe(20.5);
  });

  it("handles missing / non-positive base cost without NaN or Infinity", () => {
    for (const base of [null, undefined, 0, -5, "abc"]) {
      const p = calculateProjectBillProgress({
        baseEstimationCost: base,
        existingBills: bills,
        editingBillId: null,
        currentBillAmount: 10,
      });
      expect(p.totalEstimationCost).toBe(0);
      expect(p.progressPercentage).toBe(0);
      expect(Number.isFinite(p.remainingAmount)).toBe(true);
    }
  });

  it("computes negative remaining and >100% progress when over budget", () => {
    const p = calculateProjectBillProgress({
      baseEstimationCost: 100,
      existingBills: bills,
      editingBillId: null,
      currentBillAmount: 50, // certified = 225 > 100
    });
    expect(p.totalBillCertifiedAmount).toBe(225);
    expect(p.remainingAmount).toBe(-125);
    expect(p.progressPercentage).toBe(225);
  });

  it("rounds progress to 2 decimals", () => {
    const p = calculateProjectBillProgress({
      baseEstimationCost: 300,
      existingBills: [
        { id: "x", totalBillAmount: "33.33", billAmount: "0" },
      ],
      editingBillId: null,
      currentBillAmount: 0,
    });
    expect(p.progressPercentage).toBe(11.11);
  });
});

describe("totalBillAmount schema validation", () => {
  const baseCreate = {
    projectId: VALID_CUID,
    scheme: "1st RA",
  };

  it("accepts a non-negative totalBillAmount on both create schemas", () => {
    expect(
      dueBillCreateSchema.parse({ ...baseCreate, totalBillAmount: "123.45" })
        .totalBillAmount?.toString()
    ).toBe("123.45");
    expect(
      contractorBillCreateSchema.parse({
        ...baseCreate,
        totalBillAmount: "123.45",
      }).totalBillAmount?.toString()
    ).toBe("123.45");
  });

  it("accepts omitted and null totalBillAmount", () => {
    expect(
      dueBillCreateSchema.parse(baseCreate).totalBillAmount
    ).toBeUndefined();
    expect(
      dueBillCreateSchema.parse({ ...baseCreate, totalBillAmount: null })
        .totalBillAmount
    ).toBeNull();
    expect(
      contractorBillCreateSchema.parse(baseCreate).totalBillAmount
    ).toBeUndefined();
  });

  it("rejects negative totalBillAmount on both schemas", () => {
    expect(() =>
      dueBillCreateSchema.parse({ ...baseCreate, totalBillAmount: "-1" })
    ).toThrow();
    expect(() =>
      contractorBillCreateSchema.parse({
        ...baseCreate,
        totalBillAmount: "-0.01",
      })
    ).toThrow();
  });

  it("persists on update schemas (nullable partial)", () => {
    const id = VALID_CUID;
    expect(
      dueBillUpdateSchema.parse({ id, totalBillAmount: "500" })
        .totalBillAmount?.toString()
    ).toBe("500");
    expect(
      contractorBillUpdateSchema.parse({ id, totalBillAmount: null })
        .totalBillAmount
    ).toBeNull();
  });
});
