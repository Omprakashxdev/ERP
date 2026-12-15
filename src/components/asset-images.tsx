"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ImagePlus, Loader2, X, Eye } from "lucide-react";
import { withBasePath } from "@/lib/base-path";

// Client-side copy of the display-name helper — the server twin lives in
// src/lib/asset-images.ts, which is not importable here because it pulls
// in app-root.ts (process.cwd / fs storage resolution).
function assetImageDisplayName(storedPath: string): string {
  const base = decodeURIComponent(
    storedPath.split(/[\\/]/).pop() ?? storedPath
  );
  return base.replace(/^\d{9,}_\d+_/, "");
}

/** Auth-checked view URL for a stored asset image. */
export function assetImageUrl(storedPath: string): string {
  return withBasePath(
    `/api/asset-images?path=${encodeURIComponent(storedPath)}`
  );
}

function ImageLightbox({
  storedPath,
  onClose,
}: {
  storedPath: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6 text-sm font-medium">
            {assetImageDisplayName(storedPath)}
          </DialogTitle>
        </DialogHeader>
        <div className="flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={assetImageUrl(storedPath)}
            alt={assetImageDisplayName(storedPath)}
            className="max-h-[70vh] w-auto max-w-full rounded-md object-contain"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ImageThumb({
  storedPath,
  onView,
  onRemove,
}: {
  storedPath: string;
  onView: () => void;
  onRemove?: () => void;
}) {
  return (
    <div className="group relative overflow-hidden rounded-md border border-zinc-200 bg-zinc-50">
      <button
        type="button"
        onClick={onView}
        className="block h-24 w-full"
        title="View full size"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={assetImageUrl(storedPath)}
          alt={assetImageDisplayName(storedPath)}
          className="h-24 w-full object-cover"
        />
        <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100">
          <Eye className="h-5 w-5 text-white" />
        </span>
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          title="Remove image"
          className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-xs font-semibold text-red-600 shadow hover:bg-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      <span className="absolute bottom-0 left-0 right-0 truncate bg-black/50 px-1.5 py-0.5 text-[10px] text-white">
        {assetImageDisplayName(storedPath)}
      </span>
    </div>
  );
}

interface AssetImagesFieldProps {
  images: string[];
  onChange: (images: string[]) => void;
  /** Text stamped onto every image uploaded from now on. */
  watermark: string;
  disabled?: boolean;
}

/**
 * Multi-image uploader for the asset form. Files are uploaded immediately
 * (with the current watermark text baked in server-side) and the returned
 * stored paths are kept in `images` until the entry is saved.
 *
 * Images uploaded during THIS dialog session that get removed before save
 * are deleted from disk right away (nothing references them yet). Images
 * that were already saved on the asset are only unlinked from the list —
 * updateAsset deletes the actual files when the form is saved.
 */
export function AssetImagesField({
  images,
  onChange,
  watermark,
  disabled,
}: AssetImagesFieldProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionUploads = useRef<Set<string>>(new Set());

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      for (const f of files) formData.append("file", f);
      formData.append("watermark", watermark ?? "");

      const res = await fetch(withBasePath("/api/asset-images"), {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Upload failed");

      const paths = (data.images as { path: string }[]).map((i) => i.path);
      for (const p of paths) sessionUploads.current.add(p);
      onChange([...images, ...paths]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleRemove(storedPath: string) {
    onChange(images.filter((p) => p !== storedPath));
    if (sessionUploads.current.has(storedPath)) {
      sessionUploads.current.delete(storedPath);
      // Uploaded this session and not yet linked anywhere — safe to
      // delete the file immediately.
      await fetch(
        withBasePath(`/api/asset-images?path=${encodeURIComponent(storedPath)}`),
        { method: "DELETE" }
      ).catch(() => {});
    }
  }

  return (
    <div className="space-y-2">
      <Label>Asset Images</Label>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFilesSelected}
        className="hidden"
      />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-[40px] gap-1.5"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled || uploading}
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ImagePlus className="h-4 w-4" />
          )}
          Upload images
        </Button>
        <span className="text-xs text-zinc-500">
          JPG, PNG or WebP — you can select multiple photos at once.
        </span>
      </div>

      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {images.map((p) => (
            <ImageThumb
              key={p}
              storedPath={p}
              onView={() => setPreview(p)}
              onRemove={disabled ? undefined : () => void handleRemove(p)}
            />
          ))}
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}

      {preview && (
        <ImageLightbox storedPath={preview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}

interface AssetImagesDialogProps {
  images: string[];
  title: string;
  onClose: () => void;
}

/** Read-only photo viewer used from the assets table (no Edit needed). */
export function AssetImagesDialog({ images, title, onClose }: AssetImagesDialogProps) {
  const [preview, setPreview] = useState<string | null>(null);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">
            Photos — {title}
          </DialogTitle>
        </DialogHeader>
        <div className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
          {images.map((p) => (
            <ImageThumb key={p} storedPath={p} onView={() => setPreview(p)} />
          ))}
        </div>
        {preview && (
          <ImageLightbox storedPath={preview} onClose={() => setPreview(null)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
