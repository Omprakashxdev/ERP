/**
 * Server-authoritative register serial issuance ([CODE/]INW|OUT/FY-YY/NNN).
 *
 * - FY is derived from the server-side issuance timestamp in Asia/Kolkata
 *   (Apr–Mar), never from client-controlled dates.
 * - Issuance is a single atomic INSERT..ON CONFLICT DO UPDATE on
 *   RegisterSerialCounter, inside the caller's transaction — concurrent
 *   creates cannot receive the same number and a rolled-back transaction
 *   rolls the counter back too.
 * - Issued numbers are permanent: counters never decrease, so edited or
 *   deleted entries never recycle a serial.
 * - On first touch the counter self-initializes from the maximum
 *   well-formed serial already in InOutRegister, preserving history.
 * - The sequence is shared per direction+FY across branches: an
 *   unprefixed OUT/2026-27/010, a RJT/OUT/2026-27/011 and an
 *   AMD/OUT/2026-27/012 all consume the same monotonic counter.
 */
import { Prisma } from "@prisma/client";
import { getIndianFinancialYear } from "@/lib/date-utils";

type SerialDirection = "INWARD" | "OUTWARD";
type Tx = Prisma.TransactionClient;

function scopeFor(direction: SerialDirection, fy: string): string {
  return `${direction === "INWARD" ? "INW" : "OUT"}/${fy}`;
}

/**
 * Atomically issue the next serial for a direction inside transaction `tx`.
 * `issuedAt` defaults to the server clock (IST FY); pass an explicit Date
 * only from trusted server-side flows (e.g. backfill), never from input.
 * `branchCode` (e.g. "RJT") prefixes the issued serial as
 * `RJT/OUT/2026-27/011`; the sequence itself stays shared per direction+FY
 * regardless of branch.
 */
export async function issueRegisterSerialNo(
  tx: Tx,
  direction: SerialDirection,
  issuedAt?: Date,
  branchCode?: string | null
): Promise<string> {
  const fy = getIndianFinancialYear(issuedAt ?? new Date());
  const scope = scopeFor(direction, fy);

  const rows = await tx.$queryRaw<{ lastSeq: number }[]>`
    INSERT INTO "RegisterSerialCounter" ("scope", "lastSeq")
    SELECT ${scope},
           COALESCE((
             SELECT MAX(NULLIF(regexp_replace(
               regexp_replace("serialNo", '^.*/', ''), '[^0-9]', '', 'g'), '')::int)
             FROM "InOutRegister"
             WHERE "serialNo" LIKE ${'%' + scope + '/%'}
           ), 0) + 1
    ON CONFLICT ("scope")
    DO UPDATE SET "lastSeq" = "RegisterSerialCounter"."lastSeq" + 1
    RETURNING "lastSeq";
  `;

  const seq = rows[0].lastSeq;
  const branchPrefix = branchCode ? `${branchCode}/` : "";
  return `${branchPrefix}${scope}/${String(seq).padStart(3, "0")}`;
}

/**
 * Raise the counter for an explicit serial (bulk import of historical
 * records). Keeps future issuance above any imported number without
 * renumbering it. Accepts both unprefixed (OUT/2026-27/010) and
 * branch-prefixed (RJT/OUT/2026-27/011) serials. No-op for malformed values.
 */
export async function bumpRegisterSerialCounter(
  tx: Tx,
  serialNo: string
): Promise<void> {
  const m = /^(?:[A-Z0-9-]+\/)?((?:INW|OUT))\/(\d{4}-\d{2})\/(\d+)$/i.exec(
    serialNo.trim()
  );
  if (!m) return;
  const scope = `${m[1].toUpperCase()}/${m[2]}`;
  const seq = parseInt(m[3], 10);
  await tx.$executeRaw`
    INSERT INTO "RegisterSerialCounter" ("scope", "lastSeq")
    VALUES (${scope}, ${seq})
    ON CONFLICT ("scope")
    DO UPDATE SET "lastSeq" = GREATEST("RegisterSerialCounter"."lastSeq", ${seq});
  `;
}

/**
 * Editable default for the Outward "Outgoing Document Ref. No" —
 * `${code ? code + "/" : ""}OUT/${DDMMYYYY}/${seq}` derived from the
 * selected branch code, the document date, and the pending serial's
 * sequence (the numeric tail of the serial preview, which already carries
 * any branch prefix, e.g. RJT/OUT/2026-27/011 → seq 011).
 */
export function buildOutwardDefaultRefNo(
  branchCode: string | null | undefined,
  documentDate: string | Date | null | undefined,
  serialNo: string | null | undefined
): string {
  if (!serialNo || !documentDate) return "";
  const seq = serialNo.split("/").pop()?.trim();
  if (!seq || !/^\d+$/.test(seq)) return "";
  const d =
    typeof documentDate === "string"
      ? new Date(`${documentDate}T00:00:00`)
      : documentDate;
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${branchCode ? `${branchCode}/` : ""}OUT/${dd}${mm}${yyyy}/${seq}`;
}
