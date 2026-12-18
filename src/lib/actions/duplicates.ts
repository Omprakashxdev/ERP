"use server";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasPermissionWithOverrides } from "@/lib/authz";
import {
  withAuth,
  ActionResult,
  SessionUser,
} from "./wrapper";
import {
  DuplicateMatch,
  normalizeDupText,
  dupDayKey,
  dupAmountKey,
  formatDupDate,
} from "@/lib/duplicate-check";

const MAX_MATCHES = 5;
const CANDIDATE_LIMIT = 300;

const excludeSchema = z.string().nullish();

function excludeWhere(excludeId: string | null | undefined) {
  return excludeId ? { id: { not: excludeId } } : {};
}

/** Read, create, or update permission on the module is enough to pre-check. */
async function canCheckModule(
  user: SessionUser,
  resource: string
): Promise<boolean> {
  for (const action of ["read", "create", "update"]) {
    if (await hasPermissionWithOverrides(user.role, resource, action, user.id)) {
      return true;
    }
  }
  return false;
}

function money(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `₹${n.toLocaleString("en-IN")}` : "";
}

// ---------------------------------------------------------------------------
// In-Out Register
// ---------------------------------------------------------------------------

const inOutDupSchema = z.object({
  direction: z.enum(["INWARD", "OUTWARD"]).nullish(),
  clientId: z.string().nullish(),
  documentDate: z.union([z.string(), z.date()]).nullish(),
  excludeId: excludeSchema,
});

