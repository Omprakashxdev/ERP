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

/// Pumps the sheet through a real modal route so `Done`/`pop` behaviour
/// is exercised exactly like production (`showModalBottomSheet`).
Future<void> _pumpModal(WidgetTester tester,
    {required RoomActivity activity, required _FakeUpdater updater}) async {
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
        body: Builder(
          builder: (ctx) => Center(
            child: ElevatedButton(
              onPressed: () => showStatusUpdateSheet(
                ctx,
                activity: activity,
                roomId: 'room1',
                context_: const HierarchyContext(
                    siteId: 's1',
                    siteName: 'Orchid Harmony',
                    canUpdate: true),
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    ),
  ));
  await tester.runAsync(() async {
    await tester.tap(find.text('open'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
  });
  await tester.pumpAndSettle();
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

  testWidgets(
      'checklisted NOT_STARTED picker hides manual Completed and shows the hint',
      (tester) async {
    await _pump(tester,
        activity: _activity(const [
          CheckItem(
              id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: false),
          CheckItem(
              id: 'c2', title: 'Surface finish', sortOrder: 1, isChecked: false),
          CheckItem(
              id: 'c3', title: 'Curing check', sortOrder: 2, isChecked: false),
        ]),
        updater: _FakeUpdater());

    expect(find.text('Start Work (Ongoing)'), findsOneWidget);
    expect(find.text('Put On Hold'), findsOneWidget);
    // The "Current: No Work" status chip stays — only the manual status
    // options must be gone.
    expect(find.text('Completed'), findsNothing);
    expect(find.text('Save Progress'), findsNothing);
    expect(
        find.text('Complete all 3 checklist steps to mark 100% done'),
        findsOneWidget);
  });

  testWidgets(
      'checklisted ON_HOLD item shows the guided picker, not the manual options',
      (tester) async {
    await _pump(tester,
        activity: _activity(const [
          CheckItem(
              id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: false),
        ], status: ActivityStatus.onHold),
        updater: _FakeUpdater());

    expect(find.text('Start Work (Ongoing)'), findsOneWidget);
    expect(find.text('Put On Hold'), findsOneWidget);
    expect(find.text('Completed'), findsNothing);
    expect(find.text('Save Progress'), findsNothing);
  });

  testWidgets(
      'completed item keeps all checked steps visible and unticking reverts to Ongoing',
      (tester) async {
    final updater = _FakeUpdater()
      ..nextCheck = CheckItemResult(
        id: 'c1',
        isChecked: false,
        checkedAt: null,
        activity: CheckItemActivityResult(
          status: ActivityStatus.inProgress,
          revision: 8,
          checkedCount: 1,
          totalCheckItems: 2,
          autoCompleted: false,
          startDate: DateTime.now(),
        ),
      );
    await _pump(tester,
        activity: _activity(const [
          CheckItem(
              id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: true),
          CheckItem(
              id: 'c2', title: 'Surface finish', sortOrder: 1, isChecked: true),
        ], status: ActivityStatus.completed),
        updater: updater);

    // Done phase: banner + every checked step stays visible + CTAs.
    expect(find.textContaining('Plaster 100% Completed'), findsOneWidget);
    expect(find.text('Line levels'), findsOneWidget);
    expect(find.text('Surface finish'), findsOneWidget);
    expect(find.text('+ Add Geo-Tagged Photo'), findsOneWidget);
    expect(find.text('Done'), findsOneWidget);

    await tester.runAsync(() async {
      await tester.tap(find.text('Line levels'));
      await tester.pump();
      await Future.delayed(const Duration(milliseconds: 150));
      await tester.pump();
    });
    await tester.pumpAndSettle();

    // Untick hit the API and the sheet reverted to the checklist phase.
    expect(updater.checkCalls, ['c1:false']);
    expect(find.textContaining('1 of 2 steps done'), findsOneWidget);
    expect(find.text('Done'), findsOneWidget);
    expect(find.text('Hold'), findsOneWidget);
    expect(find.text('Put On Hold'), findsNothing);
  });

  testWidgets(
      'locked completed item shows steps read-only (untick is a no-op)',
      (tester) async {
    final updater = _FakeUpdater();
    await _pump(tester,
        activity: RoomActivity(
          id: 'act1',
          name: 'Plaster',
          description: '',
          status: ActivityStatus.completed,
          revision: 5,
          updatedAt: DateTime.now(),
          checkItems: const [
            CheckItem(
                id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: true),
          ],
          isLockedForUser: true,
        ),
        updater: updater);

    expect(find.text('Line levels'), findsOneWidget);

    await tester.runAsync(() async {
      await tester.tap(find.text('Line levels'));
      await tester.pump();
    });
    await tester.pumpAndSettle();

    expect(updater.checkCalls, isEmpty);
  });

  testWidgets(
      'checklist phase: Done is the bottom action, Hold is the top pill — Done closes without ON_HOLD',
      (tester) async {
    final updater = _FakeUpdater();
    await _pumpModal(tester,
        activity: _activity(const [
          CheckItem(
              id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: true),
          CheckItem(
              id: 'c2', title: 'Surface finish', sortOrder: 1, isChecked: false),
        ], status: ActivityStatus.inProgress),
        updater: updater);

    expect(find.byType(StatusUpdateSheet), findsOneWidget);
    expect(find.text('Line levels'), findsOneWidget);
    // Safe bottom action + top-area Hold pill; no bottom Put On Hold.
    expect(find.text('Done'), findsOneWidget);
    expect(find.text('Ticks save automatically'), findsOneWidget);
    expect(find.text('Hold'), findsOneWidget);
    expect(find.text('Put On Hold'), findsNothing);

    await tester.runAsync(() async {
      await tester.tap(find.text('Done'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
    });
    await tester.pumpAndSettle();

    expect(find.byType(StatusUpdateSheet), findsNothing);
    expect(updater.statusCalls, isEmpty);
  });

  testWidgets(
      'Hold pill requires confirmation — Cancel keeps Ongoing, Yes puts On Hold and closes',
      (tester) async {
    final updater = _FakeUpdater()
      ..nextStatus = StatusUpdateResult(
        status: ActivityStatus.onHold,
        revision: 6,
        alreadyApplied: false,
        roomProgress: null,
        startDate: DateTime.now(),
      );
    await _pumpModal(tester,
        activity: _activity(const [
          CheckItem(
              id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: true),
          CheckItem(
              id: 'c2', title: 'Surface finish', sortOrder: 1, isChecked: false),
        ], status: ActivityStatus.inProgress),
        updater: updater);

    // Open the confirmation dialog, then bail out with Cancel.
    await tester.runAsync(() async {
      await tester.tap(find.text('Hold'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
    });
    await tester.pumpAndSettle();

    expect(find.text('Put Plaster on Hold?'), findsOneWidget);
    expect(find.text('Yes, Put On Hold'), findsOneWidget);

    await tester.runAsync(() async {
      await tester.tap(find.text('Cancel'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
    });
    await tester.pumpAndSettle();

    expect(find.byType(StatusUpdateSheet), findsOneWidget);
    expect(updater.statusCalls, isEmpty);

    // Re-open and confirm — transition fires and the sheet closes.
    await tester.runAsync(() async {
      await tester.tap(find.text('Hold'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
    });
    await tester.pumpAndSettle();
    await tester.runAsync(() async {
      await tester.tap(find.text('Yes, Put On Hold'));
      await tester.pump();
      await Future.delayed(const Duration(milliseconds: 150));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
    });
    await tester.pumpAndSettle();

    expect(updater.statusCalls, [ActivityStatus.onHold]);
    expect(find.byType(StatusUpdateSheet), findsNothing);
  });

  testWidgets('locked Ongoing item hides the Hold pill', (tester) async {
    await _pump(tester,
        activity: RoomActivity(
          id: 'act1',
          name: 'Plaster',
          description: '',
          status: ActivityStatus.inProgress,
          revision: 5,
          updatedAt: DateTime.now(),
          checkItems: const [
            CheckItem(
                id: 'c1', title: 'Line levels', sortOrder: 0, isChecked: true),
          ],
          isLockedForUser: true,
        ),
        updater: _FakeUpdater());

    expect(find.text('Hold'), findsNothing);
    expect(find.text('Done'), findsOneWidget);
  });
}
