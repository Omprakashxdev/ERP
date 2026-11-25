import { describe, it, expect } from "vitest";
import { sanitizeNonNegativeValue } from "@/lib/non-negative-input";
import { money, positiveMoney, positiveMoneyHighPrecision } from "@/lib/schemas/shared";
import { contractorCreateSchema, contractorUpdateSchema } from "@/lib/schemas/contractor";
import { dueBillCreateSchema, dueBillUpdateSchema } from "@/lib/schemas/due-bill";
import { fundFlowCreateSchema, fundFlowUpdateSchema } from "@/lib/schemas/fund-flow";
import { paymentScheduleCreateSchema, paymentScheduleUpdateSchema } from "@/lib/schemas/payment-schedule";
import { projectCreateSchema, projectUpdateSchema } from "@/lib/schemas/project";
import { tenderCreateSchema, tenderUpdateSchema } from "@/lib/schemas/tender";
import { wipCreateSchema, wipUpdateSchema } from "@/lib/schemas/wip";
import { journeyLogCreateSchema, journeyLogUpdateSchema } from "@/lib/schemas/vehicle-log-book";

const CUID = "clv2exampleid00000000000";

describe("sanitizeNonNegativeValue", () => {
  it("strips minus signs from typed and pasted values", () => {
    expect(sanitizeNonNegativeValue("-26")).toBe("26");
    expect(sanitizeNonNegativeValue("-1000.50")).toBe("1000.50");
    expect(sanitizeNonNegativeValue("10-0")).toBe("100");
  });
  it("preserves valid decimals, zeros, and empty strings", () => {
    expect(sanitizeNonNegativeValue("42.50")).toBe("42.50");
    expect(sanitizeNonNegativeValue("0")).toBe("0");
    expect(sanitizeNonNegativeValue("0.00")).toBe("0.00");
    expect(sanitizeNonNegativeValue("")).toBe("");
  });
});

describe("non-negative schema sweep — field-level", () => {
  it("positiveMoney rejects negatives, accepts zero and positive", () => {
    expect(positiveMoney.safeParse("-1").success).toBe(false);
    expect(positiveMoney.safeParse("0").success).toBe(true);
    expect(positiveMoney.safeParse("125.75").success).toBe(true);
    expect(money.safeParse("-1").success).toBe(true); // base type still signed — only used where negativity is legal
    expect(positiveMoneyHighPrecision.safeParse("-0.000001").success).toBe(false);
    expect(positiveMoneyHighPrecision.safeParse("0").success).toBe(true);
    expect(positiveMoneyHighPrecision.safeParse("123.456789").success).toBe(true);
  });
});

describe("non-negative schema sweep — module schemas", () => {
  const cases: { name: string; schema: any; valid: Record<string, unknown>; fields: string[] }[] = [
    {
      name: "contractor",
      schema: contractorCreateSchema,
      valid: { name: "C1" },
      fields: ["contractAmount", "scheduleBAmount", "finalProgressAmount", "finalProgressProjectExpense"],
    },
    {
      name: "due-bill",
      schema: dueBillCreateSchema,
      valid: { projectId: CUID, scheme: "Main" },
      fields: ["grossAmount", "sgst", "cgst", "igst", "chequeAmount", "sd", "itTds"],
    },
    {
      name: "fund-flow",
      schema: fundFlowCreateSchema,
      valid: { projectId: CUID },
      fields: [
        "miscExp", "staffExp", "teamLeaderExp", "residentialEngineerExp",
        "designEngineerExp", "siteEngineerExp", "totalProjectCost",
        "completedWorkAmt", "proposedDueBillAmount", "feeReceived",
      ],
    },
    {
      name: "payment-schedule",
      schema: paymentScheduleCreateSchema,
      valid: {},
      fields: ["amount"],
    },
    {
      name: "project",
      schema: projectCreateSchema,
      valid: {
        regionId: CUID, clientId: CUID, name: "P1",
        workOrderDate: "2026-01-01", timeLimitMonths: "12",
        workType: "ROAD", serviceType: "PMC",
      },
      fields: ["estimatedCost", "totalFee"],
    },
    {
      name: "tender",
      schema: tenderCreateSchema,
      valid: { name: "T1" },
      fields: ["tenderFeeAmount", "emdAmount", "l1Amount", "l2Amount", "l3Amount"],
    },
    {
      name: "wip",
      schema: wipCreateSchema,
      valid: { projectId: CUID },
      fields: [
        "securityDepositAmount", "amountOfWorkDone", "finalProgressAmount",
        "raBill1Amount", "raBill1SaecFee", "raBill1ProjectExpense",
      ],
    },
    {
      name: "vehicle-journey",
      schema: journeyLogCreateSchema,
      valid: {
        vehicleId: CUID, journeyDate: "2026-01-01",
        fromLocation: "A", toLocation: "B",
        startKm: "0", endKm: "0",
      },
      fields: [
        "fuelExpense", "fuelLitre", "fuelRate", "serviceExpense",
        "maintenanceExpense", "taxExpense", "fastagBalance",
        "startKm", "endKm",
      ],
    },
  ];

  for (const { name, schema, valid, fields } of cases) {
    describe(name, () => {
      for (const field of fields) {
        it(`rejects negative ${field}`, () => {
          expect(schema.safeParse({ ...valid, [field]: "-5" }).success).toBe(false);
        });
        it(`accepts zero ${field}`, () => {
          const r = schema.safeParse({ ...valid, [field]: "0" });
          expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
        });
        it(`accepts positive ${field}`, () => {
          const r = schema.safeParse({ ...valid, [field]: "123.45" });
          expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
        });
      }
    });
  }

  it("update schemas reject negatives too (partial schemas)", () => {
    const updates: [string, any, string][] = [
      ["contractor", contractorUpdateSchema, "contractAmount"],
      ["due-bill", dueBillUpdateSchema, "grossAmount"],
      ["fund-flow", fundFlowUpdateSchema, "miscExp"],
      ["payment-schedule", paymentScheduleUpdateSchema, "amount"],
      ["project", projectUpdateSchema, "totalFee"],
      ["tender", tenderUpdateSchema, "emdAmount"],
      ["wip", wipUpdateSchema, "securityDepositAmount"],
      ["vehicle-journey", journeyLogUpdateSchema, "fuelExpense"],
    ];
    for (const [name, schema, field] of updates) {
      const r = schema.safeParse({ id: CUID, [field]: "-9" });
      expect(r.success, `${name} update ${field}`).toBe(false);
    }
  });
});
