import { Asset, AssetMovement, Region, Staff } from "@prisma/client";

export type AssetListRow = Asset & {
  currentHolder?: Staff | null;
  region?: Pick<Region, "id" | "name"> | null;
};

export type AssetWithComputed = AssetListRow & {
  remainingQuantity: number;
  isWarrantyDocumentMissing: boolean;
  movements?: AssetMovement[];
};
