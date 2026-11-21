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

/** Public uploads — served through /uploads/[...path] with auth + containment. */
export const PUBLIC_UPLOADS_DIR = path.join(APP_ROOT, "public", "uploads");

/** Private uploads — never served statically; auth-checked routes only. */
export const PRIVATE_UPLOADS_DIR = path.join(APP_ROOT, "private_uploads");
