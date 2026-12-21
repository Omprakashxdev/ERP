import { describe, it, expect } from "vitest";
import {
  computeEditLock,
  endOfNextIstDay,
  lockAnchor,
  lockStampsForTransition,
  lockStampsForCheckItem,
  normalizeAccessRole,
  scopeForAccessRole,
  actorKind,
  EDIT_WINDOW_EXPIRED_MESSAGE,
  type LockActor,
} from "@/lib/progress-edit-lock";

// IST = UTC+05:30. 2026-12-01 10:00 IST = 2026-12-01T04:30:00Z.
const ist = (isoLocal: string) => new Date(`${isoLocal}+05:30`);

const engineer: LockActor = { userRole: "STAFF", accessRole: "SITE_ENGINEER", canUpdate: true };
const pm: LockActor = { userRole: "STAFF", accessRole: "PROJECT_MANAGER", canUpdate: true };
const admin: LockActor = { userRole: "ADMIN", accessRole: "SITE_ENGINEER", canUpdate: true };
const client: LockActor = { userRole: "STAFF", accessRole: "CLIENT", canUpdate: false };

const completedOn = (d: Date) => ({ status: "COMPLETED", editWindowAnchorAt: d, endDate: d });

describe("endOfNextIstDay", () => {
  it("ends at 23:59:59.999 IST on the next calendar day", () => {
    expect(endOfNextIstDay(ist("2026-12-01T10:00:00")).toISOString()).toBe(
      ist("2026-12-02T23:59:59.999").toISOString()
    );
  });

  it("uses the IST day, not the UTC day, for early-morning IST updates", () => {
    // 02:00 IST on 2 Dec is still 1 Dec in UTC — the window must close at
    // the end of 3 Dec IST, not 2 Dec.
    expect(endOfNextIstDay(ist("2026-12-02T02:00:00")).toISOString()).toBe(
      ist("2026-12-03T23:59:59.999").toISOString()
    );
  });

  it("treats 23:59 IST as the same IST day (late-night update)", () => {
    expect(endOfNextIstDay(ist("2026-12-01T23:59:00")).toISOString()).toBe(
      ist("2026-12-02T23:59:59.999").toISOString()
    );
  });
});

describe("computeEditLock — Site Engineer", () => {
  const anchor = ist("2026-12-01T10:00:00");

  it("allows an edit at 23:58 IST the next day", () => {
    const s = computeEditLock(completedOn(anchor), engineer, ist("2026-12-02T23:58:00"));
    expect(s.isLockedForUser).toBe(false);
    expect(s.editableUntil).toBe(ist("2026-12-02T23:59:59.999").toISOString());
    expect(s.lockReason).toBeNull();
  });

  it("locks at 00:02 IST on day+2 with EDIT_WINDOW_EXPIRED", () => {
    const s = computeEditLock(completedOn(anchor), engineer, ist("2026-12-03T00:02:00"));
    expect(s.isLockedForUser).toBe(true);
    expect(s.lockCode).toBe("EDIT_WINDOW_EXPIRED");
    expect(s.lockReason).toBe(EDIT_WINDOW_EXPIRED_MESSAGE);
  });

  it("never locks NOT_STARTED work that field staff have not touched", () => {
    const s = computeEditLock(
      { status: "NOT_STARTED", lastFieldUpdatedAt: null },
      engineer,
      ist("2027-06-01T12:00:00")
    );
    expect(s).toEqual({ isLockedForUser: false, editableUntil: null, lockReason: null, lockCode: null });
  });

  it("never locks ongoing (IN_PROGRESS) work, however old", () => {
    const s = computeEditLock(
      { status: "IN_PROGRESS", lastFieldUpdatedAt: ist("2026-01-01T09:00:00") },
      engineer,
      ist("2026-12-31T09:00:00")
    );
    expect(s.isLockedForUser).toBe(false);
    expect(s.editableUntil).toBeNull();
  });

  it("applies the same next-day window to ON_HOLD items", () => {
    const item = { status: "ON_HOLD", editWindowAnchorAt: anchor };
    expect(computeEditLock(item, engineer, ist("2026-12-02T20:00:00")).isLockedForUser).toBe(false);
    expect(computeEditLock(item, engineer, ist("2026-12-03T08:00:00")).isLockedForUser).toBe(true);
  });

  it("falls back to endDate for legacy completed rows without an anchor", () => {
    const s = computeEditLock(
      { status: "COMPLETED", editWindowAnchorAt: null, endDate: ist("2026-11-01T12:00:00") },
      engineer,
      ist("2026-12-01T12:00:00")
    );
    expect(s.isLockedForUser).toBe(true);
  });
});

