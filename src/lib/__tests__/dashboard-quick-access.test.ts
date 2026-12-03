import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { allNavItems } from "@/lib/nav";

const page = fs.readFileSync(
  path.resolve(__dirname, "..", "..", "app", "dashboard", "page.tsx"),
  "utf8"
);

describe("dashboard quick access tiles", () => {
  it("includes an In-Out Register tile mapped to the inOutRegister resource", () => {
    expect(page).toContain('href: "/dashboard/in-out-register"');
    const item = allNavItems.find((i) => i.href === "/dashboard/in-out-register");
    expect(item?.resource).toBe("inOutRegister");
  });

  it("every quick tile href resolves to a nav resource (so RBAC filtering applies)", () => {
    const block = page.split("const quickTiles = [")[1].split("];")[0];
    const hrefs = [...block.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThanOrEqual(11);
    for (const href of hrefs) {
      expect(allNavItems.find((i) => i.href === href)?.resource, href).toBeTruthy();
    }
  });

  it("scopes the In-Out count with record-level visibility", () => {
    expect(page).toContain("buildInOutVisibilityWhere(session.user)");
  });

  it("hides the AI Executive Summary when reports:read is denied", () => {
    expect(page).toContain('{canRead("reports") && <AiDashboardSummary />}');
  });
});
