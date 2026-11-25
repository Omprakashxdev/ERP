import { describe, it, expect } from "vitest";
import { formatLinkedTaskDisplayTitle } from "@/lib/linked-task-title";

const TENDER = "Expression of Interest (EOI) for Empanelment of PMC";
const LONG_TENDER = "X".repeat(1000);

describe("formatLinkedTaskDisplayTitle", () => {
  it("strips the trailing ' — <tender name>' suffix", () => {
    expect(formatLinkedTaskDisplayTitle(`Pre-bid meeting — ${TENDER}`, TENDER)).toBe(
      "Pre-bid meeting"
    );
    expect(formatLinkedTaskDisplayTitle(`EMD deposit — ${TENDER}`, TENDER)).toBe(
      "EMD deposit"
    );
  });

  it("strips the suffix even for a 1,000-character tender name", () => {
    expect(
      formatLinkedTaskDisplayTitle(`Bidding last date — ${LONG_TENDER}`, LONG_TENDER)
    ).toBe("Bidding last date");
  });

  it("handles en-dash and hyphen separators", () => {
    expect(formatLinkedTaskDisplayTitle(`Task A – ${TENDER}`, TENDER)).toBe("Task A");
    expect(formatLinkedTaskDisplayTitle(`Task A - ${TENDER}`, TENDER)).toBe("Task A");
  });

  it("leaves titles without the suffix untouched", () => {
    const title = "Tender opening date — Some other tender";
    expect(formatLinkedTaskDisplayTitle(title, TENDER)).toBe(title);
    expect(formatLinkedTaskDisplayTitle("Standalone note", TENDER)).toBe(
      "Standalone note"
    );
  });

  it("does not strip when the tender name appears mid-title only", () => {
    const title = `${TENDER} — extra detail`;
    expect(formatLinkedTaskDisplayTitle(title, TENDER)).toBe(title);
  });

  it("returns the title unchanged for blank or missing tender names", () => {
    const title = `Pre-bid meeting — ${TENDER}`;
    expect(formatLinkedTaskDisplayTitle(title, "")).toBe(title);
    expect(formatLinkedTaskDisplayTitle(title, "   ")).toBe(title);
    expect(formatLinkedTaskDisplayTitle(title, null)).toBe(title);
    expect(formatLinkedTaskDisplayTitle(title, undefined)).toBe(title);
  });
});
