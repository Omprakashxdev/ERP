/**
 * Idempotent TypeMaster seed — canonical service types for the Project
 * Master "Service type" dropdown (Masters & Lookup Data → Type Master).
 *
 * Re-run safe: upserts on the unique `name` column, `update: {}` never
 * overwrites existing rows. Add more types (DPR, SUPERVISION, custom)
 * through the Masters UI or by extending DEFAULT_SERVICE_TYPES.
 *
 *   npx tsx scripts/seed-type-master.ts
 */
import { DEFAULT_SERVICE_TYPES, seedServiceTypes } from "../src/lib/service-type";

async function main() {
  await seedServiceTypes();
  console.log(`TypeMaster seeded: ${DEFAULT_SERVICE_TYPES.join(", ")}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
