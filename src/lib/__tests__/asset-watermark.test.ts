import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import path from "path";
import sharp from "sharp";
import { applyTextWatermark, escapeXmlText } from "../image-watermark";

const mockAuth = vi.fn(async (..._a: any[]) => null as any);
const mockPerm = vi.fn(async (..._a: any[]) => true as any);
const mockReadFile = vi.fn(async (..._a: any[]) => Buffer.alloc(0) as any);
const mockWriteFile = vi.fn(async (..._a: any[]) => {});
const mockMkdir = vi.fn(async (..._a: any[]) => {});
const mockUnlink = vi.fn(async (..._a: any[]) => {});
const mockAssetFindMany = vi.fn(async (..._a: any[]) => [] as any);
const mockAssetFindUnique = vi.fn(async (..._a: any[]) => null as any);
const mockAssetUpdate = vi.fn(async (..._a: any[]) => ({}));
const mockAudit = vi.fn(async (..._a: any[]) => {});
const mockSanitize = vi.fn(async (v: unknown) => v);

vi.mock("@/lib/actions/wrapper", () => ({
  withPermission: (_r: string, _a: string, fn: (u: unknown) => unknown) =>
    (async () => {
      try {
        return {
          success: true,
          data: await fn({ id: "u1", role: "ADMIN" }),
        };
      } catch (e) {
        return {
          success: false,
          error: e instanceof Error ? e.message : "Action failed",
        };
      }
    })(),
  checkRateLimit: vi.fn(),
  audit: (...a: unknown[]) => mockAudit(...a),
  sanitizeForAudit: (v: unknown) => mockSanitize(v),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: () => mockAuth() }));
vi.mock("@/lib/authz", () => ({
  hasPermissionWithOverrides: (...args: unknown[]) => mockPerm(...args),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    asset: {
      findMany: (...a: unknown[]) => mockAssetFindMany(...a),
      findUnique: (...a: unknown[]) => mockAssetFindUnique(...a),
      update: (...a: unknown[]) => mockAssetUpdate(...a),
    },
    staff: {
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => null),
    },
  },
}));
vi.mock("fs/promises", () => ({
  readFile: (...args: unknown[]) => mockReadFile(...args),
  writeFile: (...args: unknown[]) => mockWriteFile(...args),
  mkdir: (...args: unknown[]) => mockMkdir(...args),
  unlink: (...args: unknown[]) => mockUnlink(...args),
}));
vi.mock("fs", () => ({ existsSync: vi.fn(() => true) }));

const ADMIN = { user: { id: "u1", email: "a@b.c", role: "ADMIN" } };

async function makePng(width = 240, height = 120): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 220, g: 220, b: 220 },
    },
  })
    .png()
    .toBuffer();
}

