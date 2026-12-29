import { useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Plus,
  SlidersHorizontal,
  List,
  LayoutGrid,
  TriangleAlert,
  X,
  Building2,
  DoorOpen,
  Users,
  ChartNoAxesCombined,
  MapPin,
} from "lucide-react";
import { toast } from "sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { wings, statuses, colors, type Site, type Navigate } from "./data";
import {
  EditorDrawer,
  Field,
  More,
  ConfirmAction,
  ProgressBar,
  SearchBox,
  StatusBadge,
  WorkspaceHeader,
  WorkspaceTabs,
  text,
} from "./ui";

function SiteForm({
  site,
  save,
  close,
}: {
  site?: Site;
  save: (s: Site) => void;
  close: () => void;
}) {
  const [cover, setCover] = useState(site?.cover ?? "");
  return (
    <EditorDrawer
      title={site ? "Edit site" : "New Site"}
      action={site ? "Save changes" : "Create Site"}
      close={close}
      submit={(f) =>
        save({
          cover,
          ...Object.fromEntries(
            [
              "code",
              "name",
              "status",
              "work",
              "service",
              "address",
              "notes",
            ].map((k) => [k, text(f, k)]),
          ),
        } as Site)
      }
    >
      <Field name="code" label="Site code" value={site?.code} required />
      <Field name="name" label="Site name" value={site?.name} required />
      <label>
        Status
        <select name="status" defaultValue={site?.status}>
          <option>Active</option>
          <option>Planned</option>
          <option>Archived</option>
        </select>
      </label>
      <div className="pair">
        <label>
          Work type
          <select name="work" defaultValue={site?.work}>
            <option>BLD</option>
            <option>Infrastructure</option>
          </select>
        </label>
        <label>
          Service
          <select name="service" defaultValue={site?.service}>
            <option>PMC</option>
            <option>Supervision</option>
          </select>
        </label>
      </div>
      <details>
        <summary>Location & Address</summary>
        <Field
          name="address"
          label="Address, city and state"
          value={site?.address}
        />
      </details>
      <details>
        <summary>Site cover image</summary>
        <input
          aria-label="Site cover image"
          type="file"
          accept="image/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setCover(URL.createObjectURL(file));
          }}
        />
        {cover && (
          <div className="cover" style={{ backgroundImage: `url(${cover})` }} />
        )}
      </details>
      <details>
        <summary>Additional information</summary>
        <textarea
          name="notes"
          aria-label="Description"
          placeholder="Site description"
          defaultValue={site?.notes}
        />
      </details>
    </EditorDrawer>
  );
}
function Cover({ site }: { site: Site }) {
  return (
    <div
      className="cover"
      style={site.cover ? { backgroundImage: `url(${site.cover})` } : undefined}
    >
      {!site.cover && <Building2 />}
    </div>
  );
}
export function Sites({
  sites,
  setSites,
  go,
}: {
  sites: Site[];
  setSites: (s: Site[]) => void;
  go: Navigate;
}) {
  const [q, setQ] = useState(""),
    [grid, setGrid] = useState(false),
    [edit, setEdit] = useState<number>(),
    [archive, setArchive] = useState<Site>();
  const [filters, setFilters] = useState({ status: "", work: "", service: "" });
  const results = sites.filter(
    (s) =>
      `${s.name} ${s.code}`.toLowerCase().includes(q.toLowerCase()) &&
      Object.entries(filters).every(([k, v]) => !v || s[k as keyof Site] === v),
  );
  return (
    <>
      <WorkspaceHeader
        title="Progress App"
        meta="Manage sites and monitor construction progress."
      >
        <button className="primary" onClick={() => setEdit(-1)}>
          <Plus />
          New Site
        </button>
      </WorkspaceHeader>
      <div className="between my-5">
        <div className="row">
          <SearchBox value={q} set={setQ} placeholder="Search sites..." />
          <Popover>
            <PopoverTrigger>
              <SlidersHorizontal /> Filters
            </PopoverTrigger>
            <PopoverContent className="prw fields">
              {(["status", "work", "service"] as const).map((k) => (
                <label key={k} className="capitalize">
                  {k}
                  <select
                    value={filters[k]}
                    onChange={(e) =>
                      setFilters({ ...filters, [k]: e.target.value })
                    }
                  >
                    <option value="">All</option>
                    {(k === "status"
                      ? ["Active", "Planned", "Archived"]
                      : k === "work"
                        ? ["BLD", "Infrastructure"]
                        : ["PMC", "Supervision"]
                    ).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              ))}
            </PopoverContent>
          </Popover>
          {Object.entries(filters).map(
            ([k, v]) =>
              v && (
                <button
                  key={k}
                  onClick={() => setFilters({ ...filters, [k]: "" })}
                >
                  {v}
                  <X />
                </button>
              ),
          )}
        </div>
        <div className="segments">
          <button aria-pressed={!grid} onClick={() => setGrid(false)}>
            <List /> List
          </button>
          <button aria-pressed={grid} onClick={() => setGrid(true)}>
            <LayoutGrid /> Grid
          </button>
        </div>
      </div>
      <div className={grid ? "sitegrid" : "box"}>
        {!grid && (
          <div className="sitehead">
            <span>Site</span>
            <span>Work / Service</span>
            <span>Progress</span>
            <span>Team</span>
            <span>Status</span>
          </div>
        )}
        {results.map((s) => {
          const i = sites.indexOf(s);
          return (
            <div className="siteitem" key={i}>
              <button
                className="flat sitebody"
                onClick={() => go("overview", { site: String(i) })}
              >
                <span className="row">
                  <Cover site={s} />
                  <span>
                    <b>{s.name}</b>
                    <small>Site {s.code}</small>
                  </span>
                </span>
                <span>
                  {s.work} · {s.service}
                </span>
                <span className="row">
                  <ProgressBar value={i ? 0 : 66} />
                  {i ? 0 : 66}%
                </span>
                <span>{i ? 0 : 4} staff</span>
                <StatusBadge value={s.status as "Active"} />
              </button>
              <More
                items={{
                  Edit: () => setEdit(i),
                  [s.status === "Archived" ? "Restore" : "Archive"]: () =>
                    setArchive(s),
                }}
              />
            </div>
          );
        })}
        {!results.length && <div className="pad">No matching sites.</div>}
      </div>
      {edit !== undefined && (
        <SiteForm
          site={sites[edit]}
          close={() => setEdit(undefined)}
          save={(s) => {
            setSites(
              edit === -1
                ? [...sites, s]
                : sites.map((v, i) => (i === edit ? s : v)),
            );
            toast("Site saved in preview");
          }}
        />
      )}
      {archive && (
        <ConfirmAction
          danger
          title={archive.name}
          action={archive.status === "Archived" ? "Restore" : "Archive"}
          close={() => setArchive(undefined)}
          submit={() =>
            setSites(
              sites.map((s) =>
                s === archive
                  ? {
                      ...s,
                      status: s.status === "Archived" ? "Active" : "Archived",
                    }
                  : s,
              ),
            )
          }
        >
          Change this site’s status in the local preview?
        </ConfirmAction>
      )}
    </>
  );
}

function SiteMap({ go }: { go: Navigate }) {
  return (
    <svg
      viewBox="0 0 640 262"
      className="masterplan"
      aria-label="Orchid Harmony site plan"
    >
      <defs>
        <pattern id="bays" width="18" height="12" patternUnits="userSpaceOnUse">
          <path
            d="M0 0H18V12H0Z"
            fill="none"
            stroke="#91a4b1"
            strokeWidth=".7"
          />
        </pattern>
      </defs>
      <rect
        x="14"
        y="9"
        width="612"
        height="244"
        rx="19"
        stroke="#bccab9"
        fill="#e6efe4"
      />
      <rect
        x="114"
        y="68"
        width="412"
        height="126"
        rx="30"
        stroke="#fff"
        strokeWidth="30"
        fill="none"
      />
      <rect
        x="114"
        y="68"
        width="412"
        height="126"
        rx="30"
        stroke="#adbabb"
        strokeDasharray="7 6"
        fill="none"
      />
      {[0, 1].map((r) => (
        <g key={r}>
          {Array.from({ length: 16 }, (_, i) => (
            <circle
              key={i}
              cx={160 + i * 21}
              cy={r ? 162 : 100}
              r={i % 3 ? 6 : 8}
              fill="#b4d1ad"
              stroke="#9bbc99"
            />
          ))}
        </g>
      ))}
      <rect
        x="245"
        y="115"
        width="150"
        height="30"
        rx="15"
        fill="#badce7"
        stroke="white"
        strokeWidth="4"
      />
      {[
        [39, 88],
        [144, 18],
        [276, 18],
        [408, 18],
        [515, 88],
        [408, 175],
        [276, 175],
        [144, 175],
      ].map(([x, y], i) => (
        <g
          key={i}
          transform={`translate(${x} ${y})`}
          role="button"
          tabIndex={0}
          onClick={() => go("structure", { wing: wings[i] })}
          onKeyDown={(e) => {
            if (e.key === "Enter") go("structure", { wing: wings[i] });
          }}
        >
          <path
            d="M0 0H36V8H52V0H88V68H52V60H36V68H0Z"
            fill={i ? "#fff" : "#fff0cf"}
            stroke={i ? "#738897" : "#b45309"}
            strokeWidth="2"
          />
          <rect width="88" height="68" fill="url(#bays)" />
          <rect
            x="3"
            y="18"
            width="82"
            height="31"
            rx="6"
            fill={i ? "white" : "#b45309"}
          />
          <text
            x="44"
            y="39"
            fontSize="15"
            fontWeight="600"
            textAnchor="middle"
            fill={i ? "#334155" : "white"}
          >
            {wings[i]}
          </text>
        </g>
      ))}
      <path d="M597 25l-9 26 9-6 9 6Z" fill="#475569" />
      <text x="592" y="68" fontSize="14">
        N
      </text>
    </svg>
  );
}
export function Overview({
  site,
  go,
  update,
  sample,
  counts,
}: {
  site: Site;
  go: Navigate;
  update: (s: Site) => void;
  sample: boolean;
  counts: Record<string, number>;
}) {
  const [tab, set] = useState("Overview"),
    [attention, show] = useState(true),
    [edit, setEdit] = useState(false);
  const kpis = [
    ["66%", "Complete", ChartNoAxesCombined],
    ["8", "Wings", Building2],
    ["96", "Rooms", DoorOpen],
    ["4", "Staff", Users],
  ] as const;
  return (
    <>
      <WorkspaceHeader
        path={[
          <button key="sites" onClick={() => go("sites")}>
            Sites
          </button>,
          site.name,
        ]}
        title={
          <>
            {site.name} <small>Site {site.code}</small>
          </>
        }
        meta={
          <>
            <StatusBadge value={site.status as "Active"} /> {site.work} ·{" "}
            {site.service}
          </>
        }
      >
        <button onClick={() => setEdit(true)}>Settings</button>
        <More
          items={{
            "Edit site": () => setEdit(true),
            "All sites": () => go("sites"),
          }}
        />
      </WorkspaceHeader>
      {edit && (
        <SiteForm site={site} save={update} close={() => setEdit(false)} />
      )}
      {!sample ? (
        <section className="box pad">
          Site created · No wings configured yet. {site.address}
        </section>
      ) : (
        <>
          <WorkspaceTabs
            tabs={[
              "Overview",
              "Structure",
              "Plans & Zones",
              "BOQ & Reports",
              "Photos (0)",
              "Team",
            ]}
            current={tab}
            onChange={(t) =>
              t === "Structure"
                ? go("structure")
                : t === "Plans & Zones"
                  ? go("plans")
                  : set(t)
            }
          />
          {tab !== "Overview" ? (
            <section className="box pad">
              <h2>{tab}</h2>
              <p>
                {tab === "Team"
                  ? "4 staff assigned · Site engineering team"
                  : tab === "Photos (0)"
                    ? "No progress photos yet."
                    : "Quantity rollup and bill verification · Report preview"}
              </p>
            </section>
          ) : (
            <>
              <div className="stats">
                {kpis.map(([n, label, Icon]) => (
                  <div className="box row" key={label}>
                    <span>
                      <Icon />
                    </span>
                    <div>
                      <strong>{n}</strong>
                      <small>{label}</small>
                    </div>
                  </div>
                ))}
              </div>
              <div className="overview">
                <section className="box">
                  <div className="between pad">
                    <h2>
                      <MapPin /> Site Plan
                    </h2>
                    <button className="link" onClick={() => go("plans")}>
                      Open full plan <ArrowRight />
                    </button>
                  </div>
                  <SiteMap go={go} />
                </section>
                <div className="stack">
                  <section className="box pad">
                    <h2>Work Status</h2>
                    <div className="distribution">
                      {statuses.map((s, i) => (
                        <span
                          key={s}
                          style={{
                            background: colors[s],
                            flex: [129, 26, 1, 39][i],
                          }}
                        />
                      ))}
                    </div>
                    {statuses.map((s, i) => (
                      <div className="between py-1" key={s}>
                        <span className="row">
                          <i style={{ background: colors[s] }} />
                          {s}
                        </span>
                        <b>{[129, 26, 1, 39][i]}</b>
                      </div>
                    ))}
                  </section>
                  {attention && !counts["Wing 4"] && (
                    <section className="box attention">
                      <div className="between">
                        <h2>
                          <TriangleAlert /> Needs Attention
                        </h2>
                        <button
                          className="icon"
                          aria-label="Dismiss"
                          onClick={() => show(false)}
                        >
                          <X />
                        </button>
                      </div>
                      <p>Wing 4 · Floors not configured</p>
                      <button
                        className="link"
                        onClick={() =>
                          go("structure", { wing: "Wing 4", setup: "1" })
                        }
                      >
                        View setup <ArrowRight />
                      </button>
                    </section>
                  )}
                </div>
              </div>
              <section className="box pad">
                <div className="between">
                  <h2>Wing Progress</h2>
                  <button className="link" onClick={() => go("structure")}>
                    View all wings <ArrowRight />
                  </button>
                </div>
                <div className="wingstrip">
                  {wings.map((w, i) => (
                    <button
                      key={w}
                      className="flat"
                      onClick={() => go("structure", { wing: w })}
                    >
                      {w}
                      <small>
                        {i ? (counts[w] ? "0%" : "Not set up") : "65.6%"}
                      </small>
                      <ProgressBar value={i ? 0 : 65.6} />
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}
