"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertTriangle, Download, FileSpreadsheet, Receipt } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  exportQuantityRollup,
  getQuantityLedger,
  type SerializedLedgerRow,
} from "@/lib/actions/progress-quantity";
import {
  itemOptions,
  rollupBy,
  STATUS_LABELS,
  summarizeItems,
  filterRows,
  type ItemSummary,
  type QtyFilters,
  type QtyLedgerRow,
  type RollupLevel,
} from "@/lib/progress-quantity-rollup";

type Scope = { siteId: string } | { wingId: string } | { floorId: string } | { flatId: string };
type View = "total" | RollupLevel;

const VIEW_LABELS: Record<View, string> = {
  total: "Project Total",
  wing: "Wing-wise",
  floor: "Floor-wise",
  flat: "Flat-wise",
  room: "Room-wise",
};

const fmt = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d: Date | null) =>
  d
    ? d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
    : "—";

const STATUS_PILL: Record<string, string> = {
  COMPLETED: "bg-emerald-100 text-emerald-900 border-emerald-300",
  IN_PROGRESS: "bg-amber-100 text-amber-900 border-amber-300",
  ON_HOLD: "bg-red-100 text-red-900 border-red-300",
  NOT_STARTED: "bg-zinc-100 text-zinc-800 border-zinc-300",
};

/**
 * Bill Verification / Quantity Summary — item-wise planned vs completed
 * quantities with drill-down (Project → Wing → Floor → Flat → Room), a
 * Work Item filter and an End-Date range for RA bills, plus Excel/CSV
 * exports. Grouping runs in the browser over the scope's ledger so
 * switching views is instant.
 */