describe("computeEditLock — overrides and read-only", () => {
  const stale = completedOn(ist("2026-01-01T10:00:00"));
  const now = ist("2026-12-31T10:00:00");

  it("never locks a Project Manager", () => {
    expect(computeEditLock(stale, pm, now)).toEqual({
      isLockedForUser: false,
      editableUntil: null,
      lockReason: null,
      lockCode: null,
    });
  });

  it("never locks an ERP Admin, whatever the assignment role", () => {
    expect(computeEditLock(stale, admin, now).isLockedForUser).toBe(false);
  });

  it("always treats a Client as read-only, even on open work", () => {
    const s = computeEditLock({ status: "NOT_STARTED" }, client, now);
    expect(s.isLockedForUser).toBe(true);
    expect(s.lockCode).toBe("VIEW_ONLY");
  });

  it("treats a Client as read-only even if canUpdate was stored true", () => {
    expect(actorKind({ ...client, canUpdate: true })).toBe("READ_ONLY");
  });

  it("treats any assignment without canUpdate as read-only", () => {
    expect(actorKind({ ...engineer, canUpdate: false })).toBe("READ_ONLY");
  });
});

describe("lock stamps", () => {
  const now = ist("2026-12-05T11:00:00");

  it("opens the window when work is completed and stamps field fields", () => {
    expect(lockStampsForTransition("IN_PROGRESS", "COMPLETED", "SITE_ENGINEER", "u1", now)).toEqual({
      editWindowAnchorAt: now,
      lastFieldUpdatedAt: now,
      lastFieldUpdatedById: "u1",
    });
  });

  it("clears the window when work is reopened", () => {
    expect(
      lockStampsForTransition("COMPLETED", "IN_PROGRESS", "SITE_ENGINEER", "u1", now).editWindowAnchorAt
    ).toBeNull();
  });

  it("keeps the original anchor when flipping COMPLETED ↔ ON_HOLD", () => {
    const original = ist("2026-12-04T09:00:00");
    expect(
      lockStampsForTransition("COMPLETED", "ON_HOLD", "SITE_ENGINEER", "u1", now, original)
        .editWindowAnchorAt
    ).toEqual(original);
  });

  it("freezes a legacy row's fallback anchor on a QA tick", () => {
    const legacy = {
      status: "COMPLETED",
      editWindowAnchorAt: null,
      endDate: ist("2026-12-04T09:00:00"),
    };
    expect(lockStampsForCheckItem(legacy, "SITE_ENGINEER", "u1", now)).toEqual({
      editWindowAnchorAt: legacy.endDate,
      lastFieldUpdatedAt: now,
      lastFieldUpdatedById: "u1",
    });
    expect(lockStampsForCheckItem(legacy, "SUPERVISOR", "pm", now)).toEqual({});
  });

  it("never stamps field-update fields for a PM / Admin edit", () => {
    const out = lockStampsForTransition("IN_PROGRESS", "COMPLETED", "SUPERVISOR", "pm1", now);
    expect(out.lastFieldUpdatedAt).toBeUndefined();
    expect(out.lastFieldUpdatedById).toBeUndefined();
  });

  it("lockAnchor is null for open work", () => {
    expect(lockAnchor({ status: "IN_PROGRESS", editWindowAnchorAt: now })).toBeNull();
  });
});

describe("access roles", () => {
  it("normalizes unknown roles to SITE_ENGINEER", () => {
    expect(normalizeAccessRole("ROOT")).toBe("SITE_ENGINEER");
    expect(normalizeAccessRole(undefined)).toBe("SITE_ENGINEER");
    expect(normalizeAccessRole("CLIENT")).toBe("CLIENT");
  });

  it("forces CLIENT to view-only scope", () => {
    expect(scopeForAccessRole("CLIENT", { canView: false, canUpdate: true })).toEqual({
      canView: true,
      canUpdate: false,
    });
  });

  it("keeps requested scope for engineers (update implies view)", () => {
    expect(scopeForAccessRole("SITE_ENGINEER", { canView: false, canUpdate: true })).toEqual({
      canView: true,
      canUpdate: true,
    });
  });
});
