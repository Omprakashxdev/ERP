import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  PanelLeft,
  SlidersHorizontal,
  ArrowRight,
  Building2,
} from "lucide-react";
import { flats, rooms, floorName, wings, type Navigate } from "./data";
import {
  EditorDrawer,
  ProgressBar,
  WorkspaceHeader,
  WorkspaceTabs,
  SearchBox,
} from "./ui";

type Location = {
  name: string;
  pct?: number;
  nodes?: Location[];
  floor?: number;
  flat?: number;
};
const flatProgress = [45, 73, 57, 40, 100, 100, 100, 100, 33, 33, 33, 33];
const levels: Location[] = Array.from({ length: 8 }, (_, n) => ({
  name: floorName(n),
  floor: n,
  pct: [54.2, 100, 33.3][n],
  nodes: flats
    .slice(n * 4, n * 4 + 4)
    .map((flat, i) => ({
      name: `Flat ${flat}`,
      flat,
      pct: flatProgress[n * 4 + i],
      nodes: rooms.map((name, r) => ({
        name,
        pct:
          flat === 31
            ? [25, 100, 33, 100, 0, 100, 0, 0][r]
            : flatProgress[n * 4 + i],
      })),
    })),
}));
function Tree({
  item,
  path = "",
  query,
  selected,
  choose,
}: {
  item: Location;
  path?: string;
  query: string;
  selected: string;
  choose: (item: Location, path: string) => void;
}) {
  const id = path ? `${path} / ${item.name}` : item.name;
  const [expanded, set] = useState(
    ["Orchid Harmony", "Wing 2", "Floor 0", "Flat 31"].includes(item.name),
  );
  const has = !!item.nodes?.length;
  const match = (a: Location): boolean =>
    a.name.toLowerCase().includes(query) || !!a.nodes?.some(match);
  if (query && !match(item)) return null;
  return (
    <div className="branch">
      <div className="row" data-active={selected === id}>
        {has ? (
          <button
            className="icon"
            aria-label={`Toggle ${item.name}`}
            aria-expanded={expanded || !!query}
            onClick={() => set(!expanded)}
          >
            {expanded || query ? <ChevronDown /> : <ChevronRight />}
          </button>
        ) : (
          <i />
        )}
        <button
          className="flat"
          onClick={() => {
            choose(item, id);
            set(true);
          }}
        >
          {item.name}
          {item.pct !== undefined && <small>{item.pct}%</small>}
        </button>
      </div>
      {has &&
        (expanded || query) &&
        item.nodes?.map((n) => (
          <Tree
            key={n.name}
            item={n}
            path={id}
            query={item.name.toLowerCase().includes(query) ? "" : query}
            selected={selected}
            choose={choose}
          />
        ))}
    </div>
  );
}
export default function Structure({
  go,
  counts,
  save,
}: {
  go: Navigate;
  counts: Record<string, number>;
  save: (value: Record<string, number>) => void;
}) {
  const params = useSearchParams();
  const [path, setPath] = useState([
    "Orchid Harmony",
    wings.find((w) => w === params.get("wing")) ?? "Wing 2",
  ]);
  const [drawer, open] = useState(!!params.get("setup")),
    [view, setView] = useState("Floors"),
    [q, search] = useState(""),
    [collapsed, hide] = useState(false),
    [floor, pick] = useState(2);
  const [draft, setDraft] = useState(8);
  const root: Location = {
    name: "Orchid Harmony",
    pct: 66,
    nodes: wings.map((w) => ({
      name: w,
      pct: w === "Wing 2" ? 65.6 : undefined,
      nodes: Array.from({ length: counts[w] ?? 0 }, (_, i) =>
        w === "Wing 2" && levels[i]
          ? levels[i]
          : { name: floorName(i), floor: i, pct: 0 },
      ),
    })),
  };
  const current = path
    .slice(1)
    .reduce((node, n) => node.nodes?.find((a) => a.name === n) ?? node, root);
  const nodes = current.nodes ?? [],
    wing = path.length === 2;
  const selected = nodes[floor] ?? nodes[0];
  const choose = (_: Location, id: string) => {
    setPath(id.split(" / "));
    setView("Floors");
  };
  const enter = (n: Location) => choose(n, [...path, n.name].join(" / "));
  return (
    <>
      <WorkspaceHeader
        path={[
          <button key="site" onClick={() => go("overview")}>
            Orchid Harmony
          </button>,
          "Structure",
        ]}
        title="Hierarchy Explorer"
      >
        <button onClick={() => hide(!collapsed)}>
          <PanelLeft />
          {collapsed ? "Show tree" : "Hide tree"}
        </button>
      </WorkspaceHeader>
      <div className="explorer">
        {!collapsed && (
          <section className="box tree">
            <SearchBox
              placeholder="Search location..."
              value={q}
              set={search}
            />
            <Tree
              item={root}
              selected={path.join(" / ")}
              query={q.trim().toLowerCase()}
              choose={choose}
            />
          </section>
        )}
        <section className="box pad grow min-w-0">
          <div className="between">
            <div>
              <h2>
                <Building2 />
                {current.name}
              </h2>
              <small className="mt-1">{path.join(" / ")}</small>
            </div>
            {wing && (
              <button
                onClick={() => {
                  setDraft(nodes.length || 8);
                  open(true);
                }}
              >
                <SlidersHorizontal /> Configure Floors
              </button>
            )}
          </div>
          {wing && (
            <div className="my-5">
              <WorkspaceTabs
                compact
                tabs={["Floors", "Building View"]}
                current={view}
                onChange={setView}
              />
            </div>
          )}
          {!nodes.length ? (
            <div className="empty">
              {wing ? (
                "Floors not configured"
              ) : path.length === 5 ? (
                <button
                  className="primary"
                  onClick={() =>
                    go("checklist", { room: current.name, flat: path[3] })
                  }
                >
                  Open Checklist <ArrowRight />
                </button>
              ) : (
                "No flats configured"
              )}
            </div>
          ) : wing && view === "Building View" ? (
            <div className="towergrid">
              <div className="tower">
                {nodes.toReversed().map((n) => (
                  <button
                    key={n.name}
                    onClick={() => pick(n.floor!)}
                    aria-pressed={n === selected}
                  >
                    {n.name}
                    <span />
                    {n.pct === undefined ? "Not configured" : `${n.pct}%`}
                  </button>
                ))}
              </div>
              <div className="stack">
                <h2>{selected.name}</h2>
                {selected.pct === undefined ? (
                  "Not configured"
                ) : (
                  <>
                    <strong>{selected.pct}%</strong>
                    <ProgressBar value={selected.pct} />
                  </>
                )}
                {selected.nodes?.map((n) => (
                  <button
                    key={n.name}
                    onClick={() =>
                      choose(n, [...path, selected.name, n.name].join(" / "))
                    }
                  >
                    {n.name}
                    <ChevronRight />
                  </button>
                ))}
                {!!selected.nodes?.length && (
                  <button
                    className="primary"
                    onClick={() =>
                      go("plans", { floor: String(selected.floor) })
                    }
                  >
                    Open Floor Plan <ArrowRight />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-4">
              {nodes.map((n) => (
                <button
                  className="location flat"
                  key={n.name}
                  onClick={() => enter(n)}
                >
                  <b>{n.name}</b>
                  <small>
                    {n.nodes?.length
                      ? `${n.nodes.length} ${["", "floors", "flats", "rooms"][path.length]}`
                      : ""}
                  </small>
                  <ProgressBar value={n.pct ?? 0} />
                  <span>
                    {n.pct === undefined ? "Not configured" : `${n.pct}%`}
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {current.floor !== undefined && (
                <button
                  className="primary mt-4"
                  onClick={() => go("plans", { floor: String(current.floor) })}
                >
                  Open Floor Plan
                </button>
              )}
              {current.flat && (
                <button
                  className="primary mt-4"
                  onClick={() => go("plans", { flat: String(current.flat) })}
                >
                  Open Flat Plan
                </button>
              )}
            </div>
          )}
        </section>
      </div>
      {drawer && (
        <EditorDrawer
          title={`Configure Floors · ${current.name}`}
          action="Save Changes"
          close={() => open(false)}
          submit={() => save({ ...counts, [current.name]: draft })}
        >
          <label>
            Number of levels including ground
            <input
              type="number"
              min={current.name === "Wing 2" ? 3 : 1}
              max={50}
              required
              value={draft || ""}
              onChange={(e) => setDraft(Number(e.target.value))}
            />
          </label>
          <h2>Preview</h2>
          {Array.from({ length: Math.max(0, Math.min(50, draft)) }, (_, i) => (
            <div className="box p-2 text-center" key={i}>
              {floorName(draft - i - 1)}
            </div>
          ))}
        </EditorDrawer>
      )}
    </>
  );
}
