/**
 * Guided New Site → Live App setup lifecycle.
 *
 * This file is intentionally pure: the server action queries Prisma and
 * passes plain serializable input here, so the same state machine can be
 * tested without a database.
 */

export type SetupStepStatus = "done" | "current" | "pending";

export interface SetupRoomInput {
  id: string;
  label: string;
  mapped: boolean;
  hasChecklist: boolean;
}

export interface SetupFlatInput {
  id: string;
  label: string;
  hasPlan: boolean;
  mapped: boolean;
  rooms: SetupRoomInput[];
}

export interface SetupFloorInput {
  id: string;
  label: string;
  hasPlan: boolean;
  flats: SetupFlatInput[];
}

export interface SetupWingInput {
  id: string;
  label: string;
  mapped: boolean;
  floors: SetupFloorInput[];
}

export interface SiteSetupLifecycleInput {
  siteId: string;
  hasActiveSitePlan: boolean;
  staffAssigned: number;
  wings: SetupWingInput[];
}

export interface SetupAction {
  label: string;
  href: string;
}

export interface SetupStep {
  key: "wings" | "site-plan" | "floors" | "floor-plans" | "rooms" | "staff";
  index: number;
  title: string;
  status: SetupStepStatus;
  detail: string;
  action: SetupAction | null;
}

export interface SiteSetupLifecycle {
  complete: boolean;
  currentIndex: number;
  headline: string;
  primaryAction: SetupAction | null;
  hint: { text: string; action: SetupAction | null } | null;
  steps: SetupStep[];
}

const siteHref = (siteId: string, anchor = "") =>
  `/dashboard/progress-app/sites/${siteId}${anchor}`;
const wingHref = (id: string) => `/dashboard/progress-app/wings/${id}`;
const floorHref = (id: string) => `/dashboard/progress-app/floors/${id}`;
const flatHref = (id: string) => `/dashboard/progress-app/flats/${id}`;

function floorPlanReady(floor: SetupFloorInput): boolean {
  return floor.hasPlan && floor.flats.some((flat) => flat.mapped);
}

function flatRoomsReady(flat: SetupFlatInput): boolean {
  return (
    flat.hasPlan &&
    flat.rooms.length > 0 &&
    flat.rooms.every((room) => room.mapped) &&
    flat.rooms.every((room) => room.hasChecklist)
  );
}

