import { z } from "zod";
import { WipStatus, WipCoordinatorLevel } from "@prisma/client";
import { positiveMoney, months, optionalCuid, cleanedString } from "./shared";

export const wipAssignmentSchema = z.object({
  staffId: z.string().cuid(),
  level: z.nativeEnum(WipCoordinatorLevel),
});

export const wipCreateSchema = z.object({
  projectId: z.string().cuid(),
  status: z.nativeEnum(WipStatus).default(WipStatus.NOT_STARTED),

  loiReceiptDate: z.coerce.date().optional().nullable(),
  loiCopyPath: cleanedString(500).optional().nullable(),
  agreementDate: z.coerce.date().optional().nullable(),
  agreementCopyPath: cleanedString(500).optional().nullable(),
  workOrderDate: z.coerce.date().optional().nullable(),
  workOrderCopyPath: cleanedString(500).optional().nullable(),
  timeLimitMonths: months.optional().nullable(),
  stipulatedCompletionDate: z.coerce.date().optional().nullable(),
  targetCompletionDate: z.coerce.date().optional().nullable(),

  hoCoordinatorId: optionalCuid,
  roCoordinatorId: optionalCuid,

  securityDepositAmount: positiveMoney.optional().nullable(),
  securityDepositStatus: cleanedString(40).optional().nullable(),
  securityDepositReturnDate: z.coerce.date().optional().nullable(),
  securityDepositCopyPath: cleanedString(500).optional().nullable(),

  amountOfWorkDone: positiveMoney.optional().nullable(),
  finalProgressAmount: positiveMoney.optional().nullable(),
  finalProgressPath: cleanedString(500).optional().nullable(),

  raBill1Amount: positiveMoney.optional().nullable(),
  raBill1Date: z.coerce.date().optional().nullable(),
  raBill1SaecFee: positiveMoney.optional().nullable(),
  raBill1ProjectExpense: positiveMoney.optional().nullable(),
  raBill1Path: cleanedString(500).optional().nullable(),
  raBill1WoNo: cleanedString(120).optional().nullable(),
  raBill1Details: cleanedString(500).optional().nullable(),
  raBill1CertificatePath: cleanedString(500).optional().nullable(),
  raBill1TestCopyPath: cleanedString(500).optional().nullable(),

  raBill2Amount: positiveMoney.optional().nullable(),
  raBill2Date: z.coerce.date().optional().nullable(),
  raBill2SaecFee: positiveMoney.optional().nullable(),
  raBill2ProjectExpense: positiveMoney.optional().nullable(),
  raBill2Path: cleanedString(500).optional().nullable(),
  raBill2WoNo: cleanedString(120).optional().nullable(),
  raBill2Details: cleanedString(500).optional().nullable(),
  raBill2CertificatePath: cleanedString(500).optional().nullable(),
  raBill2TestCopyPath: cleanedString(500).optional().nullable(),

  raBill3Amount: positiveMoney.optional().nullable(),
  raBill3Date: z.coerce.date().optional().nullable(),
  raBill3SaecFee: positiveMoney.optional().nullable(),
  raBill3ProjectExpense: positiveMoney.optional().nullable(),
  raBill3Path: cleanedString(500).optional().nullable(),
  raBill3WoNo: cleanedString(120).optional().nullable(),
  raBill3Details: cleanedString(500).optional().nullable(),
  raBill3CertificatePath: cleanedString(500).optional().nullable(),
  raBill3TestCopyPath: cleanedString(500).optional().nullable(),

  raBill4Amount: positiveMoney.optional().nullable(),
  raBill4Date: z.coerce.date().optional().nullable(),
  raBill4SaecFee: positiveMoney.optional().nullable(),
  raBill4ProjectExpense: positiveMoney.optional().nullable(),
  raBill4Path: cleanedString(500).optional().nullable(),
  raBill4WoNo: cleanedString(120).optional().nullable(),
  raBill4Details: cleanedString(500).optional().nullable(),
  raBill4CertificatePath: cleanedString(500).optional().nullable(),
  raBill4TestCopyPath: cleanedString(500).optional().nullable(),

  annexure3aPath: cleanedString(500).optional().nullable(),
  completionCertificatePath: cleanedString(500).optional().nullable(),
  completionDate: z.coerce.date().optional().nullable(),

  remarks: cleanedString(500).optional().nullable(),
  assignments: z.array(wipAssignmentSchema).optional(),
});

export const wipUpdateSchema = wipCreateSchema
  .partial()
  .extend({ id: z.string().cuid() })
  .omit({ projectId: true });

export const wipFilterSchema = z.object({
  projectId: z.string().cuid().optional(),
  regionId: z.string().cuid().optional(),
  clientId: z.string().cuid().optional(),
  status: z.nativeEnum(WipStatus).optional(),
  search: z.string().optional(),
});

export type WipCreateInput = z.infer<typeof wipCreateSchema>;
export type WipUpdateInput = z.infer<typeof wipUpdateSchema>;
export type WipFilterInput = z.infer<typeof wipFilterSchema>;
