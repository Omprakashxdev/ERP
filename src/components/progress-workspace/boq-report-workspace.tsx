"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  Receipt,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  exportQuantityRollup,
  getQuantityLedger,
  type SerializedLedgerRow,
} from "@/lib/actions/progress-quantity";
import {
  rollupBy,
  STATUS_LABELS,
  summarizeItems,
  filterRows,
  unitOptions,
  type ItemSummary,
  type QtyFilters,
  type QtyLedgerRow,
  type RollupLevel,
} from "@/lib/progress-quantity-rollup";
import { ProgressBar, SearchBox, StatusBadge } from "./ui";

type Scope =
  | { siteId: string }
  | { wingId: string }
  | { floorId: string }
  | { flatId: string };
type View = "summary" | RollupLevel;

const VIEW_LABELS: Record<View, string> = {
  summary: "Summary",
  wing: "Wing-wise",
  floor: "Floor-wise",
  flat: "Flat-wise",
  room: "Room-wise",
};

const TH = "px-4 py-2.5";
const THN = "px-4 py-2.5 text-right";
const TD = "px-4 py-3";
const TDN = "px-4 py-3 text-right tabular-nums";

const fmt = (n: number) =>
  n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const fmtDate = (d: Date | null) =>
  d
    ? d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : "—";

const INPUT_CLS =
  "h-9 rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-zinc-800";

/**
 * Unified BOQ & Reports workspace — the exact existing bill-check math
 * (`getQuantityLedger` / `summarizeItems` / `rollupBy` / `exportQuantityRollup`)
 * inside the shared workspace chrome: scope badge, segmented grouping,
 * search/unit/date filter strip, and a single Export menu. Quantities stay
 * grouped by item+unit so unlike units (SQM / RMT / NOS) are never summed.
 */
