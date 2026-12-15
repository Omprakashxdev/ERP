import sharp from "sharp";

/**
 * Pure image-watermarking helpers. Plain .ts (NOT a "use server" file) so
 * these can be imported from route handlers and server actions alike.
 */

const XML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** Escape text for safe interpolation inside an SVG overlay. */
export function escapeXmlText(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => XML_ESCAPE_MAP[ch]);
}

/**
 * Stamp `watermarkText` onto an image buffer as a dark translucent pill in
 * the bottom-right corner with white text — legible on light and dark
 * photos while keeping the asset itself clearly visible.
 *
 * - Empty/whitespace text returns the buffer untouched.
 * - EXIF orientation is auto-applied (.rotate()).
 * - Output preserves the source format (JPEG / PNG / WebP); unknown or
 *   unreadable formats are returned unchanged rather than failing.
 */
export async function applyTextWatermark(
  imageBuffer: Buffer,
  watermarkText: string
): Promise<Buffer> {
  const text = (watermarkText ?? "").trim();
  if (!text) return imageBuffer;

  const base = sharp(imageBuffer, { failOn: "none" }).rotate();
  const meta = await base.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) return imageBuffer;

  // Proportional font: readable on phone photos and small scans alike.
  let fontSize = Math.round(Math.min(width, height) / 14);
  fontSize = Math.min(Math.max(fontSize, 14), 96);
  const margin = Math.max(8, Math.round(fontSize * 0.4));
  const maxPillWidth = width - margin * 2;

  // ~0.62em average glyph advance — shrink the font if the pill would
  // overflow the image width for very long watermark strings.
  const estTextWidth = text.length * fontSize * 0.62;
  if (estTextWidth > maxPillWidth * 0.9) {
    fontSize = Math.max(
      10,
      Math.floor((maxPillWidth * 0.9) / (text.length * 0.62))
    );
  }

  const padX = Math.round(fontSize * 0.55);
  const padY = Math.round(fontSize * 0.3);
  const pillWidth = Math.min(
    Math.round(text.length * fontSize * 0.62) + padX * 2,
    maxPillWidth
  );
  const pillHeight = fontSize + padY * 2;
  const left = Math.max(0, width - pillWidth - margin);
  const top = Math.max(0, height - pillHeight - margin);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pillWidth}" height="${pillHeight}">` +
    `<rect x="0" y="0" width="${pillWidth}" height="${pillHeight}" rx="${padY}" fill="rgba(0,0,0,0.55)"/>` +
    `<text x="${pillWidth / 2}" y="${pillHeight / 2}" dy="0.35em" text-anchor="middle" ` +
    `font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="${fontSize}" ` +
    `fill="#ffffff" fill-opacity="0.95" paint-order="stroke" ` +
    `stroke="rgba(0,0,0,0.35)" stroke-width="1">${escapeXmlText(text)}</text>` +
    `</svg>`;

  const image = base.composite([
    { input: Buffer.from(svg), left, top },
  ]);

  switch (meta.format) {
    case "jpeg":
      return image.jpeg({ quality: 92 }).toBuffer();
    case "png":
      return image.png().toBuffer();
    case "webp":
      return image.webp({ quality: 92 }).toBuffer();
    default:
      return image.toBuffer();
  }
}
