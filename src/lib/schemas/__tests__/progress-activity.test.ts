import { describe, it, expect } from "vitest";
import {
  progressInlineChecklistCreateSchema,
  progressRoomWorkItemCreateSchema,
  progressRoomActivityPlanUpdateSchema,
  progressCheckItemCreateSchema,
  progressCopyChecklistSchema,
  progressChecklistAssignSchema,
  progressTemplateItemCreateSchema,
  progressActivityTransitionSchema,
} from "@/lib/schemas/progress-activity";
import { mobileCheckItemUpdateSchema } from "@/lib/schemas/mobile";

const roomId = "clroomxxxxxxxxxxxxxxxxxxxxx";
const activityId = "clactivityxxxxxxxxxxxxxxxxx";
const templateId = "cltemplatexxxxxxxxxxxxxxxx";

describe("inline room checklist builder schema", () => {
  const base = {
    roomId,
    items: [
      {
        name: "Plaster",
        quantity: "123.45",
        unit: "SQM",
        checkItems: ["Check line levels", "Surface finish"],
      },
      { name: "Paint" },
    ],
  };

  it("accepts a full payload with BOQ + QA checkpoints", () => {
    const res = progressInlineChecklistCreateSchema.safeParse(base);
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.items[0].quantity).toBe(123.45);
      expect(res.data.items[0].unit).toBe("SQM");
      expect(res.data.items[0].checkItems).toHaveLength(2);
      expect(res.data.items[1].checkItems).toEqual([]);
      expect(res.data.saveAsTemplate).toBe(false);
    }
  });

  it("coerces empty quantity to null and rejects bad units", () => {
    const res = progressInlineChecklistCreateSchema.safeParse({
      roomId,
      items: [{ name: "Plaster", quantity: "", unit: "" }],
    });
    expect(res.success).toBe(false); // "" is not a valid unit enum value
    const ok = progressInlineChecklistCreateSchema.safeParse({
      roomId,
      items: [{ name: "Plaster", quantity: "", unit: "NOS" }],
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.items[0].quantity).toBeNull();
  });

  it("rejects non-enum units and missing/empty item lists", () => {
    expect(
      progressInlineChecklistCreateSchema.safeParse({
        roomId,
        items: [{ name: "Plaster", unit: "FEET" }],
      }).success
    ).toBe(false);
    expect(
      progressInlineChecklistCreateSchema.safeParse({ roomId, items: [] })
        .success
    ).toBe(false);
    expect(
      progressInlineChecklistCreateSchema.safeParse({
        roomId,
        items: [{ name: " " }],
      }).success
    ).toBe(false);
  });

  it("accepts all documented BOQ units", () => {
    for (const unit of ["SQM", "CUM", "RMT", "LIT", "NOS", "KG", "MT"]) {
      const res = progressInlineChecklistCreateSchema.safeParse({
        roomId,
        items: [{ name: "Item", unit }],
      });
      expect(res.success).toBe(true);
    }
  });
});

describe("add work item schema", () => {
  it("accepts a minimal item and a full one", () => {
    expect(
      progressRoomWorkItemCreateSchema.safeParse({ roomId, name: "Door" })
        .success
    ).toBe(true);
    const res = progressRoomWorkItemCreateSchema.safeParse({
      roomId,
      name: "Flooring",
      quantity: 88.5,
      unit: "SQM",
      checkItems: ["Level check"],
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.quantity).toBe(88.5);
  });
});

describe("activity plan update schema", () => {
  it("accepts partial updates and nulls for clearing", () => {
    const res = progressRoomActivityPlanUpdateSchema.safeParse({
      activityId,
      quantity: "42",
      unit: "RMT",
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.quantity).toBe(42);
      expect(res.data.startDate).toBeUndefined();
    }
    const cleared = progressRoomActivityPlanUpdateSchema.safeParse({
      activityId,
      unit: null,
      startDate: "",
    });
    expect(cleared.success).toBe(true);
    if (cleared.success) {
      expect(cleared.data.unit).toBeNull();
      expect(cleared.data.startDate).toBeNull();
    }
  });

  it("rejects invalid dates and negative quantities", () => {
    expect(
      progressRoomActivityPlanUpdateSchema.safeParse({
        activityId,
        startDate: "not-a-date",
      }).success
    ).toBe(false);
    expect(
      progressRoomActivityPlanUpdateSchema.safeParse({
        activityId,
        quantity: "-5",
      }).success
    ).toBe(false);
  });
});

describe("check item + copy schemas", () => {
  it("check-item create requires activityId + title", () => {
    expect(
      progressCheckItemCreateSchema.safeParse({
        activityId,
        title: "Check line levels",
      }).success
    ).toBe(true);
    expect(
      progressCheckItemCreateSchema.safeParse({ activityId, title: "" })
        .success
    ).toBe(false);
  });

  it("copy schema defaults overwrite to false and caps targets", () => {
    const res = progressCopyChecklistSchema.safeParse({
      sourceRoomId: roomId,
      targetRoomIds: ["clroomyyyyyyyyyyyyyyyyyyyyy"],
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.overwrite).toBe(false);
    expect(
      progressCopyChecklistSchema.safeParse({
        sourceRoomId: roomId,
        targetRoomIds: [],
      }).success
    ).toBe(false);
  });
});

describe("template item + mobile check-item schemas", () => {
  it("template item accepts defaultCheckItems titles", () => {
    const res = progressTemplateItemCreateSchema.safeParse({
      templateId,
      activityName: "Plaster",
      defaultCheckItems: ["Line levels", "Surface finish"],
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.defaultCheckItems).toHaveLength(2);
    }
  });

  it("mobile check-item update requires a boolean isChecked", () => {
    expect(
      mobileCheckItemUpdateSchema.safeParse({ isChecked: true }).success
    ).toBe(true);
    expect(
      mobileCheckItemUpdateSchema.safeParse({
        isChecked: false,
        remarks: "Reopened by engineer",
      }).success
    ).toBe(true);
    expect(
      mobileCheckItemUpdateSchema.safeParse({ isChecked: "yes" }).success
    ).toBe(false);
  });

  it("existing schemas remain backward compatible", () => {
    expect(
      progressChecklistAssignSchema.safeParse({ roomId, templateId }).success
    ).toBe(true);
    expect(
      progressActivityTransitionSchema.safeParse({
        roomActivityId: activityId,
        status: "IN_PROGRESS",
        expectedRevision: 0,
        eventId: "evt-12345678",
      }).success
    ).toBe(true);
  });
});