export function computeSiteSetupLifecycle(
  input: SiteSetupLifecycleInput
): SiteSetupLifecycle {
  const wings = input.wings;
  const floors = wings.flatMap((wing) =>
    wing.floors.map((floor) => ({ wing, floor }))
  );
  const flats = floors.flatMap(({ wing, floor }) =>
    floor.flats.map((flat) => ({ wing, floor, flat }))
  );

  const unmappedWings = wings.filter((wing) => !wing.mapped);
  const wingsWithoutFloors = wings.filter((wing) => wing.floors.length === 0);
  const mappedFloors = floors.filter(({ floor }) => floorPlanReady(floor));
  const unmappedFloors = floors.filter(({ floor }) => !floorPlanReady(floor));
  const readyFlats = flats.filter(({ flat }) => flatRoomsReady(flat));
  const pendingRoomFlats = flats.filter(
    ({ flat }) => flat.rooms.length > 0 && !flatRoomsReady(flat)
  );

  const step1Done = wings.length > 0;
  const step2Done =
    step1Done && input.hasActiveSitePlan && unmappedWings.length === 0;
  const step3Done = step2Done && wingsWithoutFloors.length === 0;
  const step4Done = step3Done && mappedFloors.length > 0;
  const step5Done = step4Done && readyFlats.length > 0;
  const step6Done = step5Done && input.staffAssigned > 0;

  const steps: SetupStep[] = [
    {
      key: "wings",
      index: 1,
      title: "Add Wings / Blocks",
      status: step1Done ? "done" : "current",
      detail: step1Done
        ? `${wings.length} wing${wings.length === 1 ? "" : "s"} added`
        : "No wings or blocks yet",
      action: step1Done
          ? null
          : {
              label: "Add First Wing →",
              href: siteHref(input.siteId, "#site-structure"),
            },
    },
    {
      key: "site-plan",
      index: 2,
      title: "Upload Site Plan & Map Wings",
      status: step2Done ? "done" : step1Done ? "current" : "pending",
      detail: !input.hasActiveSitePlan
        ? "No active Site Master Plan"
        : unmappedWings.length
          ? `${unmappedWings.length} of ${wings.length} wings still need boxes`
          : `${wings.length} wings mapped`,
      action: !input.hasActiveSitePlan
        ? { label: "Upload Site Plan →", href: siteHref(input.siteId, "#visual-plans") }
        : unmappedWings.length
          ? { label: "Map Wings Now →", href: siteHref(input.siteId, "#zone-mapper") }
          : null,
    },
    {
      key: "floors",
      index: 3,
      title: "Configure Floors",
      status: step3Done ? "done" : step2Done ? "current" : "pending",
      detail: wingsWithoutFloors.length
        ? `${wingsWithoutFloors.length} wing${wingsWithoutFloors.length === 1 ? "" : "s"} need floors`
        : wings.length
          ? "Every wing has floors"
          : "Waiting for wings",
      action: wingsWithoutFloors[0]
        ? {
            label: `Set Floors for ${wingsWithoutFloors[0].label} →`,
            href: wingHref(wingsWithoutFloors[0].id),
          }
        : null,
    },
    {
      key: "floor-plans",
      index: 4,
      title: "Upload Floor Plans & Map Flats",
      status: step4Done ? "done" : step3Done ? "current" : "pending",
      detail: mappedFloors.length
        ? `${mappedFloors.length} floor${mappedFloors.length === 1 ? "" : "s"} mapped`
        : step3Done
          ? "No floor plan mapped yet"
          : "Waiting for floors",
      action: !mappedFloors.length && floors[0]
        ? { label: `Map ${floors[0].floor.label} →`, href: floorHref(floors[0].floor.id) }
        : null,
    },
    {
      key: "rooms",
      index: 5,
      title: "Map Flat Rooms & Checklists",
      status: step5Done ? "done" : step4Done ? "current" : "pending",
      detail: readyFlats.length
        ? `${readyFlats.length} flat${readyFlats.length === 1 ? "" : "s"} fully room-mapped`
        : step4Done
          ? "No flat rooms mapped yet"
          : "Waiting for floor plans",
      action: !readyFlats.length && pendingRoomFlats[0]
        ? {
            label: `Map Rooms on ${pendingRoomFlats[0].flat.label} →`,
            href: flatHref(pendingRoomFlats[0].flat.id),
          }
        : null,
    },
    {
      key: "staff",
      index: 6,
      title: "Assign Field Staff",
      status: step6Done ? "done" : step5Done ? "current" : "pending",
      detail: input.staffAssigned
        ? `${input.staffAssigned} staff assignment${input.staffAssigned === 1 ? "" : "s"}`
        : step5Done
          ? "No field staff can view this site yet"
          : "Waiting for checklists",
      action: !input.staffAssigned && step5Done
        ? { label: "Assign Staff →", href: siteHref(input.siteId, "#site-assignments") }
        : null,
    },
  ];

  const currentIndex = steps.findIndex((step) => step.status !== "done");
  const current = currentIndex === -1 ? null : steps[currentIndex];

  let headline = "";
  if (current) {
    if (current.key === "wings") {
      headline = `Step 1 of 6: ${input.wings.length ? "Finish adding wings" : "Add the first wing or block"} for this site.`;
    } else if (current.key === "site-plan") {
      headline = !input.hasActiveSitePlan
        ? "Step 2 of 6: Upload the Site Master Plan, then draw a box for each wing."
        : `Step 2 of 6: ${unmappedWings.length} wing${unmappedWings.length === 1 ? "" : "s"} still need${unmappedWings.length === 1 ? "s" : ""} boxes drawn on the Site Master Plan.`;
    } else if (current.key === "floors") {
      const wing = wingsWithoutFloors[0];
      headline = `Step 3 of 6: ${wing.label} has no floors yet. Pick the floor count — it takes about 10 seconds.`;
    } else if (current.key === "floor-plans") {
      const floor = floors.find(({ floor }) => !floorPlanReady(floor))?.floor;
      headline = floor
        ? `Step 4 of 6: Upload a Floor Plan for ${floor.label} and draw its flat zones.`
        : "Step 4 of 6: Upload a Floor Plan and draw the flats.";
    } else if (current.key === "rooms") {
      const flat = pendingRoomFlats[0]?.flat;
      headline = flat
        ? `Step 5 of 6: Map rooms on ${flat.label} and give each room an active checklist.`
        : "Step 5 of 6: Map rooms on a flat layout and assign room checklists.";
    } else {
      headline = `Step 6 of 6: Assign at least one Site Engineer so this site appears on the Android app.`;
    }
  }

  let hint: SiteSetupLifecycle["hint"] = null;
  if (step4Done && unmappedFloors.length > 0) {
    const source = mappedFloors[0]?.floor;
    hint = {
      text: `${source?.label ?? "A floor"} is mapped! Copy this layout to ${unmappedFloors.length} remaining floor${unmappedFloors.length === 1 ? "" : "s"}.`,
      action: source
        ? { label: `Copy to ${unmappedFloors.length} Floor${unmappedFloors.length === 1 ? "" : "s"} →`, href: floorHref(source.id) }
        : null,
    };
  }
  if (step5Done && pendingRoomFlats.length > 0) {
    const source = readyFlats[0]?.flat;
    hint = {
      text: `${source?.label ?? "A flat"} has its rooms and checklist configured. Copy the room layout/checklist to ${pendingRoomFlats.length} similar flat${pendingRoomFlats.length === 1 ? "" : "s"}.`,
      action: source
        ? { label: `Copy to ${pendingRoomFlats.length} Flat${pendingRoomFlats.length === 1 ? "" : "s"} →`, href: flatHref(source.id) }
        : null,
    };
  }

  return {
    complete: current == null,
    currentIndex: current?.index ?? 6,
    headline,
    primaryAction: current?.action ?? null,
    hint,
    steps,
  };
}
