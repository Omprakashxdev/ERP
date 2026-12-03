import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  MODULE_ACCESS_GROUPS,
  REPORTS_RESOURCE,
  allGroupedResources,
  detectAccessPreset,
  presetToActions,
  fullAccessActions,
  buildAccessSummary,
} from "@/lib/module-access-ui";

// defaultPermissions lives in a "use server" file and cannot be imported
// here — extract its keys from source instead.
const src = fs.readFileSync(
  path.resolve(__dirname, "..", "actions", "permissions.ts"),
  "utf8"
);
const block = src.split("const defaultPermissions")[1].split("};")[0];
const permissionKeys = [...block.matchAll(/^\s{2}(\w+): \{/gm)].map((m) => m[1]);

describe("module access UI grouping", () => {
  it("has a sane permission key list", () => {
    expect(permissionKeys.length).toBeGreaterThanOrEqual(19);
  });

  it("covers every defaultPermissions key exactly once", () => {
    const grouped = allGroupedResources();
    for (const key of permissionKeys) {
      if (key === REPORTS_RESOURCE) continue; // dedicated Reports toggle
      expect(grouped, key).toContain(key);
    }
    expect(new Set(grouped).size).toBe(grouped.length); // no duplicates
    expect(grouped).not.toContain(REPORTS_RESOURCE);
  });
});

describe("access presets", () => {
  it("detects none / view / full / custom", () => {
    expect(detectAccessPreset([], "tenders")).toBe("none");
    expect(detectAccessPreset(["read"], "tenders")).toBe("view");
    expect(
      detectAccessPreset(["create", "read", "update", "delete"], "tenders")
    ).toBe("full");
    expect(
      detectAccessPreset(["create", "read", "update", "delete", "admin"], "masters")
    ).toBe("full");
    expect(detectAccessPreset(["read", "update"], "tenders")).toBe("custom");
    expect(detectAccessPreset(["read", "create"], "tenders")).toBe("custom");
  });

  it("maps presets back to action arrays", () => {
    expect(presetToActions("none", "tenders")).toEqual([]);
    expect(presetToActions("view", "tenders")).toEqual(["read"]);
    expect(presetToActions("full", "tenders")).toEqual([
      "create",
      "read",
      "update",
      "delete",
    ]);
    expect(presetToActions("full", "userManagement")).toContain("admin");
  });
});

describe("plain-English summary", () => {
  const rows = [
    { resource: "tenders", label: "Tenders", effective: ["read"] },
    {
      resource: "inOutRegister",
      label: "In-Out Register",
      effective: ["create", "read", "update", "delete"],
    },
    { resource: "reports", label: "Reports", effective: ["read"] },
    { resource: "wip", label: "Work in Progress", effective: [] },
  ];

  it("builds the restricted-user summary", () => {
    const s = buildAccessSummary("Parag Raninga", rows);
    expect(s).toBe(
      "Parag Raninga will see: Tenders (View Only), In-Out Register (Full Access) + Reports for these modules."
    );
  });

  it("omits the reports clause when reports is denied", () => {
    const s = buildAccessSummary("Parag Raninga", [
      { ...rows[3], effective: [] },
      { resource: "reports", label: "Reports", effective: [] },
      rows[0],
    ]);
    expect(s).toBe("Parag Raninga will see: Tenders (View Only).");
  });

  it("handles a user with zero access", () => {
    expect(
      buildAccessSummary("Parag Raninga", [
        { resource: "reports", label: "Reports", effective: [] },
        { resource: "tenders", label: "Tenders", effective: [] },
      ])
    ).toBe("Parag Raninga currently has no modules assigned.");
  });

  it("marks non-preset combinations as Custom", () => {
    expect(
      buildAccessSummary("X", [
        { resource: "tenders", label: "Tenders", effective: ["read", "update"] },
      ])
    ).toContain("Tenders (Custom)");
  });
});
