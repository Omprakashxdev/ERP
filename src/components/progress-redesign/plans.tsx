import { useState, type PointerEvent } from "react";
import { useSearchParams } from "next/navigation";
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import {
  MousePointer2,
  Hand,
  Square,
  Pentagon,
  Undo2,
  Redo2,
  Maximize,
  Minimize,
  Files,
  Plus,
  Minus,
  Scan,
  ArrowRight,
  Upload,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import {
  colors,
  rooms,
  flats,
  floorName,
  statuses,
  stateFor,
  roomKey,
  completion,
  type Work,
  type Navigate,
} from "./data";
import {
  ConfirmAction,
  WorkspaceHeader,
  WorkspaceTabs,
  SearchBox,
  More,
  text,
} from "./ui";

type Point = [number, number];
export type Layout = Point[][];
function rect(x: number, y: number, w: number, h: number): Point[] {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}
const apartment: Layout = [
  [
    [264, 66],
    [508, 66],
    [508, 278],
    [564, 278],
    [564, 365],
    [246, 365],
    [246, 276],
    [264, 276],
  ],
  rect(508, 66, 200, 156),
  rect(62, 66, 202, 210),
  rect(62, 276, 184, 230),
  rect(564, 278, 144, 228),
  rect(246, 365, 152, 141),
  rect(398, 365, 166, 141),
  rect(508, 222, 200, 56),
];
const floorPlan = [
  rect(62, 66, 290, 185),
  rect(418, 66, 290, 185),
  rect(62, 315, 290, 191),
  rect(418, 315, 290, 191),
];
const tools = {
  Select: MousePointer2,
  Pan: Hand,
  Rectangle: Square,
  Polygon: Pentagon,
};
type Tool = keyof typeof tools;
function center(points: Point[]): Point {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}
function ArchitecturalDetails({ floor }: { floor: boolean }) {
  return (
    <g pointerEvents="none" stroke="#52616b" fill="none" strokeWidth="1.6">
      <path
        d="M62 48V22M708 48V22M62 34H708M58 40l8-12m638 12 8-12M35 66v440M24 66h24M24 506h24M29 72l12-12M29 512l12-12"
        stroke="#95a1ae"
      />
      <g fontSize="14" stroke="none" fill="#64748b" textAnchor="middle">
        <text x="385" y="27">
          {floor ? "32 300" : "12 920"}
        </text>
        <text transform="translate(26 286) rotate(-90)">
          {floor ? "22 000" : "8 800"}
        </text>
      </g>
      <path d="M737 67l10-32 10 32-10-6z" fill="#475569" />
      <text x="741" y="87" fontSize="15" stroke="none" fill="#334155">
        N
      </text>
      {floor ? (
        floorPlan.map((ps, i) => (
          <g key={i} transform={`translate(${ps[0].join(" ")})`}>
            <path d="M100 0v66h90V0m0 66v28m0 30v61M100 66v26m0 34v59M0 102h64m140 0h86" />
          </g>
        ))
      ) : (
        <>
          <path strokeWidth="8" stroke="#253846" d="M62 66H708V506H62Z" />
          {[104, 313, 552].map((x) => (
            <g key={x}>
              <path
                d={`M${x} 66h104 M${x} 506h88`}
                strokeWidth="10"
                stroke="#f8fbfd"
              />
              <path d={`M${x} 66h104 M${x} 506h88`} />
            </g>
          ))}
          {[
            [264, 202, 0],
            [246, 295, 0],
            [508, 203, 180],
            [564, 344, 180],
            [322, 365, 90],
            [490, 365, 90],
            [708, 240, 180],
          ].map(([x, y, r], i) => (
            <g key={i} transform={`translate(${x} ${y}) rotate(${r})`}>
              <path d="M0 0V44" stroke="white" strokeWidth="9" />
              <path d="M0 0h-44a44 44 0 0 0 44 44" />
            </g>
          ))}
          {[96, 315].map((y, i) => (
            <g key={i} transform={`translate(72 ${y})`}>
              <rect width="116" height="98" rx="3" />
              <rect x="5" y="6" width="21" height="38" rx="4" />
              <rect x="5" y="54" width="21" height="38" rx="4" />
              <path d="M32 0v98" />
            </g>
          ))}
          <path d="M523 74v30h145v100h30V74Z" />
          <circle cx="681" cy="115" r="8" />
          <circle cx="681" cy="137" r="8" />
          <rect x="327" y="102" width="104" height="43" rx="8" />
          <path d="M337 102v43m84-43v43m-42-43v43" />
          <rect x="314" y="267" width="140" height="33" rx="6" />
          <path d="M326 267v33m116-33v33m-58-33v33" />
          <path d="M322 365V345H451V365M62 445H214V506M694 500V393H606V500Z" />
          {[263, 416].map((x) => (
            <g key={x}>
              <rect x={x} y="455" width="48" height="38" />
              <ellipse cx={x + 92} cy="476" rx="15" ry="19" />
            </g>
          ))}
        </>
      )}
    </g>
  );
}

export default function Plans({
  go,
  work,
  saved,
  save,
  uploads,
  setUploads,
}: {
  go: Navigate;
  work: Record<string, Work[]>;
  saved: Record<string, Layout>;
  save: (v: Record<string, Layout>) => void;
  uploads: Record<string, string>;
  setUploads: (v: Record<string, string>) => void;
}) {
  const params = useSearchParams();
  const [drawing, setDrawing] = useState(
    params.has("floor") && ["0", "1", "2"].includes(params.get("floor")!)
      ? floorName(Number(params.get("floor")))
      : `Flat ${flats.find((n) => n === Number(params.get("flat"))) ?? 31}`,
  );
  const floor = drawing.startsWith("Floor"),
    level = Number(drawing.slice(6)) || 0;
  const names = floor
    ? flats.slice(level * 4, level * 4 + 4).map((n) => `Flat ${n}`)
    : rooms;
  const flat = drawing.startsWith("Flat ") ? drawing : "Flat 31";
  const progress = floor
    ? level === 1
      ? [100, 100, 100, 100]
      : level === 2
        ? [33, 33, 33, 33]
        : [45, 73, 57, 40]
    : rooms.map((r) => completion(work[roomKey(flat, r)]));
  const [past, setPast] = useState<Layout[]>([]),
    [future, setFuture] = useState<Layout[]>([]);
  const [draft, setDraft] = useState<Layout>(),
    [tool, setTool] = useState<Tool>("Select"),
    [points, setPoints] = useState<Point[]>([]);
  const [edit, editing] = useState(false),
    [full, toggle] = useState(false),
    [active, pick] = useState(0),
    [q, search] = useState(""),
    [dialog, open] = useState("");
  const [vertex, drag] = useState<number>(),
    [start, mark] = useState<Point>();
  const layout = draft ?? saved[drawing] ?? (floor ? floorPlan : apartment);
  const drawings = [
    ...flats.map((n) => `Flat ${n}`),
    ...Array.from({ length: 3 }, (_, i) => floorName(i)),
    ...Object.keys(uploads),
  ];
  function reset() {
    setDraft(undefined);
    setPast([]);
    setFuture([]);
    setPoints([]);
    setTool("Select");
    editing(false);
    drag(undefined);
    mark(undefined);
  }
  function changeDrawing(name: string) {
    reset();
    setDrawing(name);
    pick(0);
    search("");
  }
  function change(shape: Point[]) {
    setPast([...past, layout]);
    setFuture([]);
    setDraft(layout.map((v, i) => (active === i ? shape : v)));
    setPoints([]);
    setTool("Select");
  }
  function undo(back: boolean) {
    const from = back ? past : future;
    if (!from.length) return;
    setPast(back ? past.slice(0, -1) : [...past, layout]);
    setFuture(back ? [...future, layout] : future.slice(0, -1));
    setDraft(from.at(-1));
    setPoints([]);
  }
  function coords(e: PointerEvent<SVGSVGElement>): Point {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      e.currentTarget.getScreenCTM()!.inverse(),
    );
    return [
      Math.max(0, Math.min(770, Math.round(p.x))),
      Math.max(0, Math.min(560, Math.round(p.y))),
    ];
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (!edit || tool === "Pan") return;
    const p = coords(e);
    if (tool === "Polygon") {
      setPoints([...points, p]);
      return;
    }
    if (tool === "Rectangle") {
      mark(p);
      setPoints([p]);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (vertex === undefined && !start) return;
    const [x, y] = coords(e);
    if (start) setPoints(rect(start[0], start[1], x - start[0], y - start[1]));
    else setPoints(layout[active].map((p, i) => (i === vertex ? [x, y] : p)));
  }
  function up() {
    if (start || vertex !== undefined) {
      if (points.length >= 3) change(points);
      mark(undefined);
      drag(undefined);
      setPoints([]);
    }
  }
  const mapped = layout.filter((z) => z.length).length;
  const selectedItems = work[roomKey(flat, names[active])];
  const close = () => open("");
  return (
    <div className={full ? "studio theater" : "studio"}>
      <WorkspaceHeader
        path={[
          <button key="overview" onClick={() => go("overview")}>
            Orchid Harmony
          </button>,
          <button key="structure" onClick={() => go("structure")}>
            Wing 2
          </button>,
          ...(!floor
            ? [floorName(Math.floor((Number(drawing.slice(5)) || 31) / 100))]
            : []),
          drawing,
        ]}
        title={edit ? "Editing Zones" : "Plan Studio"}
      >
        {edit ? (
          <>
            <button onClick={reset}>Cancel</button>
            <button
              className="primary"
              disabled={points.length > 0}
              onClick={() => {
                save({ ...saved, [drawing]: layout });
                reset();
                toast.success("Zones saved in preview");
              }}
            >
              Save Changes
            </button>
          </>
        ) : (
          <>
            <select
              aria-label="Drawing"
              value={drawing}
              onChange={(e) => changeDrawing(e.target.value)}
            >
              {drawings.map((d) => (
                <option key={d} value={d}>
                  Drawing: {d}
                </option>
              ))}
            </select>
            <button
              title="Drawing Library"
              onClick={() => open("Drawing Library")}
            >
              <Files />
              Library
            </button>
            <button
              title="Upload Drawing"
              onClick={() => open("Upload Drawing")}
            >
              <Upload />
              Upload
            </button>
            <WorkspaceTabs
              compact
              tabs={["View", "Edit Zones"]}
              current="View"
              onChange={(s) => editing(s === "Edit Zones")}
            />
            <More
              items={{
                "Copy layout to similar flats": () => open("Copy layout"),
              }}
            />
          </>
        )}
        <button
          title="Fullscreen"
          aria-label="Fullscreen"
          onClick={() => toggle(!full)}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      </WorkspaceHeader>
      <div className="studioframe box">
        <section className="drawing">
          <TransformWrapper
            key={drawing}
            minScale={1}
            maxScale={5}
            doubleClick={{ disabled: true }}
            panning={{ disabled: edit && tool !== "Pan" }}
          >
            {({ zoomIn, zoomOut, resetTransform }) => (
              <>
                <TransformComponent
                  wrapperStyle={{ width: "100%", height: "100%" }}
                  contentStyle={{ width: "100%", height: "100%" }}
                >
                  <svg
                    viewBox="0 0 770 560"
                    width="100%"
                    height="100%"
                    className={
                      tool === "Pan"
                        ? "cursor-grab"
                        : tool === "Select"
                          ? "cursor-pointer"
                          : "cursor-crosshair"
                    }
                    onPointerDown={down}
                    onPointerMove={move}
                    onPointerUp={up}
                    onPointerCancel={() => {
                      mark(undefined);
                      drag(undefined);
                      setPoints([]);
                    }}
                  >
                    {uploads[drawing] && (
                      <image href={uploads[drawing]} width="770" height="560" />
                    )}
                    {layout.map((z, i) =>
                      z.length ? (
                        <polygon
                          key={i}
                          points={z.join(" ")}
                          onClick={() => {
                            if (tool === "Select") pick(i);
                          }}
                          fill={colors[stateFor(progress[i])]}
                          fillOpacity=".12"
                          stroke="#374957"
                          strokeWidth="4"
                        />
                      ) : null,
                    )}
                    {!uploads[drawing] && (
                      <ArchitecturalDetails floor={floor} />
                    )}
                    {layout[active]?.length > 0 && (
                      <polygon
                        points={layout[active].join(" ")}
                        stroke="#2563EB"
                        strokeWidth="4"
                        fill="#2563EB"
                        fillOpacity=".06"
                        pointerEvents="none"
                      />
                    )}
                    {layout.map((z, i) => {
                      if (!z.length) return null;
                      const [x, y] = center(z);
                      const color = colors[stateFor(progress[i])];
                      return (
                        <g
                          key={i}
                          transform={`translate(${x},${y})`}
                          onClick={() => {
                            if (tool === "Select") pick(i);
                          }}
                        >
                          <rect
                            x="-65"
                            y="-17"
                            width="130"
                            height="34"
                            rx="7"
                            fill="white"
                            stroke={i === active ? "#2563EB" : color}
                            strokeWidth="1.5"
                          />
                          <text
                            textAnchor="middle"
                            y="5"
                            fontSize="14"
                            fontWeight="600"
                            fill="#18181b"
                          >
                            {names[i]}{" "}
                            <tspan fill={color}>{progress[i]}%</tspan>
                          </text>
                        </g>
                      );
                    })}
                    {edit &&
                      tool === "Select" &&
                      layout[active]?.map(([x, y], i) => (
                        <circle
                          key={i}
                          cx={x}
                          cy={y}
                          r="6"
                          fill="white"
                          stroke="#2563eb"
                          strokeWidth="3"
                          onPointerDown={(e) => {
                            drag(i);
                            e.currentTarget.ownerSVGElement!.setPointerCapture(
                              e.pointerId,
                            );
                          }}
                        />
                      ))}
                    {points.length > 0 && (
                      <polygon
                        points={points.join(" ")}
                        stroke="#2563eb"
                        strokeDasharray="5 3"
                        fill="#2563eb"
                        fillOpacity=".2"
                        strokeWidth="3"
                      />
                    )}
                    {points.map(([x, y], i) => (
                      <circle key={i} cx={x} cy={y} r={4} fill="#2563eb" />
                    ))}
                  </svg>
                </TransformComponent>
                <div className="zoombar">
                  <button aria-label="Zoom out" onClick={() => zoomOut()}>
                    <Minus />
                  </button>
                  <button onClick={() => resetTransform()}>
                    <Scan /> Fit
                  </button>
                  <button aria-label="Zoom in" onClick={() => zoomIn()}>
                    <Plus />
                  </button>
                </div>
              </>
            )}
          </TransformWrapper>
          {edit && (
            <div className="tools">
              {(Object.keys(tools) as Tool[]).map((t) => {
                const Icon = tools[t];
                return (
                  <button
                    title={t}
                    aria-label={t}
                    aria-pressed={tool === t}
                    key={t}
                    onClick={() => {
                      setPoints([]);
                      setTool(t);
                    }}
                  >
                    <Icon />
                  </button>
                );
              })}
              <button
                title="Undo"
                disabled={!past.length}
                onClick={() => undo(true)}
              >
                <Undo2 />
              </button>
              <button
                title="Redo"
                disabled={!future.length}
                onClick={() => undo(false)}
              >
                <Redo2 />
              </button>
            </div>
          )}
          {edit && tool === "Polygon" && (
            <button
              className="finish primary"
              disabled={points.length < 3}
              onClick={() => change(points)}
            >
              <Check /> Finish polygon
            </button>
          )}
          <div className="legend">
            {statuses.map((s) => (
              <span key={s}>
                <i style={{ background: colors[s] }} />
                {s}
              </span>
            ))}
          </div>
        </section>
        <section className="inspector">
          <h2>{floor ? "Flat" : "Room"} Inspector</h2>
          <small>
            {mapped} of {names.length} {floor ? "flats" : "rooms"} mapped
          </small>
          <SearchBox
            placeholder={floor ? "Search flats..." : "Search rooms..."}
            value={q}
            set={search}
          />
          <div className="zonelist">
            {names.map(
              (n, i) =>
                n.toLowerCase().includes(q.toLowerCase()) && (
                  <button
                    key={n}
                    className="flat"
                    aria-pressed={i === active}
                    onClick={() => {
                      pick(i);
                      setPoints([]);
                    }}
                  >
                    <i style={{ background: colors[stateFor(progress[i])] }} />
                    {n}
                    <span>
                      {layout[i].length ? `${progress[i]}%` : "Unmapped"}
                    </span>
                  </button>
                ),
            )}
          </div>
          <div className="selection">
            <b>Selected: {names[active]}</b>
            <small>
              {selectedItems
                ? `${selectedItems.filter((w) => w.status === "Completed").length} of ${selectedItems.length} completed`
                : `${progress[active]}% complete`}
            </small>
            {edit ? (
              <>
                <small>
                  {tool === "Select"
                    ? "Drag a blue handle to adjust the shape."
                    : tool === "Polygon"
                      ? "Place at least three points."
                      : tool === "Rectangle"
                        ? "Drag across the plan to redraw."
                        : "Drag to pan."}
                </small>
                <div className="row">
                  <button
                    onClick={() => {
                      setPoints([]);
                      setTool("Select");
                    }}
                  >
                    Edit Shape
                  </button>
                  <button
                    onClick={() => {
                      setPoints([]);
                      setTool("Rectangle");
                    }}
                  >
                    Redraw
                  </button>
                  <More items={{ "Delete zone": () => open("Delete zone") }} />
                </div>
              </>
            ) : (
              <button
                className="primary"
                onClick={() =>
                  floor
                    ? changeDrawing(names[active])
                    : go("checklist", { room: names[active], flat: drawing })
                }
              >
                {floor ? "Open Flat Plan" : "Open Checklist"} <ArrowRight />
              </button>
            )}
          </div>
        </section>
      </div>
      {dialog && (
        <ConfirmAction
          title={dialog}
          close={close}
          action={
            dialog === "Delete zone"
              ? "Delete"
              : dialog === "Drawing Library"
                ? "Open"
                : dialog === "Copy layout"
                  ? "Copy"
                  : "Upload"
          }
          danger={dialog === "Delete zone"}
          submit={(f) => {
            if (dialog === "Delete zone") change([]);
            if (dialog === "Drawing Library") changeDrawing(text(f, "drawing"));
            if (dialog === "Upload Drawing") {
              const file = f.get("file") as File;
              const name = `Local · ${file.name}`;
              setUploads({ ...uploads, [name]: URL.createObjectURL(file) });
              save({ ...saved, [name]: rooms.map(() => []) });
              changeDrawing(name);
            }
            if (dialog === "Copy layout") {
              save({ ...saved, [text(f, "target")]: layout });
              toast.success("Layout copied locally");
            }
          }}
        >
          {dialog === "Delete zone" ? (
            `Remove the mapped shape for ${names[active]}? The room will remain.`
          ) : dialog === "Upload Drawing" ? (
            <label>
              Local image
              <input
                type="file"
                name="file"
                required
                accept="image/png,image/jpeg,image/webp"
              />
            </label>
          ) : (
            <label>
              {dialog === "Copy layout" ? "Replace zones on" : "Drawing"}
              <select name={dialog === "Copy layout" ? "target" : "drawing"}>
                {drawings
                  .filter(
                    (n) =>
                      dialog !== "Copy layout" ||
                      (n !== drawing && n.startsWith(floor ? "Floor" : "Flat")),
                  )
                  .map((d) => (
                    <option key={d}>{d}</option>
                  ))}
              </select>
            </label>
          )}
        </ConfirmAction>
      )}
    </div>
  );
}
