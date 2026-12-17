import { createHash } from "crypto";
import {
  mimeFor,
  newStorageKey,
  readPhotoFile,
  sniffImageType,
  stripImageMetadata,
  writePhotoFile,
  type SniffedImage,
} from "@/lib/progress-photos";

/**
 * Visual plan image storage + validation.
 *
 * Plans are architectural drawings (site master plans, wing elevations,
 * floor plans, flat layouts). They share the progress-photo store —
 * storageKey layout, private_uploads root, path-escape checks and
 * metadata stripping are identical — but they are a separate concept
 * from ProgressPhoto (no target-type spoofing surface, no gallery).
 */

export const MAX_PLAN_BYTES = 15 * 1024 * 1024; // 15MB

export interface ImageDimensions {
  width: number;
  height: number;
}

/**
 * Pure-JS dimension reader for the three accepted image types. Returns
 * null when the buffer is too short or the container is malformed —
 * callers treat that as a corrupt upload, never guess.
 */
export function imageDimensions(
  buf: Buffer,
  type: SniffedImage
): ImageDimensions | null {
  try {
    if (type === "png") return pngDimensions(buf);
    if (type === "jpeg") return jpegDimensions(buf);
    return webpDimensions(buf);
  } catch {
    return null;
  }
}

// PNG: width/height are the first two UInt32BE fields of IHDR, which
// always follows the 8-byte signature + 4-byte length + "IHDR".
function pngDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 24) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

// JPEG: walk marker segments until a Start-Of-Frame segment; its payload
// is precision(1) + height(2) + width(2) big-endian. DHT/JPG/DAC markers
// (0xC4, 0xC8, 0xCC) carry tables, not geometry — skipped.
function jpegDimensions(buf: Buffer): ImageDimensions | null {
  let i = 2; // skip SOI
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0x01) {
      i += 2;
      continue;
    }
    if (marker >= 0xd0 && marker <= 0xd7) {
      i += 2;
      continue;
    }
    if (marker === 0xda) return null; // SOS before any SOF — corrupt
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

// WebP: the first chunk after the RIFF header carries the geometry;
// format differs per VP8/VP8L/VP8X variant.
function webpDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 30) return null;
  const fourcc = buf.toString("ascii", 12, 16);
  const d = 20; // chunk data offset (RIFF hdr 12 + fourcc 4 + size 4)
  if (fourcc === "VP8 ") {
    // Lossy bitstream: 3-byte frame tag, 9D 01 2A sync, then 14-bit LE dims.
    if (buf[d + 3] !== 0x9d || buf[d + 4] !== 0x01 || buf[d + 5] !== 0x2a) {
      return null;
    }
    const width = buf.readUInt16LE(d + 6) & 0x3fff;
    const height = buf.readUInt16LE(d + 8) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (fourcc === "VP8L") {
    // Lossless: 0x2F signature then 28 bits = width-1(14) + height-1(14).
    if (buf[d] !== 0x2f) return null;
    const b1 = buf[d + 1];
    const b2 = buf[d + 2];
    const b3 = buf[d + 3];
    const b4 = buf[d + 4];
    const width = (b1 + ((b2 & 0x3f) << 8)) + 1;
    const height = ((b2 >> 6) + (b3 << 2) + ((b4 & 0x0f) << 10)) + 1;
    return { width, height };
  }
  if (fourcc === "VP8X") {
    // Extended: canvas size stored as 24-bit LE minus one.
    const width = (buf[d + 4] | (buf[d + 5] << 8) | (buf[d + 6] << 16)) + 1;
    const height = (buf[d + 7] | (buf[d + 8] << 8) | (buf[d + 9] << 16)) + 1;
    return { width, height };
  }
  return null;
}

export interface PreparedPlanFile {
  storageKey: string;
  contentHash: string;
  mimeType: string;
  fileSize: number;
  width: number;
  height: number;
  bytes: Buffer;
}

/**
 * Validate + normalize plan bytes for storage. Throws Error with a
 * user-facing message on any rejection — mirrors the photo upload style.
 */
export async function preparePlanUpload(file: File | null): Promise<PreparedPlanFile> {
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("A plan image file is required.");
  }
  if (file.size > MAX_PLAN_BYTES) {
    throw new Error("Plan image exceeds the 15 MB limit.");
  }
  const raw = Buffer.from(await file.arrayBuffer());
  const kind = sniffImageType(raw);
  if (!kind) {
    throw new Error("Only JPEG, PNG and WebP plan images are accepted.");
  }
  const bytes = stripImageMetadata(raw, kind);
  const dims = imageDimensions(bytes, kind);
  if (!dims) {
    throw new Error("Plan image is corrupt or its dimensions cannot be read.");
  }
  return {
    storageKey: newStorageKey(kind),
    contentHash: createHash("sha256").update(bytes).digest("hex"),
    mimeType: mimeFor(kind),
    fileSize: bytes.length,
    width: dims.width,
    height: dims.height,
    bytes,
  };
}

export { readPhotoFile as readPlanFile, writePhotoFile as writePlanFile };
export { deletePhotoFile as deletePlanFile } from "@/lib/progress-photos";

/* ─────────────────────────── Hotspot geometry ──────────────────────── */

export interface ParsedHotspot {
  shape: "RECT" | "POLYGON";
  /** Normalized points, strictly inside [0, 1]. */
  points: [number, number][];
  /** Normalized label anchor inside [0, 1]. */
  labelAnchor: [number, number];
}

/**
 * Parse the stored `pointsText` + label columns into typed geometry.
 * Returns null on any malformed payload — the API omits broken hotspots
 * rather than shipping bad zones to clients.
 */
export function parseHotspotGeometry(row: {
  shape: string;
  pointsText: string;
  labelX: number;
  labelY: number;
}): ParsedHotspot | null {
  try {
    const raw = JSON.parse(row.pointsText) as unknown;
    if (!Array.isArray(raw)) return null;
    const points = raw.map((p) => {
      if (!Array.isArray(p) || p.length !== 2) return null;
      const [x, y] = p;
      return typeof x === "number" &&
        typeof y === "number" &&
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        x >= 0 &&
        x <= 1 &&
        y >= 0 &&
        y <= 1
        ? ([x, y] as [number, number])
        : null;
    });
    if (points.some((p) => p === null)) return null;
    const okLabel =
      Number.isFinite(row.labelX) &&
      Number.isFinite(row.labelY) &&
      row.labelX >= 0 &&
      row.labelX <= 1 &&
      row.labelY >= 0 &&
      row.labelY <= 1;
    if (!okLabel) return null;
    if (row.shape !== "RECT" && row.shape !== "POLYGON") return null;
    return {
      shape: row.shape,
      points: points as [number, number][],
      labelAnchor: [row.labelX, row.labelY],
    };
  } catch {
    return null;
  }
}

export function hotspotToJson(h: ParsedHotspot) {
  return { shape: h.shape, points: h.points, labelAnchor: h.labelAnchor };
}
