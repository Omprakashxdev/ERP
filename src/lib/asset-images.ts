import path from "path";
import { PRIVATE_UPLOADS_DIR } from "./app-root";

// Shared storage constants for Property/Assets images.
// Private uploads live OUTSIDE public/ and outside .next/, so they are
// never served without the assets:read check in /api/asset-images and are
// never wiped by `next build` or the standalone bundle copy. APP_ROOT
// keeps them anchored to the app root even when standalone runs with a
// .next/standalone cwd.
export const ASSET_IMAGE_PREFIX = "assetimg/";
export const ASSET_IMAGES_DIR = path.join(
  PRIVATE_UPLOADS_DIR,
  "asset-images"
);

/**
 * Resolve a stored "assetimg/<file>" path to an absolute path inside the
 * asset-images dir. Returns null for anything outside that scheme —
 * flat storage, so a bare filename only (no subdirectories).
 */
export function resolveAssetImagePath(storedPath: string): string | null {
  if (!storedPath.startsWith(ASSET_IMAGE_PREFIX)) return null;
  const fileName = storedPath.slice(ASSET_IMAGE_PREFIX.length);
  if (!fileName || fileName !== path.basename(fileName)) return null;
  return path.join(ASSET_IMAGES_DIR, fileName);
}

/**
 * The stored reference for the clean, un-watermarked copy of an image.
 * Asset.images holds the DISPLAY path ("assetimg/<ts>_<i>_<name>"); the
 * original is kept alongside as "assetimg/orig_<ts>_<i>_<name>" so the
 * watermark can be re-applied (or removed) at save time no matter what
 * order the user typed it in.
 */
export function assetImageOriginalRef(storedPath: string): string {
  return storedPath.startsWith(ASSET_IMAGE_PREFIX)
    ? ASSET_IMAGE_PREFIX + "orig_" + storedPath.slice(ASSET_IMAGE_PREFIX.length)
    : storedPath;
}

/** Human-readable name — strips the "<ts>_<i>_" upload prefix. */
export function assetImageDisplayName(storedPath: string): string {
  const base = decodeURIComponent(
    storedPath.split(/[\\/]/).pop() ?? storedPath
  );
  return base.replace(/^\d{9,}_\d+_/, "");
}
