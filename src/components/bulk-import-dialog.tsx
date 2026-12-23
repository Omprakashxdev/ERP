"use client";

import { useState, useRef } from "react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog";
import { Upload, Download, Loader2, AlertCircle, CheckCircle2, FileSpreadsheet, Wand2, AlertTriangle, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { importModule, getModuleTemplate, previewBulkImport } from "@/lib/actions/export-import";
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  countXlsxDataRows,
  type BulkImportPreviewResult,
} from "@/lib/export-import";

interface BulkImportDialogProps {
  module: string;
  moduleLabel: string;
}

export function BulkImportDialog({ module, moduleLabel }: BulkImportDialogProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"input" | "preview">("input");
  const [preview, setPreview] = useState<BulkImportPreviewResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [importData, setImportData] = useState("");
  const [result, setResult] = useState<
    { type: "success" | "error"; message: string; errors?: string[]; corrections?: string[] } | null
  >(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleDownloadTemplate(format: "csv" | "xlsx") {
    setTemplateLoading(true);
    try {
      const res = await getModuleTemplate(module);

      if (res.success && res.data) {
        if (format === "xlsx") {
          const lines = res.data.content.replace(/^\uFEFF/, "").trim().split("\n");
          const rows = lines.map((line) => line.split(","));
          const ws = XLSX.utils.aoa_to_sheet(rows);
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, "Template");
          XLSX.writeFile(wb, res.data.filename.replace(".csv", ".xlsx"));
        } else {
          // Server-action transport may strip a leading U+FEFF — ensure
          // exactly one BOM lands in the downloaded file.
          const content = res.data.content.startsWith("\uFEFF")
            ? res.data.content
            : "\uFEFF" + res.data.content;
          const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = res.data.filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }
        toast.success("Template downloaded successfully");
      } else {
        const errMsg = res.error ?? "Failed to generate template";
        setResult({ type: "error", message: errMsg });
        toast.error(errMsg);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Failed to download template";
      setResult({ type: "error", message: errMsg });
      toast.error(errMsg);
    } finally {
      setTemplateLoading(false);
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // xlsx (SheetJS CE) is unpatched upstream — cap size before XLSX.read.
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      const msg = `File exceeds the ${Math.round(MAX_IMPORT_FILE_BYTES / 1024 / 1024)} MB import limit. Split it into smaller files.`;
      setResult({ type: "error", message: msg });
      toast.error(msg);
      e.target.value = "";
      return;
    }

    const isXlsx = file.name.endsWith(".xlsx") || file.name.endsWith(".xls");

    if (isXlsx) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = new Uint8Array(ev.target?.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: "array" });
          if (wb.SheetNames.length > 1) {
            toast.info(`"${file.name}" has ${wb.SheetNames.length} sheets — only the first sheet ("${wb.SheetNames[0]}") will be imported.`);
          }
          const ws = wb.Sheets[wb.SheetNames[0]];
          if (!ws || countXlsxDataRows(ws) > MAX_IMPORT_ROWS) {
            const msg = `Sheet exceeds the ${MAX_IMPORT_ROWS.toLocaleString()} row import limit. Split the file into smaller batches.`;
            setResult({ type: "error", message: msg });
            toast.error(msg);
            if (fileInputRef.current) fileInputRef.current.value = "";
            return;
          }
          const csv = XLSX.utils.sheet_to_csv(ws);
          setImportData(csv);
        } catch {
          setResult({ type: "error", message: "Failed to parse Excel file. Please check the file format." });
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      const reader = new FileReader();
      reader.onload = (ev) => {
        setImportData(String(ev.target?.result ?? ""));
      };
      reader.readAsText(file);
    }
  }

  async function handlePreview() {
    if (!importData.trim()) return;
    setLoading(true);
    setResult(null);

    try {
      const res = await previewBulkImport({
        module: module as never,
        format: "csv",
        data: importData,
      });

      if (res.success && res.data) {
        setPreview(res.data);
        setStep("preview");
      } else {
        const errMsg = res.error ?? "Preview failed.";
        setResult({ type: "error", message: errMsg });
        toast.error(errMsg);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "An unexpected error occurred during preview.";
      setResult({ type: "error", message: errMsg });
      toast.error(errMsg);
    } finally {
      setLoading(false);
    }
  }

  async function handleImport() {
    if (!importData.trim()) return;
    setLoading(true);
    setResult(null);

    try {
      const res = await importModule({
        module: module as never,
        format: "csv",
        data: importData,
      });

      if (res.success && res.data) {
        const { imported, errors, corrections } = res.data;
        setResult({
          type: "success",
          message: `Imported ${imported} record(s)${errors.length > 0 ? ` with ${errors.length} error(s)` : ""}${corrections.length > 0 ? ` and ${corrections.length} auto-correction(s)` : ""}.`,
          errors: errors.length > 0 ? errors : undefined,
          corrections: corrections.length > 0 ? corrections : undefined,
        });
        if (imported > 0) {
          toast.success(`Imported ${imported} record(s) successfully`);
        }
        if (errors.length > 0) {
          toast.error(`${errors.length} error(s) during import`);
        }
        if (errors.length === 0 && imported > 0) {
          setImportData("");
          if (fileInputRef.current) fileInputRef.current.value = "";
          setTimeout(() => {
            setOpen(false);
            setResult(null);
            setStep("input");
            setPreview(null);
            window.location.reload();
          }, 1500);
        }
      } else {
        const errMsg = res.error ?? "Import failed.";
        setResult({ type: "error", message: errMsg });
        toast.error(errMsg);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "An unexpected error occurred during import.";
      setResult({ type: "error", message: errMsg });
      toast.error(errMsg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setStep("input"); setPreview(null); } }}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="gap-2">
            <Upload className="h-3.5 w-3.5" />
            Bulk Import
          </Button>
        }
      />
      <DialogContent className={step === "preview" ? "sm:max-w-6xl text-base" : "sm:max-w-3xl text-base"}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <FileSpreadsheet className="h-6 w-6 text-teal-700" />
            Bulk Import — {moduleLabel}
          </DialogTitle>
          <DialogDescription className="text-base">
Upload a CSV or Excel file to bulk import {moduleLabel.toLowerCase()} records. Download the template first to see required columns.
          </DialogDescription>
        </DialogHeader>

        {step === "input" && (
        <div className="space-y-4">
          {/* Template download */}
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-4">
            <div>
              <p className="text-base font-medium">Download Template</p>
              <p className="text-sm text-muted-foreground">
                Get the correct column headers for this module
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => handleDownloadTemplate("csv")}
                disabled={templateLoading}
                className="h-11 gap-2 px-5 text-base"
              >
                {templateLoading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Download className="h-5 w-5" />
                )}
                CSV
              </Button>
              <Button
                variant="outline"
                onClick={() => handleDownloadTemplate("xlsx")}
                disabled={templateLoading}
                className="h-11 gap-2 px-5 text-base"
              >
                {templateLoading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Download className="h-5 w-5" />
                )}
                Excel
              </Button>
            </div>
          </div>

          {/* File upload */}
          <div className="space-y-2">
            <label className="text-base font-medium">Upload File (CSV or Excel)</label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileUpload}
              className="w-full text-base text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-teal-50 file:px-4 file:py-2.5 file:text-sm file:font-medium file:text-teal-700 hover:file:bg-teal-100"
            />
          </div>

          {/* Paste area */}
          <div className="space-y-2">
            <label className="text-base font-medium">Or Paste CSV Data</label>
            <textarea
              value={importData}
              onChange={(e) => setImportData(e.target.value)}
              placeholder="Paste CSV data here…"
              className="min-h-40 w-full rounded-md border border-border bg-background p-4 font-mono text-sm"
            />
          </div>

          {/* Preview button — nothing writes until Confirm & Import */}
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setOpen(false)}
              className="h-11 px-6 text-base"
            >
              Cancel
            </Button>
            <Button
              onClick={handlePreview}
              disabled={!importData.trim() || loading}
              className="h-11 gap-2 px-6 text-base"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-5 w-5" />
              )}
              Preview &amp; Verify
            </Button>
          </div>

          {/* Result */}
          {result && (
            <div
              className={`rounded-md p-4 text-base ${
                result.type === "success"
                  ? "bg-teal-50 text-teal-700"
                  : "bg-red-50 text-red-700"
              }`}
            >
              <div className="flex items-center gap-2">
                {result.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{result.message}</span>
              </div>
              {result.errors && result.errors.length > 0 && (
                <div className="mt-2 max-h-32 overflow-y-auto rounded bg-red-100/50 p-2 text-xs">
                  {result.errors.slice(0, 10).map((err, i) => (
                    <div key={i} className="py-0.5">{err}</div>
                  ))}
                  {result.errors.length > 10 && (
                    <div className="py-0.5 font-medium">…and {result.errors.length - 10} more</div>
                  )}
                </div>
              )}
              {result.corrections && result.corrections.length > 0 && (
                <div className="mt-2 max-h-32 overflow-y-auto rounded bg-amber-100/50 p-2 text-xs text-amber-800">
                  <div className="flex items-center gap-1 py-0.5 font-medium">
                    <Wand2 className="h-3 w-3" />
                    Auto-corrections applied:
                  </div>
                  {result.corrections.slice(0, 10).map((cor, i) => (
                    <div key={i} className="py-0.5">{cor}</div>
                  ))}
                  {result.corrections.length > 10 && (
                    <div className="py-0.5 font-medium">…and {result.corrections.length - 10} more</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {step === "preview" && preview && (
          <div className="space-y-4">
            {/* Summary counts */}
            <div className="grid grid-cols-4 gap-3">
              <div className="rounded-lg border border-border bg-muted/30 p-4 text-center">
                <div className="text-3xl font-bold">{preview.totalRows}</div>
                <div className="mt-1 text-sm text-muted-foreground">Rows parsed</div>
              </div>
              <div className="rounded-lg border border-border bg-teal-50 p-4 text-center">
                <div className="text-3xl font-bold text-teal-700">{preview.validRows}</div>
                <div className="mt-1 text-sm text-teal-700">Valid rows</div>
              </div>
              <div className="rounded-lg border border-border bg-red-50 p-4 text-center">
                <div className="text-3xl font-bold text-red-700">{preview.errorRows}</div>
                <div className="mt-1 text-sm text-red-700">Rows with errors</div>
              </div>
              <div className="rounded-lg border border-border bg-amber-50 p-4 text-center">
                <div className="text-3xl font-bold text-amber-700">{preview.defaultFillWarnings.length}</div>
                <div className="mt-1 text-sm text-amber-700">Default-fill warnings</div>
              </div>
            </div>

            {/* Unrecognized columns */}
            {preview.unrecognizedColumns.length > 0 && (
              <div className="rounded-md border-2 border-amber-400 bg-amber-50 p-4 text-base text-amber-900">
                <div className="flex items-center gap-2 text-lg font-semibold">
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  Unrecognized columns — these will be IGNORED
                </div>
                <div className="mt-2 font-mono text-base font-medium">
                  {preview.unrecognizedColumns.join(", ")}
                </div>
                <p className="mt-2 text-sm">
                  Data in these columns will not be imported. Check the template headers if this is unexpected.
                </p>
              </div>
            )}

            {/* Default fills */}
            {preview.defaultFillWarnings.length > 0 && (
              <div className="rounded-md border-2 border-amber-400 bg-amber-50 p-4 text-base text-amber-900">
                <div className="flex items-center gap-2 text-lg font-semibold">
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  Fallback / default values will be applied
                </div>
                <div className="mt-2 max-h-40 overflow-y-auto text-sm">
                  {preview.defaultFillWarnings.map((w, i) => (
                    <div key={i} className="py-0.5">{w}</div>
                  ))}
                </div>
              </div>
            )}

            {/* Row-by-row preview table */}
            <div className="rounded-lg border border-border">
              <div className="border-b border-border bg-muted/30 px-4 py-2.5 text-base font-semibold">
                Preview — first {preview.previewRows.length} row(s)
              </div>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-semibold">#</th>
                      {(preview.previewRows[0] ? Object.keys(preview.previewRows[0].data) : []).map((col) => (
                        <th key={col} className="whitespace-nowrap px-3 py-2.5 text-left font-semibold">{col}</th>
                      ))}
                      <th className="px-3 py-2.5 text-left font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.previewRows.map((row) => {
                      const defaulted = new Set(
                        row.warnings.flatMap((w) => {
                          const m = w.match(/^blank (w+) →/);
                          return m ? [m[1]] : [];
                        })
                      );
                      return (
                        <tr key={row.rowNumber} className={row.error ? "bg-red-50" : "border-t border-border"}>
                          <td className="px-3 py-2.5 text-muted-foreground">{row.rowNumber}</td>
                          {Object.entries(row.data).map(([col, val]) => (
                            <td
                              key={col}
                              className={
                                "whitespace-nowrap px-3 py-2.5" +
                                (defaulted.has(col) || val === "Unassigned" || val === "AUTO"
                                  ? " bg-amber-100 text-amber-800"
                                  : "")
                              }
                            >
                              {val || <span className="text-muted-foreground">—</span>}
                            </td>
                          ))}
                          <td className="max-w-80 px-3 py-2.5">
                            {row.error ? (
                              <span className="text-red-700">{row.error}</span>
                            ) : (
                              <span className="text-amber-700">{row.warnings.join("; ")}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Actions */}
            <div className="flex justify-between pt-2">
              <Button
                variant="outline"
                onClick={() => { setStep("input"); setPreview(null); }}
                className="h-11 gap-2 px-6 text-base"
              >
                <ArrowLeft className="h-5 w-5" />
                Back
              </Button>
              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={() => setOpen(false)}
                  className="h-11 px-6 text-base"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleImport}
                  disabled={preview.validRows === 0 || loading}
                  className="h-11 gap-2 px-6 text-base"
                >
                  {loading ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Upload className="h-5 w-5" />
                  )}
                  Confirm &amp; Import {preview.validRows > 0 ? "(" + preview.validRows + ")" : ""}
                </Button>
              </div>
            </div>

            {/* Result (post-import errors etc.) */}
            {result && (
              <div
                className={"rounded-md p-4 text-base " + (result.type === "success" ? "bg-teal-50 text-teal-700" : "bg-red-50 text-red-700")}
              >
                <div className="flex items-center gap-2">
                  {result.type === "success" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{result.message}</span>
                </div>
                {result.errors && result.errors.length > 0 && (
                  <div className="mt-2 max-h-40 overflow-y-auto rounded bg-red-100/50 p-3 text-sm">
                    {result.errors.slice(0, 10).map((err, i) => (
                      <div key={i} className="py-0.5">{err}</div>
                    ))}
                    {result.errors.length > 10 && (
                      <div className="py-0.5 font-medium">…and {result.errors.length - 10} more</div>
                    )}
                  </div>
                )}
                {result.corrections && result.corrections.length > 0 && (
                  <div className="mt-2 max-h-40 overflow-y-auto rounded bg-amber-100/50 p-3 text-sm text-amber-800">
                    <div className="flex items-center gap-1 py-0.5 font-medium">
                      <Wand2 className="h-4 w-4" />
                      Auto-corrections applied:
                    </div>
                    {result.corrections.slice(0, 10).map((cor, i) => (
                      <div key={i} className="py-0.5">{cor}</div>
                    ))}
                    {result.corrections.length > 10 && (
                      <div className="py-0.5 font-medium">…and {result.corrections.length - 10} more</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
