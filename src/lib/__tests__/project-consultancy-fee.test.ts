import { describe, it, expect } from "vitest";
import { projectCreateSchema, projectUpdateSchema } from "../schemas/project";
import {
  calculateConsultancyFeeFromPercentage,
  calculateConsultancyPercentageFromFee,
} from "../project-consultancy-fee";

const PROJECT_ID = "cpj0000000000000000000001";

const BASE = {
  regionId: "crg0000000000000000000001",
  clientId: "ccl0000000000000000000001",
  name: "Test Project",
  workOrderDate: "2026-01-15",
  timeLimitMonths: 12,
  workType: "BUILDING",
  serviceType: "PMC",
};

describe("project schema: consultancy fee fields", () => {
  it("accepts a valid approved fee and percentage on create", () => {
    const res = projectCreateSchema.safeParse({
      ...BASE,
      totalConsultancyFeeApproved: "50000.00",
      consultancyFeePercentage: "5.5",
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(Number(res.data.totalConsultancyFeeApproved)).toBe(50000);
      expect(res.data.consultancyFeePercentage).toBe(5.5);
    }
  });

  it("accepts null on partial update (clearing the fields)", () => {
    const res = projectUpdateSchema.safeParse({
      id: PROJECT_ID,
      totalConsultancyFeeApproved: null,
      consultancyFeePercentage: null,
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.totalConsultancyFeeApproved).toBeNull();
      expect(res.data.consultancyFeePercentage).toBeNull();
    }
  });

  it("accepts a partial update with only the new fields", () => {
    const res = projectUpdateSchema.safeParse({
      id: PROJECT_ID,
      consultancyFeePercentage: 2.25,
    });
    expect(res.success).toBe(true);
  });

  it("accepts omitted fields (backward compatible)", () => {
    const res = projectCreateSchema.safeParse(BASE);
    expect(res.success).toBe(true);
  });

  it("rejects a negative approved fee", () => {
    expect(
      projectCreateSchema.safeParse({
        ...BASE,
        totalConsultancyFeeApproved: "-1",
      }).success
    ).toBe(false);
  });

  it("rejects a negative percentage", () => {
    expect(
      projectCreateSchema.safeParse({
        ...BASE,
        consultancyFeePercentage: "-0.5",
      }).success
    ).toBe(false);
  });

  it("rejects a percentage over 100", () => {
    expect(
      projectCreateSchema.safeParse({
        ...BASE,
        consultancyFeePercentage: "100.01",
      }).success
    ).toBe(false);
  });

  it("accepts boundary percentages 0 and 100", () => {
    for (const pct of ["0", "100"]) {
      expect(
        projectCreateSchema.safeParse({
          ...BASE,
          consultancyFeePercentage: pct,
        }).success
      ).toBe(true);
    }
  });
});

describe("consultancy fee calculation helpers", () => {
  it("calculates fee from base cost and percentage with 2-decimal rounding", () => {
    expect(calculateConsultancyFeeFromPercentage(1000000, 5)).toBe(50000);
    expect(calculateConsultancyFeeFromPercentage("1000000", "5.5")).toBe(55000);
    // 2-decimal rounding: 333.333 * 7.5 / 100 = 25.0
    expect(calculateConsultancyFeeFromPercentage(333.333, 7.5)).toBe(25);
    // odd rounding: 999.99 * 3.333 / 100 = 33.326.. -> 33.33
    expect(calculateConsultancyFeeFromPercentage(999.99, 3.333)).toBe(33.33);
  });

  it("calculates percentage from fee and base cost with 2-decimal rounding", () => {
    expect(calculateConsultancyPercentageFromFee(1000000, 50000)).toBe(5);
    expect(calculateConsultancyPercentageFromFee("1000000", "55000")).toBe(5.5);
    // 12345 / 999999 * 100 = 1.2345 -> 1.23
    expect(calculateConsultancyPercentageFromFee(999999, 12345)).toBe(1.23);
  });

  it("returns null on empty, invalid, or non-positive base — never NaN/Infinity", () => {
    expect(calculateConsultancyFeeFromPercentage("", 5)).toBeNull();
    expect(calculateConsultancyFeeFromPercentage(0, 5)).toBeNull();
    expect(calculateConsultancyFeeFromPercentage(-100, 5)).toBeNull();
    expect(calculateConsultancyFeeFromPercentage("abc", 5)).toBeNull();
    expect(calculateConsultancyFeeFromPercentage(100, "")).toBeNull();
    expect(calculateConsultancyFeeFromPercentage(100, null)).toBeNull();
    expect(calculateConsultancyFeeFromPercentage(100, -2)).toBeNull();

    expect(calculateConsultancyPercentageFromFee(0, 100)).toBeNull();
    expect(calculateConsultancyPercentageFromFee("", 100)).toBeNull();
    expect(calculateConsultancyPercentageFromFee(-5, 100)).toBeNull();
    expect(calculateConsultancyPercentageFromFee(100, "")).toBeNull();
    expect(calculateConsultancyPercentageFromFee(100, "xyz")).toBeNull();
    expect(calculateConsultancyPercentageFromFee(100, -1)).toBeNull();

    for (const fn of [
      calculateConsultancyFeeFromPercentage,
      calculateConsultancyPercentageFromFee,
    ]) {
      const r = fn(100, 5);
      expect(Number.isFinite(r)).toBe(true);
    }
  });
});
