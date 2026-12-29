import { useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Plus,
  Pause,
} from "lucide-react";
import { toast } from "sonner";
import {
  rooms,
  flats,
  floorName,
  roomKey,
  template,
  type Work,
  type Navigate,
} from "./data";
import {
  WorkspaceHeader,
  WorkspaceTabs,
  ProgressBar,
  StatusBadge,
  More,
  EditorDrawer,
  ConfirmAction,
  Field,
  text,
} from "./ui";

export default function Checklist({
  go,
  work,
  setWork,
  activities,
  history,
  setHistory,
}: {
  go: Navigate;
  work: Record<string, Work[]>;
  setWork: (w: Record<string, Work[]>) => void;
  activities: typeof template;
  history: Record<string, string[]>;
  setHistory: (h: Record<string, string[]>) => void;
}) {
  const params = useSearchParams();
  const room = rooms.find((r) => r === params.get("room")) ?? "Hall";
  const [tab, setTab] = useState("Activities"),
    [expanded, expand] = useState(1),
    [dialog, show] = useState(""),
    [hold, select] = useState(0),
    [archived, toggle] = useState(false);
  const num = flats.find((n) => `Flat ${n}` === params.get("flat")) ?? 31;
  const flat = `Flat ${num}`,
    key = roomKey(flat, room);
  const items = work[key],
    events = history[key] ?? [];
  const save = (next: Work[], event: string) => {
    setWork({ ...work, [key]: next });
    setHistory({ ...history, [key]: [event, ...events] });
  };
  const done = items.filter((w) => w.status === "Completed").length,
    pct = Math.round((done / items.length) * 100);
  const close = () => show("");
  const today = () =>
    new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  function change(i: number, patch: Partial<Work>, message: string) {
    const updated = { ...items[i], ...patch };
    save(
      items.map((w, j) => (j === i ? updated : w)),
      `${updated.name} · ${message} · ${today()}`,
    );
  }
  function tick(i: number, j: number) {
    const w = items[i];
    const ticks = w.ticks.map((v, k) => (k === j ? !v : v));
    const complete = ticks.every(Boolean);
    change(
      i,
      { ticks, status: complete ? "Completed" : "Ongoing" },
      complete
        ? "Completed"
        : `${ticks[j] ? "Checked" : "Unchecked"} · ${w.steps[j]}`,
    );
    if (complete) toast.success(`${w.name} completed · 100%`);
  }
  return (
    <>
      <WorkspaceHeader
        title={room}
        path={[
          <button key="site" onClick={() => go("overview")}>
            Orchid Harmony
          </button>,
          <button key="wing" onClick={() => go("structure")}>
            Wing 2
          </button>,
          floorName(Math.floor(num / 100)),
          <button key="flat" onClick={() => go("plans", { flat: String(num) })}>
            {flat}
          </button>,
          room,
        ]}
        meta={
          <>
            {done} of {items.length} activities completed · <b>{pct}%</b>
            <ProgressBar value={pct} />
          </>
        }
      >
        <button className="primary" onClick={() => show("Add Work Item")}>
          <Plus /> Add Work Item
        </button>
        <More
          label="Checklist actions"
          items={{
            "Copy checklist": () => show("Copy checklist"),
            "Replace checklist": () => show("Replace checklist"),
            [archived ? "Hide archived" : "Show archived (3)"]: () =>
              toggle(!archived),
          }}
        />
      </WorkspaceHeader>
      <WorkspaceTabs
        tabs={[`Activities ${items.length}`, "Photos 0", "History"]}
        current={tab === "Activities" ? `Activities ${items.length}` : tab}
        onChange={(v) => setTab(v.split(" ")[0])}
      />
      {tab !== "Activities" ? (
        <section className="box pad">
          {tab === "Photos"
            ? "No photos uploaded for this room."
            : events.length
              ? events.map((e, i) => (
                  <p key={i} className="py-3">
                    {e}
                  </p>
                ))
              : "No activity yet."}
        </section>
      ) : (
        <section className="box work">
          <div className="workrow columns-head">
            <span>Activity</span>
            <span>BOQ</span>
            <span>Steps</span>
            <span>Status</span>
            <span>Action</span>
          </div>
          {items.map((w, i) => {
            const n = w.ticks.filter(Boolean).length,
              open = expanded === i,
              paused = w.status === "On Hold",
              idle = w.status === "No Work",
              canTick = !idle && !paused;
            return (
              <div key={i} className="line">
                <div className="workrow">
                  <button
                    className="flat"
                    aria-expanded={open}
                    onClick={() => expand(open ? -1 : i)}
                  >
                    {open ? <ChevronDown /> : <ChevronRight />}
                    <b>{w.name}</b>
                  </button>
                  <span>{w.boq}</span>
                  <button
                    className="flat"
                    onClick={() => expand(open ? -1 : i)}
                  >
                    {n}/{w.steps.length}
                    <ProgressBar value={(n / w.steps.length) * 100} />
                  </button>
                  <StatusBadge value={w.status} />
                  <div className="row">
                    {!canTick && (
                      <button
                        className={paused ? "primary" : ""}
                        onClick={() => {
                          change(
                            i,
                            {
                              status: "Ongoing",
                              started: w.started || today(),
                              reason: "",
                            },
                            paused ? "Resumed" : "Started",
                          );
                          expand(i);
                        }}
                      >
                        {paused ? "Resume" : "Start"}
                        <ArrowRight />
                      </button>
                    )}
                    <More
                      label={`${w.name} actions`}
                      items={{
                        [open ? "Collapse steps" : "View steps"]: () =>
                          expand(open ? -1 : i),
                        ...(w.status === "Ongoing" || idle
                          ? {
                              Hold: () => {
                                select(i);
                                show("Hold");
                              },
                            }
                          : {}),
                      }}
                    />
                  </div>
                </div>
                {paused && (
                  <small className="reason">
                    <Pause />
                    {w.reason}
                  </small>
                )}
                {open && (
                  <div className="checks">
                    <div className="between">
                      <b>
                        Sub-checklist · {Math.round((n / w.steps.length) * 100)}
                        %
                      </b>
                      <small>
                        {w.started && `Started ${w.started} · `}
                        {canTick
                          ? "Ticks save automatically"
                          : paused
                            ? "Resume to update"
                            : "Start to update"}
                      </small>
                    </div>
                    {w.steps.map((s, j) => (
                      <label key={j}>
                        <input
                          type="checkbox"
                          checked={w.ticks[j]}
                          disabled={!canTick}
                          onChange={() => tick(i, j)}
                        />
                        {s}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {archived && (
            <div className="pad">
              <h2>Archived · Excluded from progress</h2>
              {["QA brickwork", "QA plastering", "QA electrical conduit"].map(
                (n) => (
                  <p className="py-2" key={n}>
                    {n}
                  </p>
                ),
              )}
            </div>
          )}
        </section>
      )}
      {dialog === "Hold" && (
        <ConfirmAction
          title={`Put ${items[hold].name} on Hold?`}
          action="Yes, Put On Hold"
          danger
          close={close}
          submit={(f) => {
            change(
              hold,
              {
                status: "On Hold",
                reason: text(f, "reason") || "Awaiting resumption",
              },
              "On hold",
            );
            expand(-1);
          }}
        >
          Your {items[hold].ticks.filter(Boolean).length} completed steps will
          stay saved. You can resume anytime.
          <Field name="reason" label="Reason (optional)" />
        </ConfirmAction>
      )}
      {dialog === "Add Work Item" && (
        <EditorDrawer
          title={dialog}
          action="Add item"
          close={close}
          submit={(f) => {
            const steps = (text(f, "steps") || "Verify work")
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean);
            save(
              [
                ...items,
                {
                  name: text(f, "name"),
                  boq: text(f, "qty") + " " + text(f, "unit"),
                  steps,
                  ticks: steps.map(() => false),
                  status: "No Work",
                  started: "",
                  reason: "",
                },
              ],
              "Added " + text(f, "name"),
            );
            expand(items.length);
            setTab("Activities");
          }}
        >
          <Field name="name" label="Work item" required />
          <label>
            Quantity
            <input type="number" min="0.01" step="0.01" name="qty" required />
          </label>
          <label>
            Unit
            <select name="unit">
              <option>SQM</option>
              <option>RMT</option>
              <option>NOS</option>
            </select>
          </label>
          <label>
            Steps (one per line)
            <textarea name="steps" required defaultValue="Verify work" />
          </label>
        </EditorDrawer>
      )}
      {dialog === "Copy checklist" && (
        <ConfirmAction
          title={dialog}
          action="Copy"
          close={close}
          submit={(f) => {
            const dest = text(f, "dest");
            setWork({
              ...work,
              [roomKey(flat, dest)]: items.map((w) => ({
                ...w,
                status: "No Work",
                ticks: w.steps.map(() => false),
                reason: "",
                started: "",
              })),
            });
            toast(`Copied to ${dest} for this preview`);
          }}
        >
          <label>
            Replace the target checklist without copying progress
            <select name="dest">
              {rooms
                .filter((r) => r !== room)
                .map((r) => (
                  <option key={r}>{r}</option>
                ))}
            </select>
          </label>
        </ConfirmAction>
      )}
      {dialog === "Replace checklist" && (
        <ConfirmAction
          danger
          title={dialog}
          action="Replace"
          close={close}
          submit={() => {
            save(
              activities.map((a) => ({
                ...a,
                status: "No Work",
                ticks: a.steps.map(() => false),
                boq: "—",
                reason: "",
                started: "",
              })),
              "Replaced checklist",
            );
            expand(-1);
          }}
        >
          Replace this room’s mock progress with the current template? All steps
          will start unchecked.
        </ConfirmAction>
      )}
    </>
  );
}
