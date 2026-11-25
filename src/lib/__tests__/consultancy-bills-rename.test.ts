import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { navGroups, allNavItems } from "../nav";
import { REPORT_DEFINITIONS, REPORT_CATEGORIES } from "../reports";

function collectSources(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) collectSources(p, acc);
    else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith(".test.ts")) acc.push(p);
  }
  return acc;
}

// "contractor bill(s)" as English words (spaces only — never camelCase
// identifiers or kebab-case keys, which are internal and must stay).
const DISPLAY_RE = /contractor[ \u00A0]+bills?/i;

describe("Contractor Bills -> Consultancy Bills rename", () => {
  it("sidebar nav exposes 'Consultancy Bills' at the unchanged route + resource key", () => {
    const item = allNavItems.find(
      (i) => i.href === "/dashboard/contractor-bills"
    );
    expect(item).toBeDefined();
    expect(item!.label).toBe("Consultancy Bills");
    expect(item!.resource).toBe("contractorBills");
    // Route unchanged -> existing bookmarks + RBAC middleware intact.
    expect(item!.href).toBe("/dashboard/contractor-bills");
  });

  it("no nav item anywhere still displays 'Contractor Bills'", () => {
    for (const g of navGroups) {
      for (const i of g.items) {
        expect(i.label).not.toMatch(DISPLAY_RE);
        expect(i.description ?? "").not.toMatch(DISPLAY_RE);
      }
    }
  });

  it("report category + summary title show 'Consultancy Bills'", () => {
    const cat = REPORT_CATEGORIES.find((c) => c.id === "contractor-bills");
    expect(cat?.label).toBe("Consultancy Bills");
    const summary = REPORT_DEFINITIONS.find(
      (r) => r.category === "contractor-bills" && r.id === "contractorbills-summary"
    );
    expect(summary?.title).toBe("Consultancy Bills Summary Report");
    for (const def of REPORT_DEFINITIONS) {
      expect(def.title).not.toMatch(DISPLAY_RE);
      expect(def.description).not.toMatch(DISPLAY_RE);
    }
  });

  it("the Contractors MASTER module label is untouched", () => {
    const master = allNavItems.find((i) => i.href === "/dashboard/contractors");
    expect(master).toBeDefined();
    expect(master!.label).toBe("Contractors");
    expect(master!.resource).toBe("contractors");
  });

  it("RBAC permission key 'contractorBills' keeps its mapping with a Consultancy Bills label", () => {
    const permSrc = readFileSync(
      join(__dirname, "..", "actions", "permissions.ts"),
      "utf8"
    );
    expect(permSrc).toContain('contractorBills: "Consultancy Bills"');
    expect(permSrc).not.toContain('consultancyBills:');
    expect(permSrc).not.toMatch(DISPLAY_RE);
  });

  it("user-rights panel labels show Consultancy Bills under the same key", () => {
    const src = readFileSync(
      join(
        __dirname,
        "..",
        "..",
        "app",
        "dashboard",
        "settings",
        "user-rights-panel.tsx"
      ),
      "utf8"
    );
    expect(src).toContain(
      '{ key: "contractorBills", label: "Consultancy Bills" }'
    );
    expect(src).not.toMatch(DISPLAY_RE);
  });

  it("no English 'Contractor Bill(s)' display string survives anywhere in src/", () => {
    const files = collectSources(join(__dirname, "..", "..")).filter(
      (f) => !f.endsWith("consultancy-bills-rename.test.ts")
    );
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      src.split("\n").forEach((line, i) => {
        if (DISPLAY_RE.test(line)) offenders.push(`${f}:${i + 1} ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
