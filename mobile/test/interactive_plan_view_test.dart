import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/api/api_client.dart';
import 'package:saec_progress/core/models/models.dart';
import 'package:saec_progress/core/models/plan_models.dart';
import 'package:saec_progress/features/hierarchy/hierarchy_providers.dart';
import 'package:saec_progress/features/photos/photo_providers.dart';
import 'package:saec_progress/features/plans/flat_plan_rooms_view.dart';
import 'package:saec_progress/features/plans/interactive_plan_view.dart';
import 'package:saec_progress/features/plans/plan_file_cache.dart';
import 'package:saec_progress/features/plans/plan_or_list_view.dart';
import 'package:saec_progress/features/plans/plan_hit_test.dart';
import 'package:saec_progress/core/offline/sync_providers.dart';

/// Valid 1x1 transparent PNG.
final _png = Uint8List.fromList(const [
  0x89,
  0x50,
  0x4E,
  0x47,
  0x0D,
  0x0A,
  0x1A,
  0x0A,
  0x00,
  0x00,
  0x00,
  0x0D,
  0x49,
  0x48,
  0x44,
  0x52,
  0x00,
  0x00,
  0x00,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x08,
  0x06,
  0x00,
  0x00,
  0x00,
  0x1F,
  0x15,
  0xC4,
  0x89,
  0x00,
  0x00,
  0x00,
  0x0A,
  0x49,
  0x44,
  0x41,
  0x54,
  0x78,
  0x9C,
  0x63,
  0x00,
  0x01,
  0x00,
  0x00,
  0x05,
  0x00,
  0x01,
  0x0D,
  0x0A,
  0x2D,
  0xB4,
  0x00,
  0x00,
  0x00,
  0x00,
  0x49,
  0x45,
  0x4E,
  0x44,
  0xAE,
  0x42,
  0x60,
  0x82,
]);

const _plan = VisualPlanModel(
  id: 'plan1',
  name: 'Flat Layout',
  level: 'FLAT',
  contentHash:
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  width: 200,
  height: 100,
  mimeType: 'image/png',
  contentUrl: '/api/mobile/v1/plans/plan1/content',
);

HotspotModel _rect(double x1, double y1, double x2, double y2) => HotspotModel(
      shape: HotspotShape.rect,
      points: [
        Offset(x1, y1),
        Offset(x2, y1),
        Offset(x2, y2),
        Offset(x1, y2),
      ],
      labelAnchor: Offset((x1 + x2) / 2, (y1 + y2) / 2),
    );

PlanZoneItem<String> _zone(String id, HotspotModel? h,
        {SiteProgress? p, String? subtitle}) =>
    PlanZoneItem(
        value: id, label: id, hotspot: h, progress: p, subtitle: subtitle);

const _progress = SiteProgress(
  totalActivities: 5,
  completedActivities: 2,
  configuredRooms: 1,
  unconfiguredRooms: 0,
  percent: 40,
  statusCounts:
      StatusCounts(notStarted: 3, inProgress: 0, onHold: 0, completed: 2),
);

Widget _wrap(Widget child, {List<Override> overrides = const []}) =>
    ProviderScope(
      overrides: overrides,
      child: MaterialApp(home: Scaffold(body: child)),
    );

