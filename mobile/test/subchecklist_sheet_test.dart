import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/auth/auth_controller.dart';
import 'package:saec_progress/core/models/models.dart';
import 'package:saec_progress/core/offline/cache_db.dart';
import 'package:saec_progress/core/offline/offline_state.dart';
import 'package:saec_progress/core/offline/sync_providers.dart';
import 'package:saec_progress/features/activities/activity_providers.dart';
import 'package:saec_progress/features/activities/status_update_sheet.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'dart:io';

/// Scripted ActivityUpdater — records calls and replays canned server
/// responses without touching the network.
class _FakeUpdater extends ActivityUpdater {
  _FakeUpdater() : super(Dio());
  StatusUpdateResult? nextStatus;
  CheckItemResult? nextCheck;
  final List<ActivityStatus> statusCalls = [];
  final List<String> checkCalls = [];

  @override
  Future<StatusUpdateResult> updateStatus({
    required String activityId,
    required ActivityStatus status,
    required int expectedRevision,
    required String eventId,
    String? note,
  }) async {
    statusCalls.add(status);
    return nextStatus!;
  }

  @override
  Future<CheckItemResult> updateCheckItem({
    required String activityId,
    required String checkItemId,
    required bool isChecked,
    String? remarks,
  }) async {
    checkCalls.add('$checkItemId:$isChecked');
    return nextCheck!;
  }
}

class _FakeAuth extends AuthController {
  @override
  AuthState build() => const AuthSignedIn(
      MobileUser(id: 'u1', email: 'u1@qa.local', name: 'U1', role: 'STAFF'));
}

class _FakeNet extends NetStatusNotifier {
  @override
  NetStatus build() => NetStatus.online;
}

int _dbCounter = 0;

Future<CacheStore> _store() async {
  final path =
      '${Directory.systemTemp.path}/subchk_sheet_${_dbCounter++}.db';
  await databaseFactoryFfi.deleteDatabase(path);
  return CacheStore(
      await CacheDb.open(factory: databaseFactoryFfi, path: path));
}

RoomActivity _activity(List<CheckItem> items,
        {ActivityStatus status = ActivityStatus.notStarted}) =>
    RoomActivity(
      id: 'act1',
      name: 'Plaster',
      description: '',
      status: status,
      revision: 5,
      updatedAt: DateTime.now(),
      quantity: '120.5',
      unit: 'SQM',
      checkItems: items,
    );

Future<void> _pump(WidgetTester tester,
    {required RoomActivity activity, required _FakeUpdater updater}) async {
  // sqflite_ffi needs the real event loop — testWidgets runs FakeAsync.
  final store = (await tester.runAsync(() => _store()))!;
  await tester.pumpWidget(ProviderScope(
    overrides: [
      activityUpdaterProvider.overrideWithValue(updater),
      authControllerProvider.overrideWith(_FakeAuth.new),
      netStatusProvider.overrideWith(_FakeNet.new),
      cacheStoreProvider.overrideWith((ref) async => store),
      activityOpsProvider.overrideWith((ref, arg) async => <PendingOp>[]),
    ],
    child: MaterialApp(
      home: Scaffold(
        body: StatusUpdateSheet(
          activity: activity,
          roomId: 'room1',
          context_: const HierarchyContext(
              siteId: 's1', siteName: 'Orchid Harmony', canUpdate: true),
        ),
      ),
    ),
  ));
  await tester.pump();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();

  testWidgets(
      'Start Work (Ongoing) keeps the sheet open and slides into the sub-checklist',
      (tester) async {
    final updater = _FakeUpdater()
      ..nextStatus = StatusUpdateResult(
        status: ActivityStatus.inProgress,
        revision: 6,
        alreadyApplied: false,
        roomProgress: null,
        startDate: DateTime.now(),
      );
    await _pump(tester,
        activity: _activity(const [
          CheckItem(
              id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: false),
          CheckItem(
              id: 'c2', title: 'Surface finish', sortOrder: 1, isChecked: false),
        ]),
        updater: updater);

    expect(find.text('Start Work (Ongoing)'), findsOneWidget);
    expect(find.text('Line levels'), findsNothing);

    await tester.runAsync(() async {
      await tester.tap(find.text('Start Work (Ongoing)'));
      await tester.pump();
      await Future.delayed(const Duration(milliseconds: 150));
      await tester.pump();
    });
    await tester.pumpAndSettle();

    // Sheet stayed open (no pop) and now shows the checklist.
    expect(updater.statusCalls, [ActivityStatus.inProgress]);
    expect(find.text('Line levels'), findsOneWidget);
    expect(find.text('Surface finish'), findsOneWidget);
    expect(find.textContaining('steps done'), findsOneWidget);
    expect(find.text('Start Work (Ongoing)'), findsNothing);
  });

  testWidgets(
      'ticking the final sub-check flips to the 100% Completed banner + photo CTA',
      (tester) async {
    final updater = _FakeUpdater()
      ..nextCheck = CheckItemResult(
        id: 'c2',
        isChecked: true,
        checkedAt: DateTime.now(),
        activity: CheckItemActivityResult(
          status: ActivityStatus.completed,
          revision: 7,
          checkedCount: 2,
          totalCheckItems: 2,
          autoCompleted: true,
          startDate: DateTime.now(),
          endDate: DateTime.now(),
        ),
      );
    await _pump(tester,
        activity: _activity(const [
          CheckItem(
              id: 'c1',
              title: 'Line levels',
              sortOrder: 0,
              isChecked: true),
          CheckItem(
              id: 'c2',
              title: 'Surface finish',
              sortOrder: 1,
              isChecked: false),
        ], status: ActivityStatus.inProgress),
        updater: updater);

    // Opens straight on the checklist (in-progress + checkpoints).
    expect(find.text('Surface finish'), findsOneWidget);
    expect(find.textContaining('100% Completed'), findsNothing);

    await tester.runAsync(() async {
      await tester.tap(find.text('Surface finish'));
      await tester.pump();
      await Future.delayed(const Duration(milliseconds: 150));
      await tester.pump();
    });
    await tester.pumpAndSettle();

    expect(updater.checkCalls, ['c2:true']);
    expect(find.textContaining('Plaster 100% Completed'), findsOneWidget);
    expect(find.text('All 2 steps done.'), findsOneWidget);
    expect(find.text('+ Add Geo-Tagged Photo'), findsOneWidget);
    expect(find.text('Done'), findsOneWidget);
  });

  testWidgets(
      'item with zero sub-checks keeps the standard status buttons',
      (tester) async {
    await _pump(tester,
        activity: _activity(const []), updater: _FakeUpdater());

    expect(find.text('Start Work (Ongoing)'), findsNothing);
    expect(find.text('No Work'), findsWidgets);
    expect(find.text('Ongoing'), findsWidgets);
    expect(find.text('On Hold'), findsWidgets);
    expect(find.text('Completed'), findsWidgets);
  });
}
