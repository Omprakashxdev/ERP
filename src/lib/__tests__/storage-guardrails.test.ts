import { describe, it, expect, vi, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { assertSafeStoragePath } from "../app-root";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("assertSafeStoragePath", () => {
  it("throws in production for a path inside .next/standalone", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() =>
      assertSafeStoragePath("/var/www/app/.next/standalone/private_uploads")
    ).toThrow(/\.next/);
  });

  it("throws in production for a non-absolute path", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => assertSafeStoragePath("private_uploads")).toThrow(
      /non-absolute/
    );
    expect(() => assertSafeStoragePath("./uploads")).toThrow(/non-absolute/);
  });

  it("accepts an absolute persistent path in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(
      assertSafeStoragePath("/var/data/saec-erp/private_uploads")
    ).toBe("/var/data/saec-erp/private_uploads");
    expect(assertSafeStoragePath("/var/www/app/private_uploads")).toBe(
      "/var/www/app/private_uploads"
    );
  });

  it("does not throw outside production", () => {
    vi.stubEnv("NODE_ENV", "test");
    expect(assertSafeStoragePath("private_uploads")).toBe("private_uploads");
  });
});

describe("storage path guardrail — no process.cwd() storage refs", () => {
  const SRC = path.resolve(__dirname, "..", "..");
  const STORAGE_PATTERN = /private_uploads|public\/uploads|progress[_-]photos/;
  const violations: string[] = [];

  function walk(dir: string) {
    for (const entry of readdirSync(dir)) {
      const abs = path.join(dir, entry);
      if (statSync(abs).isDirectory()) {
        if (entry === "__tests__" || entry === "node_modules") continue;
        walk(abs);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry) || entry.endsWith(".test.ts")) continue;
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (rel === "lib/app-root.ts") continue;
      const content = readFileSync(abs, "utf8");
      if (content.includes("process.cwd()") && STORAGE_PATTERN.test(content)) {
        violations.push(rel);
      }
    }
  }

  it("no source file resolves upload storage via process.cwd()", () => {
    walk(SRC);
    expect(violations).toEqual([]);
  });
});
