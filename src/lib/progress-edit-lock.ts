/**
 * Site Engineer next-day edit lock (FLOW.xlsx Sheet1 Row 21: "Site
 * engineer will be able to update data for allocated project and same
 * can be updated till next day").
 *
 * The rule — kept deliberately simple so a field engineer can predict it:
 *
 *  1. Admin (ERP role ADMIN) and Project Manager (assignment accessRole
 *     PROJECT_MANAGER) are NEVER locked. Their edits are audited like any
 *     other and never move a Site Engineer's edit window.
 *  2. Client (accessRole CLIENT) and any assignment without canUpdate are
 *     ALWAYS read-only.
 *  3. Site Engineer (accessRole SITE_ENGINEER with canUpdate):
 *     - NOT_STARTED and IN_PROGRESS work is never locked — ongoing work can
 *       always be started, progressed and QA-ticked.
 *     - Once an item is marked COMPLETED or ON_HOLD on IST day D, the
 *       engineer can still correct it (reopen, change status, tick or untick
 *       QA checks) until 11:59:59.999 PM IST on day D+1. After that the item
 *       is locked for Site Engineers — a Project Manager or Admin must make
 *       any further change.
 *     - The window is anchored to the moment the item ENTERED its
 *       COMPLETED / ON_HOLD state (`editWindowAnchorAt`). Ticking QA checks
 *       or re-saving inside the window does NOT push the deadline forward.
 *       Reopening the item (back to IN_PROGRESS / NOT_STARTED) clears the
 *       anchor; the next COMPLETED / ON_HOLD starts a fresh window.
 *     - Legacy rows (no anchor yet) fall back to endDate → lastFieldUpdatedAt
 *       → updatedAt, so already-completed historic work locks predictably.
 *
 * Day boundaries are always IST (Asia/Kolkata, UTC+05:30) — never raw UTC
 * midnight, which would close the window at 5:30 AM India time.
 */

export const ACCESS_ROLES = ["PROJECT_MANAGER", "SITE_ENGINEER", "CLIENT"] as const;
export type AccessRole = (typeof ACCESS_ROLES)[number];

export const ACCESS_ROLE_LABELS: Record<AccessRole, string> = {
  PROJECT_MANAGER: "Project Manager",
  SITE_ENGINEER: "Site Engineer",
  CLIENT: "Client (View Only)",
};

export const EDIT_WINDOW_EXPIRED_MESSAGE =
  "Edit window closed (allowed until next day 11:59 PM). Ask your Project Manager to update.";
export const VIEW_ONLY_MESSAGE =
  "View only — you can see progress but cannot change it.";

export type LockCode = "VIEW_ONLY" | "EDIT_WINDOW_EXPIRED";

/** Unknown / legacy values read as SITE_ENGINEER (the schema default). */
export function normalizeAccessRole(value: unknown): AccessRole {
  return typeof value === "string" &&
    (ACCESS_ROLES as readonly string[]).includes(value)
    ? (value as AccessRole)
    : "SITE_ENGINEER";
}

/**
 * Assignment scope flags implied by a role. CLIENT is always view-only no
 * matter what the caller sends; PM / Site Engineer keep the requested
 * flags (update implies view).
 */
export function scopeForAccessRole(
  accessRole: AccessRole,
  requested: { canView: boolean; canUpdate: boolean }
): { canView: boolean; canUpdate: boolean } {
  if (accessRole === "CLIENT") return { canView: true, canUpdate: false };
  return {
    canView: requested.canView || requested.canUpdate,
    canUpdate: requested.canUpdate,
  };
}

export interface LockActor {
  /** ERP role — ADMIN bypasses the lock. */
  userRole: string;
  accessRole: AccessRole;
  canUpdate: boolean;
}

export type ActorKind = "READ_ONLY" | "SUPERVISOR" | "SITE_ENGINEER";

export function actorKind(actor: LockActor): ActorKind {
  if (actor.accessRole === "CLIENT" || !actor.canUpdate) return "READ_ONLY";
  if (actor.userRole === "ADMIN" || actor.accessRole === "PROJECT_MANAGER") {
    return "SUPERVISOR";
  }
  return "SITE_ENGINEER";
}

