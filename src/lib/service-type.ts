import { prisma } from "@/lib/prisma";

export const DEFAULT_SERVICE_TYPES = [
  "PMC",
  "TPI",
  "EPC",
  "Consultancy",
] as const;

export function matchTypeMasterName(
  value: string,
  typeMasterNames: string[]
): string | null {
  const needle = value.trim().toLowerCase();
  if (!needle) return null;
  return typeMasterNames.find((n) => n.toLowerCase() === needle) ?? null;
}

export async function listTypeMasterNames(): Promise<string[]> {
  const rows = await prisma.typeMaster.findMany({ select: { name: true } });
  return rows.map((r) => r.name);
}

export async function normalizeServiceTypeName(value: string): Promise<string> {
  const trimmed = value.trim();
  if (!trimmed) return value;
  try {
    return matchTypeMasterName(trimmed, await listTypeMasterNames()) ?? trimmed;
  } catch {
    return trimmed;
  }
}

export async function seedServiceTypes(): Promise<void> {
  for (const name of DEFAULT_SERVICE_TYPES) {
    await prisma.typeMaster.upsert({
      where: { name },
      create: { name },
      update: {},
    });
  }
}
