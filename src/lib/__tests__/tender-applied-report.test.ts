import { describe, it, expect, vi, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { runReport } from "../reports";
import { buildReportCsv, csvEscapeCell } from "../report-csv";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tender: { findMany: vi.fn() },
  },
}));

const prismaMock = prisma as any;

const D = (iso: string) => new Date(iso);

const fullRow = {
  tenderDate: D("2026-11-01"),
  name: "Construction of 4-Lane Bridge over River Sabarmati, Phase II",
  tenderId: "TND-2026-099",
  status: "SUBMITTED",
  department: "PWD",
  state: "Gujarat",
  city: "Ahmedabad",
  platform: "nProcure",
  workName: "Bridge Works",
  workType: "CIVIL",
  serviceType: "PMC",
  preBidMeetingDate: D("2026-10-05"),
  preBidMeetingAttended: true,
  preBidMeetingDetails: "Attended with client rep",
  biddingLastDate: D("2026-11-10"),
  dateOfOpening: D("2026-11-12"),
  tenderFeeAmount: "25000.00",
  tenderFeeDate: D("2026-10-20"),
  tenderFeeMode: "DD",
  tenderFeeInstrumentNumber: "DD-458721",
  emdAmount: "150000.00",
  emdDate: D("2026-10-22"),
  emdMode: "BG",
  emdInstrumentNumber: "BG-102938",
  emdReturnCollectionDate: D("2026-12-01"),
  securityDepositAmount: "500000.00",
  securityDepositDate: D("2026-11-05"),
  securityDepositMode: "FDR",
  securityDepositInstrumentNumber: "FDR-776655",
  securityDepositAmountDate: D("2027-01-15"),
  advertisementCopyPath: "/uploads/tenders/ad-copy.pdf",
  ratesCopyPath: "uploads/tenders/rates.xlsx",
  remarks: "Priority bid — follow up weekly",
  l1ContractorName: "Alpha Infra",
  l1City: "Surat",
  l1Amount: "9800000.50",
  l1DocumentPath: "/uploads/tenders/l1-doc.pdf",
  l2ContractorName: "Beta Constructions",
  l2City: "Vadodara",
  l2Amount: "10100000",
  l2DocumentPath: null,
  l3ContractorName: "Gamma Builders",
  l3City: "Rajkot",
  l3Amount: "11500000",
  l3DocumentPath: "/uploads/tenders/l3-doc.pdf",
  priceComparison: "L1 below estimate by 4%",
  negotiationMeetingDate: D("2026-11-20"),
  negotiationMeeting: "Rate rationalization discussed",
  negotiationMeetingAttended: true,
  client: { id: "ccl1", name: "Acme Corp", abbreviation: "AC" },
  concernAuthority: { name: "Nehalkumar Sata" },
  attachments: [
    { category: "ATTACHMENT_COPY", fileName: "tender-notice.pdf", label: null },
    { category: "ATTACHMENT_COPY", fileName: "soqr.pdf", label: null },
    { category: "DOCUMENT", fileName: "reg-cert.pdf", label: "Registration Certificate" },
    { category: "DOCUMENT", fileName: "gst.pdf", label: null },
  ],
};

const EXPECTED_COLUMNS = [
  // Details
  "Tender Date", "Tender Name", "Tender ID", "Tender Status", "Department",
  "Client", "State", "City", "Platform", "Concerned Authority", "Work Name",
  "Work Type", "Service Type",
  // Timeline & Fees
  "Pre-bid Meeting Date", "Pre-bid Meeting Attended", "Pre-bid Meeting Details",
  "Bidding Last Date", "Date of Opening",
  "Tender Fee Amount (₹)", "Tender Fee Date", "Tender Fee Mode",
  "Tender Fee Instrument Number",
  "EMD Amount (₹)", "EMD Date", "EMD Mode", "EMD Instrument Number",
  "EMD Return & Collection Date",
  "Security Deposit Amount (₹)", "Security Deposit Date", "Security Deposit Mode",
  "Security Deposit Instrument Number",
  "Security Deposit EMD Return & Collection Date",
  "Attachment Copy",
  // Documents
  "Advertisement Copy", "Rates Copy", "Additional Documents", "Remarks",
  // Price Comparison
  "L1 Contractor", "L1 City", "L1 Amount (₹)", "L1 Stage Document",
  "L2 Contractor", "L2 City", "L2 Amount (₹)", "L2 Stage Document",
  "L3 Contractor", "L3 City", "L3 Amount (₹)", "L3 Stage Document",
  "Price Comparison",
  "Negotiation Meeting Date", "Negotiation Meeting Attended",
  "Negotiation Meeting Details",
];

// Minimal RFC-4180 parser: returns array of rows, each an array of cell strings.
function parseCsv(csv: string): string[][] {
  const src = csv.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== "") rows.push(row);
  return rows;
}

