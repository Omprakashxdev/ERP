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
  planZoneTone,
  PLAN_ZONE_SELECTED,
  mappingSummary,
  planUsageLabel,
  zoneCtaLabel,
  splitRoomActivities,
  activityPrimaryAction,
  templateStepTotal,
  historyTransitionLabel,
  accessSummary,
  photoLocation,
  photoLocationLabel,
  photoMatchesFilters,
  photoDayKey,
  photoDayLabel,
  groupPhotosByDay,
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

import {
  resolveTab,
  WING_TABS,
  FLAT_TABS,
  filterStructureTree,
  nodeProgressLabel,
  type StructureTree,
} from "../progress-workspace";

describe("resolveTab", () => {
  it("accepts valid tab params and falls back otherwise", () => {
    expect(resolveTab("floors", WING_TABS, "building")).toBe("floors");
    expect(resolveTab("bogus", WING_TABS, "building")).toBe("building");
    expect(resolveTab(null, FLAT_TABS, "rooms")).toBe("rooms");
    expect(resolveTab("photos", FLAT_TABS, "rooms")).toBe("photos");
  });
});

describe("nodeProgressLabel", () => {
  it("distinguishes unconfigured floors from 0%", () => {
    expect(nodeProgressLabel(null)).toBe("Not set up");
    expect(nodeProgressLabel(0)).toBe("0%");
    expect(nodeProgressLabel(65.6)).toBe("66%");
    expect(nodeProgressLabel(100)).toBe("100%");
  });
});

const TREE: StructureTree = {
  wings: [
    { id: "w1", parentId: null, label: "Wing 1" },
    { id: "w2", parentId: null, label: "Wing 2" },
  ],
  floors: [
    { id: "f0", parentId: "w2", label: "Floor 0" },
    { id: "f1", parentId: "w2", label: "Floor 1" },
    { id: "f9", parentId: "w1", label: "Floor 9" },
  ],
  flats: [
    { id: "u31", parentId: "f0", label: "Flat 31" },
    { id: "u32", parentId: "f0", label: "Flat 32" },
  ],
  rooms: [
    { id: "r1", parentId: "u31", label: "Hall" },
    { id: "r2", parentId: "u31", label: "Kitchen" },
  ],
};

describe("filterStructureTree", () => {
  it("shows everything on empty query", () => {
    const r = filterStructureTree(TREE, " ");
    expect(r.visible.has("wing:w1")).toBe(true);
    expect(r.visible.has("room:r2")).toBe(true);
    expect(r.expanded.size).toBe(0);
    expect(r.matched.size).toBe(0);
  });

  it("matches deep nodes and expands their ancestors", () => {
    const r = filterStructureTree(TREE, "flat 31");
    expect(r.matched.has("flat:u31")).toBe(true);
    expect(r.expanded.has("floor:f0")).toBe(true);
    expect(r.expanded.has("wing:w2")).toBe(true);
    // ancestors visible
    expect(r.visible.has("wing:w2")).toBe(true);
    expect(r.visible.has("floor:f0")).toBe(true);
    // descendants of the match stay visible
    expect(r.visible.has("room:r1")).toBe(true);
    // unrelated branches hidden
    expect(r.visible.has("wing:w1")).toBe(false);
    expect(r.visible.has("flat:u32")).toBe(false);
  });

  it("keeps matched wings' descendants visible", () => {
    const r = filterStructureTree(TREE, "wing 2");
    expect(r.visible.has("flat:u32")).toBe(true);
    expect(r.visible.has("room:r1")).toBe(true);
    expect(r.visible.has("wing:w1")).toBe(false);
  });

  it("is case-insensitive and handles no matches", () => {
    const r = filterStructureTree(TREE, "HALL");
    expect(r.matched.has("room:r1")).toBe(true);
    const none = filterStructureTree(TREE, "zzz");
    expect(none.matched.size).toBe(0);
    expect(none.visible.size).toBe(0);
  });
});

describe("planZoneTone", () => {
  it("maps progress to semantic zone colors", () => {
    expect(planZoneTone(null).stroke).toBe("#64748B"); // no work
    expect(planZoneTone(0).stroke).toBe("#64748B");
    expect(planZoneTone(54.2).stroke).toBe("#B45309"); // ongoing
    expect(planZoneTone(100).stroke).toBe("#15803D"); // completed
    expect(PLAN_ZONE_SELECTED.stroke).toBe("#2563EB");
  });
});

describe("mappingSummary", () => {
  it("renders the single X of Y indicator", () => {
    expect(mappingSummary(8, 8, "Room")).toBe("8 of 8 rooms mapped");
    expect(mappingSummary(3, 4, "Flat")).toBe("3 of 4 flats mapped");
    expect(mappingSummary(0, 1, "Wing")).toBe("0 of 1 wing mapped");
  });
});

describe("planUsageLabel", () => {
  it("joins non-zero usage counts", () => {
    expect(
      planUsageLabel({ sites: 0, wings: 0, floors: 3, flats: 0 })
    ).toBe("Used on 3 floors");
    expect(
      planUsageLabel({ sites: 1, wings: 0, floors: 0, flats: 2 })
    ).toBe("Used on 1 site, 2 flats");
    expect(planUsageLabel({ sites: 0, wings: 0, floors: 0, flats: 0 })).toBe(
      "Not in use"
    );
  });
});

describe("zoneCtaLabel", () => {
  it("uses Open Checklist for rooms and Open <Noun> otherwise", () => {
    expect(zoneCtaLabel("ROOM")).toBe("Open Checklist");
    expect(zoneCtaLabel("FLAT")).toBe("Open Flat");
    expect(zoneCtaLabel("WING")).toBe("Open Wing");
  });
});

