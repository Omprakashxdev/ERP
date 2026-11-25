import { z } from "zod";
import { TenderStatus } from "@prisma/client";
import { cleanedString, optionalCuid, positiveMoney } from "./shared";

export const tenderCreateSchema = z.object({
  status: z.nativeEnum(TenderStatus).default(TenderStatus.UNDER_PREPARATION),
  tenderDate: z.coerce.date().optional(),
  name: cleanedString(1000),
  tenderId: cleanedString(120).optional().nullable(),
  department: cleanedString(255).optional().nullable(),
  state: cleanedString(120).optional().nullable(),
  city: cleanedString(120).optional().nullable(),
  platform: cleanedString(120).optional().nullable(),

  concernAuthorityId: cleanedString(120).optional().nullable(),
  clientId: optionalCuid,

  workName: cleanedString(255).optional().nullable(),
  workType: cleanedString(120).optional().nullable(),
  serviceType: cleanedString(120).optional().nullable(),

  preBidMeetingDate: z.coerce.date().optional().nullable(),
  preBidMeetingAttended: z.boolean().default(false),
  preBidMeetingDetails: cleanedString(1000).optional().nullable(),
  biddingLastDate: z.coerce.date().optional().nullable(),
  dateOfOpening: z.coerce.date().optional().nullable(),

  tenderFeeAmount: positiveMoney.optional().nullable(),
  tenderFeeDate: z.coerce.date().optional().nullable(),
  tenderFeeMode: cleanedString(40).optional().nullable(),
  tenderFeeInstrumentNumber: cleanedString(100).optional().nullable(),

  emdAmount: positiveMoney.optional().nullable(),
  emdDate: z.coerce.date().optional().nullable(),
  emdMode: cleanedString(40).optional().nullable(),
  emdInstrumentNumber: cleanedString(100).optional().nullable(),
  emdReturnCollectionDate: z.coerce.date().optional().nullable(),

  securityDepositAmount: positiveMoney.optional().nullable(),
  securityDepositDate: z.coerce.date().optional().nullable(),
  securityDepositMode: cleanedString(100).optional().nullable(),
  securityDepositInstrumentNumber: cleanedString(100).optional().nullable(),
  securityDepositAmountDate: z.coerce.date().optional().nullable(),

  l1ContractorName: cleanedString(200).optional().nullable(),
  l1City: cleanedString(120).optional().nullable(),
  l1Amount: positiveMoney.optional().nullable(),

  l2ContractorName: cleanedString(200).optional().nullable(),
  l2City: cleanedString(120).optional().nullable(),
  l2Amount: positiveMoney.optional().nullable(),

  l3ContractorName: cleanedString(200).optional().nullable(),
  l3City: cleanedString(120).optional().nullable(),
  l3Amount: positiveMoney.optional().nullable(),
  l1DocumentPath: cleanedString(500).optional().nullable(),
  l2DocumentPath: cleanedString(500).optional().nullable(),
  l3DocumentPath: cleanedString(500).optional().nullable(),
  ratesCopyPath: cleanedString(500).optional().nullable(),

  priceComparison: cleanedString(1000).optional().nullable(),

  negotiationMeetingDate: z.coerce.date().optional().nullable(),
  negotiationMeeting: cleanedString(1000).optional().nullable(),
  negotiationMeetingAttended: z.boolean().default(false),

  advertisementCopyPath: cleanedString(500).optional().nullable(),
  remarks: cleanedString(1000).optional().nullable(),
});

export const tenderUpdateSchema = tenderCreateSchema
  .partial()
  .extend({ id: z.string().cuid() });

export const tenderFilterSchema = z.object({
  search: z.string().optional(),
  status: z.nativeEnum(TenderStatus).optional(),
  workType: z.string().optional(),
  serviceType: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  platform: z.string().optional(),
  clientId: z.string().optional(),
  fromDate: z.coerce.date().optional(),
  toDate: z.coerce.date().optional(),
});

export type TenderCreateInput = z.infer<typeof tenderCreateSchema>;
export type TenderUpdateInput = z.infer<typeof tenderUpdateSchema>;
export type TenderFilterInput = z.infer<typeof tenderFilterSchema>;
