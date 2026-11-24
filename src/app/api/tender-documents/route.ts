import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { PUBLIC_UPLOADS_DIR } from "@/lib/app-root";

const UPLOADS_DIR = PUBLIC_UPLOADS_DIR;

// Types a browser can render inline; everything else is forced to
// download as an attachment rather than dumping raw binary in a tab.
const INLINE_EXTENSIONS = new Set([".pdf", ".jpg", ".jpeg", ".png"]);

const pathSchema = z
  .string()
  .min(1)
  .max(500)
  .refine((p) => !p.includes("\0") && !p.includes("\\"), "Invalid path");

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

function displayName(fileName: string): string {
  return decodeURIComponent(fileName).replace(/^\d{9,}_/, "");
}

function resolveStoredPath(storedPath: string): string | null {
  if (!storedPath.startsWith("/uploads/")) return null;
  const abs = path.resolve(
    UPLOADS_DIR,
    storedPath.slice("/uploads/".length)
  );
  if (!abs.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) {
    return null;
  }
  return abs;
}

// The stored path must be linked to a real Tender record — this
// endpoint must not become a general public-uploads file browser.
async function isLinkedToTender(storedPath: string): Promise<boolean> {
  const tender = await prisma.tender.findFirst({
    where: {
      OR: [
        { l1DocumentPath: storedPath },
        { l2DocumentPath: storedPath },
        { l3DocumentPath: storedPath },
        { ratesCopyPath: storedPath },
        { advertisementCopyPath: storedPath },
        { attachments: { some: { path: storedPath } } },
      ],
    },
    select: { id: true },
  });
  return tender !== null;
}

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await hasPermissionWithOverrides(session.user.role, "tenders", "read", session.user.id))) {
    return NextResponse.json(
      { error: "You are not allowed to view this document" },
      { status: 403 }
    );
  }

  const parsed = pathSchema.safeParse(req.nextUrl.searchParams.get("path") ?? "");
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid document reference" }, { status: 400 });
  }
  const storedPath = parsed.data;
  const abs = resolveStoredPath(storedPath);
  if (!abs) {
    return NextResponse.json({ error: "Invalid document reference" }, { status: 400 });
  }

  if (!(await isLinkedToTender(storedPath))) {
    return NextResponse.json(
      { error: "You are not allowed to view this document" },
      { status: 403 }
    );
  }

  const fileName = displayName(path.basename(abs));

  let bytes: Buffer;
  try {
    bytes = await readFile(abs);
  } catch {
    return NextResponse.json(
      { error: "This document could not be found on the server." },
      { status: 404 }
    );
  }

  const ext = path.extname(abs).toLowerCase();
  const download =
    req.nextUrl.searchParams.get("download") === "1" ||
    !INLINE_EXTENSIONS.has(ext);
  const safeName = fileName.replace(/"/g, "_");
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": MIME_BY_EXT[ext] ?? "application/octet-stream",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