describe("splitRoomActivities", () => {
  it("keeps isActive=false rows out of the default table", () => {
    const rows = [
      { id: "a", isActive: true },
      { id: "b", isActive: false },
      { id: "c" },
      { id: "d", isActive: false },
    ];
    const { active, archived } = splitRoomActivities(rows);
    expect(active.map((r) => r.id)).toEqual(["a", "c"]);
    expect(archived.map((r) => r.id)).toEqual(["b", "d"]);
  });
});

describe("activityPrimaryAction", () => {
  it("matches the Android parity matrix", () => {
    expect(activityPrimaryAction("NOT_STARTED", true)?.label).toBe("Start →");
    expect(activityPrimaryAction("NOT_STARTED", false)).toBeNull();
    expect(activityPrimaryAction("ON_HOLD", false)?.label).toBe("Resume →");
    expect(activityPrimaryAction("IN_PROGRESS", true)).toBeNull();
    expect(activityPrimaryAction("COMPLETED", true)).toBeNull();
  });
});

describe("templateStepTotal", () => {
  it("sums steps across items and tolerates non-array data", () => {
    expect(
      templateStepTotal([
        { defaultCheckItems: [1, 2, 3] },
        { defaultCheckItems: [] },
        { defaultCheckItems: "oops" },
      ])
    ).toBe(3);
    expect(templateStepTotal([])).toBe(0);
  });
});

describe("historyTransitionLabel", () => {
  it("renders readable status transitions", () => {
    expect(historyTransitionLabel("NOT_STARTED", "IN_PROGRESS")).toBe(
      "No work → Ongoing"
    );
    expect(historyTransitionLabel("IN_PROGRESS", "ON_HOLD")).toBe(
      "Ongoing → On hold"
    );
  });
});

describe("accessSummary", () => {
  it("maps view/update flags to badges", () => {
    expect(accessSummary(true, true)).toBe("View & Update");
    expect(accessSummary(true, false)).toBe("View only");
    expect(accessSummary(false, false)).toBe("No access");
  });
});

describe("photoLocation", () => {
  it("resolves the wing › floor › flat › room chain", () => {
    const loc = photoLocation({
      uploadedAt: "2026-12-28T10:00:00Z",
      targetType: "ROOM",
      room: {
        roomName: "Hall",
        flat: {
          flatNumber: "31",
          floor: { floorIdentifier: "0", wing: { name: "Wing 2" } },
        },
      },
    });
    expect(loc).toEqual({ wing: "Wing 2", floor: "0", flat: "31", room: "Hall" });
  });

  it("falls back to flat-level photos without a room", () => {
    const loc = photoLocation({
      uploadedAt: "2026-12-28T10:00:00Z",
      targetType: "FLAT",
      flat: {
        flatNumber: "31",
        floor: { floorIdentifier: "0", wing: { name: "Wing 2" } },
      },
    });
    expect(loc.room).toBeUndefined();
    expect(
      photoLocationLabel({
        uploadedAt: "2026-12-28T10:00:00Z",
        targetType: "FLAT",
        flat: {
          flatNumber: "31",
          floor: { floorIdentifier: "0", wing: { name: "Wing 2" } },
        },
      })
    ).toBe("Flat 31");
  });
});

describe("photoMatchesFilters", () => {
  const p = {
    uploadedAt: "2026-12-28T10:00:00Z",
    targetType: "ACTIVITY" as const,
    roomActivity: { activityNameSnapshot: "Plaster" },
    room: {
      roomName: "Hall",
      flat: {
        flatNumber: "31",
        floor: { floorIdentifier: "0", wing: { name: "Wing 2" } },
      },
    },
  };
  it("matches each dimension and rejects mismatches", () => {
    expect(photoMatchesFilters(p, { wing: "Wing 2" })).toBe(true);
    expect(photoMatchesFilters(p, { flat: "31", room: "Hall" })).toBe(true);
    expect(photoMatchesFilters(p, { activity: "Plaster" })).toBe(true);
    expect(photoMatchesFilters(p, { wing: "Wing 1" })).toBe(false);
    expect(photoMatchesFilters(p, { activity: "Paint" })).toBe(false);
  });
  it("filters by IST calendar day", () => {
    const day = photoDayKey(p.uploadedAt);
    expect(photoMatchesFilters(p, { date: day })).toBe(true);
    expect(photoMatchesFilters(p, { date: "2000-01-01" })).toBe(false);
  });
});

describe("groupPhotosByDay", () => {
  it("groups newest day first", () => {
    const groups = groupPhotosByDay([
      { uploadedAt: "2026-12-26T10:00:00Z", targetType: "SITE" },
      { uploadedAt: "2026-12-28T10:00:00Z", targetType: "SITE" },
      { uploadedAt: "2026-12-28T12:00:00Z", targetType: "SITE" },
    ]);
    expect(groups.map((g) => g.day)).toEqual([
      photoDayKey("2026-12-28T10:00:00Z"),
      photoDayKey("2026-12-26T10:00:00Z"),
    ]);
    expect(groups[0].photos).toHaveLength(2);
  });
});

describe("photoDayLabel", () => {
  it("labels Today/Yesterday and formats older dates", () => {
    const today = photoDayKey(new Date());
    expect(photoDayLabel(today, today)).toBe("Today");
    expect(photoDayLabel("2026-12-28", today)).toBe("28 Dec 2026");
  });
});