export function BOQReportWorkspace({
  scope,
  scopeLabel,
  views,
  title,
}: {
  scope: Scope;
  /** e.g. "Orchid Harmony" / "Wing 2" — shown as the scope badge. */
  scopeLabel: string;
  /** Breakdowns below this scope (site: wing..room, flat: room only). */
  views: RollupLevel[];
  /** Export filename / workbook title. */
  title: string;
}) {
  const [rows, setRows] = useState<QtyLedgerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("summary");
  const [search, setSearch] = useState("");
  const [unit, setUnit] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, startExport] = useTransition();
  const scopeKey = JSON.stringify(scope);

  useEffect(() => {
    let alive = true;
    getQuantityLedger(JSON.parse(scopeKey) as Scope).then((res) => {
      if (!alive) return;
      if (res.success && res.data) {
        setRows(
          res.data.map((r: SerializedLedgerRow) => ({
            ...r,
            startDate: r.startDate ? new Date(r.startDate) : null,
            endDate: r.endDate ? new Date(r.endDate) : null,
          }))
        );
      } else {
        setError(res.error ?? "Could not load quantities.");
      }
    });
    return () => {
      alive = false;
    };
  }, [scopeKey]);

  const filters: QtyFilters = {
    search: search || null,
    unit: unit || null,
    from: from || null,
    to: to || null,
  };
  const filtersActive = Boolean(search || unit || from || to);
  const summary = useMemo(
    () => (rows ? summarizeItems(rows, filters) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, search, unit, from, to]
  );
  const units = useMemo(() => (rows ? unitOptions(rows) : []), [rows]);
  const unmeasuredRooms = useMemo(() => {
    if (!rows) return 0;
    return new Set(
      filterRows(rows, filters)
        .filter((r) => r.quantity === null)
        .map((r) => r.roomId)
    ).size;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, unit]);

  const doExport = (format: "xlsx" | "csv") => {
    setExportOpen(false);
    startExport(async () => {
      const res = await exportQuantityRollup({
        scope,
        format,
        filters,
        title,
      });
      if (!res.success || !res.data) {
        toast.error(res.error ?? "Export failed.");
        return;
      }
      let blob: Blob;
      if (res.data.isBase64) {
        const bin = atob(res.data.content);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        blob = new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
      } else {
        const csv = res.data.content.startsWith("\uFEFF")
          ? res.data.content
          : `\uFEFF${res.data.content}`;
        blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.data.filename;
      a.click();
      URL.revokeObjectURL(url);
    });
  };

  const rangeLabel =
    from || to
      ? `Completed between ${from || "start"} and ${to || "today"}`
      : null;

  return (
    <section
      id="bill-check"
      className="rounded-xl border border-zinc-200 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-800">
            <Receipt className="h-4 w-4" aria-hidden /> BOQ &amp; Reports
          </h2>
          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-600">
            Scope: {scopeLabel}
          </span>
        </div>
        <Popover open={exportOpen} onOpenChange={setExportOpen}>
          <PopoverTrigger
            className="pw-btn-primary"
            disabled={exporting || !rows}
          >
            <Download /> Export ▾
          </PopoverTrigger>
          <PopoverContent align="end" className="pw-menu">
            <button type="button" onClick={() => doExport("xlsx")}>
              <FileSpreadsheet /> Export Excel (.xlsx)
            </button>
            <button type="button" onClick={() => doExport("csv")}>
              <Download /> Export CSV
            </button>
          </PopoverContent>
        </Popover>
      </div>

      <div className="pw-toolbar border-b border-zinc-100 px-4 py-3">
        <div className="pw-seg" role="tablist" aria-label="Breakdown">
          {(["summary", ...views] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              className={view === v ? "on" : ""}
              onClick={() => setView(v)}
            >
              {VIEW_LABELS[v]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Search work item..."
            width={190}
          />
          <select
            className={INPUT_CLS}
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            aria-label="Filter by unit"
          >
            <option value="">All Units</option>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          <input
            type="date"
            className={INPUT_CLS}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            aria-label="Completed from"
          />
          <input
            type="date"
            className={INPUT_CLS}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            aria-label="Completed to"
          />
          {filtersActive && (
            <button
              type="button"
              className="pw-link-btn"
              onClick={() => {
                setSearch("");
                setUnit("");
                setFrom("");
                setTo("");
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {rangeLabel && (
        <p className="mx-4 mt-3 rounded-md bg-sky-50 px-3 py-2 text-sm font-medium text-sky-900">
          {rangeLabel} — &quot;Completed&quot; counts only work finished in this
          period.
        </p>
      )}
      {unmeasuredRooms > 0 && (
        <p className="mx-4 mt-3 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          {unmeasuredRooms} {unmeasuredRooms === 1 ? "room has" : "rooms have"}{" "}
          no quantity set — fill these in before checking the bill.
        </p>
      )}

      <div className="p-4 pt-3">
        {error ? (
          <p className="pw-empty">{error}</p>
        ) : !rows ? (
          <p className="pw-empty">Loading quantities…</p>
        ) : rows.length === 0 ? (
          <p className="pw-empty">
            No work items yet. Add room checklists with quantities to see bill
            totals.
          </p>
        ) : view === "summary" ? (
          <ItemTable items={summary} />
        ) : view === "room" ? (
          <RoomLedger rows={filterRows(rows, filters)} />
        ) : (
          <div className="space-y-5">
            {rollupBy(rows, view, filters).map((g) => (
              <section key={g.key}>
                <h3 className="mb-1.5 text-sm font-semibold text-zinc-900">
                  {g.path ? (
                    <span className="font-normal text-zinc-500">
                      {g.path} ›{" "}
                    </span>
                  ) : null}
                  {g.label}
                  {g.unmeasuredCount > 0 && (
                    <em className="ml-2 text-xs font-medium not-italic text-amber-800">
                      ({g.unmeasuredCount} without quantity)
                    </em>
                  )}
                </h3>
                <ItemTable items={g.items} />
              </section>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function ItemTable({ items }: { items: ItemSummary[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-200 bg-zinc-50/60 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <th className={TH}>Item</th>
            <th className={THN}>Unit</th>
            <th className={THN}>Planned</th>
            <th className={THN}>Completed</th>
            <th className={THN}>Ongoing</th>
            <th className={THN}>On Hold</th>
            <th className={THN}>Not Started</th>
            <th className={THN}>Done %</th>
            <th className={THN}>Rooms Done</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.key} className="border-t border-zinc-100">
              <td className={`${TD} font-medium text-zinc-900`}>
                {i.itemName}
                {i.unmeasuredCount > 0 && (
                  <span className="block text-[11px] font-medium text-amber-800">
                    {i.unmeasuredRooms}{" "}
                    {i.unmeasuredRooms === 1 ? "room" : "rooms"} without
                    quantity
                  </span>
                )}
              </td>
              <td className={TDN}>{i.unit ?? "—"}</td>
              <td className={TDN}>{fmt(i.plannedQty)}</td>
              <td className={`${TDN} font-semibold text-zinc-900`}>
                {fmt(i.completedQty)}
              </td>
              <td className={TDN}>{fmt(i.ongoingQty)}</td>
              <td className={TDN}>{fmt(i.onHoldQty)}</td>
              <td className={TDN}>{fmt(i.notStartedQty)}</td>
              <td className={TDN}>
                <span className="inline-flex w-24 flex-col items-end gap-1">
                  <span className="font-semibold">
                    {i.completionPct === null
                      ? "—"
                      : `${i.completionPct.toFixed(1)}%`}
                  </span>
                  <ProgressBar value={i.completionPct} className="w-full" />
                </span>
              </td>
              <td className={TDN}>
                {i.completedRooms} / {i.totalRooms}
              </td>
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td
                colSpan={9}
                className="px-4 py-8 text-center text-sm text-zinc-500"
              >
                No items match the current filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function RoomLedger({ rows }: { rows: QtyLedgerRow[] }) {
  return (
    <div className="max-h-[560px] overflow-auto rounded-lg border border-zinc-200">
      <table className="w-full text-sm">
        <thead className="sticky top-0">
          <tr className="border-b border-zinc-200 bg-zinc-50/60 text-left text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            <th className={TH}>Room</th>
            <th className={TH}>Item</th>
            <th className={TH}>Status</th>
            <th className={TH}>Start</th>
            <th className={TH}>End</th>
            <th className={THN}>Quantity</th>
            <th className={THN}>QA Checks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.activityId} className="border-t border-zinc-100">
              <td className={TD}>
                <div className="font-medium text-zinc-900">{r.roomName}</div>
                <div className="text-[11px] text-zinc-500">
                  {r.wingName} › {r.floorName} › {r.flatName}
                </div>
              </td>
              <td className={TD}>{r.itemName}</td>
              <td className={TD}>
                <StatusBadge value={r.status} label={STATUS_LABELS[r.status]} />
              </td>
              <td className={`${TD} whitespace-nowrap`}>
                {fmtDate(r.startDate)}
              </td>
              <td className={`${TD} whitespace-nowrap`}>
                {fmtDate(r.endDate)}
              </td>
              <td className={`${TDN} whitespace-nowrap`}>
                {r.quantity === null ? (
                  <span className="font-medium text-amber-800">Not set</span>
                ) : (
                  `${fmt(r.quantity)}${r.unit ? ` ${r.unit}` : ""}`
                )}
              </td>
              <td className={TDN}>
                {r.checksTotal > 0 ? `${r.checksDone}/${r.checksTotal}` : "—"}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td
                colSpan={7}
                className="px-4 py-8 text-center text-sm text-zinc-500"
              >
                No rows match the current filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
