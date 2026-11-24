import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { withPermission } from "../actions/wrapper";
import {
  normalizeLocationName,
  findStateByName,
  getCitiesForState,
  locationValue,
} from "../location-options";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    state: { create: vi.fn(), update: vi.fn() },
    city: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

vi.mock("../actions/wrapper", () => ({
  withPermission: vi.fn(),
  withAuth: vi.fn(),
  audit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const prismaMock = prisma as any;

const GUJARAT_CITIES = ["Ahmedabad", "Surat", "Vadodara", "Rajkot", "Gandhinagar", "Bhavnagar"];

// Mirrors production masters before the repair migration: the Gujarat row has
// a trailing space and no city is linked to any state.
const prodStatesBefore = [
  { id: "st-guj", name: "Gujarat " },
  { id: "st-raj", name: "Rajasthan" },
  { id: "st-mh", name: "Maharashtra" },
];
const prodCitiesBefore = GUJARAT_CITIES.map((name, i) => ({ id: `c${i}`, name, stateId: null }));

// After the repair migration: names trimmed, Gujarat cities linked.
const statesAfter = [
  { id: "st-guj", name: "Gujarat" },
  { id: "st-raj", name: "Rajasthan" },
  { id: "st-mh", name: "Maharashtra" },
];
const citiesAfter = [
  ...GUJARAT_CITIES.map((name, i) => ({ id: `c${i}`, name, stateId: "st-guj" })),
  { id: "mh1", name: "Mumbai", stateId: "st-mh" },
  { id: "mh2", name: "Pune", stateId: "st-mh" },
];

const names = (opts: { name: string }[]) => opts.map((o) => o.name);

describe("state name matching", () => {
  it.each(["Gujarat", "Gujarat ", " gujarat", "GUJARAT", "  Gujarat  "])(
    "matches %j to the Gujarat master row",
    (input) => {
      expect(findStateByName(prodStatesBefore, input)?.id).toBe("st-guj");
      expect(findStateByName(statesAfter, input)?.id).toBe("st-guj");
    }
  );

  it("normalises whitespace and case, and stores trimmed values", () => {
    expect(normalizeLocationName("  Tamil   Nadu ")).toBe("tamil nadu");
    expect(locationValue("Gujarat ")).toBe("Gujarat");
    expect(findStateByName(statesAfter, "")).toBeUndefined();
  });
});

describe("selecting Gujarat returns its cities", () => {
  it("before the data repair: unlinked masters still yield the Gujarat cities", () => {
    for (const input of ["Gujarat", "Gujarat "]) {
      const opts = getCitiesForState(prodCitiesBefore, prodStatesBefore, input);
      expect(names(opts)).toEqual(expect.arrayContaining(["Ahmedabad", "Surat", "Vadodara", "Rajkot", "Gandhinagar"]));
      expect(opts.length).toBe(GUJARAT_CITIES.length);
    }
  });

  it("after the data repair: only linked Gujarat cities, sorted", () => {
    const opts = getCitiesForState(citiesAfter, statesAfter, " gujarat ");
    expect(names(opts)).toEqual([...GUJARAT_CITIES].sort());
    expect(names(opts)).not.toContain("Mumbai");
  });

  it("a different state only lists its own cities", () => {
    expect(names(getCitiesForState(citiesAfter, statesAfter, "Maharashtra"))).toEqual(["Mumbai", "Pune"]);
    // A state with no linked and no unassigned cities shows nothing.
    expect(getCitiesForState(citiesAfter, statesAfter, "Rajasthan")).toEqual([]);
  });
});

describe("state change and edit-mode preservation", () => {
  it("switching state re-filters cities cleanly", () => {
    const guj = names(getCitiesForState(citiesAfter, statesAfter, "Gujarat"));
    const mh = names(getCitiesForState(citiesAfter, statesAfter, "Maharashtra"));
    expect(guj).toContain("Surat");
    expect(mh).not.toContain("Surat");
  });

  it("keeps a saved city that is no longer in the state's list as a preserved option", () => {
    const opts = getCitiesForState(citiesAfter, statesAfter, "Gujarat", "Kutch Old Town");
    const kept = opts.find((o) => o.name === "Kutch Old Town");
    expect(kept?.preserved).toBe(true);
  });

  it("does not duplicate a saved city that is still listed (case/space tolerant)", () => {
    const opts = getCitiesForState(citiesAfter, statesAfter, "Gujarat", " surat ");
    expect(opts.filter((o) => normalizeLocationName(o.name) === "surat")).toHaveLength(1);
    expect(opts.some((o) => o.preserved)).toBe(false);
  });
});

describe("masters store trimmed State/City names", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(withPermission).mockImplementation(async (_r: any, _a: any, fn: any) => {
      try {
        return { success: true, data: await fn({ id: "u1", role: "ADMIN" }) };
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : "failed" };
      }
    });
  });

  it("createMaster trims a state name", async () => {
    prismaMock.state.create.mockResolvedValue({ id: "s1" });
    const { createMaster } = await import("../actions/masters");
    await createMaster("state" as any, { name: "Gujarat " } as any);
    expect(prismaMock.state.create.mock.calls[0][0].data.name).toBe("Gujarat");
  });

  it("createMaster trims a city name and checks duplicates on the trimmed value", async () => {
    prismaMock.city.findFirst.mockResolvedValue(null);
    prismaMock.city.create.mockResolvedValue({ id: "c1" });
    const { createMaster } = await import("../actions/masters");
    await createMaster("city" as any, { name: "  Surat ", stateId: "st-guj" } as any);
    expect(prismaMock.city.findFirst.mock.calls[0][0].where.name.equals).toBe("Surat");
    expect(prismaMock.city.create.mock.calls[0][0].data).toMatchObject({ name: "Surat", stateId: "st-guj" });
  });
});
