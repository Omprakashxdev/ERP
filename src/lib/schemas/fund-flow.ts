import { z } from "zod";
import { Prisma, ProjectStatus } from "@prisma/client";
import { positiveMoney } from "./shared";

export const fundFlowCreateSchema = z.object({
  projectId: z.string().cuid(),
  miscExp: positiveMoney.default(new Prisma.Decimal("0.00")),
  staffExp: positiveMoney.default(new Prisma.Decimal("0.00")),
  teamLeaderExp: positiveMoney.default(new Prisma.Decimal("0.00")),
  residentialEngineerExp: positiveMoney.default(new Prisma.Decimal("0.00")),
  designEngineerExp: positiveMoney.default(new Prisma.Decimal("0.00")),
  siteEngineerExp: positiveMoney.default(new Prisma.Decimal("0.00")),
  totalProjectCost: positiveMoney.default(new Prisma.Decimal("0.00")),
  completedWorkAmt: positiveMoney.default(new Prisma.Decimal("0.00")),
  feePercentage: z.number().min(0).max(100).optional().nullable(),
  proposedDueBillAmount: positiveMoney.default(new Prisma.Decimal("0.00")),
  feeReceived: positiveMoney.default(new Prisma.Decimal("0.00")),
  distributionStartMonth: z.number().int().min(1).max(12).optional().nullable(),
  distributionStartYear: z.number().int().min(2020).max(2100).optional().nullable(),
});

export const fundFlowUpdateSchema = fundFlowCreateSchema
  .partial()
  .extend({ projectId: z.string().cuid() });

export const fundFlowFilterSchema = z.object({
  regionId: z.string().cuid().optional(),
  clientId: z.string().cuid().optional(),
  status: z.nativeEnum(ProjectStatus).optional(),
  workType: z.string().optional(),
  serviceType: z.string().optional(),
  workOrderDateFrom: z.coerce.date().optional(),
  workOrderDateTo: z.coerce.date().optional(),
  search: z.string().optional(),
});

export type FundFlowCreateInput = z.infer<typeof fundFlowCreateSchema>;
export type FundFlowUpdateInput = z.infer<typeof fundFlowUpdateSchema>;
export type FundFlowFilterInput = z.infer<typeof fundFlowFilterSchema>;
