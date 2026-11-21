import { DueBillStatus } from "@prisma/client";
import { ContractorBillFilterInput } from "@/lib/schemas/contractor-bill";

export function buildContractorBillsWhere(filter?: ContractorBillFilterInput) {
  const where: Record<string, unknown> = {};

  if (!filter) return where;

  if (filter.projectId) {
    where.projectId = filter.projectId;
  }
  if (filter.status) {
    where.status = filter.status as DueBillStatus;
  }
  if (filter.scheme) {
    where.scheme = { contains: filter.scheme, mode: "insensitive" as const };
  }
  if (filter.billDateFrom || filter.billDateTo) {
    where.billDate = {};
    if (filter.billDateFrom) {
      (where.billDate as Record<string, Date>).gte = filter.billDateFrom;
    }
    if (filter.billDateTo) {
      (where.billDate as Record<string, Date>).lte = filter.billDateTo;
    }
  }

  const projectWhere: Record<string, unknown> = {};
  if (filter.clientId) {
    projectWhere.clientId = filter.clientId;
  }
  if (filter.regionId) {
    projectWhere.regionId = filter.regionId;
  }

  if (filter.search) {
    const search = filter.search;
    where.AND = [
      {
        OR: [
          { raBillNumber: { contains: search, mode: "insensitive" as const } },
          { project: { name: { contains: search, mode: "insensitive" as const } } },
          { project: { abbreviation: { contains: search, mode: "insensitive" as const } } },
        ],
      },
    ];
  }

  if (Object.keys(projectWhere).length > 0) {
    where.project = projectWhere;
  }

  return where;
}

export function buildContractorRaBillOptions(
  agencyRaBillNumbers: string[],
  currentValue?: string | null
): { value: string; label: string; disabled?: boolean }[] {
  const options: { value: string; label: string; disabled?: boolean }[] = [
    { value: "__none", label: "None" },
  ];
  if (agencyRaBillNumbers.length === 0) {
    options.push({
      value: "__empty",
      label: "No RA Bill numbers in Agency Bills yet",
      disabled: true,
    });
  } else {
    for (const n of agencyRaBillNumbers) {
      options.push({ value: n, label: n });
    }
  }
  if (currentValue && !agencyRaBillNumbers.includes(currentValue)) {
    options.push({
      value: currentValue,
      label: `${currentValue} (preserved)`,
      disabled: true,
    });
  }
  return options;
}