function postReq(
  files: { name: string; type: string; buf: Buffer }[],
  watermark = ""
) {
  const fd = new FormData();
  for (const f of files) {
    fd.append("file", new File([new Uint8Array(f.buf)], f.name, { type: f.type }));
  }
  fd.append("watermark", watermark);
  return new NextRequest("http://localhost:3000/api/asset-images", {
    method: "POST",
    body: fd,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(ADMIN);
  mockPerm.mockResolvedValue(true);
  mockAssetFindMany.mockResolvedValue([]);
  mockAssetFindUnique.mockResolvedValue(null);
});

// Written-file calls where the target is a DISPLAY file (not an orig_* copy)
function displayWrites() {
  return mockWriteFile.mock.calls.filter(
    (c) => !path.basename(String(c[0])).startsWith("orig_")
  );
}

describe("escapeXmlText", () => {
  it("escapes SVG-hostile characters", () => {
    expect(escapeXmlText(`a & b <c> "d" 'e'`)).toBe(
      "a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;"
    );
  });
});

describe("applyTextWatermark", () => {
  it("returns a valid image buffer with matching dimensions", async () => {
    const src = await makePng(240, 120);
    const out = await applyTextWatermark(src, "SAEC Property - IT/Keyboard/7");
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(240);
    expect(meta.height).toBe(120);
    expect(meta.format).toBe("png");
    // watermarking changed the bytes
    expect(out.equals(src)).toBe(false);
  });

  it("handles special characters without breaking SVG rendering", async () => {
    const src = await makePng();
    const out = await applyTextWatermark(src, `A&B <x> "q" 'a' / \\ 100%`);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("png");
    expect(out.length).toBeGreaterThan(0);
  });

  it("returns the original buffer for empty/whitespace text", async () => {
    const src = await makePng();
    expect(await applyTextWatermark(src, "")).toBe(src);
    expect(await applyTextWatermark(src, "   ")).toBe(src);
  });

  it("preserves jpeg and webp output formats", async () => {
    const jpeg = await sharp(await makePng()).jpeg().toBuffer();
    const out = await sharp(await applyTextWatermark(jpeg, "WM"))
      .metadata();
    expect(out.format).toBe("jpeg");

    const webp = await sharp(await makePng()).webp().toBuffer();
    const out2 = await sharp(await applyTextWatermark(webp, "WM")).metadata();
    expect(out2.format).toBe("webp");
  });
});

describe("/api/asset-images POST", () => {
  it("uploads multiple images in one request and watermarks all of them", async () => {
    const a = await makePng(200, 100);
    const b = await makePng(300, 150);
    const { POST } = await import("@/app/api/asset-images/route");

    const res = await POST(
      postReq(
        [
          { name: "one.png", type: "image/png", buf: a },
          { name: "two.png", type: "image/png", buf: b },
        ],
        "SAEC-A1"
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.images).toHaveLength(2);
    expect(body.images[0].path).toMatch(/^assetimg\//);
    expect(body.images[1].path).toMatch(/^assetimg\//);

    // Each upload writes a clean orig_* + a stamped display file
    expect(mockWriteFile).toHaveBeenCalledTimes(4);
    const origWrites = mockWriteFile.mock.calls.filter((c) =>
      path.basename(String(c[0])).startsWith("orig_")
    );
    expect(origWrites).toHaveLength(2);
    expect((origWrites[0][1] as Buffer).equals(a)).toBe(true);
    expect((origWrites[1][1] as Buffer).equals(b)).toBe(true);

    // Every display file was stamped (bytes differ from the source upload)
    const displays = displayWrites();
    expect(displays).toHaveLength(2);
    expect((displays[0][1] as Buffer).equals(a)).toBe(false);
    expect((displays[1][1] as Buffer).equals(b)).toBe(false);
    const m0 = await sharp(displays[0][1] as Buffer).metadata();
    const m1 = await sharp(displays[1][1] as Buffer).metadata();
    expect(m0.width).toBe(200);
    expect(m1.width).toBe(300);
  });

  it("stores the image unchanged when no watermark is provided", async () => {
    const a = await makePng();
    const { POST } = await import("@/app/api/asset-images/route");
    const res = await POST(
      postReq([{ name: "plain.png", type: "image/png", buf: a }], "")
    );
    expect(res.status).toBe(200);
    const displays = displayWrites();
    expect(displays).toHaveLength(1);
    expect((displays[0][1] as Buffer).equals(a)).toBe(true);
  });

  it("rejects unauthorized users with 403", async () => {
    mockPerm.mockResolvedValue(false);
    const a = await makePng();
    const { POST } = await import("@/app/api/asset-images/route");
    const res = await POST(
      postReq([{ name: "x.png", type: "image/png", buf: a }], "WM")
    );
    expect(res.status).toBe(403);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated users with 401", async () => {
    mockAuth.mockResolvedValue(null);
    const a = await makePng();
    const { POST } = await import("@/app/api/asset-images/route");
    const res = await POST(
      postReq([{ name: "x.png", type: "image/png", buf: a }], "WM")
    );
    expect(res.status).toBe(401);
  });

  it("rejects non-image files with 400", async () => {
    const { POST } = await import("@/app/api/asset-images/route");
    const res = await POST(
      postReq(
        [{ name: "evil.txt", type: "text/plain", buf: Buffer.from("hello") }],
        "WM"
      )
    );
    expect(res.status).toBe(400);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });
});

describe("/api/asset-images GET", () => {
  it("enforces assets:read and serves stored images", async () => {
    const img = await makePng();
    mockReadFile.mockResolvedValue(img);
    const { GET } = await import("@/app/api/asset-images/route");
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/asset-images?path=${encodeURIComponent("assetimg/1_0_one.png")}`
      )
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
  });

  it("rejects users without assets read permission", async () => {
    mockPerm.mockResolvedValue(false);
    const { GET } = await import("@/app/api/asset-images/route");
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/asset-images?path=${encodeURIComponent("assetimg/1_0_one.png")}`
      )
    );
    expect(res.status).toBe(403);
  });

  it("rejects path traversal", async () => {
    const { GET } = await import("@/app/api/asset-images/route");
    const res = await GET(
      new NextRequest(
        `http://localhost:3000/api/asset-images?path=${encodeURIComponent("assetimg/../secret.png")}`
      )
    );
    expect(res.status).toBe(400);
  });
});

describe("updateAsset — order-independent watermarking", () => {
  const DISPLAY = "assetimg/1700000000_0_photo.png";

  it("re-stamps existing images when the watermark changes on save", async () => {
    const src = await makePng();
    mockAssetFindUnique.mockResolvedValue({
      id: "caaaaaaaaa",
      quantity: "1.00",
      assignedQuantity: null,
      images: [DISPLAY],
      watermark: "OLD-WM",
    });
    mockAssetUpdate.mockResolvedValue({ id: "caaaaaaaaa" });
    // First readFile = the clean orig_* original
    mockReadFile.mockResolvedValue(src);

    const { updateAsset } = await import("@/lib/actions/asset");
    const res = await updateAsset({
      id: "caaaaaaaaa",
      images: [DISPLAY],
      watermark: "NEW-WM",
    } as never);
    expect(res.success).toBe(true);

    // The display file was rewritten with freshly-stamped bytes
    const writes = displayWrites();
    expect(writes).toHaveLength(1);
    const stamped = writes[0][1] as Buffer;
    expect(stamped.equals(src)).toBe(false);
    const meta = await sharp(stamped).metadata();
    expect(meta.format).toBe("png");
  });

  it("restores the clean original when the watermark is cleared", async () => {
    const src = await makePng();
    mockAssetFindUnique.mockResolvedValue({
      id: "caaaaaaaaa",
      quantity: "1.00",
      assignedQuantity: null,
      images: [DISPLAY],
      watermark: "OLD-WM",
    });
    mockAssetUpdate.mockResolvedValue({ id: "caaaaaaaaa" });
    mockReadFile.mockResolvedValue(src);

    const { updateAsset } = await import("@/lib/actions/asset");
    const res = await updateAsset({
      id: "caaaaaaaaa",
      images: [DISPLAY],
      watermark: null,
    } as never);
    expect(res.success).toBe(true);

    const writes = displayWrites();
    expect(writes).toHaveLength(1);
    expect((writes[0][1] as Buffer).equals(src)).toBe(true);
  });

  it("does not touch files when neither images nor watermark is sent", async () => {
    mockAssetFindUnique.mockResolvedValue({
      id: "caaaaaaaaa",
      quantity: "1.00",
      assignedQuantity: null,
      images: [DISPLAY],
      watermark: "OLD-WM",
    });
    mockAssetUpdate.mockResolvedValue({ id: "caaaaaaaaa" });

    const { updateAsset } = await import("@/lib/actions/asset");
    const res = await updateAsset({
      id: "caaaaaaaaa",
      name: "Renamed",
    } as never);
    expect(res.success).toBe(true);
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockUnlink).not.toHaveBeenCalled();
  });

  it("deletes display + original files for images removed from the list", async () => {
    mockAssetFindUnique.mockResolvedValue({
      id: "caaaaaaaaa",
      quantity: "1.00",
      assignedQuantity: null,
      images: [DISPLAY, "assetimg/1700000000_1_other.png"],
      watermark: "WM",
    });
    mockAssetUpdate.mockResolvedValue({ id: "caaaaaaaaa" });
    mockReadFile.mockResolvedValue(await makePng());

    const { updateAsset } = await import("@/lib/actions/asset");
    const res = await updateAsset({
      id: "caaaaaaaaa",
      images: [DISPLAY],
      watermark: "WM",
    } as never);
    expect(res.success).toBe(true);

    const unlinked = mockUnlink.mock.calls.map((c) => String(c[0]));
    expect(unlinked.some((p) => p.endsWith("1700000000_1_other.png"))).toBe(true);
    expect(unlinked.some((p) => p.endsWith("orig_1700000000_1_other.png"))).toBe(true);
  });
});