export async function findInOutRegisterDuplicates(
  input: z.infer<typeof inOutDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "inOutRegister"))) {
      throw new Error("Forbidden");
    }
    const parsed = inOutDupSchema.parse(input);
    const day = dupDayKey(parsed.documentDate);
    if (!parsed.clientId || !day) return { matches: [] };

    const candidates = await prisma.inOutRegister.findMany({
      where: {
        ...excludeWhere(parsed.excludeId),
        direction: parsed.direction ?? undefined,
        clientId: parsed.clientId,
      },
      select: {
        id: true,
        serialNo: true,
        documentRefNo: true,
        documentDate: true,
        client: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter((r) => dupDayKey(r.documentDate) === day)
      .slice(0, MAX_MATCHES)
      .map((r) => ({
        id: r.id,
        summary: `${r.serialNo ?? r.documentRefNo ?? "entry"} · ${r.client.name} · ${formatDupDate(r.documentDate)}`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// Tenders
// ---------------------------------------------------------------------------

const tenderDupSchema = z.object({
  name: z.string().nullish(),
  tenderId: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findTenderDuplicates(
  input: z.infer<typeof tenderDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "tenders"))) throw new Error("Forbidden");
    const parsed = tenderDupSchema.parse(input);
    const name = normalizeDupText(parsed.name);
    const tenderId = normalizeDupText(parsed.tenderId);
    if (!name && !tenderId) return { matches: [] };

    const candidates = await prisma.tender.findMany({
      where: excludeWhere(parsed.excludeId),
      select: {
        id: true,
        name: true,
        tenderId: true,
        department: true,
        tenderDate: true,
      },
      orderBy: { createdAt: "desc" },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (t) =>
          (name && normalizeDupText(t.name) === name) ||
          (tenderId && normalizeDupText(t.tenderId) === tenderId)
      )
      .slice(0, MAX_MATCHES)
      .map((t) => ({
        id: t.id,
        summary: `${t.name}${t.tenderId ? ` · ${t.tenderId}` : ""}${t.department ? ` · ${t.department}` : ""} · ${formatDupDate(t.tenderDate)}`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// Due Bills & consultancy bills (same fields)
// ---------------------------------------------------------------------------

const billDupSchema = z.object({
  projectId: z.string().nullish(),
  raBillNumber: z.string().nullish(),
  billDate: z.union([z.string(), z.date()]).nullish(),
  totalBillAmount: z.union([z.string(), z.number()]).nullish(),
  excludeId: excludeSchema,
});

async function findBillDuplicates(
  model: "dueBill" | "contractorBill",
  input: z.infer<typeof billDupSchema>
): Promise<{ matches: DuplicateMatch[] }> {
  const parsed = billDupSchema.parse(input);
  const raNo = normalizeDupText(parsed.raBillNumber);
  const day = dupDayKey(parsed.billDate);
  const amount = dupAmountKey(parsed.totalBillAmount);
  if (!parsed.projectId || (!raNo && !(day && amount != null))) {
    return { matches: [] };
  }

  const delegate = prisma[model] as typeof prisma.dueBill;
  const candidates = await delegate.findMany({
    where: {
      ...excludeWhere(parsed.excludeId),
      projectId: parsed.projectId,
    },
    select: {
      id: true,
      raBillNumber: true,
      billDate: true,
      grossAmount: true,
      totalBillAmount: true,
      project: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: CANDIDATE_LIMIT,
  });

  const matches = candidates
    .filter((b) => {
      if (raNo && normalizeDupText(b.raBillNumber) === raNo) return true;
      return (
        day != null &&
        amount != null &&
        dupDayKey(b.billDate) === day &&
        (dupAmountKey(b.totalBillAmount) === amount ||
          dupAmountKey(b.grossAmount) === amount)
      );
    })
    .slice(0, MAX_MATCHES)
    .map((b) => ({
      id: b.id,
      summary: `${b.project?.name ?? "bill"}${b.raBillNumber ? ` · RA ${b.raBillNumber}` : ""} · ${formatDupDate(b.billDate)} · ${money(b.totalBillAmount ?? b.grossAmount)}`,
    }));
  return { matches };
}

export async function findDueBillDuplicates(
  input: z.infer<typeof billDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "dueBills"))) throw new Error("Forbidden");
    return findBillDuplicates("dueBill", input);
  });
}

export async function findContractorBillDuplicates(
  input: z.infer<typeof billDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "contractorBills"))) {
      throw new Error("Forbidden");
    }
    return findBillDuplicates("contractorBill", input);
  });
}

// ---------------------------------------------------------------------------
// TA/DA Claims
// ---------------------------------------------------------------------------

const tadaDupSchema = z.object({
  staffId: z.string().nullish(),
  fromDate: z.union([z.string(), z.date()]).nullish(),
  toDate: z.union([z.string(), z.date()]).nullish(),
  location: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findTadaClaimDuplicates(
  input: z.infer<typeof tadaDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "tadaBills"))) throw new Error("Forbidden");
    const parsed = tadaDupSchema.parse(input);
    const fromDay = dupDayKey(parsed.fromDate);
    const toDay = dupDayKey(parsed.toDate);
    if (!parsed.staffId || !fromDay) return { matches: [] };
    const location = normalizeDupText(parsed.location);

    const candidates = await prisma.tadaClaim.findMany({
      where: { ...excludeWhere(parsed.excludeId), staffId: parsed.staffId },
      select: {
        id: true,
        tourPurpose: true,
        fromDate: true,
        toDate: true,
        location: true,
        staff: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (c) =>
          dupDayKey(c.fromDate) === fromDay &&
          (!toDay || dupDayKey(c.toDate) === toDay) &&
          (!location || normalizeDupText(c.location) === location)
      )
      .slice(0, MAX_MATCHES)
      .map((c) => ({
        id: c.id,
        summary: `${c.staff.name} · ${c.location} · ${formatDupDate(c.fromDate)}–${formatDupDate(c.toDate)} · ${c.tourPurpose}`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// Payment Schedules
// ---------------------------------------------------------------------------

const scheduleDupSchema = z.object({
  paymentType: z.string().nullish(),
  category: z.string().nullish(),
  detail: z.string().nullish(),
  amount: z.union([z.string(), z.number()]).nullish(),
  dueDate: z.union([z.string(), z.date()]).nullish(),
  excludeId: excludeSchema,
});

export async function findPaymentScheduleDuplicates(
  input: z.infer<typeof scheduleDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "paymentSchedules"))) {
      throw new Error("Forbidden");
    }
    const parsed = scheduleDupSchema.parse(input);
    const amount = dupAmountKey(parsed.amount);
    const dueDay = dupDayKey(parsed.dueDate);
    if (amount == null || !dueDay) return { matches: [] };
    const paymentType = normalizeDupText(parsed.paymentType);
    const detail = normalizeDupText(parsed.detail);

    const candidates = await prisma.paymentSchedule.findMany({
      where: {
        ...excludeWhere(parsed.excludeId),
        category: (parsed.category as never) ?? undefined,
      },
      select: {
        id: true,
        paymentType: true,
        category: true,
        detail: true,
        amount: true,
        dueDate: true,
      },
      orderBy: { createdAt: "desc" },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (s) =>
          dupAmountKey(s.amount) === amount &&
          dupDayKey(s.dueDate) === dueDay &&
          normalizeDupText(s.paymentType) === paymentType &&
          (!detail || normalizeDupText(s.detail) === detail)
      )
      .slice(0, MAX_MATCHES)
      .map((s) => ({
        id: s.id,
        summary: `${s.paymentType ?? s.category}${s.detail ? ` · ${s.detail}` : ""} · ${money(s.amount)} · due ${formatDupDate(s.dueDate)}`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// WIP (one record per project is enforced — flag it early)
// ---------------------------------------------------------------------------

const wipDupSchema = z.object({
  projectId: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findWipDuplicates(
  input: z.infer<typeof wipDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "wip"))) throw new Error("Forbidden");
    const parsed = wipDupSchema.parse(input);
    if (!parsed.projectId) return { matches: [] };

    const existing = await prisma.workInProgress.findFirst({
      where: { ...excludeWhere(parsed.excludeId), projectId: parsed.projectId },
      select: {
        id: true,
        status: true,
        project: { select: { name: true } },
      },
    });
    return {
      matches: existing
        ? [
            {
              id: existing.id,
              summary: `${existing.project.name} · WIP already exists (${existing.status
                .replace(/_/g, " ")
                .toLowerCase()})`,
            },
          ]
        : [],
    };
  });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

const taskDupSchema = z.object({
  title: z.string().nullish(),
  dueDate: z.union([z.string(), z.date()]).nullish(),
  assignedToId: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findTaskDuplicates(
  input: z.infer<typeof taskDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "taskManagement"))) {
      throw new Error("Forbidden");
    }
    const parsed = taskDupSchema.parse(input);
    const title = normalizeDupText(parsed.title);
    if (!title) return { matches: [] };
    const dueDay = dupDayKey(parsed.dueDate);

    const candidates = await prisma.task.findMany({
      where: excludeWhere(parsed.excludeId),
      select: {
        id: true,
        title: true,
        dueDate: true,
        status: true,
        assignedTo: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter((t) => {
        if (normalizeDupText(t.title) !== title) return false;
        const existingDay = dupDayKey(t.dueDate);
        return dueDay ? existingDay === dueDay : true;
      })
      .slice(0, MAX_MATCHES)
      .map((t) => ({
        id: t.id,
        summary: `${t.title} · ${t.assignedTo?.name ?? "unassigned"} · ${
          t.dueDate ? `due ${formatDupDate(t.dueDate)}` : "no due date"
        } · ${t.status.replace(/_/g, " ").toLowerCase()}`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// Vehicles & Journey Logs
// ---------------------------------------------------------------------------

const vehicleDupSchema = z.object({
  registrationNumber: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findVehicleDuplicates(
  input: z.infer<typeof vehicleDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "vehicleLogBook"))) {
      throw new Error("Forbidden");
    }
    const parsed = vehicleDupSchema.parse(input);
    const reg = normalizeDupText(parsed.registrationNumber).replace(/\s/g, "");
    if (!reg) return { matches: [] };

    const candidates = await prisma.vehicle.findMany({
      where: excludeWhere(parsed.excludeId),
      select: {
        id: true,
        registrationNumber: true,
        make: true,
        model: true,
      },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (v) => normalizeDupText(v.registrationNumber).replace(/\s/g, "") === reg
      )
      .slice(0, MAX_MATCHES)
      .map((v) => ({
        id: v.id,
        summary: `${v.registrationNumber}${[v.make, v.model].filter(Boolean).join(" ") ? ` · ${[v.make, v.model].filter(Boolean).join(" ")}` : ""}`,
      }));
    return { matches };
  });
}

const journeyDupSchema = z.object({
  vehicleId: z.string().nullish(),
  journeyDate: z.union([z.string(), z.date()]).nullish(),
  fromLocation: z.string().nullish(),
  toLocation: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findJourneyLogDuplicates(
  input: z.infer<typeof journeyDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "vehicleLogBook"))) {
      throw new Error("Forbidden");
    }
    const parsed = journeyDupSchema.parse(input);
    const day = dupDayKey(parsed.journeyDate);
    if (!parsed.vehicleId || !day) return { matches: [] };
    const from = normalizeDupText(parsed.fromLocation);
    const to = normalizeDupText(parsed.toLocation);

    const candidates = await prisma.journeyLog.findMany({
      where: { ...excludeWhere(parsed.excludeId), vehicleId: parsed.vehicleId },
      select: {
        id: true,
        journeyDate: true,
        fromLocation: true,
        toLocation: true,
        totalKm: true,
        vehicle: { select: { registrationNumber: true } },
      },
      orderBy: { createdAt: "desc" },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (j) =>
          dupDayKey(j.journeyDate) === day &&
          (!from || normalizeDupText(j.fromLocation) === from) &&
          (!to || normalizeDupText(j.toLocation) === to)
      )
      .slice(0, MAX_MATCHES)
      .map((j) => ({
        id: j.id,
        summary: `${j.vehicle.registrationNumber} · ${j.fromLocation} → ${j.toLocation} · ${formatDupDate(j.journeyDate)} · ${j.totalKm} km`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// Clients, Contractors, Staff
// ---------------------------------------------------------------------------

const nameDupSchema = z.object({
  name: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findClientDuplicates(
  input: z.infer<typeof nameDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async () => {
    const parsed = nameDupSchema.parse(input);
    const name = normalizeDupText(parsed.name);
    if (!name) return { matches: [] };

    const candidates = await prisma.client.findMany({
      where: excludeWhere(parsed.excludeId),
      select: { id: true, name: true, abbreviation: true },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter((c) => normalizeDupText(c.name) === name)
      .slice(0, MAX_MATCHES)
      .map((c) => ({
        id: c.id,
        summary: `${c.name}${c.abbreviation ? ` (${c.abbreviation})` : ""}`,
      }));
    return { matches };
  });
}

export async function findContractorDuplicates(
  input: z.infer<typeof nameDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "contractors"))) {
      throw new Error("Forbidden");
    }
    const parsed = nameDupSchema.parse(input);
    const name = normalizeDupText(parsed.name);
    if (!name) return { matches: [] };

    const candidates = await prisma.contractor.findMany({
      where: excludeWhere(parsed.excludeId),
      select: { id: true, name: true, contactPerson: true },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter((c) => normalizeDupText(c.name) === name)
      .slice(0, MAX_MATCHES)
      .map((c) => ({
        id: c.id,
        summary: `${c.name}${c.contactPerson ? ` · ${c.contactPerson}` : ""}`,
      }));
    return { matches };
  });
}

const staffDupSchema = z.object({
  name: z.string().nullish(),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findStaffDuplicates(
  input: z.infer<typeof staffDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async () => {
    const parsed = staffDupSchema.parse(input);
    const name = normalizeDupText(parsed.name);
    const email = normalizeDupText(parsed.email);
    const phone = (parsed.phone ?? "").replace(/\D/g, "");
    if (!name && !email && !phone) return { matches: [] };

    const candidates = await prisma.staff.findMany({
      where: excludeWhere(parsed.excludeId),
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        employeeCode: true,
        designation: true,
      },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (s) =>
          (name && normalizeDupText(s.name) === name) ||
          (email && normalizeDupText(s.email) === email) ||
          (phone && (s.phone ?? "").replace(/\D/g, "") === phone)
      )
      .slice(0, MAX_MATCHES)
      .map((s) => ({
        id: s.id,
        summary: `${s.name}${s.employeeCode ? ` (${s.employeeCode})` : ""}${s.designation ? ` · ${s.designation}` : ""}${s.email ? ` · ${s.email}` : ""}`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

const assetDupSchema = z.object({
  itemCode: z.string().nullish(),
  name: z.string().nullish(),
  category: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findAssetDuplicates(
  input: z.infer<typeof assetDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "assets"))) throw new Error("Forbidden");
    const parsed = assetDupSchema.parse(input);
    const itemCode = normalizeDupText(parsed.itemCode);
    const name = normalizeDupText(parsed.name);
    const category = normalizeDupText(parsed.category);
    if (!itemCode && !name) return { matches: [] };

    const candidates = await prisma.asset.findMany({
      where: excludeWhere(parsed.excludeId),
      select: {
        id: true,
        itemCode: true,
        name: true,
        category: true,
        make: true,
      },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (a) =>
          (itemCode && normalizeDupText(a.itemCode) === itemCode) ||
          (name &&
            normalizeDupText(a.name) === name &&
            (!category || normalizeDupText(a.category) === category))
      )
      .slice(0, MAX_MATCHES)
      .map((a) => ({
        id: a.id,
        summary: `${a.itemCode} · ${a.name}${a.category ? ` · ${a.category}` : ""}${a.make ? ` · ${a.make}` : ""}`,
      }));
    return { matches };
  });
}

// ---------------------------------------------------------------------------
// Projects (Fund Flow) & Progress Sites
// ---------------------------------------------------------------------------

const projectDupSchema = z.object({
  name: z.string().nullish(),
  clientId: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findProjectDuplicates(
  input: z.infer<typeof projectDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async () => {
    const parsed = projectDupSchema.parse(input);
    const name = normalizeDupText(parsed.name);
    if (!name) return { matches: [] };

    const candidates = await prisma.project.findMany({
      where: excludeWhere(parsed.excludeId),
      select: {
        id: true,
        name: true,
        workType: true,
        client: { select: { name: true } },
      },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter((p) => normalizeDupText(p.name) === name)
      .slice(0, MAX_MATCHES)
      .map((p) => ({
        id: p.id,
        summary: `${p.name} · ${p.client.name}${p.workType ? ` · ${p.workType}` : ""}`,
      }));
    return { matches };
  });
}

const siteDupSchema = z.object({
  siteCode: z.string().nullish(),
  siteName: z.string().nullish(),
  excludeId: excludeSchema,
});

export async function findProgressSiteDuplicates(
  input: z.infer<typeof siteDupSchema>
): Promise<ActionResult<{ matches: DuplicateMatch[] }>> {
  return withAuth(async (user) => {
    if (!(await canCheckModule(user, "progressApp"))) {
      throw new Error("Forbidden");
    }
    const parsed = siteDupSchema.parse(input);
    const code = normalizeDupText(parsed.siteCode);
    const name = normalizeDupText(parsed.siteName);
    if (!code && !name) return { matches: [] };

    const candidates = await prisma.progressSite.findMany({
      where: excludeWhere(parsed.excludeId),
      select: { id: true, siteCode: true, siteName: true, city: true },
      take: CANDIDATE_LIMIT,
    });

    const matches = candidates
      .filter(
        (s) =>
          (code && normalizeDupText(s.siteCode) === code) ||
          (name && normalizeDupText(s.siteName) === name)
      )
      .slice(0, MAX_MATCHES)
      .map((s) => ({
        id: s.id,
        summary: `${s.siteCode} · ${s.siteName}${s.city ? ` · ${s.city}` : ""}`,
      }));
    return { matches };
  });
}
