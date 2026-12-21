import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  actorKind,
  normalizeAccessRole,
  type LockActor,
} from "@/lib/progress-edit-lock";

/**
 * Server-side resolution of who is acting on a site, for the next-day edit
 * lock and Client View-Only mode. Pure rules live in progress-edit-lock.ts.
 */

/** Mobile: the caller's site assignment is authoritative. */
export function mobileLockActor(
  userRole: string,
  assignment: { accessRole: string; canUpdate: boolean }
): LockActor {
  return {
    userRole,
    accessRole: normalizeAccessRole(assignment.accessRole),
    canUpdate: assignment.canUpdate,
  };
}

/**
 * Web: ADMIN and MANAGER act as supervisors (never locked). Other users
 * use their site assignment when they have one; a STAFF user with no
 * assignment is treated as field staff (Site Engineer) for progress edits;
 * anyone else (e.g. AUDITOR) is read-only.
 */
export async function webLockActor(
  user: { id: string; role?: Role | string },
  siteId: string
): Promise<LockActor> {
  // Callers normally pass the full session user; if role is missing, load it
  // so a partial user object is never misclassified as read-only.
  const role = String(
    user.role ??
      (await prisma.user.findUnique({
        where: { id: user.id },
        select: { role: true },
      }))?.role ??
      ""
  );
  if (role === "ADMIN" || role === "MANAGER") {
    return { userRole: role, accessRole: "PROJECT_MANAGER", canUpdate: true };
  }
  const assignment = await prisma.progressSiteAssignment.findUnique({
    where: { siteId_userId: { siteId, userId: user.id } },
    select: { accessRole: true, canUpdate: true, isActive: true },
  });
  if (assignment?.isActive) return mobileLockActor(role, assignment);
  return { userRole: role, accessRole: "SITE_ENGINEER", canUpdate: role === "STAFF" };
}

/**
 * Client View-Only mode on the web: a non-admin/manager user whose only
 * active progress assignments are CLIENT assignments.
 */
export async function isProgressClientViewer(user: {
  id: string;
  role?: Role | string;
}): Promise<boolean> {
  const role = String(user.role ?? "");
  if (role === "ADMIN" || role === "MANAGER") return false;
  const rows = await prisma.progressSiteAssignment.findMany({
    where: { userId: user.id, isActive: true },
    select: { accessRole: true },
  });
  return rows.length > 0 && rows.every((r) => normalizeAccessRole(r.accessRole) === "CLIENT");
}

export { actorKind };
