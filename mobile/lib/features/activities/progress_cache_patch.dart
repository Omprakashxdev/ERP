import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/auth/auth_controller.dart';
import '../../core/models/models.dart';
import '../../core/offline/cache_db.dart';
import '../../core/offline/offline_state.dart';
import '../hierarchy/hierarchy_providers.dart';
import '../sites/site_providers.dart';

/// Apply one activity status change to the cached hierarchy payloads
/// so map zones and list progress recolour instantly — online *and*
/// offline — without waiting for a network refetch.
///
/// - `flat:<flatId>:rooms` gets the room's new progress (the server's
///   authoritative `roomProgress` when online, a local delta when
///   queued offline).
/// - `room:<roomId>:activities` gets the activity's new status.
/// - The same ±1 delta is propagated up `floor:<floorId>:flats` →
///   `wing:<wingId>:floors` → `site:<siteId>:wings` → `site:<siteId>`
///   whenever those ancestor ids are known via [HierarchyContext].
///
/// Entries that are missing or unshaped are skipped silently — the
/// patcher never invents data the server didn't send.
/// Minimal read contract shared by [Ref], [WidgetRef] and
/// [ProviderContainer] — callers pass their `.read` directly.
typedef ProviderReader = T Function<T>(ProviderListenable<T> provider);

/// Mirrors the server's sub-checklist state machine
/// (progress-subchecklist-flow.ts) so queued/offline ticks flip the
/// parent locally exactly as the backend will on replay.
enum SubchecklistTransition { none, autoStart, autoComplete, autoRevert }

/// Which parent transition a check-item toggle implies — `checkedCount`
/// is the count AFTER the toggle is applied.
SubchecklistTransition evaluateSubchecklistTransition(
  ActivityStatus status,
  int checkedCount,
  int totalCheckItems,
) {
  if (totalCheckItems <= 0) return SubchecklistTransition.none;
  if (checkedCount == totalCheckItems) {
    return status == ActivityStatus.completed
        ? SubchecklistTransition.none
        : SubchecklistTransition.autoComplete;
  }
  if (status == ActivityStatus.completed) {
    return SubchecklistTransition.autoRevert;
  }
  if (status == ActivityStatus.notStarted && checkedCount > 0) {
    return SubchecklistTransition.autoStart;
  }
  return SubchecklistTransition.none;
}

/// Flips one QA checkpoint inside the cached `room:<roomId>:activities`
/// payload so a queued/offline toggle shows instantly — and, when the
/// toggle implies a parent transition (auto-start / auto-complete /
/// auto-revert), stamps the parent status + dates too. Missing or
/// unshaped entries are skipped — the patcher never invents data.
Future<void> patchCheckItemCache(
  ProviderReader read, {
  required String roomId,
  required String activityId,
  required String checkItemId,
  required bool isChecked,
}) async {
  final auth = read(authControllerProvider);
  if (auth is! AuthSignedIn) return;
  final store = await read(cacheStoreProvider.future);
  final entry = await store.getEntry(auth.user.id, roomDetailKey(roomId));
  if (entry == null) return;
  final data = jsonDecode(entry.payload);
  if (data is! Map<String, dynamic>) return;
  final acts = data['activities'] as List?;
  for (final a in acts ?? const []) {
    if (a is Map && a['id'] == activityId) {
      final items = a['checkItems'] as List?;
      for (final ci in items ?? const []) {
        if (ci is Map && ci['id'] == checkItemId) {
          ci['isChecked'] = isChecked;
          ci['checkedAt'] =
              isChecked ? DateTime.now().toUtc().toIso8601String() : null;
        }
      }
      // Apply the same auto-transition the server would — badges and
      // statuses stay truthful even while the toggle is still queued.
      final total = (items ?? const [])
          .whereType<Map>()
          .length;
      final checked = (items ?? const [])
          .whereType<Map>()
          .where((ci) => ci['isChecked'] == true)
          .length;
      final transition = evaluateSubchecklistTransition(
        activityStatusFrom(a['status'] as String?),
        checked,
        total,
      );
      if (transition != SubchecklistTransition.none) {
        final now = DateTime.now().toUtc().toIso8601String();
        switch (transition) {
          case SubchecklistTransition.autoComplete:
            a['status'] = 'COMPLETED';
            a['startDate'] = a['startDate'] ?? now;
            a['endDate'] = now;
          case SubchecklistTransition.autoRevert:
            a['status'] = 'IN_PROGRESS';
            a['endDate'] = null;
          case SubchecklistTransition.autoStart:
            a['status'] = 'IN_PROGRESS';
            a['startDate'] = a['startDate'] ?? now;
          case SubchecklistTransition.none:
            break;
        }
      }
    }
  }
  await store.putEntry(
      auth.user.id, roomDetailKey(roomId), jsonEncode(data), entry.cachedAt);
}

Future<void> patchProgressCaches(
  ProviderReader read, {
  required String roomId,
  required String activityId,
  required ActivityStatus previous,
  required ActivityStatus next,
  required HierarchyContext? context_,
  SiteProgress? roomProgress,
}) async {
  final auth = read(authControllerProvider);
  if (auth is! AuthSignedIn) return;
  final store = await read(cacheStoreProvider.future);
  await _ProgressCachePatcher(store, auth.user.id).apply(
    roomId: roomId,
    activityId: activityId,
    previous: previous,
    next: next,
    context_: context_,
    roomProgress: roomProgress,
  );
}

