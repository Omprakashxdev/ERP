import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/models/models.dart';
import 'package:saec_progress/features/activities/edit_lock_widgets.dart';

// 2026-12-01 10:00 IST.
final _now = DateTime.utc(2026, 12, 1, 4, 30);
DateTime _istEndOf(int y, int m, int d) =>
    DateTime.utc(y, m, d, 23, 59, 59, 999)
        .subtract(const Duration(hours: 5, minutes: 30));

RoomActivity _act({
  ActivityStatus status = ActivityStatus.completed,
  bool locked = false,
  DateTime? until,
  String? reason,
}) =>
    RoomActivity(
      id: 'a1',
      name: 'Wall Plastering',
      description: null,
      status: status,
      revision: 1,
      updatedAt: null,
      isLockedForUser: locked,
      editableUntil: until,
      lockReason: reason,
    );

Widget _wrap(Widget child) => MaterialApp(home: Scaffold(body: child));

void main() {
  group('editableUntilLabel (IST days)', () {
    test('tomorrow 11:59 PM', () {
      expect(editableUntilLabel(_istEndOf(2026, 12, 2), now: _now),
          'Editable until Tomorrow 11:59 PM');
    });
    test('today 11:59 PM', () {
      expect(editableUntilLabel(_istEndOf(2026, 12, 1), now: _now),
          'Editable until Today 11:59 PM');
    });
    test('uses the IST day even when UTC is still the previous day', () {
      // 00:30 IST on 2 Dec is 1 Dec in UTC — "today" must be 2 Dec.
      final lateNight = DateTime.utc(2026, 12, 1, 19, 0);
      expect(editableUntilLabel(_istEndOf(2026, 12, 3), now: lateNight),
          'Editable until Tomorrow 11:59 PM');
    });
    test('later dates show the date', () {
      expect(editableUntilLabel(_istEndOf(2026, 12, 9), now: _now),
          'Editable until 9 Dec, 11:59 PM');
    });
  });

  test('RoomActivity parses the server lock fields', () {
    final a = RoomActivity.fromJson({
      'id': 'a1',
      'name': 'Plaster',
      'status': 'COMPLETED',
      'revision': 3,
      'isLockedForUser': true,
      'editableUntil': '2026-12-02T18:29:59.999Z',
      'lockReason': 'Edit window closed.',
    });
    expect(a.isLockedForUser, isTrue);
    expect(a.editableUntil, DateTime.utc(2026, 12, 2, 18, 29, 59, 999));
    expect(a.lockReason, 'Edit window closed.');
    // Older servers without the fields stay unlocked.
    final legacy = RoomActivity.fromJson(
        {'id': 'a2', 'name': 'X', 'status': 'IN_PROGRESS', 'revision': 1});
    expect(legacy.isLockedForUser, isFalse);
    expect(legacy.editableUntil, isNull);
  });

  test('AssignedSite carries accessRole + work/service labels', () {
    final s = AssignedSite.fromJson({
      'id': 's1',
      'siteName': 'Orchid Harmony',
      'canUpdate': false,
      'accessRole': 'CLIENT',
      'workTypeLabel': 'Building (BLD)',
      'serviceTypeLabel': 'PMC (DPR + Supervision)',
    });
    expect(s.accessRole, 'CLIENT');
    expect(s.isViewOnly, isTrue);
    expect(s.workTypeLabel, 'Building (BLD)');
    expect(s.serviceTypeLabel, 'PMC (DPR + Supervision)');
  });

  group('EditLockNote', () {
    testWidgets('locked item shows "Locked · Contact PM" with the reason',
        (tester) async {
      await tester.pumpWidget(_wrap(EditLockNote(
        activity: _act(
            locked: true,
            reason:
                'Edit window closed (allowed until next day 11:59 PM). Ask your Project Manager to update.'),
        canUpdate: true,
        detailed: true,
      )));
      expect(find.text('Locked · Contact PM'), findsOneWidget);
      expect(find.textContaining('Ask your Project Manager'), findsOneWidget);
    });

    testWidgets('open window shows the deadline helper line', (tester) async {
      final tomorrow = DateTime.now().add(const Duration(days: 1));
      final ist = tomorrow.toUtc().add(const Duration(hours: 5, minutes: 30));
      await tester.pumpWidget(_wrap(EditLockNote(
        activity: _act(until: _istEndOf(ist.year, ist.month, ist.day)),
        canUpdate: true,
      )));
      expect(find.text('Editable until Tomorrow 11:59 PM'), findsOneWidget);
    });

    testWidgets('view-only users never see lock UI', (tester) async {
      await tester.pumpWidget(_wrap(EditLockNote(
        activity: _act(locked: true, reason: 'View only.'),
        canUpdate: false,
        detailed: true,
      )));
      expect(find.text('Locked · Contact PM'), findsNothing);
    });

    testWidgets('ongoing work with no deadline renders nothing',
        (tester) async {
      await tester.pumpWidget(_wrap(EditLockNote(
        activity: _act(status: ActivityStatus.inProgress),
        canUpdate: true,
      )));
      expect(find.byIcon(Icons.schedule), findsNothing);
      expect(find.byIcon(Icons.lock_outline), findsNothing);
    });
  });
}
