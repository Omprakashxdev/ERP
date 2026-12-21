/**
 * FLOW.xlsx site classification — Type of Work and Type of Services.
 * Stored as validated strings on ProgressSite (null = legacy site, shown
 * as Building).
 */

export const WORK_TYPES = ["BLD", "WS", "UGD", "GARDEN", "ROAD"] as const;
export type WorkType = (typeof WORK_TYPES)[number];

export const SERVICE_TYPES = ["DPR", "SUPERVISION", "TPI", "PMC"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const WORK_TYPE_LABELS: Record<WorkType, string> = {
  BLD: "Building (BLD)",
  WS: "Water Supply (WS)",
  UGD: "Underground Drainage (UGD)",
  GARDEN: "Garden",
  ROAD: "Road",
};

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  DPR: "DPR",
  SUPERVISION: "Supervision",
  TPI: "TPI",
  PMC: "PMC (DPR + Supervision)",
};

export const PMC_HELPER_TEXT = "Includes both DPR + Supervision";

export function workTypeLabel(value: string | null | undefined): string {
  return WORK_TYPE_LABELS[(value ?? "BLD") as WorkType] ?? WORK_TYPE_LABELS.BLD;
}

export function serviceTypeLabel(value: string | null | undefined): string | null {
  return value ? (SERVICE_TYPE_LABELS[value as ServiceType] ?? null) : null;
}
