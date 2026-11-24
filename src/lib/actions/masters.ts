"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { locationValue } from "@/lib/location-options";
import { withAuth, withPermission, audit, ActionResult } from "./wrapper";

// ─── Master type definitions ─────────────────────────────────

export type MasterType =
  | "region"
  | "department"
  | "designation"
  | "state"
  | "city"
  | "platform"
  | "paymentType"
  | "assetCategory"
  | "assetMake"
  | "assetModel"
  | "orderMaster"
  | "workMaster"
  | "typeMaster"
  | "dprMaster"
  | "tsAaMaster"
  | "drawingMaster"
  | "workOrderMaster"
  | "contactMaster"
  | "modeMaster"
  | "branchCode";

interface MasterInput {
  id?: string;
  name?: string;
  code?: string;
  isActive?: boolean;
  referenceNumber?: string;
  phone?: string;
  email?: string;
  address?: string;
  url?: string;
  stateId?: string;
  makeId?: string;
}

// ─── Generic CRUD ────────────────────────────────────────────

export async function getMasterList(
  type: MasterType,
  search?: string
): Promise<ActionResult<unknown[]>> {
  return withAuth(async () => {
    const where = search
      ? type === "dprMaster" || type === "tsAaMaster"
        ? { referenceNumber: { contains: search, mode: "insensitive" as const } }
        : type === "branchCode"
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { code: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : { name: { contains: search, mode: "insensitive" as const } }
      : {};

    const include =
      type === "city"
        ? { state: true }
        : type === "assetModel"
        ? { make: true }
        : undefined;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (!(prisma as any)[type]) return [];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items = await (prisma as any)[type].findMany({
      where,
      include,
      orderBy:
        type === "dprMaster" || type === "tsAaMaster"
          ? { referenceNumber: "asc" }
          : type === "branchCode"
          ? { code: "asc" }
          : { name: "asc" },
    });

    return items;
  });
}

function normalizeBranchCode(value: string | undefined | null): string {
  const code = (value ?? "").trim().toUpperCase();
  return /^[A-Z0-9-]{1,15}$/.test(code) ? code : "";
}

export async function createMaster(
  type: MasterType,
  input: MasterInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission("masters", "create", async (user) => {
    const data: Record<string, unknown> = {};
    if (type === "dprMaster" || type === "tsAaMaster") {
      data.referenceNumber = input.referenceNumber;
    } else if (type === "modeMaster") {
      const name = input.name?.trim() ?? "";
      if (!name) throw new Error("Mode name is required.");
      data.name = name;
      // Names must be unique ignoring case and surrounding whitespace.
      const existing = await prisma.modeMaster.findFirst({
        where: { name: { equals: name, mode: "insensitive" } },
      });
      if (existing) {
        throw new Error(`Mode "${name}" already exists. Mode names must be unique.`);
      }
    } else if (type === "branchCode") {
      // Codes become serial prefixes — normalize to a short uppercase
      // alphanumeric (hyphens allowed) so issued serials stay clean and
      // filename/URL safe.
      const code = normalizeBranchCode(input.code);
      if (!code) {
        throw new Error(
          "Branch code is required — use 1–15 uppercase letters, digits, or hyphens (e.g. HO, RJT, AMD)."
        );
      }
      const name = input.name?.trim() ?? "";
      if (!name) throw new Error("Branch name is required.");
      data.code = code;
      data.name = name;
      const existing = await prisma.branchCode.findFirst({
        where: {
          OR: [
            { code: { equals: code, mode: "insensitive" } },
            { name: { equals: name, mode: "insensitive" } },
          ],
        },
      });
      if (existing) {
        throw new Error(
          existing.code.toUpperCase() === code
            ? `Branch code "${code}" already exists.`
            : `A branch named "${name}" already exists.`
        );
      }
    } else {
      // State/City names drive the State -> City dropdown match; store them
      // trimmed so a stray space can never orphan a state again.
      data.name =
        (type === "state" || type === "city") && input.name
          ? locationValue(input.name)
          : input.name;
    }
    if ((type === "drawingMaster" || type === "workOrderMaster") && input.referenceNumber) {
      data.referenceNumber = input.referenceNumber;
    }
    if (type === "contactMaster") {
      if (input.phone) data.phone = input.phone;
      if (input.email) data.email = input.email;
      if (input.address) data.address = input.address;
    }
    if (type === "platform" && input.url) data.url = input.url;
    if (type === "city" && input.stateId) data.stateId = input.stateId;
    if (type === "assetModel" && input.makeId) data.makeId = input.makeId;

    // Check for duplicate names on city to ensure uniqueness
    if (type === "city" && input.name) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existing = await (prisma as any).city.findFirst({
        where: { name: { equals: data.name as string, mode: "insensitive" } },
      });
      if (existing) {
        throw new Error(`City "${data.name}" already exists. City names must be unique.`);
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const item = await (prisma as any)[type].create({ data, select: { id: true } });

    await audit(user.id, "create", type, item.id, { input });
    revalidatePath("/dashboard", "layout");
    return item;
  });
}

export async function updateMaster(
  type: MasterType,
  input: MasterInput
): Promise<ActionResult<{ id: string }>> {
  return withPermission("masters", "update", async (user) => {
    const { id, ...rest } = input;
    const data: Record<string, unknown> = {};
    if (type === "dprMaster" || type === "tsAaMaster") {
      if (rest.referenceNumber !== undefined) data.referenceNumber = rest.referenceNumber;
    } else {
      if (rest.name !== undefined) {
        data.name =
          (type === "state" || type === "city") && rest.name
            ? locationValue(rest.name)
            : rest.name;
      }
    }
    if ((type === "drawingMaster" || type === "workOrderMaster") && rest.referenceNumber !== undefined) {
      data.referenceNumber = rest.referenceNumber;
    }
    if (type === "contactMaster") {
      if (rest.phone !== undefined) data.phone = rest.phone;
      if (rest.email !== undefined) data.email = rest.email;
      if (rest.address !== undefined) data.address = rest.address;
    }
    if (type === "platform" && rest.url !== undefined) data.url = rest.url;
    if (type === "city" && rest.stateId !== undefined) data.stateId = rest.stateId;
    if (type === "assetModel" && rest.makeId !== undefined) data.makeId = rest.makeId;

    if (type === "branchCode") {
      if (rest.code !== undefined) {
        const code = normalizeBranchCode(rest.code);
        if (!code) {
          throw new Error(
            "Branch code must be 1–15 uppercase letters, digits, or hyphens."
          );
        }
        data.code = code;
      }
      if (rest.name !== undefined) {
        const name = rest.name.trim();
        if (!name) throw new Error("Branch name is required.");
        data.name = name;
      }
      if (data.code !== undefined || data.name !== undefined) {
        const existing = await prisma.branchCode.findFirst({
          where: {
            OR: [
              ...(data.code !== undefined
                ? [{ code: { equals: data.code as string, mode: "insensitive" as const } }]
                : []),
              ...(data.name !== undefined
                ? [{ name: { equals: data.name as string, mode: "insensitive" as const } }]
                : []),
            ],
            NOT: { id },
          },
        });
        if (existing) {
          throw new Error(
            data.code !== undefined &&
              existing.code.toUpperCase() === (data.code as string)
              ? `Branch code "${data.code}" already exists.`
              : `A branch named "${data.name}" already exists.`
          );
        }
      }
      if (rest.isActive !== undefined) data.isActive = rest.isActive;
    }

    if (type === "modeMaster") {
      if (rest.name !== undefined) {
        const name = rest.name.trim();
        if (!name) throw new Error("Mode name is required.");
        data.name = name;
        const existing = await prisma.modeMaster.findFirst({
          where: {
            name: { equals: name, mode: "insensitive" },
            NOT: { id },
          },
        });
        if (existing) {
          throw new Error(`Mode "${name}" already exists. Mode names must be unique.`);
        }
      }
      if (rest.isActive !== undefined) data.isActive = rest.isActive;
    }

    // Check for duplicate names on city update (excluding current record)
    if (type === "city" && rest.name !== undefined) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existing = await (prisma as any).city.findFirst({
        where: {
          name: { equals: rest.name, mode: "insensitive" },
          NOT: { id },
        },
      });
      if (existing) {
        throw new Error(`City "${rest.name}" already exists. City names must be unique.`);
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const item = await (prisma as any)[type].update({ where: { id }, data, select: { id: true } });

    await audit(user.id, "update", type, item.id, { input });
    revalidatePath("/dashboard", "layout");
    return item;
  });
}

export async function deleteMaster(
  type: MasterType,
  id: string
): Promise<ActionResult<{ id: string }>> {
  return withPermission("masters", "delete", async (user) => {
    if (type === "modeMaster") {
      // Modes referenced by register entries must be deactivated, never
      // deleted — physical removal would destroy register history.
      const referenced = await prisma.inOutRegister.count({
        where: { modeId: id },
      });
      if (referenced > 0) {
        throw new Error(
          `This mode is used by ${referenced} register entr${referenced === 1 ? "y" : "ies"} and cannot be deleted. Deactivate it instead — existing entries keep their saved mode.`
        );
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const item = await (prisma as any)[type].delete({ where: { id }, select: { id: true } });
    await audit(user.id, "delete", type, id, {});
    revalidatePath("/dashboard", "layout");
    return item;
  });
}

// ─── Lookup helpers for forms ────────────────────────────────

export async function getDepartments() {
  return withAuth(async () => {
    return prisma.department.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getDesignations() {
  return withAuth(async () => {
    return prisma.designation.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getStates() {
  return withAuth(async () => {
    return prisma.state.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getCities() {
  return withAuth(async () => {
    return prisma.city.findMany({ include: { state: true }, orderBy: { name: "asc" } });
  });
}

export async function getPlatforms() {
  return withAuth(async () => {
    return prisma.platform.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getPaymentTypes() {
  return withAuth(async () => {
    return prisma.paymentType.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getAssetCategories() {
  return withAuth(async () => {
    return prisma.assetCategory.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getAssetMakes() {
  return withAuth(async () => {
    return prisma.assetMake.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getAssetModels() {
  return withAuth(async () => {
    return prisma.assetModel.findMany({ include: { make: true }, orderBy: { name: "asc" } });
  });
}

export async function getOrderMasters() {
  return withAuth(async () => {
    return prisma.orderMaster.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getWorkMasters() {
  return withAuth(async () => {
    return prisma.workMaster.findMany({ orderBy: { name: "asc" } });
  });
}

export async function getDprMasters() {
  return withAuth(async () => {
    return prisma.dprMaster.findMany({ orderBy: { referenceNumber: "asc" } });
  });
}

export async function getTsAaMasters() {
  return withAuth(async () => {
    return prisma.tsAaMaster.findMany({ orderBy: { referenceNumber: "asc" } });
  });
}

export async function getActiveModes() {
  return withAuth(async () => {
    return prisma.modeMaster.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  });
}