export interface LockableActivity {
  status: string;
  editWindowAnchorAt?: Date | null;
  endDate?: Date | null;
  lastFieldUpdatedAt?: Date | null;
  updatedAt?: Date | null;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 23:59:59.999 IST on the calendar day AFTER `anchor`'s IST day. */
export function endOfNextIstDay(anchor: Date): Date {
  const istMs = anchor.getTime() + IST_OFFSET_MS;
  const istDayStart = Math.floor(istMs / DAY_MS) * DAY_MS;
  return new Date(istDayStart + 2 * DAY_MS - 1 - IST_OFFSET_MS);
}

/** Start of the current edit window, or null while work is still open. */
export function lockAnchor(a: LockableActivity): Date | null {
  if (a.status !== "COMPLETED" && a.status !== "ON_HOLD") return null;
  return (
    a.editWindowAnchorAt ??
    (a.status === "COMPLETED" ? a.endDate : null) ??
    a.lastFieldUpdatedAt ??
    a.updatedAt ??
    null
  );
}

export interface EditLockState {
  isLockedForUser: boolean;
  /** ISO deadline for Site Engineers (null = no deadline applies). */
  editableUntil: string | null;
  lockReason: string | null;
  lockCode: LockCode | null;
}

export function computeEditLock(
  activity: LockableActivity,
  actor: LockActor,
  now: Date = new Date()
): EditLockState {
  const kind = actorKind(actor);
  if (kind === "READ_ONLY") {
    return {
      isLockedForUser: true,
      editableUntil: null,
      lockReason: VIEW_ONLY_MESSAGE,
      lockCode: "VIEW_ONLY",
    };
  }
  if (kind === "SUPERVISOR") {
    return { isLockedForUser: false, editableUntil: null, lockReason: null, lockCode: null };
  }
  const anchor = lockAnchor(activity);
  if (!anchor) {
    return { isLockedForUser: false, editableUntil: null, lockReason: null, lockCode: null };
  }
  const until = endOfNextIstDay(anchor);
  const locked = now.getTime() > until.getTime();
  return {
    isLockedForUser: locked,
    editableUntil: until.toISOString(),
    lockReason: locked ? EDIT_WINDOW_EXPIRED_MESSAGE : null,
    lockCode: locked ? "EDIT_WINDOW_EXPIRED" : null,
  };
}

/**
 * Fields to write when a QA check item is toggled: Site Engineer edits
 * stamp the field fields, and a closed legacy row gets its fallback anchor
 * frozen so the stamp cannot extend its window.
 */
export function lockStampsForCheckItem(
  activity: LockableActivity,
  kind: ActorKind,
  userId: string,
  now: Date
): {
  editWindowAnchorAt?: Date;
  lastFieldUpdatedAt?: Date;
  lastFieldUpdatedById?: string;
} {
  if (kind !== "SITE_ENGINEER") return {};
  const anchor = lockAnchor(activity);
  return {
    ...(anchor && !activity.editWindowAnchorAt ? { editWindowAnchorAt: anchor } : {}),
    lastFieldUpdatedAt: now,
    lastFieldUpdatedById: userId,
  };
}

/**
 * Lock-tracking fields to write alongside a status change. Field stamps
 * move only for Site Engineers; the window anchor follows the status for
 * everyone (entering COMPLETED/ON_HOLD opens it, reopening clears it).
 */
export function lockStampsForTransition(
  previousStatus: string,
  nextStatus: string,
  kind: ActorKind,
  userId: string,
  now: Date,
  /** `lockAnchor()` of the row before this write. */
  currentAnchor: Date | null = null
): {
  editWindowAnchorAt?: Date | null;
  lastFieldUpdatedAt?: Date;
  lastFieldUpdatedById?: string;
} {
  const out: ReturnType<typeof lockStampsForTransition> = {};
  const isClosed = (s: string) => s === "COMPLETED" || s === "ON_HOLD";
  // Moving between COMPLETED and ON_HOLD keeps the original anchor, so
  // flipping statuses can never extend the deadline. Legacy rows get their
  // fallback anchor frozen so later field stamps cannot move it.
  if (isClosed(nextStatus)) {
    out.editWindowAnchorAt = isClosed(previousStatus) ? (currentAnchor ?? now) : now;
  }
  if (!isClosed(nextStatus)) out.editWindowAnchorAt = null;
  if (kind === "SITE_ENGINEER") {
    out.lastFieldUpdatedAt = now;
    out.lastFieldUpdatedById = userId;
  }
  return out;
}
