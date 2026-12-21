import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/models/models.dart';
import 'package:saec_progress/features/plans/apartment_tower_view.dart';

HierarchyFloor _floor(String id, {String? name, int flats = 4, double? pct}) =>
    HierarchyFloor(
      id: 'id-$id',
      floorIdentifier: id,
      displayName: name,
      isActive: true,
      flatsCount: flats,
      progress: pct == null
          ? null
          : SiteProgress(
              totalActivities: 4,
              completedActivities: (pct / 25).round(),
              configuredRooms: 1,
              unconfiguredRooms: 0,
              percent: pct,
              statusCounts: StatusCounts(
                  notStarted: 0,
                  inProgress: pct > 0 && pct < 100 ? 2 : 0,
                  onHold: 0,
                  completed: pct >= 100 ? 4 : 0),
            ),
    );

Widget _wrap(List<HierarchyFloor> floors,
        {void Function(HierarchyFloor, [Offset?])? onOpen}) =>
    MaterialApp(
      home: Scaffold(
        body: ApartmentTowerView(
          floors: floors,
          onOpen: onOpen ?? (_, [__]) {},
        ),
      ),
    );

void main() {
  testWidgets('3-floor wing: bands top-to-bottom + tap → selection card',
      (tester) async {
    HierarchyFloor? opened;
    await tester.pumpWidget(_wrap(
      [_floor('0'), _floor('1', pct: 46), _floor('2', pct: 100)],
      onOpen: (f, [_]) => opened = f,
    ));
    await tester.pump();

    // Highest floor first — Floor 02 above Floor 0.
    final f2 = tester.getTopLeft(find.text('Floor 02'));
    final f0 = tester.getTopLeft(find.text('Floor 0'));
    expect(f2.dy, lessThan(f0.dy));
    expect(find.text('GROUND LEVEL'), findsOneWidget);
    expect(find.text('4 Flats'), findsNWidgets(3));
    expect(find.text('46%'), findsOneWidget);
    expect(find.text('100%'), findsOneWidget);

    // Tap a band → selection card; tapping the card opens the floor.
    await tester.tap(find.text('Floor 01'));
    await tester.pump();
    expect(find.text('Tap to view Floor Plan'), findsOneWidget);
    await tester.tap(find.text('Tap to view Floor Plan'));
    await tester.pump();
    expect(opened?.floorIdentifier, '1');
  });

  testWidgets('tapping the highlighted band again opens it', (tester) async {
    HierarchyFloor? opened;
    await tester.pumpWidget(_wrap(
      [_floor('0'), _floor('1', pct: 46)],
      onOpen: (f, [_]) => opened = f,
    ));
    await tester.pump();

    final band = find.text('Floor 01').first;
    await tester.tap(band);
    await tester.pump();
    expect(opened, isNull); // first tap only highlights
    expect(find.text('Open'), findsOneWidget); // card shows the Open pill

    await tester.tap(band);
    await tester.pump();
    expect(opened?.id, 'id-1');
  });

  testWidgets('25-floor wing scrolls instead of squashing bands',
      (tester) async {
    final floors = [
      for (var i = 1; i <= 24; i++) _floor('$i'),
      _floor('T', name: 'Terrace'),
    ];
    await tester.pumpWidget(_wrap(floors));
    await tester.pump();

    // Terrace renders on top; deep floors are off-screen but exist in
    // the scrollable tree.
    expect(find.text('Terrace'), findsOneWidget);
    expect(find.byType(SingleChildScrollView), findsOneWidget);

    await tester.drag(
        find.byType(SingleChildScrollView), const Offset(0, -800));
    await tester.pump();
    expect(find.text('Floor 01'), findsOneWidget);
  });

  testWidgets('basements sit below the ground line', (tester) async {
    await tester.pumpWidget(_wrap([_floor('B1'), _floor('0'), _floor('1')]));
    await tester.pump();
    final ground = tester.getTopLeft(find.text('GROUND LEVEL'));
    final b1 = tester.getTopLeft(find.text('Floor -1'));
    final f1 = tester.getTopLeft(find.text('Floor 01'));
    expect(b1.dy, greaterThan(ground.dy));
    expect(f1.dy, lessThan(ground.dy));
  });

  testWidgets('floorTitle formats numeric and coded identifiers',
      (tester) async {
    expect(floorTitle('0', null), 'Floor 0');
    expect(floorTitle('7', '7'), 'Floor 7');
    expect(floorTitle('B2', null), 'Floor -2');
    expect(floorTitle('T', null), 'Terrace');
    expect(floorTitle('G', 'Ground'), 'Ground');
    expect(floorSortKey('B1', null), -1);
    expect(floorSortKey('2', null), 2);
    expect(floorSortKey('T', null), greaterThan(floorSortKey('9', null)));
  });
}