export function QuantityRollupCard({
  scope,
  views,
  title,
}: {
  scope: Scope;
  /** Breakdowns offered at this level — "total" is always first. */
  views: RollupLevel[];
  /** Used in export file names and the workbook title. */
  title: string;
}) {
  const [rows, setRows] = useState<QtyLedgerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("total");
  const [itemKey, setItemKey] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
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

  const filters: QtyFilters = { itemKey: itemKey || null, from: from || null, to: to || null };
  const options = useMemo(() => (rows ? itemOptions(rows) : []), [rows]);
  const summary = useMemo(
    () => (rows ? summarizeItems(rows, filters) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, itemKey, from, to]
  );
  const unmeasuredRooms = useMemo(() => {
    if (!rows) return 0;
    return new Set(filterRows(rows, filters).filter((r) => r.quantity === null).map((r) => r.roomId)).size;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, itemKey]);

  const doExport = (format: "xlsx" | "csv") =>
    startExport(async () => {
      const res = await exportQuantityRollup({ scope, format, filters, title });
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
        // Server-action transport may strip the BOM — guarantee exactly one.
        const csv = res.data.content.startsWith("\uFEFF") ? res.data.content : `\uFEFF${res.data.content}`;
        blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.data.filename;
      a.click();
      URL.revokeObjectURL(url);
    });

  const rangeLabel = from || to ? `Completed between ${from || "start"} and ${to || "today"}` : null;

  return (
    <Card id="bill-check" className="shadow-sm scroll-mt-24">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2 text-base font-semibold text-zinc-900">
            <Receipt className="h-5 w-5" aria-hidden />
            Quantity Rollup (Bill Check)
          </CardTitle>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => doExport("xlsx")} disabled={exporting || !rows}>
              <FileSpreadsheet className="mr-1.5 h-4 w-4" />
              Export Excel (.xlsx)
            </Button>
            <Button size="sm" variant="outline" onClick={() => doExport("csv")} disabled={exporting || !rows}>
              <Download className="mr-1.5 h-4 w-4" />
              Export CSV
            </Button>
          </div>
        </div>
        <p className="text-[15px] text-zinc-600">
          Check the contractor&apos;s bill against quantities recorded on site.
        </p>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0 text-[15px]">
        {/* ── filters ── */}
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-52 flex-col gap-1">
            <span className="text-sm font-medium text-zinc-700">Work Item</span>
            <select
              value={itemKey}
              onChange={(e) => setItemKey(e.target.value)}
              className="h-10 rounded-md border border-zinc-300 bg-white px-3 text-[15px]"
            >
              <option value="">All Items</option>
              {options.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-zinc-700">Completed from</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-10 rounded-md border border-zinc-300 bg-white px-3 text-[15px]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-zinc-700">Completed to</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-10 rounded-md border border-zinc-300 bg-white px-3 text-[15px]"
            />
          </label>
          {(itemKey || from || to) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setItemKey("");
                setFrom("");
                setTo("");
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        {/* ── view toggle ── */}
        <div role="tablist" aria-label="Breakdown" className="flex flex-wrap gap-2">
          {(["total", ...views] as View[]).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`h-10 rounded-full border px-4 text-[15px] font-semibold transition-colors motion-reduce:transition-none ${
                view === v
                  ? "border-zinc-900 bg-zinc-900 text-white"
                  : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
              }`}
            >
              {VIEW_LABELS[v]}
            </button>
          ))}
        </div>

        {rangeLabel && (
          <p className="rounded-md bg-sky-50 px-3 py-2 text-sm font-medium text-sky-900">
            {rangeLabel} — &quot;Completed&quot; counts only work finished in this period.
          </p>
        )}
        {unmeasuredRooms > 0 && (
          <p className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 font-medium text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            {unmeasuredRooms} {unmeasuredRooms === 1 ? "room has" : "rooms have"} no quantity set —
            fill these in before checking the bill.
          </p>
        )}

        {error ? (
          <p className="text-red-700">{error}</p>
        ) : !rows ? (
          <p className="py-6 text-center text-zinc-500">Loading quantities…</p>
        ) : rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-200 py-8 text-center text-zinc-500">
            No work items yet. Add room checklists with quantities to see bill totals.
          </p>
        ) : view === "total" ? (
          <ItemTable items={summary} />
        ) : view === "room" ? (
          <RoomLedger rows={filterRows(rows, filters)} />
        ) : (
          <div className="space-y-4">
            {rollupBy(rows, view, filters).map((g) => (
              <section key={g.key}>
                <h3 className="mb-1.5 font-semibold text-zinc-900">
                  {g.path ? <span className="font-normal text-zinc-500">{g.path} › </span> : null}
                  {g.label}
                  {g.unmeasuredCount > 0 && (
                    <span className="ml-2 text-sm font-medium text-amber-800">
                      ({g.unmeasuredCount} without quantity)
                    </span>
                  )}
                </h3>
                <ItemTable items={g.items} />
              </section>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ItemTable({ items }: { items: ItemSummary[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200">
      <table className="w-full text-[15px]">
        <thead className="bg-zinc-50 text-left text-sm text-zinc-700">
          <tr>
            <th className="px-3 py-2 font-semibold">Item</th>
            <th className="px-3 py-2 text-right font-semibold">Completed / Planned</th>
            <th className="px-3 py-2 text-right font-semibold">Done %</th>
            <th className="px-3 py-2 text-right font-semibold">Ongoing</th>
            <th className="px-3 py-2 text-right font-semibold">On Hold</th>
            <th className="px-3 py-2 text-right font-semibold">Not Started</th>
            <th className="px-3 py-2 text-right font-semibold">Rooms Done</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => {
            const u = i.unit ? ` ${i.unit}` : "";
            return (
              <tr key={i.key} className="border-t border-zinc-100">
                <td className="px-3 py-2.5 font-semibold text-zinc-900">
                  {i.itemName}
                  {i.unmeasuredCount > 0 && (
                    <div className="text-sm font-medium text-amber-800">
                      {i.unmeasuredRooms} {i.unmeasuredRooms === 1 ? "room" : "rooms"} without quantity
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                  <span className="font-semibold">{fmt(i.completedQty)}</span> / {fmt(i.plannedQty)}
                  {u}
                </td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                  {i.completionPct === null ? "—" : `${i.completionPct.toFixed(1)}%`}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{fmt(i.ongoingQty)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{fmt(i.onHoldQty)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{fmt(i.notStartedQty)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {i.completedRooms} / {i.totalRooms}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RoomLedger({ rows }: { rows: QtyLedgerRow[] }) {
  return (
    <div className="max-h-[560px] overflow-auto rounded-lg border border-zinc-200">
      <table className="w-full text-[15px]">
        <thead className="sticky top-0 bg-zinc-50 text-left text-sm text-zinc-700">
          <tr>
            <th className="px-3 py-2 font-semibold">Room</th>
            <th className="px-3 py-2 font-semibold">Item</th>
            <th className="px-3 py-2 font-semibold">Status</th>
            <th className="px-3 py-2 font-semibold">Start</th>
            <th className="px-3 py-2 font-semibold">End</th>
            <th className="px-3 py-2 text-right font-semibold">Quantity</th>
            <th className="px-3 py-2 text-right font-semibold">QA Checks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.activityId} className="border-t border-zinc-100">
              <td className="px-3 py-2.5">
                <div className="font-semibold text-zinc-900">{r.roomName}</div>
                <div className="text-sm text-zinc-500">
                  {r.wingName} › {r.floorName} › {r.flatName}
                </div>
              </td>
              <td className="px-3 py-2.5">{r.itemName}</td>
              <td className="px-3 py-2.5">
                <span className={`inline-block rounded-full border px-2.5 py-0.5 text-sm font-semibold ${STATUS_PILL[r.status]}`}>
                  {STATUS_LABELS[r.status]}
                </span>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5">{fmtDate(r.startDate)}</td>
              <td className="whitespace-nowrap px-3 py-2.5">{fmtDate(r.endDate)}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                {r.quantity === null ? (
                  <span className="font-medium text-amber-800">Not set</span>
                ) : (
                  `${fmt(r.quantity)}${r.unit ? ` ${r.unit}` : ""}`
                )}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {r.checksTotal > 0 ? `${r.checksDone}/${r.checksTotal}` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
