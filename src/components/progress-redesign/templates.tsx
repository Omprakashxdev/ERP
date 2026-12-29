import { useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Plus,
  X,
  Info,
  Pencil,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { toast } from "sonner";
import { rooms, flats, floorName, template } from "./data";
import {
  WorkspaceHeader,
  WorkspaceTabs,
  StatusBadge,
  SearchBox,
  More,
  EditorDrawer,
  Field,
  text,
} from "./ui";

const assignments = flats
  .flatMap((n) =>
    rooms.map((room) => ({
      room,
      wing: "Wing 2",
      floor: floorName(Math.floor(n / 100)),
      flat: `Flat ${n}`,
    })),
  )
  .slice(1);
function Assigned() {
  const [q, search] = useState(""),
    [filters, set] = useState({ wing: "", floor: "", flat: "" }),
    [page, pick] = useState(1);
  const matches = assignments.filter(
    (a) =>
      Object.values(a).join(" ").toLowerCase().includes(q.toLowerCase()) &&
      Object.entries(filters).every(
        ([k, v]) => !v || a[k as keyof typeof a] === v,
      ),
  );
  const pages = Math.ceil(matches.length / 20),
    offset = (page - 1) * 20;
  return (
    <div className="box">
      <div className="row pad">
        <SearchBox
          placeholder="Search rooms..."
          value={q}
          set={(s) => {
            search(s);
            pick(1);
          }}
        />
        {(["wing", "floor", "flat"] as const).map((k) => (
          <select
            key={k}
            aria-label={k}
            value={filters[k]}
            onChange={(e) => {
              set({ ...filters, [k]: e.target.value });
              pick(1);
            }}
          >
            <option value="">All {k}s</option>
            {Array.from(new Set(assignments.map((a) => a[k]))).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ))}
      </div>
      <div className="assigned">
        <table>
          <thead>
            <tr>
              <th>Room</th>
              <th>Location</th>
              <th>Snapshot</th>
              <th>Assigned</th>
            </tr>
          </thead>
          <tbody>
            {matches.slice(offset, offset + 20).map((a) => (
              <tr key={a.flat + a.room}>
                <td>{a.room}</td>
                <td>
                  {a.wing} / {a.floor} / {a.flat}
                </td>
                <td>v1</td>
                <td>28 Dec 2026</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="between pad">
        <small>
          {matches.length
            ? `Showing ${offset + 1}–${Math.min(offset + 20, matches.length)} of ${matches.length}`
            : "No matching rooms"}
        </small>
        <div className="row">
          <button
            aria-label="Previous page"
            disabled={page === 1}
            onClick={() => pick(page - 1)}
          >
            <ChevronLeft />
          </button>
          {Array.from({ length: pages }, (_, i) => (
            <button
              className={page === i + 1 ? "primary" : ""}
              key={i}
              onClick={() => pick(i + 1)}
            >
              {i + 1}
            </button>
          ))}
          <button
            aria-label="Next page"
            disabled={page >= pages}
            onClick={() => pick(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}
export default function Templates({
  activities,
  setActivities,
  name,
  setName,
}: {
  activities: typeof template;
  setActivities: (a: typeof template) => void;
  name: string;
  setName: (n: string) => void;
}) {
  const [draft, set] = useState(activities),
    [active, pick] = useState(0),
    [tab, select] = useState("Activities & Steps"),
    [form, open] = useState("");
  const current = draft[active],
    steps = current.steps;
  function update(next: string[]) {
    set(draft.map((a, i) => (i === active ? { ...a, steps: next } : a)));
  }
  function move(i: number, j: number) {
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  }
  const warning = (
    <div className="notice">
      <Info /> Changes apply to future room assignments. Existing room
      checklists remain unchanged.
    </div>
  );
  return (
    <>
      <WorkspaceHeader
        path={["Progress App", "Checklist Templates"]}
        title={name}
        meta={
          <>
            <StatusBadge value="Active" /> Version 1 · {draft.length} activities
            · {draft.reduce((n, a) => n + a.steps.length, 0)} steps · 95
            assigned rooms
          </>
        }
      >
        <button onClick={() => open("Edit template")}>
          <Pencil />
          Edit
        </button>
        <More
          items={{
            "Assigned rooms": () => select("Assigned Rooms 95"),
            "Template settings": () => select("Settings"),
          }}
        />
      </WorkspaceHeader>
      <WorkspaceTabs
        tabs={["Activities & Steps", "Assigned Rooms 95", "Settings"]}
        current={tab}
        onChange={select}
      />
      {tab === "Assigned Rooms 95" ? (
        <Assigned />
      ) : tab === "Settings" ? (
        <section className="box pad stack">
          <h2>Template settings</h2>
          {warning}
          <button onClick={() => open("Edit template")}>
            Edit template name
          </button>
        </section>
      ) : (
        <div className="template box">
          <section>
            <h2>Activities</h2>
            {draft.map((a, i) => (
              <button
                className="flat"
                aria-pressed={active === i}
                key={i}
                onClick={() => pick(i)}
              >
                {a.name}
                <small>{a.steps.length} steps</small>
              </button>
            ))}
            <button className="link" onClick={() => open("Add activity")}>
              <Plus />
              Add activity
            </button>
          </section>
          <section className="stepedit">
            <h2>{current.name}</h2>
            {warning}
            <small className="mt-5 mb-2">Sub-checklist steps</small>
            {steps.map((s, i) => (
              <div className="step" key={i}>
                <small>{i + 1}.</small>
                <input
                  aria-label={`Step ${i + 1}`}
                  maxLength={160}
                  value={s}
                  onChange={(e) =>
                    update(steps.map((v, j) => (i === j ? e.target.value : v)))
                  }
                />
                <button
                  className="icon"
                  disabled={!i}
                  aria-label={`Move step ${i + 1} up`}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  className="icon"
                  disabled={i === steps.length - 1}
                  aria-label={`Move step ${i + 1} down`}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown />
                </button>
                <button
                  className="icon"
                  disabled={steps.length === 1}
                  aria-label={`Remove step ${i + 1}`}
                  onClick={() => update(steps.filter((_, j) => j !== i))}
                >
                  <X />
                </button>
              </div>
            ))}
            <button
              className="link"
              disabled={steps.length >= 40}
              onClick={() => update([...steps, ""])}
            >
              <Plus /> Add step
            </button>
            <footer>
              <button
                onClick={() => {
                  set(activities);
                  pick(0);
                }}
              >
                Cancel
              </button>
              <button
                className="primary"
                onClick={() => {
                  const invalid = draft.findIndex((a) =>
                    a.steps.some((s) => !s.trim()),
                  );
                  if (invalid >= 0) {
                    pick(invalid);
                    toast.error("Fill or remove empty steps.");
                    return;
                  }
                  setActivities(draft);
                  toast.success("Template changes saved in preview");
                }}
              >
                Save Changes
              </button>
            </footer>
          </section>
        </div>
      )}
      {form && (
        <EditorDrawer
          title={form}
          action={form === "Add activity" ? "Add activity" : "Save changes"}
          close={() => open("")}
          submit={(f) => {
            const v = text(f, "name");
            if (form === "Add activity") {
              set([...draft, { name: v, steps: [""] }]);
              pick(draft.length);
            } else setName(v);
          }}
        >
          <Field
            name="name"
            label="Name"
            value={form === "Add activity" ? "" : name}
            required
          />
        </EditorDrawer>
      )}
    </>
  );
}