describe("tender-applied full-field report", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.tender.findMany.mockResolvedValue([fullRow]);
  });

  it("exposes every Tender field across all 4 tabs as columns", async () => {
    const result = await runReport("tender-applied");
    expect(result.columns).toEqual(EXPECTED_COLUMNS);
  });

  it("maps every field value accurately", async () => {
    const result = await runReport("tender-applied");
    const row = result.rows[0];
    expect(row["Tender Date"]).toEqual(D("2026-11-01"));
    expect(row["Tender Name"]).toBe(fullRow.name);
    expect(row["Tender ID"]).toBe("TND-2026-099");
    expect(row["Tender Status"]).toBe("SUBMITTED");
    expect(row["Department"]).toBe("PWD");
    expect(row["Client"]).toBe("Acme Corp");
    expect(row["State"]).toBe("Gujarat");
    expect(row["City"]).toBe("Ahmedabad");
    expect(row["Platform"]).toBe("nProcure");
    expect(row["Concerned Authority"]).toBe("Nehalkumar Sata");
    expect(row["Work Name"]).toBe("Bridge Works");
    expect(row["Work Type"]).toBe("CIVIL");
    expect(row["Service Type"]).toBe("PMC");
    expect(row["Pre-bid Meeting Date"]).toEqual(D("2026-10-05"));
    expect(row["Pre-bid Meeting Attended"]).toBe("Yes");
    expect(row["Pre-bid Meeting Details"]).toBe("Attended with client rep");
    expect(row["Bidding Last Date"]).toEqual(D("2026-11-10"));
    expect(row["Date of Opening"]).toEqual(D("2026-11-12"));
    expect(row["Tender Fee Amount (₹)"]).toBe(25000);
    expect(row["Tender Fee Date"]).toEqual(D("2026-10-20"));
    expect(row["Tender Fee Mode"]).toBe("DD");
    expect(row["EMD Amount (₹)"]).toBe(150000);
    expect(row["EMD Date"]).toEqual(D("2026-10-22"));
    expect(row["EMD Mode"]).toBe("BG");
    expect(row["EMD Return & Collection Date"]).toEqual(D("2026-12-01"));
    expect(row["Security Deposit Amount (₹)"]).toBe(500000);
    expect(row["Security Deposit Date"]).toEqual(D("2026-11-05"));
    expect(row["Negotiation Meeting Date"]).toEqual(D("2026-11-20"));
    expect(row["Negotiation Meeting Attended"]).toBe("Yes");
    expect(row["Negotiation Meeting Details"]).toBe("Rate rationalization discussed");
    expect(row["Remarks"]).toBe("Priority bid — follow up weekly");
    for (const v of Object.values(row)) {
      expect(v).not.toBeNull();
      expect(v).not.toBeUndefined();
      expect(v).not.toBe("[object Object]");
    }
  });

  it("preserves Point 5 instrument columns and Point 6 exact label", async () => {
    const result = await runReport("tender-applied");
    expect(result.columns).toEqual(
      expect.arrayContaining([
        "Tender Fee Instrument Number",
        "EMD Instrument Number",
        "Security Deposit Instrument Number",
        "Security Deposit EMD Return & Collection Date",
      ])
    );
    const row = result.rows[0];
    expect(row["Tender Fee Instrument Number"]).toBe("DD-458721");
    expect(row["EMD Instrument Number"]).toBe("BG-102938");
    expect(row["Security Deposit Instrument Number"]).toBe("FDR-776655");
    expect(row["Security Deposit EMD Return & Collection Date"]).toEqual(D("2027-01-15"));
  });

  it("separates ATTACHMENT_COPY from DOCUMENT attachments readably", async () => {
    const result = await runReport("tender-applied");
    const row = result.rows[0];
    expect(row["Attachment Copy"]).toBe("tender-notice.pdf, soqr.pdf");
    expect(row["Additional Documents"]).toBe("Registration Certificate, gst.pdf");
  });

  it("renders file-path columns as filenames, never raw /uploads/ paths", async () => {
    const result = await runReport("tender-applied");
    const row = result.rows[0];
    expect(row["Advertisement Copy"]).toBe("ad-copy.pdf");
    expect(row["Rates Copy"]).toBe("rates.xlsx");
    expect(row["L1 Stage Document"]).toBe("l1-doc.pdf");
    expect(row["L2 Stage Document"]).toBe("—");
    expect(row["L3 Stage Document"]).toBe("l3-doc.pdf");
    for (const v of Object.values(row)) {
      expect(String(v)).not.toContain("/uploads/");
    }
  });

  it("emits em dashes for every empty optional field", async () => {
    prismaMock.tender.findMany.mockResolvedValue([
      { tenderDate: D("2026-01-01"), name: "Sparse", status: "DRAFT" },
    ]);
    const result = await runReport("tender-applied");
    const row = result.rows[0];
    expect(row["Concerned Authority"]).toBe("—");
    expect(row["Attachment Copy"]).toBe("—");
    expect(row["Additional Documents"]).toBe("—");
    expect(row["L1 Stage Document"]).toBe("—");
    expect(row["Pre-bid Meeting Attended"]).toBe("No");
    expect(row["Negotiation Meeting Attended"]).toBe("No");
    expect(row["Client"]).toBe("—");
  });
});

describe("report CSV serialization", () => {
  it("keeps column integrity with 1000-char multiline names, commas and quotes", () => {
    const longName = `${"A".repeat(990)}, Phase "B"\nSecond line`;
    const columns = ["Tender Name", "Remarks", "Amount"];
    const rows = [
      {
        "Tender Name": longName,
        Remarks: 'He said "ship, now"',
        Amount: 1234.5,
      },
    ];
    const csv = buildReportCsv(columns, rows);
    const parsed = parseCsv(csv);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual(columns);
    expect(parsed[1]).toHaveLength(parsed[0].length);
    expect(parsed[1][0]).toBe(longName);
    expect(parsed[1][1]).toBe('He said "ship, now"');
  });

  it("neutralizes formula-injection payloads in string cells", () => {
    expect(csvEscapeCell("=1+2")).toBe("'=1+2");
    expect(csvEscapeCell("+cmd")).toBe("'+cmd");
    expect(csvEscapeCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvEscapeCell("\tescaped")).toBe("'\tescaped");
    // numbers and normal strings untouched
    expect(csvEscapeCell(-5)).toBe("-5");
    expect(csvEscapeCell("plain text")).toBe("plain text");
    expect(csvEscapeCell(null)).toBe("");
  });
});