class _ProgressCachePatcher {
  const _ProgressCachePatcher(this._store, this._userId);
  final CacheStore _store;
  final String _userId;

  static String? _bucket(ActivityStatus s) => switch (s) {
        ActivityStatus.notStarted => 'notStarted',
        ActivityStatus.inProgress => 'inProgress',
        ActivityStatus.onHold => 'onHold',
        ActivityStatus.completed => 'completed',
        ActivityStatus.unknown => null,
      };

  Future<void> apply({
    required String roomId,
    required String activityId,
    required ActivityStatus previous,
    required ActivityStatus next,
    required HierarchyContext? context_,
    SiteProgress? roomProgress,
  }) async {
    final from = _bucket(previous);
    final to = _bucket(next);
    final delta = from != to;

    // Room list of the parent flat — the zone that recolours.
    final flatId = context_?.flatId;
    if (flatId != null) {
      await _patch(flatRoomsKey(flatId), (data) {
        final item = _findItem(data, roomId);
        if (item == null) return;
        if (roomProgress != null) {
          item['progress'] = _progressJson(roomProgress);
        } else if (item['progress'] is Map) {
          item['progress'] = _applyDelta(item['progress'], from, to);
        }
      });
    }

    // Room detail — activity status + room rollup.
    await _patch(roomDetailKey(roomId), (data) {
      if (roomProgress != null) {
        data['progress'] = _progressJson(roomProgress);
      } else if (delta && data['progress'] is Map) {
        data['progress'] = _applyDelta(data['progress'], from, to);
      }
      final acts = data['activities'] as List?;
      for (final a in acts ?? const []) {
        if (a is Map && a['id'] == activityId) {
          a['status'] = activityStatusToApi(next);
        }
      }
    });

    // Ancestor rollups — same ±1 shift at every level.
    if (delta) {
      final floorId = context_?.floorId;
      if (floorId != null && flatId != null) {
        await _patch(floorFlatsKey(floorId), (data) {
          final item = _findItem(data, flatId);
          if (item != null && item['progress'] is Map) {
            item['progress'] = _applyDelta(item['progress'], from, to);
          }
        });
      }
      final wingId = context_?.wingId;
      if (wingId != null && floorId != null) {
        await _patch(wingFloorsKey(wingId), (data) {
          final item = _findItem(data, floorId);
          if (item != null && item['progress'] is Map) {
            item['progress'] = _applyDelta(item['progress'], from, to);
          }
        });
      }
      final siteId = context_?.siteId;
      if (siteId != null) {
        if (wingId != null) {
          await _patch(siteWingsKey(siteId), (data) {
            final item = _findItem(data, wingId);
            if (item != null && item['progress'] is Map) {
              item['progress'] = _applyDelta(item['progress'], from, to);
            }
          });
        }
        await _patch(siteDetailKey(siteId), (data) {
          final site = data['site'];
          if (site is Map && site['progress'] is Map) {
            site['progress'] = _applyDelta(site['progress'], from, to);
          }
          if (data['progress'] is Map) {
            data['progress'] = _applyDelta(data['progress'], from, to);
          }
        });
      }
    }
  }

  Map<String, dynamic>? _findItem(dynamic data, String id) {
    final items = (data as Map)['items'] as List?;
    for (final e in items ?? const []) {
      if (e is Map && e['id'] == id) return e as Map<String, dynamic>;
    }
    return null;
  }

  /// Shift one activity from [from] bucket to [to] bucket inside a
  /// rollup-shaped map. Returns the same map (or null when the input
  /// wasn't a progress object).
  Map<String, dynamic>? _applyDelta(
      dynamic progress, String? from, String? to) {
    if (progress is! Map) return null;
    final p = progress as Map<String, dynamic>;
    final sc = p['statusCounts'];
    if (sc is Map) {
      if (from != null) {
        sc[from] = ((sc[from] as num?)?.toInt() ?? 0) - 1;
      }
      if (to != null) {
        sc[to] = ((sc[to] as num?)?.toInt() ?? 0) + 1;
      }
    }
    var completed = (p['completedActivities'] as num?)?.toInt() ?? 0;
    if (from == 'completed') completed -= 1;
    if (to == 'completed') completed += 1;
    p['completedActivities'] = completed;
    final total = (p['totalActivities'] as num?)?.toInt() ?? 0;
    p['percent'] = total > 0 ? completed / total * 100 : null;
    return p;
  }

  Map<String, dynamic> _progressJson(SiteProgress p) => {
        'totalActivities': p.totalActivities,
        'completedActivities': p.completedActivities,
        'configuredRooms': p.configuredRooms,
        'unconfiguredRooms': p.unconfiguredRooms,
        'percent': p.percent,
        if (p.statusCounts != null)
          'statusCounts': {
            'notStarted': p.statusCounts!.notStarted,
            'inProgress': p.statusCounts!.inProgress,
            'onHold': p.statusCounts!.onHold,
            'completed': p.statusCounts!.completed,
          },
      };

  Future<void> _patch(
      String key, void Function(Map<String, dynamic>) mutate) async {
    final entry = await _store.getEntry(_userId, key);
    if (entry == null) return;
    final data = jsonDecode(entry.payload);
    if (data is! Map<String, dynamic>) return;
    mutate(data);
    await _store.putEntry(_userId, key, jsonEncode(data), entry.cachedAt);
  }
}
