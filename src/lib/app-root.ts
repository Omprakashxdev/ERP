import path from "path";

/**
 * Absolute path to the deployed application root (the directory that owns
 * public/ and private_uploads/). Under `next build` standalone output the
 * server runs with cwd = <app>/.next/standalone, whose contents are
 * regenerated on every build — uploads written under it are wiped or
 * shadowed by traced copies. Storage must therefore anchor to the app root,
 * not process.cwd(). ERP_APP_ROOT overrides detection; otherwise a
 * standalone cwd is walked up two levels back to the app root.
 */
export const APP_ROOT = (() => {
  if (process.env.ERP_APP_ROOT) return path.resolve(process.env.ERP_APP_ROOT);
  const cwd = process.cwd();
  return cwd.endsWith(path.join(".next", "standalone"))
    ? path.resolve(cwd, "..", "..")
    : cwd;
})();

/**
 * Kill-switch: in production, any resolved storage directory that is not
 * absolute or sits inside `/.next/` means writes would land in a build-owned,
 * replaceable tree — throw loudly instead of silently losing user files.
 */
export function assertSafeStoragePath(dir: string): string {
  if (process.env.NODE_ENV === "production") {
    if (!path.isAbsolute(dir)) {
      throw new Error(
        `[storage] Refusing non-absolute storage dir: ${dir}`
      );
    }
    const norm = dir.split(path.sep).join("/");
    if (norm.includes("/.next/") || norm.endsWith("/.next")) {
      throw new Error(
        `[storage] Refusing storage dir inside .next/ (wiped on every build): ${dir}`
      );
    }
  }
  return dir;
}

function resolveStorageDir(envVar: string, ...segments: string[]): string {
  const override = process.env[envVar];
  return assertSafeStoragePath(
    override ? path.resolve(override) : path.join(APP_ROOT, ...segments)
  );
}

/** Public uploads — served through /uploads/[...path] with auth + containment. */
export const PUBLIC_UPLOADS_DIR = resolveStorageDir(
  "PUBLIC_UPLOADS_DIR",
  "public",
  "uploads"
);

/** Private uploads — never served statically; auth-checked routes only. */
export const PRIVATE_UPLOADS_DIR = resolveStorageDir(
  "PRIVATE_UPLOADS_DIR",
  "private_uploads"
);

/** Progress-app photos — private storage with record-level GET routes. */
export const PROGRESS_PHOTO_DIR = resolveStorageDir(
  "PROGRESS_PHOTO_DIR",
  "private_uploads",
  "progress-photos"
);
