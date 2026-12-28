import { prisma } from "@/lib/prisma";
import { scopeWhere, type Scope } from "@/lib/progress-scopes";
import { flatDisplayLabel, wingDisplayLabel } from "@/lib/progress-labels";
import { floorDisplayLabel } from "@/lib/progress-floor-gen";
import { serviceTypeLabel, workTypeLabel } from "@/lib/progress-site-meta";
import type { QtyLedgerRow, QtyStatus } from "@/lib/progress-quantity-rollup";

/**
 * Flattens every active room work item in a scope into Bill Check ledger
 * rows (active hierarchy, active checklist, active work items only),
 * ordered Wing → Floor → Flat → Room → item.
 */
export async function loadQuantityLedger(scope: Scope): Promise<QtyLedgerRow[]> {
  const rooms = await prisma.progressRoom.findMany({
    // AND, not spread: scopeWhere() also filters on `flat`, and a second
    // `flat` key would silently replace the scope.
    where: {
      AND: [
        scopeWhere(scope),
        {
          isActive: true,
          flat: { isActive: true, floor: { isActive: true, wing: { isActive: true } } },
        },
      ],
    },
    orderBy: [{ displayOrder: "asc" }, { roomName: "asc" }],
    select: {
      id: true,
      roomName: true,
      flat: {
        select: {
          id: true,
          flatNumber: true,
          displayOrder: true,
          floor: {
            select: {
              id: true,
              floorIdentifier: true,
              displayName: true,
              displayOrder: true,
              wing: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  displayOrder: true,
                  site: {
                    select: {
                      siteName: true,
                      workType: true,
                      serviceType: true,
                      project: { select: { client: { select: { name: true } } } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      checklists: {
        where: { isActive: true },
        take: 1,
        select: {
          activities: {
            where: { isActive: true },
            orderBy: [{ displayOrder: "asc" }, { id: "asc" }],
            select: {
              id: true,
              activityNameSnapshot: true,
              quantity: true,
              unit: true,
              status: true,
              startDate: true,
              endDate: true,
              checkItems: { select: { isChecked: true } },
            },
          },
        },
      },
    },
  });

  const order = (r: (typeof rooms)[number]) => [
    r.flat.floor.wing.displayOrder,
    r.flat.floor.displayOrder,
    r.flat.displayOrder,
  ];
  const sorted = [...rooms].sort((a, b) => {
    const [x, y] = [order(a), order(b)];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  });

  // Geo photo counts per room — ProgressPhoto.roomId is populated for
  // both ROOM and ACTIVITY targets, so one grouped count covers both.
  const photoCounts = await prisma.progressPhoto.groupBy({
    by: ["roomId"],
    where: { roomId: { in: sorted.map((r) => r.id) }, deletedAt: null },
    _count: { _all: true },
  });
  const photosByRoom = new Map(
    photoCounts.map((p) => [p.roomId, p._count._all] as const)
  );

  const rows: QtyLedgerRow[] = [];
  for (const room of sorted) {
    const { flat } = room;
    const { floor } = flat;
    const { wing } = floor;
    const { site } = wing;
    for (const a of room.checklists[0]?.activities ?? []) {
      rows.push({
        clientName: site.project?.client?.name ?? null,
        siteName: site.siteName,
        workType: workTypeLabel(site.workType),
        serviceType: serviceTypeLabel(site.serviceType) ?? "",
        wingId: wing.id,
        wingName: wingDisplayLabel(wing.name?.trim() || wing.code),
        floorId: floor.id,
        floorName: floorDisplayLabel(floor.floorIdentifier, floor.displayName),
        flatId: flat.id,
        flatName: flatDisplayLabel(flat.flatNumber),
        roomId: room.id,
        roomName: room.roomName,
        activityId: a.id,
        itemName: a.activityNameSnapshot,
        unit: a.unit,
        quantity: a.quantity === null ? null : Number(a.quantity),
        status: a.status as QtyStatus,
        startDate: a.startDate,
        endDate: a.endDate,
        checksDone: a.checkItems.filter((c) => c.isChecked).length,
        checksTotal: a.checkItems.length,
        photoCount: photosByRoom.get(room.id) ?? 0,
      });
    }
  }
  return rows;
}
