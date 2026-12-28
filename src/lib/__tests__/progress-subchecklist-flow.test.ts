import { describe, expect, it } from "vitest";
import { ProgressActivityStatus } from "@prisma/client";
import { evaluateSubchecklistTransition } from "@/lib/progress-subchecklist-flow";

const { NOT_STARTED, IN_PROGRESS, ON_HOLD, COMPLETED } = ProgressActivityStatus;

/**
 * Pure decision table for the sub-checklist state machine — the same
 * function the mobile app mirrors in Dart and the single writer
 * (applyCheckItemToggle) executes inside its transaction.
 */
describe("evaluateSubchecklistTransition", () => {
  it("never transitions a parent with zero check items", () => {
    for (const s of [NOT_STARTED, IN_PROGRESS, ON_HOLD, COMPLETED]) {
      expect(evaluateSubchecklistTransition(s, 0, 0)).toBe("NONE");
    }
  });

  it("first tick on NOT_STARTED auto-starts the parent", () => {
    expect(evaluateSubchecklistTransition(NOT_STARTED, 1, 3)).toBe("AUTO_START");
  });

  it("partial ticks on IN_PROGRESS leave the parent alone", () => {
    expect(evaluateSubchecklistTransition(IN_PROGRESS, 1, 3)).toBe("NONE");
    expect(evaluateSubchecklistTransition(IN_PROGRESS, 2, 3)).toBe("NONE");
  });

  it("last tick auto-completes any non-COMPLETED parent", () => {
    for (const s of [NOT_STARTED, IN_PROGRESS, ON_HOLD]) {
      expect(evaluateSubchecklistTransition(s, 3, 3)).toBe("AUTO_COMPLETE");
    }
  });

  it("unticking below total reopens a COMPLETED parent", () => {
    expect(evaluateSubchecklistTransition(COMPLETED, 2, 3)).toBe("AUTO_REVERT");
    expect(evaluateSubchecklistTransition(COMPLETED, 0, 3)).toBe("AUTO_REVERT");
  });

  it("a COMPLETED parent that is still fully ticked does nothing", () => {
    expect(evaluateSubchecklistTransition(COMPLETED, 3, 3)).toBe("NONE");
  });

  it("unticking on IN_PROGRESS stays IN_PROGRESS", () => {
    expect(evaluateSubchecklistTransition(IN_PROGRESS, 1, 3)).toBe("NONE");
    expect(evaluateSubchecklistTransition(IN_PROGRESS, 0, 3)).toBe("NONE");
  });
});
