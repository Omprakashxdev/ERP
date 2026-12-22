import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/auth/auth_controller.dart';
import 'package:saec_progress/core/models/models.dart';
import 'package:saec_progress/core/offline/cache_db.dart';
import 'package:saec_progress/core/offline/cache_prune.dart';
import 'package:saec_progress/core/offline/offline_state.dart';
import 'package:saec_progress/features/sites/site_providers.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _FakeAuth extends AuthController {
  _FakeAuth(this._user);
  final MobileUser? _user;

  @override
  AuthState build() =>
      _user == null ? const AuthSignedOut() : AuthSignedIn(_user);
}

class _FakeNet extends NetStatusNotifier {
  @override
  NetStatus build() => NetStatus.online;
}

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.serve);
  final Future<ResponseBody> Function(RequestOptions options) serve;

  @override
  Future<ResponseBody> fetch(RequestOptions options,
      Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    await requestStream?.drain<void>();
    return serve(options);
  }

  @override
  void close({bool force = false}) {}
}

const _user =
    MobileUser(id: 'u1', email: 'u1@qa.local', name: 'U1', role: 'STAFF');

int _dbCounter = 0;

Future<CacheStore> _store() async {
  final path = '${Directory.systemTemp.path}/prune_${_dbCounter++}.db';
  await databaseFactoryFfi.deleteDatabase(path);
  return CacheStore(
      await CacheDb.open(factory: databaseFactoryFfi, path: path));
}

ProviderContainer _container(CacheStore store, Dio dio) =>
    ProviderContainer(overrides: [
      authControllerProvider.overrideWith(() => _FakeAuth(_user)),
      netStatusProvider.overrideWith(() => _FakeNet()),
      cacheStoreProvider.overrideWith((ref) async => store),
      dioProvider.overrideWithValue(dio),
    ]);

ResponseBody _json(Map<String, dynamic> body, int status) =>
    ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );

Map<String, dynamic> _siteJson(String id, String name) => {
      'id': id,
      'siteCode': 'SC-$id',
      'siteName': name,
      'status': 'ACTIVE',
      'city': 'Surat',
      'state': 'Gujarat',
      'coverImagePath': null,
      'canUpdate': true,
      'accessRole': 'SITE_ENGINEER',
      'progress': const {
        'totalActivities': 3,
        'completedActivities': 2,
        'configuredRooms': 1,
        'unconfiguredRooms': 0,
        'percent': 67.0,
      },
    };

Map<String, dynamic> _items(List<Map<String, String>> items) =>
    {'items': items};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  sqfliteFfiInit();

  test('pruneRemovedSites deletes the whole cached subtree for a '
      'removed site and keeps live sites', () async {
    final store = await _store();
    final uid = _user.id;

    // Cached subtree for "bliss": site detail + wings + one floor,
    // flat, room and activity history.
    await store.putEntry(uid, 'site:bliss', '{}', DateTime.now());
    await store.putEntry(
        uid,
        'site:bliss:wings',
        jsonEncode(_items([
          {'id': 'w1'},
          {'id': 'w2'}
        ])),
        DateTime.now());
    await store.putEntry(uid, 'wing:w1:floors',
        jsonEncode(_items([{'id': 'f1'}])), DateTime.now());
    await store.putEntry(uid, 'wing:w2:floors',
        jsonEncode(_items([{'id': 'f9'}])), DateTime.now());
    await store.putEntry(uid, 'floor:f1:flats',
        jsonEncode(_items([{'id': 'fl1'}])), DateTime.now());
    await store.putEntry(uid, 'flat:fl1:rooms',
        jsonEncode(_items([{'id': 'r1'}])), DateTime.now());
    await store.putEntry(uid, 'room:r1:activities',
        jsonEncode(_items([{'id': 'a1'}, {'id': 'a2'}])), DateTime.now());
    await store.putEntry(uid, 'activity:a1:history', '{}', DateTime.now());
    await store.putEntry(uid, 'activity:a2:history', '{}', DateTime.now());

    // Cached data for the surviving site must be untouched.
    await store.putEntry(uid, 'site:orchid', '{}', DateTime.now());
    await store.putEntry(uid, 'site:orchid:wings',
        jsonEncode(_items([{'id': 'ow1'}])), DateTime.now());
    await store.putEntry(uid, 'wing:ow1:floors',
        jsonEncode(_items([{'id': 'of1'}])), DateTime.now());
    await store.putEntry(uid, 'sites', '{}', DateTime.now());
    await store.putEntry(uid, 'summary', '{}', DateTime.now());

    await pruneRemovedSites(store, uid, {'orchid'});

    final keys = await store.listKeys(uid);
    expect(keys.toSet(), {
      'sites',
      'summary',
      'site:orchid',
      'site:orchid:wings',
      'wing:ow1:floors',
    });
  });

  test('assignedSitesProvider serves the fresh list and prunes Bliss '
      'after the server drops it', () async {
    final store = await _store();
    final uid = _user.id;
    // Simulate the earlier session: Bliss was cached everywhere.
    await store.putEntry(uid, 'site:bliss', '{}', DateTime.now());
    await store.putEntry(uid, 'site:bliss:wings',
        jsonEncode(_items([{'id': 'w1'}])), DateTime.now());
    await store.putEntry(uid, 'wing:w1:floors',
        jsonEncode(_items([{'id': 'f1'}])), DateTime.now());

    var siteCalls = 0;
    final dio = Dio(BaseOptions(baseUrl: 'http://test'));
    dio.httpClientAdapter = _FakeAdapter((opts) async {
      if (opts.path.endsWith('/sites')) {
        siteCalls++;
        return _json({
          'items': [_siteJson('orchid', 'Orchid Harmony')],
          'page': {'page': 1, 'pageSize': 100, 'total': 1},
        }, 200);
      }
      return _json(const {}, 404);
    });
    final c = _container(store, dio);
    addTearDown(c.dispose);

    final sites = await c.read(assignedSitesProvider.future);
    expect(siteCalls, 1);
    expect(sites.map((s) => s.siteName).toList(), ['Orchid Harmony']);

    final keys = await store.listKeys(uid);
    expect(keys.where((k) => k.contains('bliss')), isEmpty);
    expect(keys, contains('sites'));
  });

  test('cache-first reads serve a fresh snapshot inside the 30s window, '
      'but a force-refresh mark goes back to the network', () async {
    final store = await _store();
    var calls = 0;
    var payload = {'items': ['v1']};

    final probe = FutureProvider.autoDispose<String>((ref) => cachedFetch(
          ref: ref,
          cacheKey: 'probe',
          fetch: () async {
            calls++;
            return payload;
          },
          parse: (d) => (d['items'] as List).first as String,
          serveCacheFirst: true,
        ));

    final c = _container(store, Dio());
    addTearDown(c.dispose);

    expect(await c.read(probe.future), 'v1');
    expect(calls, 1);

    // Second read inside the freshness window — cache served, no fetch.
    expect(await c.refresh(probe.future), 'v1');
    expect(calls, 1);

    // Manual refresh marks the key → next read hits the network and
    // returns the NEW payload.
    payload = {'items': ['v2']};
    c.read(forceRefreshKeysProvider.notifier)
        .update((s) => {...s, 'probe'});
    expect(await c.refresh(probe.future), 'v2');
    expect(calls, 2);
    // Mark is one-shot — consumed on use.
    expect(c.read(forceRefreshKeysProvider), isEmpty);
  });
}
