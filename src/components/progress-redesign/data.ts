export const screens = {
  sites: "Sites",
  overview: "Overview",
  structure: "Structure",
  plans: "Plan Studio",
  checklist: "Checklist",
  templates: "Templates",
};
export type Screen = keyof typeof screens;
export type Navigate = (
  screen: Screen,
  params?: Record<string, string>,
) => void;
export const rooms = [
  "Hall",
  "Kitchen",
  "Room 1",
  "Room 2",
  "Room 3",
  "Washroom",
  "Washroom 2",
  "Washroom 3",
];
export const flats = [31, 32, 33, 44, 101, 102, 103, 104, 201, 202, 203, 204];
export const floorName = (n: number) => `Floor ${n ? "0" + n : 0}`;
export const wings = [
  "Wing 2",
  "Wing 3",
  "Wing A",
  "Wing 4",
  "Wing 5",
  "Wing 6",
  "Wing 7",
  "Wing 8",
];
export const statuses = ["Completed", "Ongoing", "On Hold", "No Work"] as const;
export type Status = (typeof statuses)[number];
export const colors: Record<Status, string> = {
  Completed: "#15803D",
  Ongoing: "#B45309",
  "On Hold": "#B91C1C",
  "No Work": "#64748B",
};
export function stateFor(n: number): Status {
  return n === 100 ? "Completed" : n > 0 ? "Ongoing" : "No Work";
}
export const template = [
  {
    name: "Plaster",
    steps: [
      "Surface hacking & cleaning",
      "Chicken mesh at RCC-masonry joints",
      "Button / Thiya plumb & level check",
      "12mm cement mortar plaster coat",
      "7-day water curing verified",
    ],
  },
  {
    name: "Flooring",
    steps: [
      "Base screed level & slope check",
      "Tile shade & batch verification",
      "Adhesive / mortar bed laying",
      "Joint spacing & level alignment",
      "Epoxy grouting & final cleaning",
    ],
  },
  {
    name: "Paint",
    steps: [
      "Wall sanding & dust removal",
      "2-coat wall putty & leveling",
      "Interior primer coat applied",
      "2 finish coats — shade & uniformity check",
    ],
  },
  {
    name: "Electrical Conduit",
    steps: [
      "Wall chasing depth & route check",
      "PVC conduit & metal box fixing",
      "Wire pulling & continuity check",
      "MCB & earthing check",
    ],
  },
  {
    name: "Waterproofing",
    steps: [
      "Mother slab cleaning & crack sealing",
      "Brickbat coba / chemical coat applied",
      "72-hour ponding test passed",
      "Protective screed coat completed",
    ],
  },
  {
    name: "Door Frame & Shutter",
    steps: [
      "Frame plumb & diagonal check",
      "Holdfast grouting & curing",
      "Shutter hinge & lock alignment",
      "Final polish / laminate finish check",
    ],
  },
];
export type Work = (typeof template)[number] & {
  boq: string;
  ticks: boolean[];
  status: Status;
  reason: string;
  started: string;
};
export const initialWork: Work[] = template
  .slice(0, 4)
  .map((item, i) => ({
    ...item,
    boq: ["145.50 SQM", "82.00 SQM", "145.50 SQM", "65.00 RMT"][i],
    status: statuses[[3, 1, 2, 0][i]],
    ticks: item.steps.map((_, j) => j < [0, 2, 0, 4][i]),
    reason: i === 2 ? "Waiting for plaster curing" : "",
    started: ["", "26 Dec", "25 Dec", "22 Dec"][i],
  }));
export const roomKey = (flat: string, room: string) => `${flat} / ${room}`;
export const exampleRooms: Record<string, Work[]> = {};
for (const flat of flats) {
  rooms.forEach((room, i) => {
    const total = i === 0 ? 4 : i === 2 ? 3 : 2;
    const completed =
      flat >= 200 ? 1 : flat >= 100 ? total : [1, 2, 1, 2, 0, 2, 0, 0][i];
    exampleRooms[roomKey(`Flat ${flat}`, room)] =
      flat === 31 && i === 0
        ? initialWork
        : initialWork.slice(0, total).map((w, j) => ({
            ...w,
            ticks: w.steps.map(() => j < completed),
            status: j < completed ? "Completed" : "No Work",
            reason: "",
            started: j < completed ? "23 Dec" : "",
          }));
  });
}
export const completion = (items: Work[]) =>
  Math.round(
    (items.filter((w) => w.status === "Completed").length / items.length) * 100,
  );
export const initialSite = {
  name: "Orchid Harmony",
  code: "002",
  work: "BLD",
  service: "PMC",
  status: "Active",
  address: "",
  notes: "",
  cover: "",
};
export type Site = typeof initialSite;