/// Mirrors `InteractivePlanView._fitRect`: the drawing is centred in
/// the InteractiveViewer viewport at contain-fit.
Rect _fittedRect(WidgetTester tester, double aspect) {
  final iv = tester.getRect(find.byType(InteractiveViewer));
  var w = iv.width;
  var h = w / aspect;
  if (h > iv.height) {
    h = iv.height;
    w = h * aspect;
  }
  return Rect.fromCenter(center: iv.center, width: w, height: h);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('InteractivePlanView', () {
    testWidgets('shows hint bar initially; no zone auto-selected',
        (tester) async {
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [_zone('Kitchen', _rect(0.1, 0.1, 0.5, 0.5))],
          childNoun: 'Room',
          onOpen: (_, __) {},
        ),
      ));
      await tester.pump();
      expect(find.text('Tap any Room on the drawing to inspect it'),
          findsOneWidget);
      expect(find.textContaining('Open '), findsNothing);
    });

    testWidgets('two-step tap: zone tap shows card; only the CTA opens',
        (tester) async {
      var opened = 0;
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [
            _zone('Kitchen', _rect(0.05, 0.05, 0.55, 0.75), p: _progress),
          ],
          childNoun: 'Room',
          onOpen: (_, __) => opened++,
        ),
      ));
      await tester.pump();

      // Tap the centre of the zone: the drawing (aspect 2) is centred
      // inside the viewer viewport — compute its fitted rect.
      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pump();
      expect(opened, 0); // never jumps on a single tap
      // Floating selection card: title + progress + action hint —
      // the whole card is the second-step tap target.
      expect(find.text('Tap to view Room Checklist'), findsOneWidget);
      expect(find.textContaining('40% complete'), findsOneWidget);

      await tester.tap(find.text('Tap to view Room Checklist'));
      await tester.pump();
      expect(opened, 1);
    });

    testWidgets('opens fitted whole; zoom clamps to [1.0, 4.0]; reset re-fits',
        (tester) async {
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [_zone('A', _rect(0.1, 0.1, 0.5, 0.5))],
          childNoun: 'Room',
          onOpen: (_, __) {},
        ),
      ));
      await tester.pump();

      double scale() => tester
          .widget<InteractiveViewer>(find.byType(InteractiveViewer))
          .transformationController!
          .value
          .getMaxScaleOnAxis();

      // Fit-to-viewport on open: the whole drawing is visible at the
      // identity transform — the layout does the fitting, not zoom.
      expect(scale(), 1.0);

      // Zoom in past the cap — clamps at 4.0.
      for (var i = 0; i < 8; i++) {
        await tester.tap(find.bySemanticsLabel('Zoom in'));
        await tester.pumpAndSettle();
      }
      expect(scale(), 4.0);

      // Zoom out past the cap — clamps at 1.0 (fit-width allowed).
      for (var i = 0; i < 12; i++) {
        await tester.tap(find.bySemanticsLabel('Zoom out'));
        await tester.pumpAndSettle();
      }
      expect(scale(), 1.0);

      // Reset returns to the fitted identity transform.
      await tester.tap(find.bySemanticsLabel('Reset view'));
      await tester.pumpAndSettle();
      expect(scale(), 1.0);
    });

    testWidgets('docked toolbar renders below the canvas — no overlay',
        (tester) async {
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [_zone('A', _rect(0.1, 0.1, 0.5, 0.5))],
          childNoun: 'Room',
          onOpen: (_, __) {},
        ),
      ));
      await tester.pump();
      // All four labelled controls exist in the docked strip.
      expect(find.text('Zoom −'), findsOneWidget);
      expect(find.text('Zoom +'), findsOneWidget);
      expect(find.text('Reset'), findsOneWidget);
      expect(find.text('Landscape'), findsOneWidget);
      // Unified 4-colour legend is pinned under the toolbar.
      expect(find.text('Completed'), findsOneWidget);
      expect(find.text('Ongoing'), findsOneWidget);
      expect(find.text('On Hold'), findsOneWidget);
      expect(find.text('No Work'), findsOneWidget);
    });

    testWidgets(
        'fills the full viewport height when the plan is taller '
        'than it is wide', (tester) async {
      const tallPlan = VisualPlanModel(
        id: 'plan2',
        name: 'Tower Elevation',
        level: 'SITE',
        contentHash:
            'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        width: 100,
        height: 200,
        mimeType: 'image/png',
        contentUrl: '/api/mobile/v1/plans/plan2/content',
      );
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: tallPlan,
          image: MemoryImage(_png),
          zones: [_zone('A', _rect(0.1, 0.1, 0.5, 0.5))],
          childNoun: 'Wing',
          onOpen: (_, __) {},
        ),
      ));
      await tester.pump();
      // Portrait drawing → height-constrained fit touches the top and
      // bottom of the viewport.
      final draw = _fittedRect(tester, tallPlan.aspectRatio);
      final iv = tester.getRect(find.byType(InteractiveViewer));
      expect(draw.top, closeTo(iv.top, 0.5));
      expect(draw.bottom, closeTo(iv.bottom, 0.5));
    });

    testWidgets('rotate button opens landscape page; exit restores',
        (tester) async {
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [_zone('A', _rect(0.1, 0.1, 0.5, 0.5))],
          childNoun: 'Wing',
          onOpen: (_, __) {},
        ),
      ));
      await tester.pump();

      await tester.tap(find.bySemanticsLabel('Rotate to landscape'));
      await tester.pump();
      await tester.pump();
      expect(find.text('Back to Portrait'), findsOneWidget);
      // The portrait route stays in the stack under the dialog.
      expect(find.byType(InteractiveViewer), findsWidgets);

      await tester.tap(find.text('Back to Portrait'));
      await tester.pump();
      await tester.pump();
      expect(find.text('Back to Portrait'), findsNothing);
      expect(find.byType(InteractiveViewer), findsOneWidget);
    });

    testWidgets('unmapped children show the safety chip', (tester) async {
      var switched = false;
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [
            _zone('A', _rect(0.1, 0.1, 0.5, 0.5)),
            _zone('B', null),
            _zone('C', null),
          ],
          childNoun: 'Room',
          onOpen: (_, __) {},
          onSwitchToList: () => switched = true,
        ),
      ));
      await tester.pump();
      expect(find.text('2 items not on map — view in List'), findsOneWidget);
      await tester.tap(find.text('2 items not on map — view in List'));
      await tester.pump();
      expect(switched, isTrue);
    });

    testWidgets('canvas hard-clips zoomed content to its own bounds',
        (tester) async {
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [_zone('Hall', _rect(0.05, 0.05, 0.55, 0.75))],
          childNoun: 'Room',
          onOpen: (_, __) {},
        ),
      ));
      await tester.pump();

      final viewer =
          tester.widget<InteractiveViewer>(find.byType(InteractiveViewer));
      expect(viewer.clipBehavior, Clip.hardEdge);
      final clip = find.ancestor(
          of: find.byType(InteractiveViewer), matching: find.byType(ClipRect));
      expect(clip, findsWidgets);
      expect(tester.widget<ClipRect>(clip.first).clipBehavior, Clip.hardEdge);
      // The clip spans exactly the canvas — nothing paints outside it.
      expect(tester.getRect(clip.first),
          tester.getRect(find.byType(InteractiveViewer)));
    });

    testWidgets('tapping the already-selected zone again opens it',
        (tester) async {
      final opened = <String>[];
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [_zone('Hall', _rect(0.05, 0.05, 0.55, 0.75))],
          childNoun: 'Flat',
          onOpen: (v, __) => opened.add(v),
        ),
      ));
      await tester.pump();
      final draw = _fittedRect(tester, _plan.aspectRatio);
      final hall = draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height);

      await tester.tapAt(hall);
      await tester.pump();
      expect(opened, isEmpty); // tap 1 only selects
      expect(find.text('Open'), findsOneWidget); // card's Open pill

      await tester.tapAt(hall);
      await tester.pump();
      expect(opened, ['Hall']); // tap 2 on the same zone navigates
    });

    testWidgets('openOnSecondTap: false keeps the zone selected instead',
        (tester) async {
      final opened = <String>[];
      int? selected;
      await tester.pumpWidget(_wrap(
        StatefulBuilder(
          builder: (context, setState) => InteractivePlanView<String>(
            plan: _plan,
            image: MemoryImage(_png),
            zones: [_zone('Hall', _rect(0.05, 0.05, 0.55, 0.75))],
            childNoun: 'Room',
            onOpen: (v, __) => opened.add(v),
            selectedIndex: selected,
            onSelected: (i) => setState(() => selected = i),
            openOnSecondTap: false,
          ),
        ),
      ));
      await tester.pump();
      final draw = _fittedRect(tester, _plan.aspectRatio);
      final hall = draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height);
      await tester.tapAt(hall);
      await tester.pumpAndSettle();
      await tester.tapAt(hall);
      await tester.pumpAndSettle();
      expect(selected, 0);
      expect(opened, isEmpty);
    });

    testWidgets('onInspect fires on tap-1 — prefetch trigger', (tester) async {
      PlanZoneItem<String>? inspected;
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [_zone('Hall', _rect(0.05, 0.05, 0.55, 0.75))],
          childNoun: 'Room',
          onOpen: (_, __) {},
          onInspect: (z) => inspected = z,
        ),
      ));
      await tester.pump();
      expect(inspected, isNull);
      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pump();
      expect(inspected?.value, 'Hall');
    });

    testWidgets('shrinking the viewport refits a zoomed plan — zero clipping',
        (tester) async {
      double scale() => tester
          .widget<InteractiveViewer>(find.byType(InteractiveViewer))
          .transformationController!
          .value
          .getMaxScaleOnAxis();
      Widget app(double height) => _wrap(
            SizedBox(
              height: height,
              child: InteractivePlanView<String>(
                plan: _plan,
                image: MemoryImage(_png),
                zones: [_zone('Hall', _rect(0.05, 0.05, 0.55, 0.75))],
                childNoun: 'Room',
                onOpen: (_, __) {},
              ),
            ),
          );
      await tester.pumpWidget(app(600));
      await tester.pump();

      // Zoom in — the drawing now extends past the viewport edges.
      await tester.tap(find.bySemanticsLabel('Zoom in'));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Zoom in'));
      await tester.pumpAndSettle();
      expect(scale(), greaterThan(1.0));

      // The checklist sheet opens — the canvas shrinks to ~45%.
      await tester.pumpWidget(app(270));
      await tester.pumpAndSettle();

      // The plan tweens back to the fully-fitted identity transform,
      // and the fitted drawing sits strictly inside the new viewport
      // (it may touch the tighter edge — contain fit is edge-to-edge).
      expect(scale(), 1.0);
      final iv = tester.getRect(find.byType(InteractiveViewer));
      final draw = _fittedRect(tester, _plan.aspectRatio);
      expect(draw.left, greaterThanOrEqualTo(iv.left - 0.5));
      expect(draw.top, greaterThanOrEqualTo(iv.top - 0.5));
      expect(draw.right, lessThanOrEqualTo(iv.right + 0.5));
      expect(draw.bottom, lessThanOrEqualTo(iv.bottom + 0.5));
    });

    testWidgets(
        'selecting a zone refits the plan instead of zooming past edges',
        (tester) async {
      double scale() => tester
          .widget<InteractiveViewer>(find.byType(InteractiveViewer))
          .transformationController!
          .value
          .getMaxScaleOnAxis();
      int? selected;
      await tester.pumpWidget(_wrap(
        StatefulBuilder(
          builder: (context, setState) => InteractivePlanView<String>(
            plan: _plan,
            image: MemoryImage(_png),
            zones: [_zone('Hall', _rect(0.05, 0.05, 0.55, 0.75))],
            childNoun: 'Room',
            onOpen: (_, __) {},
            selectedIndex: selected,
            onSelected: (i) => setState(() => selected = i),
            focusSelectedZone: true,
          ),
        ),
      ));
      await tester.pump();
      await tester.tap(find.bySemanticsLabel('Zoom in'));
      await tester.pumpAndSettle();
      expect(scale(), greaterThan(1.0));

      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pumpAndSettle();
      expect(selected, 0);
      expect(scale(), 1.0);
    });
  });

  group('PlanOrListView', () {
    PlanOrListView build({
      VisualPlanModel? plan,
      required List<PlanZoneItem<dynamic>> zones,
    }) =>
        PlanOrListView(
          plan: plan,
          zones: zones,
          childNoun: 'Room',
          onOpen: (_) {},
          header: const [Text('HDR')],
          listBody: () => const Text('LIST BODY'),
        );

    testWidgets('defaults to Map View when plan + hotspots exist',
        (tester) async {
      // Real file IO must run on the real event loop — it never
      // completes inside the widget test's FakeAsync zone.
      late File f;
      await tester.runAsync(() async {
        final dir = await Directory.systemTemp.createTemp('planview');
        f = File('${dir.path}/${'a' * 64}.bin');
        await f.writeAsBytes(_png);
      });
      await tester.pumpWidget(_wrap(
        build(
            plan: _plan, zones: [_zone('Kitchen', _rect(0.1, 0.1, 0.5, 0.5))]),
        overrides: [
          planImageFileProvider.overrideWith((ref, plan) async => f),
        ],
      ));
      // The InteractiveViewer enters the tree as soon as the file
      // provider resolves — don't wait on actual image decode.
      await tester.pump();
      await tester.pump();
      // Map canvas is showing (InteractiveViewer), not the list.
      expect(find.byType(InteractiveViewer), findsOneWidget);
      expect(find.text('LIST BODY'), findsNothing);
    });

    testWidgets('falls back to List View when no plan', (tester) async {
      await tester.pumpWidget(_wrap(
        build(plan: null, zones: [_zone('Kitchen', _rect(0.1, 0.1, 0.5, 0.5))]),
      ));
      await tester.pump();
      expect(find.text('LIST BODY'), findsOneWidget);
      expect(find.byType(InteractiveViewer), findsNothing);
    });

    testWidgets('falls back to List View when no hotspots mapped',
        (tester) async {
      await tester.pumpWidget(_wrap(
        build(plan: _plan, zones: [_zone('Kitchen', null)]),
      ));
      await tester.pump();
      expect(find.text('LIST BODY'), findsOneWidget);
      expect(find.byType(InteractiveViewer), findsNothing);
    });

    testWidgets('fetch error shows friendly banner + Use List View button',
        (tester) async {
      await tester.pumpWidget(_wrap(
        build(
            plan: _plan, zones: [_zone('Kitchen', _rect(0.1, 0.1, 0.5, 0.5))]),
        overrides: [
          planImageFileProvider.overrideWith((ref, plan) async =>
              Future<File?>.error(const ApiException('NETWORK', 'offline'))),
        ],
      ));
      await tester.pump();
      await tester.pump();
      expect(find.text('Drawing not downloaded yet — will load when online'),
          findsOneWidget);
      expect(find.text('Use List View'), findsOneWidget);

      await tester.tap(find.text('Use List View'));
      await tester.pump();
      expect(find.text('LIST BODY'), findsOneWidget);
    });
  });

  group('FlatPlanRoomsView (Screen 4 split view)', () {
    const room = HierarchyRoom(
      id: 'r1',
      roomName: 'Kitchen',
      roomType: 'KITCHEN',
      isActive: true,
      progress: _progress,
    );
    const detail = RoomDetail(
      id: 'r1',
      roomName: 'Kitchen',
      roomType: 'KITCHEN',
      isActive: true,
      checklistName: '3BHK Works',
      checklistVersion: 1,
      progress: _progress,
      canUpdate: true,
      activities: [
        RoomActivity(
          id: 'a1',
          name: 'Wall Plastering',
          description: null,
          status: ActivityStatus.completed,
          revision: 1,
          updatedAt: null,
        ),
        RoomActivity(
          id: 'a2',
          name: 'Flooring & Tiling',
          description: 'Tiles delivered, laying ongoing',
          status: ActivityStatus.inProgress,
          revision: 1,
          updatedAt: null,
        ),
      ],
    );

    testWidgets(
        'tap room → inline checklist sheet; pick activity → Update Status',
        (tester) async {
      late File f;
      await tester.runAsync(() async {
        final dir = await Directory.systemTemp.createTemp('flatview');
        f = File('${dir.path}/${'b' * 64}.bin');
        await f.writeAsBytes(_png);
      });
      await tester.pumpWidget(_wrap(
        FlatPlanRoomsView(
          plan: _plan,
          zones: [
            PlanZoneItem<dynamic>(
                value: room,
                label: room.roomName,
                hotspot: _rect(0.05, 0.05, 0.55, 0.75),
                progress: _progress),
          ],
          flatId: 'flat1',
          canUpdate: true,
          context_: const HierarchyContext(),
          onOpenRoom: (_) {},
        ),
        overrides: [
          planImageFileProvider.overrideWith((ref, plan) async => f),
          roomDetailProvider.overrideWith((ref, id) async => detail),
          photosProvider.overrideWith((ref, key) async => []),
          activityOpsProvider.overrideWith((ref, id) async => []),
        ],
      ));
      await tester.pump();
      await tester.pump();

      // No sheet until a room is tapped.
      expect(find.textContaining('Activities'), findsNothing);
      expect(find.text('Tap a room on the layout to see its checklist'),
          findsOneWidget);

      // Tap the room zone centre (drawing centred in the viewport).
      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pump();
      await tester.pump();

      // Sheet opens with header + activity cards.
      expect(find.textContaining('Kitchen Activities'), findsOneWidget);
      expect(find.textContaining('Wall Plastering'), findsOneWidget);
      // Sticky bottom bar: + Add Photo + Full Room View (unclipped).
      expect(find.text('Full Room View'), findsOneWidget);
      expect(find.textContaining('+ '), findsWidgets);
      // Each activity card carries its own Update › button.
      expect(find.text('Update ›'), findsNWidgets(2));

      await tester.tap(find.textContaining('Flooring & Tiling'));
      await tester.pump();
      expect(find.text('Update ›'), findsNWidgets(2));

      // Close button collapses back to the full-height layout.
      await tester.tap(find.byTooltip('Close checklist'));
      await tester.pump();
      expect(find.text('Tap a room on the layout to see its checklist'),
          findsOneWidget);
    });

    testWidgets('locked activity: no Update button, shows Locked · Contact PM',
        (tester) async {
      late File f;
      await tester.runAsync(() async {
        final dir = await Directory.systemTemp.createTemp('flatlock');
        f = File('${dir.path}/${'d' * 64}.bin');
        await f.writeAsBytes(_png);
      });
      final lockedDetail = RoomDetail(
        id: 'r1',
        roomName: 'Kitchen',
        roomType: 'KITCHEN',
        isActive: true,
        checklistName: '3BHK Works',
        checklistVersion: 1,
        progress: _progress,
        canUpdate: true,
        activities: [
          RoomActivity(
            id: 'a1',
            name: 'Wall Plastering',
            description: null,
            status: ActivityStatus.completed,
            revision: 1,
            updatedAt: null,
            isLockedForUser: true,
            editableUntil: DateTime.utc(2026, 12, 2, 18, 29, 59),
            lockReason: 'Edit window closed.',
          ),
          const RoomActivity(
            id: 'a2',
            name: 'Flooring & Tiling',
            description: null,
            status: ActivityStatus.inProgress,
            revision: 1,
            updatedAt: null,
          ),
        ],
      );
      await tester.pumpWidget(_wrap(
        FlatPlanRoomsView(
          plan: _plan,
          zones: [
            PlanZoneItem<dynamic>(
                value: room,
                label: room.roomName,
                hotspot: _rect(0.05, 0.05, 0.55, 0.75),
                progress: _progress),
          ],
          flatId: 'flat1',
          canUpdate: true,
          context_: const HierarchyContext(),
          onOpenRoom: (_) {},
        ),
        overrides: [
          planImageFileProvider.overrideWith((ref, plan) async => f),
          roomDetailProvider.overrideWith((ref, id) async => lockedDetail),
          photosProvider.overrideWith((ref, key) async => []),
          activityOpsProvider.overrideWith((ref, id) async => []),
        ],
      ));
      await tester.pump();
      await tester.pump();
      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pump();
      await tester.pump();

      // Only the open (ongoing) item keeps its Update button.
      expect(find.text('Update ›'), findsOneWidget);
      expect(find.text('Locked · Contact PM'), findsOneWidget);
    });

    testWidgets(
        'Client view-only: no Update / photo buttons, zones still navigate',
        (tester) async {
      late File f;
      await tester.runAsync(() async {
        final dir = await Directory.systemTemp.createTemp('flatclient');
        f = File('${dir.path}/${'e' * 64}.bin');
        await f.writeAsBytes(_png);
      });
      const clientDetail = RoomDetail(
        id: 'r1',
        roomName: 'Kitchen',
        roomType: 'KITCHEN',
        isActive: true,
        checklistName: '3BHK Works',
        checklistVersion: 1,
        progress: _progress,
        canUpdate: false,
        activities: [
          RoomActivity(
            id: 'a1',
            name: 'Wall Plastering',
            description: null,
            status: ActivityStatus.completed,
            revision: 1,
            updatedAt: null,
            // The server marks every item locked (VIEW_ONLY) for clients.
            isLockedForUser: true,
            lockReason: 'View only.',
          ),
        ],
      );
      final opened = <PlanZoneItem<dynamic>>[];
      await tester.pumpWidget(_wrap(
        FlatPlanRoomsView(
          plan: _plan,
          zones: [
            PlanZoneItem<dynamic>(
                value: room,
                label: room.roomName,
                hotspot: _rect(0.05, 0.05, 0.55, 0.75),
                progress: _progress),
          ],
          flatId: 'flat1',
          canUpdate: false,
          context_: const HierarchyContext(),
          onOpenRoom: opened.add,
        ),
        overrides: [
          planImageFileProvider.overrideWith((ref, plan) async => f),
          roomDetailProvider.overrideWith((ref, id) async => clientDetail),
          photosProvider.overrideWith((ref, key) async => []),
          activityOpsProvider.overrideWith((ref, id) async => []),
        ],
      ));
      await tester.pump();
      await tester.pump();
      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pump();
      await tester.pump();

      await tester.pumpAndSettle();
      // Spatial navigation still works: the room sheet opens …
      expect(find.textContaining('Kitchen Activities'), findsOneWidget);
      expect(find.textContaining('Wall Plastering'), findsOneWidget);
      // … but every edit affordance is gone, with no lock noise.
      expect(find.text('Update ›'), findsNothing);
      expect(find.text('+ Room Photo'), findsNothing);
      expect(find.text('Locked · Contact PM'), findsNothing);
      // Full Room View (read-only browsing) stays available.
      await tester.tap(find.text('Full Room View'));
      await tester.pump();
      expect(opened, hasLength(1));
    });

    testWidgets('landscape surface → side-by-side layout + checklist',
        (tester) async {
      tester.view.physicalSize = const Size(900, 420);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });
      late File f;
      await tester.runAsync(() async {
        final dir = await Directory.systemTemp.createTemp('flatls');
        f = File('${dir.path}/${'c' * 64}.bin');
        await f.writeAsBytes(_png);
      });
      await tester.pumpWidget(_wrap(
        FlatPlanRoomsView(
          plan: _plan,
          zones: [
            PlanZoneItem<dynamic>(
                value: room,
                label: room.roomName,
                hotspot: _rect(0.05, 0.05, 0.55, 0.75),
                progress: _progress),
          ],
          flatId: 'flat1',
          canUpdate: true,
          context_: const HierarchyContext(),
          onOpenRoom: (_) {},
        ),
        overrides: [
          planImageFileProvider.overrideWith((ref, plan) async => f),
          roomDetailProvider.overrideWith((ref, id) async => detail),
          photosProvider.overrideWith((ref, key) async => []),
          activityOpsProvider.overrideWith((ref, id) async => []),
        ],
      ));
      await tester.pump();
      await tester.pump();

      // Tap the room zone — the checklist docks beside the plan.
      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pump();
      await tester.pump();

      expect(find.textContaining('Kitchen Activities'), findsOneWidget);
      expect(find.byType(InteractiveViewer), findsOneWidget);
    });

    testWidgets('sticky action bar + last activity stay inside the viewport',
        (tester) async {
      late File f;
      await tester.runAsync(() async {
        final dir = await Directory.systemTemp.createTemp('flatclip');
        f = File('${dir.path}/${'d' * 64}.bin');
        await f.writeAsBytes(_png);
      });
      await tester.pumpWidget(_wrap(
        FlatPlanRoomsView(
          plan: _plan,
          zones: [
            PlanZoneItem<dynamic>(
                value: room,
                label: room.roomName,
                hotspot: _rect(0.05, 0.05, 0.55, 0.75),
                progress: _progress),
          ],
          flatId: 'flat1',
          canUpdate: true,
          context_: const HierarchyContext(),
          onOpenRoom: (_) {},
        ),
        overrides: [
          planImageFileProvider.overrideWith((ref, plan) async => f),
          roomDetailProvider.overrideWith((ref, id) async => detail),
          photosProvider.overrideWith((ref, key) async => []),
          activityOpsProvider.overrideWith((ref, id) async => []),
        ],
      ));
      await tester.pump();
      await tester.pump();

      final draw = _fittedRect(tester, _plan.aspectRatio);
      await tester
          .tapAt(draw.topLeft + Offset(0.3 * draw.width, 0.4 * draw.height));
      await tester.pump();
      await tester.pump();

      final screenH =
          tester.view.physicalSize.height / tester.view.devicePixelRatio;
      final bar = tester.getRect(find.text('Full Room View'));
      expect(bar.bottom, lessThanOrEqualTo(screenH));
      // The activity list scrolls inside an Expanded — the pinned bar
      // never shares its space.
      expect(find.byType(ListView), findsWidgets);
    });
  });

  group('InteractivePlanView label readability', () {
    testWidgets(
        'full names render whenever they fit; cramped zones get '
        'readable short forms', (tester) async {
      await tester.pumpWidget(_wrap(
        InteractivePlanView<String>(
          plan: _plan,
          image: MemoryImage(_png),
          zones: [
            PlanZoneItem<String>(
                value: 'w',
                label: 'Wing 2',
                hotspot: _rect(0.05, 0.05, 0.9, 0.35)),
            PlanZoneItem<String>(
                value: 'b',
                label: 'Bathroom 2',
                hotspot: _rect(0.05, 0.5, 0.14, 0.55)),
          ],
          childNoun: 'Room',
          onOpen: (_, __) {},
        ),
      ));
      await tester.pump();

      // "Wing 2" never collapses to a cryptic code when it has room.
      expect(find.text('Wing 2'), findsOneWidget);
      // The narrow bathroom gets a readable short form instead.
      expect(find.text('Bath 2'), findsOneWidget);
      expect(find.text('Bathroom 2'), findsNothing);
    });
  });
}
