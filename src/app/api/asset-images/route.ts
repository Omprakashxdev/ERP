import { NextRequest, NextResponse } from "next/server";
import { readFile, writeFile, mkdir, unlink } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hasPermissionWithOverrides } from "@/lib/authz";
import { Role } from "@prisma/client";
import {
  ASSET_IMAGE_PREFIX,
  ASSET_IMAGES_DIR,
  resolveAssetImagePath,
  assetImageOriginalRef,
  assetImageDisplayName,
} from "@/lib/asset-images";
import { applyTextWatermark } from "@/lib/image-watermark";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_IMAGES_PER_REQUEST = 20;

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const ALLOWED_MIME = new Set(Object.values(MIME_BY_EXT));

const pathSchema = z
  .string()
  .min(1)
  .max(500)
  .refine((p) => !p.includes("\0") && !p.includes("\\"), "Invalid path");

type SessionUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  role: Role;
};

async function canUploadAssetImages(user: SessionUser): Promise<boolean> {
  // Images can be added both while creating a new asset and while editing
  // an existing one — either write permission grants upload/delete here.
  return (
    (await hasPermissionWithOverrides(user.role, "assets", "create", user.id)) ||
    (await hasPermissionWithOverrides(user.role, "assets", "update", user.id))
  );
}

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !(await hasPermissionWithOverrides(
      session.user.role,
      "assets",
      "read",
      session.user.id
    ))
  ) {
    return NextResponse.json(
      { error: "You are not allowed to view asset images" },
      { status: 403 }
    );
  }

  const parsed = pathSchema.safeParse(req.nextUrl.searchParams.get("path") ?? "");
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid image reference" }, { status: 400 });
  }
  const abs = resolveAssetImagePath(parsed.data);
  if (!abs) {
    return NextResponse.json({ error: "Invalid image reference" }, { status: 400 });
  }

  let bytes: Buffer;
  try {
    bytes = await readFile(abs);
  } catch {
    return NextResponse.json(
      { error: "This image could not be found on the server." },
      { status: 404 }
    );
  }

  const ext = path.extname(abs).toLowerCase();
  const safeName = assetImageDisplayName(abs).replace(/"/g, "_");
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": MIME_BY_EXT[ext] ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await canUploadAssetImages(session.user))) {
    return NextResponse.json(
      { error: "You are not allowed to upload asset images" },
      { status: 403 }
    );
  }

  try {
    const formData = await req.formData();
    const files = formData.getAll("file").filter((f): f is File => f instanceof File);
    const watermark = (formData.get("watermark") as string | null) ?? "";

    if (files.length === 0) {
      return NextResponse.json({ error: "At least one image is required" }, { status: 400 });
    }
    if (files.length > MAX_IMAGES_PER_REQUEST) {
      return NextResponse.json(
        { error: `Too many images (max ${MAX_IMAGES_PER_REQUEST} per upload)` },
        { status: 400 }
      );
    }

    // Validate every file BEFORE writing anything — a bad file in the
    // batch must not partially save the rest.
    for (const file of files) {
      const ext = path.extname(file.name).toLowerCase();
      if (!ALLOWED_MIME.has(file.type) && !MIME_BY_EXT[ext]) {
        return NextResponse.json(
          { error: `File type not allowed — only JPG, PNG and WebP images` },
          { status: 400 }
        );
      }
      if (file.size > MAX_FILE_SIZE) {
        return NextResponse.json(
          { error: `Image too large (max 10MB each)` },
          { status: 400 }
        );
      }
      const base = path.basename(file.name);
      if (!base || base.startsWith(".")) {
        return NextResponse.json({ error: "Invalid file name" }, { status: 400 });
      }
    }

    if (!existsSync(ASSET_IMAGES_DIR)) {
      await mkdir(ASSET_IMAGES_DIR, { recursive: true });
    }

    const saved: { path: string; name: string }[] = [];
    const stamp = Date.now();
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const base = path.basename(file.name);
      const safeName = base.replace(/[^a-zA-Z0-9._-]/g, "_");

      // Two files per image: the clean original (orig_*) so the stamp can
      // be re-applied if the user edits the watermark before saving, and
      // the watermarked display file. Every view/download shows the stamp.
      const raw = Buffer.from(await file.arrayBuffer());
      const processed = await applyTextWatermark(raw, watermark);
      const storedName = `${stamp}_${i}_${safeName}`;
      await writeFile(path.join(ASSET_IMAGES_DIR, `orig_${storedName}`), raw);
      await writeFile(path.join(ASSET_IMAGES_DIR, storedName), processed);
      saved.push({ path: `${ASSET_IMAGE_PREFIX}${storedName}`, name: base });
    }

    return NextResponse.json({ images: saved });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await canUploadAssetImages(session.user))) {
    return NextResponse.json(
      { error: "You are not allowed to delete asset images" },
      { status: 403 }
    );
  }

  const parsed = pathSchema.safeParse(req.nextUrl.searchParams.get("path") ?? "");
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid image reference" }, { status: 400 });
  }
  const abs = resolveAssetImagePath(parsed.data);
  if (!abs) {
    return NextResponse.json({ error: "Invalid image reference" }, { status: 400 });
  }

  await unlink(abs).catch(() => {});
  const origAbs = resolveAssetImagePath(assetImageOriginalRef(parsed.data));
  if (origAbs) await unlink(origAbs).catch(() => {});

  // If the file was already linked to a saved asset, strip the dangling
  // reference so it never renders a broken thumbnail.
  const linked = await prisma.asset.findMany({
    where: { images: { has: parsed.data } },
    select: { id: true, images: true },
  });
  for (const asset of linked) {
    await prisma.asset.update({
      where: { id: asset.id },
      data: { images: { set: asset.images.filter((p) => p !== parsed.data) } },
    });
  }

  return NextResponse.json({ ok: true });
}
