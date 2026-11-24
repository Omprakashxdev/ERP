import type { Prisma } from "@prisma/client";

// null scope = ADMIN (unrestricted). A non-null scope limits TADA rows to the
// user's own linked Staff record plus, for reporting managers, the
// non-draft claims of their direct reports. staffId null means the login has
// no linked Staff profile, which must match no rows rather than fall back to all.
export interface TadaScope {
  staffId: string | null;
  teamStaffIds?: string[];
}

export interface TadaClaimRef {
  staffId: string;
  status?: string;
}

const NO_LINKED_STAFF = "__no_linked_staff__";

export const TADA_UNLINKED_STAFF_MESSAGE =
  "Your login is not linked to a Staff profile. Ask an admin to link your Staff record before filing TADA claims.";

export function isTadaAdmin(user: { role: string }): boolean {
  return user.role === "ADMIN";
}

function teamOf(scope: TadaScope): string[] {
  return (scope.teamStaffIds ?? []).filter((id) => id !== scope.staffId);
}

export function tadaScopeWhere(
  scope: TadaScope | null | undefined
): Record<string, unknown> {
  if (!scope) return {};
  const team = teamOf(scope);
  if (team.length === 0) return { staffId: scope.staffId ?? NO_LINKED_STAFF };
  const or: Record<string, unknown>[] = [
    { staffId: { in: team }, status: { not: "DRAFT" } },
  ];
  if (scope.staffId) or.unshift({ staffId: scope.staffId });
  return { OR: or };
}

export function withTadaScope(
  where: Record<string, unknown> | undefined,
  scope: TadaScope | null | undefined
): Record<string, unknown> {
  if (!scope) return where ?? {};
  const scoped = tadaScopeWhere(scope);
  return where && Object.keys(where).length > 0
    ? { AND: [where, scoped] }
    : scoped;
}

export function scopeTadaArgs<A extends Prisma.TadaClaimFindManyArgs>(
  scope: TadaScope | null | undefined,
  args: Prisma.SelectSubset<A, Prisma.TadaClaimFindManyArgs>
): A {
  const base = args as A;
  if (!scope) return base;
  return {
    ...base,
    where: withTadaScope(
      base.where as Record<string, unknown> | undefined,
      scope
    ) as Prisma.TadaClaimWhereInput,
  };
}

// View access: own claims, or a direct report's non-draft claim.
export function canAccessTadaClaim(
  scope: TadaScope | null | undefined,
  claim: TadaClaimRef
): boolean {
  if (!scope) return true;
  if (scope.staffId !== null && scope.staffId === claim.staffId) return true;
  return teamOf(scope).includes(claim.staffId) && claim.status !== "DRAFT";
}

// Edit / submit / delete access: own claims only for every non-admin.
export function canEditTadaClaim(
  scope: TadaScope | null | undefined,
  claim: TadaClaimRef
): boolean {
  if (!scope) return true;
  return scope.staffId !== null && scope.staffId === claim.staffId;
}

// Manager-stage approval: ADMIN, or the claimant's assigned reporting manager.
// Never self-approval.
export function canApproveTadaClaim(
  scope: TadaScope | null | undefined,
  claim: { staffId: string; reportingManagerId: string | null | undefined }
): boolean {
  if (!scope) return true;
  if (!scope.staffId || claim.staffId === scope.staffId) return false;
  return claim.reportingManagerId === scope.staffId;
}

export function requireLinkedStaff(scope: TadaScope): string {
  if (!scope.staffId) throw new Error(TADA_UNLINKED_STAFF_MESSAGE);
  return scope.staffId;
}
