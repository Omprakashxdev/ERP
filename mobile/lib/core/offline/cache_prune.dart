import 'dart:convert';

import 'cache_db.dart';

/// Prunes cached read-snapshot entries that belong to site IDs the
/// server no longer returns (deleted / archived / unassigned).
///
/// Cache keys are derived by walking the cached `site:<id>:wings`
/// payload downward — wing → floor → flat → room → activity history —
/// so orphaned detail rows for removed sites are purged too, not just
/// the site-level entries. Keys that were never cached are skipped
/// silently; a partially-cached level just shortens that branch.
Future<void> pruneRemovedSites(
  CacheStore store,
  String userId,
  Set<String> liveSiteIds,
) async {
  final keys = await store.listKeys(userId);
  final removedSiteIds = <String>{};
  for (final key in keys) {
    if (!key.startsWith('site:')) continue;
    final rest = key.substring(5);
    final siteId =
        rest.endsWith(':wings') ? rest.substring(0, rest.length - 6) : rest;
    if (!liveSiteIds.contains(siteId)) removedSiteIds.add(siteId);
  }
  if (removedSiteIds.isEmpty) return;

  final doomed = <String>{};
  for (final siteId in removedSiteIds) {
    doomed.add('site:$siteId');
    doomed.add('site:$siteId:wings');
    for (final wingId
        in await _ids(store, userId, 'site:$siteId:wings')) {
      doomed.add('wing:$wingId:floors');
      for (final floorId
          in await _ids(store, userId, 'wing:$wingId:floors')) {
        doomed.add('floor:$floorId:flats');
        for (final flatId
            in await _ids(store, userId, 'floor:$floorId:flats')) {
          doomed.add('flat:$flatId:rooms');
          for (final roomId
              in await _ids(store, userId, 'flat:$flatId:rooms')) {
            doomed.add('room:$roomId:activities');
            for (final activityId
                in await _ids(store, userId, 'room:$roomId:activities')) {
              doomed.add('activity:$activityId:history');
            }
          }
        }
      }
    }
  }
  for (final key in doomed) {
    await store.deleteEntry(userId, key);
  }
}

/// Extracts the `id` of every object in a cached payload's `items`
/// list — the shape every mobile list endpoint returns.
Future<List<String>> _ids(
    CacheStore store, String userId, String key) async {
  final entry = await store.getEntry(userId, key);
  if (entry == null) return const [];
  try {
    final items = (jsonDecode(entry.payload) as Map)['items'];
    if (items is! List) return const [];
    return items
        .whereType<Map>()
        .map((e) => e['id'])
        .whereType<String>()
        .toList();
  } catch (_) {
    return const []; // corrupt payload — the parent key still gets pruned
  }
}
