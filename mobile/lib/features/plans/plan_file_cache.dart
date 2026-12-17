import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import '../../core/api/api_client.dart';
import '../../core/auth/auth_controller.dart';
import '../../core/models/plan_models.dart';

/// On-disk cache for plan drawing bytes, keyed strictly by the
/// server-provided `contentHash` (SHA-256): 60 flats sharing one
/// typical layout download and store exactly one file.
///
/// Writes are atomic (`.tmp` → rename, mirroring `photo_files.dart`)
/// so a crash mid-download can never leave a half-written plan that
/// later passes as a cached file. A 150 MB LRU bound evicts the
/// least-recently-*accessed* files — typical plans stay warm.
class PlanFileCache {
  PlanFileCache({Directory? root}) : _rootOverride = root;

  final Directory? _rootOverride;

  static const maxCacheBytes = 150 * 1024 * 1024; // 150 MB

  Future<Directory> _dir() async {
    final base = _rootOverride?.path ??
        (await getApplicationDocumentsDirectory()).path;
    return Directory('$base/plan_cache');
  }

  static bool _safeKey(String contentHash) =>
      RegExp(r'^[0-9a-fA-F]{64}$').hasMatch(contentHash);

  /// Existing cached file, refreshing its access time so genuinely
  /// shared plans survive LRU eviction. Returns null when absent or
  /// when the hash is malformed.
  Future<File?> existing(String contentHash) async {
    if (!_safeKey(contentHash)) return null;
    final dir = await _dir();
    final f = File('${dir.path}/$contentHash.bin');
    if (!await f.exists()) return null;
    await f.setLastModified(DateTime.now());
    return f;
  }

  /// Persist downloaded bytes atomically, then enforce the size cap.
  Future<File> store(String contentHash, Uint8List bytes) async {
    if (!_safeKey(contentHash)) {
      throw const ApiException('BAD_HASH', 'Invalid plan content hash.');
    }
    final dir = await _dir();
    await dir.create(recursive: true);
    final target = File('${dir.path}/$contentHash.bin');
    final tmp = File('${dir.path}/$contentHash.tmp');
    await tmp.writeAsBytes(bytes, flush: true);
    await tmp.rename(target.path);
    await _evictIfNeeded(dir);
    return target;
  }

  /// Remove the oldest-accessed files until total size is under cap.
  Future<void> _evictIfNeeded(Directory dir) async {
    if (!await dir.exists()) return;
    final files = <File>[];
    var total = 0;
    await for (final e in dir.list()) {
      if (e is File && e.path.endsWith('.bin')) {
        files.add(e);
        total += await e.length();
      }
    }
    if (total <= maxCacheBytes) return;
    files.sort(
        (a, b) => a.lastModifiedSync().compareTo(b.lastModifiedSync()));
    for (final f in files) {
      if (total <= maxCacheBytes) break;
      total -= await f.length();
      await f.delete();
    }
  }

  /// Orphan `.tmp` files from interrupted downloads.
  Future<void> sweepTempFiles() async {
    final dir = await _dir();
    if (!await dir.exists()) return;
    await for (final e in dir.list()) {
      if (e is File && e.path.endsWith('.tmp')) await e.delete();
    }
  }
}

final planFileCacheProvider = Provider<PlanFileCache>(
  (ref) => PlanFileCache(),
);

/// Authenticated plan-image fetch through the disk cache.
///
/// 1. Disk hit (`plan_cache/<contentHash>.bin`) → zero network, fully
///    offline capable.
/// 2. Miss → `GET /plans/:id/content` via the authed dio, atomic
///    store, LRU eviction.
/// 3. Any failure → ApiException propagates; the UI turns it into the
///    friendly "Use List View" fallback.
final planImageFileProvider =
    FutureProvider.autoDispose.family<File?, VisualPlanModel>(
        (ref, plan) async {
  if (ref.watch(authControllerProvider) is! AuthSignedIn) return null;
  final cache = ref.watch(planFileCacheProvider);
  final hit = await cache.existing(plan.contentHash);
  if (hit != null) return hit;

  final dio = ref.watch(dioProvider);
  try {
    // contentUrl arrives as "/api/mobile/v1/plans/<id>/content"; the
    // authed client is already rooted at that base, so request the
    // canonical path directly.
    final res = await dio.get<List<int>>(
      '/plans/${plan.id}/content',
      options: Options(responseType: ResponseType.bytes),
    );
    if (res.statusCode != 200 || res.data == null || res.data!.isEmpty) {
      throw const ApiException('EMPTY', 'Plan image is unavailable.');
    }
    return await cache.store(
        plan.contentHash, Uint8List.fromList(res.data!));
  } on DioException catch (e) {
    throw ApiException.fromDio(e);
  }
});
