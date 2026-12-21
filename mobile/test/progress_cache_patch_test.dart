import 'dart:convert';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/auth/auth_controller.dart';
import 'package:saec_progress/core/models/models.dart';
import 'package:saec_progress/core/offline/cache_db.dart';
import 'package:saec_progress/core/offline/offline_state.dart';
import 'package:saec_progress/features/activities/progress_cache_patch.dart';
import 'package:saec_progress/features/hierarchy/hierarchy_providers.dart';
import 'package:saec_progress/features/sites/site_providers.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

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

Map<String, dynamic> _progress({
  required int total,
  required int completed,
  int notStarted = 0,
  int inProgress = 0,
  int onHold = 0,
}) =>
    {
      'totalActivities': total,
      'completedActivities': completed,
      'configuredRooms': 1,
      'unconfiguredRooms': 0,
      'percent': total > 0 ? completed / total * 100 : null,
      'statusCounts': {
        'notStarted': notStarted,
        'inProgress': inProgress,
        'onHold': onHold,
        'completed': completed,
      },
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();

  late ProviderContainer container;
  late CacheStore store;

  setUp(() async {
    final db = await CacheDb.open(
        factory: databaseFactoryFfi,
        path: '${Directory.systemTemp.path}/pcp_${_dbCounter++}.db');
    store = CacheStore(db);
    container = ProviderContainer(overrides: [
      authControllerProvider.overrideWith(() => _FakeAuth()),
      netStatusProvider.overrideWith(() => _FakeNet()),
      cacheStoreProvider.overrideWith((ref) async => store),
    ]);
  });
  tearDown(() => container.dispose());

  Future<Map<String, dynamic>> entry(String key) async =>
      jsonDecode((await store.getEntry('u1', key))!.payload)
          as Map<String, dynamic>;

  Future<void> seed() async {
    await store.putEntry(
        'u1',
        flatRoomsKey('flat1'),
        jsonEncode({
          'items': [
            {
              'id': 'room1',
              'roomName': 'Kitchen',
              'progress': _progress(
                  total: 4, completed: 2, notStarted: 2),
            },
          ],
          'permissions': {'canUpdate': true},
        }),
        DateTime.now());
    await store.putEntry(
        'u1',
        roomDetailKey('room1'),
        jsonEncode({
          'room': {'id': 'room1', 'roomName': 'Kitchen'},
          'activities': [
            {'id': 'a1', 'status': 'NOT_STARTED', 'revision': 3},
          ],
          'progress':
              _progress(total: 4, completed: 2, notStarted: 2),
        }),
        DateTime.now());
    await store.putEntry(
        'u1',
        floorFlatsKey('floor1'),
        jsonEncode({
          'items': [
            {
              'id': 'flat1',
              'progress': _progress(
                  total: 4, completed: 2, notStarted: 2),
            },
          ],
        }),
        DateTime.now());
    await store.putEntry(
        'u1',
        wingFloorsKey('wing1'),
        jsonEncode({
          'items': [
            {
              'id': 'floor1',
              'progress': _progress(
                  total: 4, completed: 2, notStarted: 2),
            },
          ],
        }),
        DateTime.now());
    await store.putEntry(
        'u1',
        siteWingsKey('site1'),
        jsonEncode({
          'items': [
            {
              'id': 'wing1',
              'progress': _progress(
                  total: 4, completed: 2, notStarted: 2),
            },
          ],
        }),
        DateTime.now());
    await store.putEntry(
        'u1',
        siteDetailKey('site1'),
        jsonEncode({
          'site': {
            'id': 'site1',
            'progress': _progress(
                total: 4, completed: 2, notStarted: 2),
          },
        }),
        DateTime.now());
  }

  const ctx = HierarchyContext(
      siteId: 'site1', wingId: 'wing1', floorId: 'floor1', flatId: 'flat1');

  test('offline-queued status change patches room + all ancestors',
      () async {
    await seed();
    await patchProgressCaches(
      container.read,
      roomId: 'room1',
      activityId: 'a1',
      previous: ActivityStatus.notStarted,
      next: ActivityStatus.completed,
      context_: ctx,
    );

    // Room in the flat's rooms list → 3 of 4 → 75% (green zone next
    // time the map renders).
    final rooms = await entry(flatRoomsKey('flat1'));
    final rp = (rooms['items'] as List).first['progress'];
    expect(rp['statusCounts']['completed'], 3);
    expect(rp['statusCounts']['notStarted'], 1);
    expect(rp['completedActivities'], 3);
    expect(rp['percent'], closeTo(75.0, 0.001));

    // Room detail: activity status + rollup patched too.
    final room = await entry(roomDetailKey('room1'));
    expect(
        (room['activities'] as List).first['status'], 'COMPLETED');
    expect(room['progress']['percent'], closeTo(75.0, 0.001));

    // Ancestors shifted by the same delta.
    for (final (key, id) in [
      (floorFlatsKey('floor1'), 'flat1'),
      (wingFloorsKey('wing1'), 'floor1'),
      (siteWingsKey('site1'), 'wing1'),
    ]) {
      final data = await entry(key);
      final p = ((data['items'] as List)
              .firstWhere((e) => e['id'] == id))['progress'];
      expect(p['statusCounts']['completed'], 3, reason: key);
      expect(p['statusCounts']['notStarted'], 1, reason: key);
      expect(p['percent'], closeTo(75.0, 0.001), reason: key);
    }
    final site = await entry(siteDetailKey('site1'));
    expect(site['site']['progress']['percent'],
        closeTo(75.0, 0.001));
  });

  test('server-authoritative roomProgress replaces the cached rollup',
      () async {
    await seed();
    const confirmed = SiteProgress(
      totalActivities: 4,
      completedActivities: 4,
      configuredRooms: 1,
      unconfiguredRooms: 0,
      percent: 100,
      statusCounts: StatusCounts(
          notStarted: 0, inProgress: 0, onHold: 0, completed: 4),
    );
    await patchProgressCaches(
      container.read,
      roomId: 'room1',
      activityId: 'a1',
      // alreadyApplied path — no ancestor delta.
      previous: ActivityStatus.completed,
      next: ActivityStatus.completed,
      context_: ctx,
      roomProgress: confirmed,
    );

    final rooms = await entry(flatRoomsKey('flat1'));
    final rp = (rooms['items'] as List).first['progress'];
    expect(rp['percent'], 100);
    expect(rp['statusCounts']['completed'], 4);

    // No delta was applied to ancestors (counts unchanged).
    final flats = await entry(floorFlatsKey('floor1'));
    expect(
        (flats['items'] as List).first['progress']['completedActivities'],
        2);
  });

  test('missing cache entries are skipped silently', () async {
    // Nothing seeded — must not throw.
    await patchProgressCaches(
      container.read,
      roomId: 'roomX',
      activityId: 'aX',
      previous: ActivityStatus.notStarted,
      next: ActivityStatus.completed,
      context_: ctx,
    );
  });
}
