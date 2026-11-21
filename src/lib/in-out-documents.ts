import path from "path";
import { PRIVATE_UPLOADS_DIR, PUBLIC_UPLOADS_DIR } from "./app-root";

// Shared storage constants for In-Out Register attachments.
// Private uploads live OUTSIDE public/ and outside .next/, so they are
// never served without the auth checks in /api/in-out-documents and are
// never wiped by `next build` or the standalone bundle copy. APP_ROOT keeps
// them anchored to the app root even when standalone runs with a
// .next/standalone cwd.
export const INOUT_PRIVATE_PREFIX = "inout-priv/";
export const INOUT_PRIVATE_DIR = path.join(
  PRIVATE_UPLOADS_DIR,
  "in-out-register"
);
export const INOUT_LEGACY_PUBLIC_DIR = PUBLIC_UPLOADS_DIR;
