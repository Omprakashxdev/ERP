import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  VehicleStatus,
  JourneyApprovalStatus,
} from "@prisma/client";
import { cleanedString, positiveMoney, cuid } from "./shared";

export const vehicleCreateSchema = z.object({
  registrationNumber: cleanedString(50),
  make: cleanedString(100).optional().nullable(),
  model: cleanedString(100).optional().nullable(),
  year: z.coerce.number().int().min(1900).max(new Date().getFullYear() + 1).optional().nullable(),
  status: z.nativeEnum(VehicleStatus).default(VehicleStatus.ACTIVE),

  rcNumber: cleanedString(100).optional().nullable(),
  rcExpiryDate: z.coerce.date().optional().nullable(),
  rcCopyPath: cleanedString(500).optional().nullable(),

  insurancePolicyNumber: cleanedString(100).optional().nullable(),
  insuranceExpiryDate: z.coerce.date().optional().nullable(),
  insuranceCopyPath: cleanedString(500).optional().nullable(),

  pucNumber: cleanedString(100).optional().nullable(),
  pucExpiryDate: z.coerce.date().optional().nullable(),
  pucCopyPath: cleanedString(500).optional().nullable(),

  tyreWarrantyExpiryDate: z.coerce.date().optional().nullable(),
  batteryWarrantyExpiryDate: z.coerce.date().optional().nullable(),
});

export const vehicleUpdateSchema = vehicleCreateSchema
  .partial()
  .extend({ id: z.string().cuid() });

export const vehicleFilterSchema = z.object({
  search: z.string().optional(),
  status: z.nativeEnum(VehicleStatus).optional(),
});

const kmField = z
  .union([z.string(), z.number()])
  .transform((value) =>
    typeof value === "string" ? Number(value) : Number(value)
  )
  .superRefine((value, ctx) => {
    if (Number.isNaN(value) || !Number.isFinite(value) || value < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Kilometers must be a non-negative number",
      });
    }
  })
  .transform((value) => new Prisma.Decimal(Number(value.toFixed(2))));

export const journeyLogCreateSchema = z.object({
  vehicleId: cuid,
  journeyDate: z.coerce.date(),
  timeIn: cleanedString(10).optional().nullable(),
  timeOut: cleanedString(10).optional().nullable(),
  fromLocation: cleanedString(200),
  toLocation: cleanedString(200),
  startKm: kmField,
  endKm: kmField,
  totalKm: kmField.optional().nullable(),

  startKmPhotoPath: cleanedString(500).optional().nullable(),
  endKmPhotoPath: cleanedString(500).optional().nullable(),

  fuelExpense: positiveMoney.optional().nullable(),
  fuelLitre: positiveMoney.optional().nullable(),
  fuelRate: positiveMoney.optional().nullable(),
  fuelBillPath: cleanedString(500).optional().nullable(),
  fuelOdometerPhotoPath: cleanedString(500).optional().nullable(),

  serviceParticulars: cleanedString(500).optional().nullable(),
  serviceExpense: positiveMoney.optional().nullable(),
  serviceBillPath: cleanedString(500).optional().nullable(),
  serviceOdometerPhotoPath: cleanedString(500).optional().nullable(),

  maintenanceParticulars: cleanedString(500).optional().nullable(),
  maintenanceExpense: positiveMoney.optional().nullable(),
  maintenanceBillPath: cleanedString(500).optional().nullable(),
  maintenanceOdometerPhotoPath: cleanedString(500).optional().nullable(),

  taxParticulars: cleanedString(500).optional().nullable(),
  taxExpense: positiveMoney.optional().nullable(),
  taxReceiptPath: cleanedString(500).optional().nullable(),
  fastagBalance: positiveMoney.optional().nullable(),

  personsTravelling: cleanedString(500).optional().nullable(),
  travellerStaffIds: z.array(z.string()).optional(),
  driverName: cleanedString(120).optional().nullable(),
  driverAllowanceDetails: cleanedString(500).optional().nullable(),
  purpose: cleanedString(500).optional().nullable(),
  remarks: cleanedString(1000).optional().nullable(),

  approvalStatus: z
    .nativeEnum(JourneyApprovalStatus)
    .default(JourneyApprovalStatus.PENDING),
  rejectedReason: cleanedString(500).optional().nullable(),
  approvedById: cleanedString(100).optional().nullable(),

  photos: z.array(cleanedString(500)).optional(),
  // Intermediate stops between From and To — order in the array is the
  // chronological stop order. Absent = leave existing stops untouched.
  stops: z
    .array(z.object({ location: cleanedString(200) }))
    .optional(),
  // Individual fuel fills for this journey — each keeps its own bill and
  // odometer photo. Absent = scalar fuel* fields used as-is (legacy path);
  // present = rows replace the fill list and the scalar fields are
  // overwritten with the derived totals by the actions.
  fuelFills: z
    .array(
      z.object({
        expense: positiveMoney.optional().nullable(),
        litres: positiveMoney.optional().nullable(),
        rate: positiveMoney.optional().nullable(),
        billPath: cleanedString(500).optional().nullable(),
        odometerPhotoPath: cleanedString(500).optional().nullable(),
      })
    )
    .optional(),
});

export const journeyLogUpdateSchema = journeyLogCreateSchema
  .partial()
  .extend({ id: z.string().cuid() })
  .omit({ vehicleId: true });

/** Both readings present → End KM must never be below Start KM.
    Never invent readings; reject contradictory input. */
export function journeyLogKmRefine(data: {
  startKm?: unknown;
  endKm?: unknown;
}): boolean {
  if (data.startKm == null || data.endKm == null) return true;
  return Number(data.endKm) >= Number(data.startKm);
}

export const journeyLogCreateSchemaValidated = journeyLogCreateSchema.refine(
  journeyLogKmRefine,
  { message: "End KM cannot be less than Start KM", path: ["endKm"] }
);

export const journeyLogUpdateSchemaValidated = journeyLogUpdateSchema.refine(
  (data) => journeyLogKmRefine(data),
  { message: "End KM cannot be less than Start KM", path: ["endKm"] }
);

export const journeyLogFilterSchema = z.object({
  search: z.string().optional(),
  vehicleId: z.string().cuid().optional(),
  approvalStatus: z.nativeEnum(JourneyApprovalStatus).optional(),
  journeyDateFrom: z.coerce.date().optional(),
  journeyDateTo: z.coerce.date().optional(),
});

export type VehicleCreateInput = z.infer<typeof vehicleCreateSchema>;
export type VehicleUpdateInput = z.infer<typeof vehicleUpdateSchema>;
export type VehicleFilterInput = z.infer<typeof vehicleFilterSchema>;

export type JourneyLogCreateInput = z.infer<typeof journeyLogCreateSchema>;
export type JourneyLogUpdateInput = z.infer<typeof journeyLogUpdateSchema>;
export type JourneyLogFilterInput = z.infer<typeof journeyLogFilterSchema>;
