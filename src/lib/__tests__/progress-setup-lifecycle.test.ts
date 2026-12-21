import { describe, expect, it } from "vitest";
import {
  computeSiteSetupLifecycle,
  SiteSetupLifecycleInput,
} from "@/lib/progress-setup-lifecycle";
import { flatDisplayLabel, wingDisplayLabel } from "@/lib/progress-labels";

function room(overrides = {}) {
  return {
    id: "room-1",
    label: "Hall",
    mapped: false,
    hasChecklist: false,
    ...overrides,
  };
}

function flat(overrides = {}) {
  return {
    id: "flat-1",
    label: "Flat 31",
    hasPlan: false,
    mapped: false,
    rooms: [room()],
    ...overrides,
  };
}

function floor(overrides = {}) {
  return {
    id: "floor-1",
    label: "Floor 0",
    hasPlan: false,
    flats: [flat()],
    ...overrides,
  };
}

function wing(overrides = {}) {
  return {
    id: "wing-1",
    label: "Wing 2",
    mapped: false,
    floors: [],
    ...overrides,
  };
}

function input(overrides = {}): SiteSetupLifecycleInput {
  return {
    siteId: "site-1",
    hasActiveSitePlan: false,
    staffAssigned: 0,
    wings: [],
    ...overrides,
  };
}

describe("computeSiteSetupLifecycle", () => {
  it("starts a brand-new site at Add Wings", () => {
    const result = computeSiteSetupLifecycle(input());
    expect(result.complete).toBe(false);
    expect(result.currentIndex).toBe(1);
    expect(result.steps.map((s) => s.status)).toEqual([
      "current",
      "pending",
      "pending",
      "pending",
      "pending",
      "pending",
    ]);
    expect(result.primaryAction?.href).toContain("#site-structure");
  });

  it("moves to Upload Site Plan after the first wing exists", () => {
    const result = computeSiteSetupLifecycle(
      input({ wings: [wing()] })
    );
    expect(result.currentIndex).toBe(2);
    expect(result.headline).toContain("Upload the Site Master Plan");
    expect(result.primaryAction?.label).toContain("Upload Site Plan");
  });

  it("requires every wing to have a mapped box before floors", () => {
    const result = computeSiteSetupLifecycle(
      input({ hasActiveSitePlan: true, wings: [wing()] })
    );
    expect(result.currentIndex).toBe(2);
    expect(result.headline).toContain("1 wing still needs");
    expect(result.primaryAction?.href).toContain("#zone-mapper");
  });

  it("points directly at a wing that has no floors", () => {
    const result = computeSiteSetupLifecycle(
      input({
        hasActiveSitePlan: true,
        wings: [wing({ mapped: true })],
      })
    );
    expect(result.currentIndex).toBe(3);
    expect(result.headline).toContain("Wing 2 has no floors");
    expect(result.primaryAction).toEqual({
      label: "Set Floors for Wing 2 →",
      href: "/dashboard/progress-app/wings/wing-1",
    });
  });

  it("moves to floor-plan mapping once every wing has floors", () => {
    const result = computeSiteSetupLifecycle(
      input({
        hasActiveSitePlan: true,
        wings: [wing({ mapped: true, floors: [floor()] })],
      })
    );
    expect(result.currentIndex).toBe(4);
    expect(result.primaryAction).toEqual({
      label: "Map Floor 0 →",
      href: "/dashboard/progress-app/floors/floor-1",
    });
  });

  it("shows the copy-layout hint when one floor is mapped and siblings are pending", () => {
    const mapped = floor({
      id: "floor-mapped",
      hasPlan: true,
      flats: [flat({ mapped: true })],
    });
    const pending = floor({ id: "floor-pending", label: "Floor 1" });
    const result = computeSiteSetupLifecycle(
      input({
        hasActiveSitePlan: true,
        wings: [wing({ mapped: true, floors: [mapped, pending] })],
      })
    );
    expect(result.steps[3].status).toBe("done");
    expect(result.hint?.text).toContain("remaining floor");
    expect(result.hint?.action?.label).toBe("Copy to 1 Floor →");
  });

  it("moves to staff assignment after a flat has mapped rooms and checklists", () => {
    const readyFlat = flat({
      hasPlan: true,
      mapped: true,
      rooms: [room({ mapped: true, hasChecklist: true })],
    });
    const readyFloor = floor({ hasPlan: true, flats: [readyFlat] });
    const result = computeSiteSetupLifecycle(
      input({
        hasActiveSitePlan: true,
        wings: [wing({ mapped: true, floors: [readyFloor] })],
      })
    );
    expect(result.currentIndex).toBe(6);
    expect(result.headline).toContain("Assign at least one Site Engineer");
    expect(result.primaryAction?.href).toContain("#site-assignments");
  });

  it("collapses to complete only when all six steps are done", () => {
    const readyFlat = flat({
      hasPlan: true,
      mapped: true,
      rooms: [room({ mapped: true, hasChecklist: true })],
    });
    const result = computeSiteSetupLifecycle(
      input({
        hasActiveSitePlan: true,
        staffAssigned: 1,
        wings: [
          wing({
            mapped: true,
            floors: [floor({ hasPlan: true, flats: [readyFlat] })],
          }),
        ],
      })
    );
    expect(result.complete).toBe(true);
    expect(result.steps.every((s) => s.status === "done")).toBe(true);
  });
});

describe("progress entity labels", () => {
  it("normalizes wing prefixes without duplicating them", () => {
    expect(wingDisplayLabel("2")).toBe("Wing 2");
    expect(wingDisplayLabel("WING 2")).toBe("Wing 2");
    expect(wingDisplayLabel("wing 2")).toBe("Wing 2");
    expect(wingDisplayLabel("Tower A")).toBe("Tower A");
    expect(wingDisplayLabel("BLOCK B")).toBe("Block B");
  });

  it("normalizes flat prefixes without duplicating them", () => {
    expect(flatDisplayLabel("31")).toBe("Flat 31");
    expect(flatDisplayLabel("Flat 31")).toBe("Flat 31");
    expect(flatDisplayLabel("FLAT 31")).toBe("Flat 31");
    expect(flatDisplayLabel("SHOP-3")).toBe("SHOP-3");
    expect(flatDisplayLabel("unit 5")).toBe("Unit 5");
  });
});
