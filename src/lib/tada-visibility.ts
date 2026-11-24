import { prisma } from "@/lib/prisma";
import { resolveStaffForUser, type InOutVisibilityUser } from "@/lib/in-out-visibility";
import { isTadaAdmin, type TadaScope } from "@/lib/tada-scope";

export * from "@/lib/tada-scope";

export type TadaScopeUser = InOutVisibilityUser;

export async function resolveTadaScope(
  user: TadaScopeUser
): Promise<TadaScope | null> {
  if (isTadaAdmin(user)) return null;
  const staff = await resolveStaffForUser(user);
  if (!staff) return { staffId: null, teamStaffIds: [] };
  // Inactive direct reports stay included so their historical claims remain
  // visible to the manager who approved them.
  const team = await prisma.staff.findMany({
    where: { reportingManagerId: staff.id },
    select: { id: true },
  });
  return { staffId: staff.id, teamStaffIds: (team ?? []).map((s) => s.id) };
}

// Reverse bridge: Staff -> login User, same email-then-name convention as
// resolveStaffForUser.
export async function resolveUserForStaff(staff: {
  email?: string | null;
  name?: string | null;
}): Promise<{ id: string } | null> {
  const email = staff.email?.trim();
  if (email) {
    const byEmail = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" }, isActive: true },
      select: { id: true },
    });
    if (byEmail) return byEmail;
  }
  const name = staff.name?.trim();
  if (name) {
    return prisma.user.findFirst({
      where: { name: { equals: name, mode: "insensitive" }, isActive: true },
      select: { id: true },
    });
  }
  return null;
}

export interface TadaRoutingResult {
  routedTo: "MANAGER" | "ADMIN";
  warning?: string;
}

// Notify the claimant's reporting manager that a claim awaits review. When no
// manager is assigned, or the manager has no active login, every active ADMIN
// is notified instead so a submitted claim is never orphaned silently.
export async function notifyTadaApprover(claimId: string): Promise<TadaRoutingResult> {
  const claim = await prisma.tadaClaim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      fromDate: true,
      toDate: true,
      totalClaimAmount: true,
      staff: {
        select: {
          name: true,
          reportingManager: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });
  if (!claim) return { routedTo: "ADMIN", warning: "Claim not found for routing." };

  const fmt = (d: Date) => new Date(d).toLocaleDateString("en-IN");
  const amount = Number(claim.totalClaimAmount).toLocaleString("en-IN");
  const claimant = claim.staff.name;
  const title = `TADA claim submitted by ${claimant}`;
  const message =
    `${claimant} submitted a TADA claim for ${fmt(claim.fromDate)} – ${fmt(claim.toDate)} ` +
    `(₹${amount}). Review it at /dashboard/tada-bills.`;

  const manager = claim.staff.reportingManager;
  const managerUser = manager ? await resolveUserForStaff(manager) : null;

  let recipients: string[];
  let result: TadaRoutingResult;
  if (managerUser) {
    recipients = [managerUser.id];
    result = { routedTo: "MANAGER" };
  } else {
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { id: true },
    });
    recipients = (admins ?? []).map((a) => a.id);
    result = {
      routedTo: "ADMIN",
      warning: manager
        ? `Reporting manager ${manager.name} has no active login — claim routed to admins.`
        : "No reporting manager is assigned to this employee — claim routed to admins.",
    };
  }

  for (const userId of recipients) {
    await prisma.notification.create({
      data: {
        userId,
        type: "CUSTOM",
        priority: "MEDIUM",
        module: "tadaBills",
        entityId: claim.id,
        entityName: claimant,
        title,
        message,
      },
    });
  }
  return result;
}
