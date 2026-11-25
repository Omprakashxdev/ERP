import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  combineConsultancyBillCertificateCopies,
  CONTRACTOR_BILL_ATTACHMENT_MODULE,
  ContractorBillAttachmentItem,
} from "@/lib/contractor-bill-attachments";
import {
  contractorBillCreateSchema,
  contractorBillUpdateSchema,
} from "@/lib/schemas/contractor-bill";

const ROOT = join(__dirname, "../../..");
const VALID_CUID = "clh1a2b3c4d5e6f7g8h9i0j1";

const att = (
  over: Partial<ContractorBillAttachmentItem> = {}
): ContractorBillAttachmentItem => ({
  id: "a1",
  path: "/uploads/contractor-bill-attachment/x.pdf",
  fileName: "x.pdf",
  fileSize: 100,
  label: null,
  ...over,
});

describe("combineConsultancyBillCertificateCopies", () => {
  it("returns empty when no legacy path and no attachments", () => {
    expect(combineConsultancyBillCertificateCopies(null, [])).toEqual([]);
  });
  it("returns legacy-only item", () => {
    const out = combineConsultancyBillCertificateCopies("/uploads/legacy.pdf", []);
    expect(out).toHaveLength(1);
    expect(out[0].path).toBe("/uploads/legacy.pdf");
    expect(out[0].source).toBe("legacy");
  });
  it("returns multi-file attachments", () => {
    const out = combineConsultancyBillCertificateCopies(null, [
      att(),
      att({ id: "a2", path: "/uploads/y.pdf" }),
    ]);
    expect(out).toHaveLength(2);
  });
  it("combines legacy + new, deduped by path, legacy first", () => {
    const out = combineConsultancyBillCertificateCopies("/uploads/x.pdf", [
      att({ path: "/uploads/x.pdf" }),
      att({ id: "a2", path: "/uploads/z.pdf" }),
    ]);
    expect(out.map((c) => c.path)).toEqual(["/uploads/x.pdf", "/uploads/z.pdf"]);
  });
});

describe("contractor-bill-attachments 'use server' guardrail", () => {
  it("exports only async functions", () => {
    const src = readFileSync(
      join(ROOT, "src/lib/actions/contractor-bill-attachments.ts"),
      "utf8"
    );
    expect(src).toContain('"use server"');
    const bad = src.match(/^export (?!async function|type |interface )/gm);
    expect(bad).toBeNull();
  });
  it("pins uploads to the contractor-bill-attachment module", () => {
    expect(CONTRACTOR_BILL_ATTACHMENT_MODULE).toBe("contractor-bill-attachment");
    const src = readFileSync(
      join(ROOT, "src/lib/actions/contractor-bill-attachments.ts"),
      "utf8"
    );
    expect(src).toContain("CONTRACTOR_BILL_ATTACHMENT_MODULE");
    expect(src).toContain("..");
  });
});

describe("contractor-bill schema optional removed fields", () => {
  it("create parses cleanly without status/gross/sgst/cgst", () => {
    const parsed = contractorBillCreateSchema.parse({
      projectId: VALID_CUID,
      scheme: "1st RA",
    });
    expect(parsed.grossAmount).toBeUndefined();
    expect(parsed.sgst).toBeUndefined();
    expect(parsed.cgst).toBeUndefined();
    expect(parsed.status).toBeUndefined();
  });
  it("update applies sent-keys filter so omitted fields are preserved", () => {
    const src = readFileSync(
      join(ROOT, "src/lib/actions/contractor-bill.ts"),
      "utf8"
    );
    expect(src).toContain("Object.keys(input as Record<string, unknown>)");
    expect(src).toContain("data.status ?? existing.status");
    contractorBillUpdateSchema.parse({ id: VALID_CUID });
  });
});

describe("Points 19-21 UI source assertions", () => {
  const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

  it("Agency Bills uses Agency RA Bill Number", () => {
    expect(read("src/app/dashboard/due-bills/due-bill-form.tsx")).toContain(
      "Agency RA Bill Number"
    );
    expect(read("src/app/dashboard/due-bills/due-bills-table.tsx")).toContain(
      "Agency RA Bill No."
    );
  });

  it("Consultancy Bills uses Consultancy Bill Number with clean __none display", () => {
    const form = read(
      "src/app/dashboard/contractor-bills/contractor-bill-form.tsx"
    );
    expect(form).toContain("Consultancy Bill Number");
    expect(form).not.toContain(">RA Bill Number<");
    expect(form).toContain('value === "__none" ? "None"');
    const table = read(
      "src/app/dashboard/contractor-bills/contractor-bills-table.tsx"
    );
    expect(table).toContain("Consultancy Bill No.");
  });

  it("Consultancy Bills removed Status/Gross/SGST/CGST inputs and old summary cards", () => {
    const form = read(
      "src/app/dashboard/contractor-bills/contractor-bill-form.tsx"
    );
    expect(form).not.toContain('htmlFor="status"');
    expect(form).not.toContain('htmlFor="grossAmount"');
    expect(form).not.toContain('htmlFor="sgst"');
    expect(form).not.toContain('htmlFor="cgst"');
    expect(form).not.toContain("Fill 9% GST");
    expect(form).not.toContain(">Bill amount<");
    expect(form).not.toContain(">Pending<");
    const table = read(
      "src/app/dashboard/contractor-bills/contractor-bills-table.tsx"
    );
    for (const key of ['"gross"', '"sgst"', '"cgst"', '"billAmt"', '"status"']) {
      expect(table).not.toContain(`key: ${key}`);
      expect(table).not.toContain(`isVisible(${key})`);
    }
    const filters = read(
      "src/app/dashboard/contractor-bills/contractor-bills-filters.tsx"
    );
    expect(filters).not.toContain("contractor-bills-status");
    expect(filters).not.toContain('params.set("status"');
  });

  it("Consultancy Bills has Bill Certificate Copy multi-file UI + table column", () => {
    const form = read(
      "src/app/dashboard/contractor-bills/contractor-bill-form.tsx"
    );
    expect(form).toContain("Bill Certificate Copy");
    expect(form).toContain("Add Bill Certificate Copy");
    expect(form).not.toContain("Bill copy / document");
    const table = read(
      "src/app/dashboard/contractor-bills/contractor-bills-table.tsx"
    );
    expect(table).toContain('key: "billCert"');
    expect(table).toContain("Bill Cert. Copy");
    expect(table).toContain("combineConsultancyBillCertificateCopies");
  });

  it("Consultancy Bills top box shows Total Consultancy Fee Approved", () => {
    const form = read(
      "src/app/dashboard/contractor-bills/contractor-bill-form.tsx"
    );
    expect(form).toContain("Total Consultancy Fee Approved (₹)");
    expect(form).not.toContain("Project Estimated Cost (₹)");
  });

  it("reports use the renamed RA headers per module", () => {
    const reports = read("src/lib/reports.ts");
    expect(reports).toContain('"Agency RA Bill Number"');
    expect(reports).toContain('"Consultancy Bill Number"');
  });

  it("serve route enforces contractorBills read permission and linkage", () => {
    const route = read("src/app/api/contractor-bill-documents/route.ts");
    expect(route).toContain('"contractorBills"');
    expect(route).toContain("contractorBill");
    expect(route).toContain("PUBLIC_UPLOADS_DIR");
  });
});
