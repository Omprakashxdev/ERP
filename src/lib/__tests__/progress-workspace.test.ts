import { describe, it, expect } from "vitest";
import {
  LEGACY_ANCHOR_TABS,
  WORKSPACE_TABS,
  WORKSPACE_COLORS,
  resolveWorkspaceTab,
  statusBadgeTone,
  progressBarColor,
  siteRowActions,
  sitesQueryString,
  activeFilterChips,
  validateSiteDraft,
  attentionItem,
  workStatusRows,
} from "../progress-workspace";

describe("resolveWorkspaceTab", () => {
  it("returns a valid tab param unchanged", () => {
    for (const tab of WORKSPACE_TABS) {
      expect(resolveWorkspaceTab(tab, null)).toBe(tab);
    }
  });

  it("defaults to overview for missing or invalid params", () => {
    expect(resolveWorkspaceTab(null, null)).toBe("overview");
    expect(resolveWorkspaceTab(undefined, null)).toBe("overview");
    expect(resolveWorkspaceTab("bogus", null)).toBe("overview");
  });

  it("maps every legacy anchor to its tab", () => {
    const expected: Record<string, string> = {
      "#site-structure": "structure",
      "#visual-plans": "plans",
      "#zone-mapper": "plans",
      "#site-assignments": "team",
    };
    for (const [hash, tab] of Object.entries(expected)) {
      expect(LEGACY_ANCHOR_TABS[hash]).toBe(tab);
      expect(resolveWorkspaceTab(null, hash)).toBe(tab);
    }
  });

  it("is case-insensitive for hashes", () => {
    expect(resolveWorkspaceTab(null, "#SITE-STRUCTURE")).toBe("structure");
  });

  it("prefers an explicit valid tab param over the hash", () => {
    expect(resolveWorkspaceTab("photos", "#site-structure")).toBe("photos");
  });
});

describe("statusBadgeTone", () => {
  it("reserves green for Completed only", () => {
    expect(statusBadgeTone("COMPLETED")).toEqual({
      tone: "completed",
      color: WORKSPACE_COLORS.completed,
    });
    // Ordinary Active records must never be green.
    expect(statusBadgeTone("ACTIVE").color).not.toBe(WORKSPACE_COLORS.completed);
    expect(statusBadgeTone("ACTIVE").tone).toBe("neutral");
  });

  it("maps construction statuses to semantic colors", () => {
    expect(statusBadgeTone("IN_PROGRESS").color).toBe(WORKSPACE_COLORS.ongoing);
    expect(statusBadgeTone("ON_HOLD").color).toBe(WORKSPACE_COLORS.hold);
    expect(statusBadgeTone("NOT_STARTED").color).toBe(WORKSPACE_COLORS.noWork);
    expect(statusBadgeTone("ARCHIVED").tone).toBe("muted");
  });

  it("normalizes whitespace and case", () => {
    expect(statusBadgeTone(" on-hold ").color).toBe(WORKSPACE_COLORS.hold);
    expect(statusBadgeTone("in progress").color).toBe(WORKSPACE_COLORS.ongoing);
  });
});

describe("progressBarColor", () => {
  it("returns grey for null and zero", () => {
    expect(progressBarColor(null)).toBe("#E2E8F0");
    expect(progressBarColor(0)).toBe(WORKSPACE_COLORS.noWork);
  });
  it("returns amber for partial and green for full", () => {
    expect(progressBarColor(42)).toBe(WORKSPACE_COLORS.ongoing);
    expect(progressBarColor(100)).toBe(WORKSPACE_COLORS.completed);
  });
});

describe("siteRowActions (Client View-Only gating)", () => {
  it("hides all mutation controls for viewers", () => {
    expect(siteRowActions(false, "ACTIVE")).toEqual([]);
    expect(siteRowActions(false, "ARCHIVED")).toEqual([]);
  });

  it("offers edit + archive for managers, restore for archived rows", () => {
    expect(siteRowActions(true, "ACTIVE")).toEqual(["edit", "archive"]);
    expect(siteRowActions(true, "ARCHIVED")).toEqual(["edit", "restore"]);
  });
});

describe("sitesQueryString / activeFilterChips", () => {
  it("round-trips search, filters and pagination", () => {
    const qs = sitesQueryString({
      search: "orchid",
      status: "ACTIVE",
      workType: "BLD",
      serviceType: "PMC",
      page: 3,
    });
    expect(qs).toBe("?search=orchid&status=ACTIVE&workType=BLD&serviceType=PMC&page=3");
  });

  it("omits empty filters and page 1", () => {
    expect(sitesQueryString({ page: 1 })).toBe("");
    expect(sitesQueryString({ search: "  ", status: "ACTIVE" })).toBe("?status=ACTIVE");
  });

  it("produces chips only for set filters, in order", () => {
    expect(activeFilterChips({ status: "ACTIVE", serviceType: "PMC" })).toEqual([
      { key: "status", value: "ACTIVE" },
      { key: "serviceType", value: "PMC" },
    ]);
    expect(activeFilterChips({ search: "x" })).toEqual([]);
  });
});

describe("validateSiteDraft", () => {
  it("requires code and name on create", () => {
    const errs = validateSiteDraft({ siteCode: " ", siteName: "" });
    expect(errs.siteCode).toBeTruthy();
    expect(errs.siteName).toBeTruthy();
  });

  it("skips the code check while editing", () => {
    const errs = validateSiteDraft({ siteCode: "", siteName: "Orchid" }, true);
    expect(errs.siteCode).toBeUndefined();
    expect(Object.keys(errs)).toHaveLength(0);
  });

  it("validates coordinate ranges", () => {
    expect(validateSiteDraft({ siteCode: "001", siteName: "A", latitude: "95" }).latitude).toBeTruthy();
    expect(validateSiteDraft({ siteCode: "001", siteName: "A", longitude: "abc" }).longitude).toBeTruthy();
    expect(
      validateSiteDraft({ siteCode: "001", siteName: "A", latitude: "23.0", longitude: "72.5" })
    ).toEqual({});
  });
});

describe("attentionItem", () => {
  it("returns null when setup is complete or lifecycle missing", () => {
    expect(attentionItem(null)).toBeNull();
    expect(attentionItem({ complete: true, headline: "x", steps: [] })).toBeNull();
  });

  it("returns the current step first", () => {
    const item = attentionItem({
      complete: false,
      headline: "Finish setup",
      steps: [
        { status: "done", title: "Create", detail: "" },
        { status: "current", title: "Configure Floors", detail: "Wing 4" },
      ],
    });
    expect(item).toEqual({ title: "Configure Floors", detail: "Wing 4" });
  });

  it("falls back to the first unfinished step then the headline", () => {
    expect(
      attentionItem({
        complete: false,
        headline: "h",
        steps: [{ status: "blocked", title: "T", detail: "d" }],
      })!.title
    ).toBe("T");
    expect(attentionItem({ complete: false, headline: "h", steps: [] })!.title).toBe("h");
  });
});

describe("workStatusRows", () => {
  it("orders rows Completed / Ongoing / On Hold / No Work", () => {
    const rows = workStatusRows({ completed: 1, inProgress: 2, onHold: 3, notStarted: 4 });
    expect(rows.map((r) => r.label)).toEqual(["Completed", "Ongoing", "On Hold", "No Work"]);
    expect(rows.map((r) => r.count)).toEqual([1, 2, 3, 4]);
  });
});
