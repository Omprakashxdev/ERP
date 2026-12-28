import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/auth/auth_controller.dart';
import '../../core/models/models.dart';
import '../../core/offline/offline_state.dart';
import '../photos/photo_providers.dart' show newClientEventId;

/// GET /activities/:id/history — immutable transitions + notes.
final activityHistoryProvider = FutureProvider.autoDispose
    .family<List<ActivityHistoryEntry>, String>((ref, activityId) async {
  if (ref.watch(authControllerProvider) is! AuthSignedIn) return const [];
  final dio = ref.watch(dioProvider);
  return cachedFetch(
    ref: ref,
    cacheKey: 'activity:$activityId:history',
    fetch: () =>
        dio.get('/activities/$activityId/history').then((r) => r.data),
    parse: (data) => ((data['items'] as List?) ?? const [])
        .map((e) =>
            ActivityHistoryEntry.fromJson(e as Map<String, dynamic>))
        .toList(),
  );
});

/// Confirmed result of PATCH /activities/:activityId/status.
class StatusUpdateResult {
  const StatusUpdateResult({
    required this.status,
    required this.revision,
    required this.alreadyApplied,
    required this.roomProgress,
    this.startDate,
    this.endDate,
  });

  final ActivityStatus status;
  final int revision;
  final bool alreadyApplied;
  final SiteProgress? roomProgress;
  final DateTime? startDate;
  final DateTime? endDate;

  factory StatusUpdateResult.fromJson(Map<String, dynamic> j) =>
      StatusUpdateResult(
        status: activityStatusFrom(j['status'] as String?),
        revision: (j['revision'] as num?)?.toInt() ?? 0,
        alreadyApplied: j['alreadyApplied'] as bool? ?? false,
        roomProgress:
            SiteProgress.fromJson(j['roomProgress'] as Map<String, dynamic>?),
        startDate: j['startDate'] == null
            ? null
            : DateTime.tryParse(j['startDate'] as String),
        endDate: j['endDate'] == null
            ? null
            : DateTime.tryParse(j['endDate'] as String),
      );
}

/// Parent activity state returned with a check-item PATCH — the server
/// may have auto-started / auto-completed / auto-reopened the item.
class CheckItemActivityResult {
  const CheckItemActivityResult({
    required this.status,
    required this.revision,
    required this.checkedCount,
    required this.totalCheckItems,
    required this.autoCompleted,
    this.startDate,
    this.endDate,
    this.isLockedForUser = false,
    this.editableUntil,
  });

  final ActivityStatus status;
  final int revision;
  final int checkedCount;
  final int totalCheckItems;
  final bool autoCompleted;
  final DateTime? startDate;
  final DateTime? endDate;
  final bool isLockedForUser;
  final DateTime? editableUntil;

  factory CheckItemActivityResult.fromJson(Map<String, dynamic> j) =>
      CheckItemActivityResult(
        status: activityStatusFrom(j['status'] as String?),
        revision: (j['revision'] as num?)?.toInt() ?? 0,
        checkedCount: (j['checkedCount'] as num?)?.toInt() ?? 0,
        totalCheckItems: (j['totalCheckItems'] as num?)?.toInt() ?? 0,
        autoCompleted: j['autoCompleted'] as bool? ?? false,
        startDate: j['startDate'] == null
            ? null
            : DateTime.tryParse(j['startDate'] as String),
        endDate: j['endDate'] == null
            ? null
            : DateTime.tryParse(j['endDate'] as String),
        isLockedForUser: j['isLockedForUser'] as bool? ?? false,
        editableUntil: j['editableUntil'] == null
            ? null
            : DateTime.tryParse(j['editableUntil'] as String),
      );
}

/// Confirmed result of PATCH /activities/:id/check-items/:checkItemId.
class CheckItemResult {
  const CheckItemResult({
    required this.id,
    required this.isChecked,
    this.checkedAt,
    this.remarks,
    this.activity,
  });

  final String id;
  final bool isChecked;
  final DateTime? checkedAt;
  final String? remarks;

  /// Updated parent activity — status/startDate/endDate reflect any
  /// server-side auto transition; null on older payloads.
  final CheckItemActivityResult? activity;

  factory CheckItemResult.fromJson(Map<String, dynamic> j) =>
      CheckItemResult(
        id: j['id'] as String,
        isChecked: j['isChecked'] as bool? ?? false,
        checkedAt: j['checkedAt'] == null
            ? null
            : DateTime.tryParse(j['checkedAt'] as String),
        remarks: j['remarks'] as String?,
        activity: j['activity'] is Map<String, dynamic>
            ? CheckItemActivityResult.fromJson(
                j['activity'] as Map<String, dynamic>)
            : null,
      );
}

/// PATCH /api/mobile/v1/activities/:activityId/status.
///
/// [eventId] must be stable per *intended* operation — regenerate only
/// when the user picks a different target status, never on retry —
/// so a timed-out write that lands late is idempotent on the server.
class ActivityUpdater {
  const ActivityUpdater(this._dio);
  final Dio _dio;

  String newEventId() => newClientEventId();

  Future<StatusUpdateResult> updateStatus({
    required String activityId,
    required ActivityStatus status,
    required int expectedRevision,
    required String eventId,
    String? note,
  }) async {
    final wire = activityStatusToApi(status);
    if (wire == null) {
      throw const ApiException('BAD_STATUS', 'Unknown status cannot be saved.');
    }
    try {
      final res = await _dio.patch(
        '/activities/$activityId/status',
        data: {
          'status': wire,
          'expectedRevision': expectedRevision,
          'eventId': eventId,
          if (note != null && note.isNotEmpty) 'note': note,
        },
      );
      return StatusUpdateResult.fromJson(res.data as Map<String, dynamic>);
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  /// PATCH /activities/:activityId/check-items/:checkItemId — toggles a
  /// QA checkpoint. Idempotent by nature (a set, not an increment), so
  /// queued offline replays need no revision token.
  Future<CheckItemResult> updateCheckItem({
    required String activityId,
    required String checkItemId,
    required bool isChecked,
    String? remarks,
  }) async {
    try {
      final res = await _dio.patch(
        '/activities/$activityId/check-items/$checkItemId',
        data: {
          'isChecked': isChecked,
          if (remarks != null) 'remarks': remarks,
        },
      );
      return CheckItemResult.fromJson(res.data as Map<String, dynamic>);
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }
}

final activityUpdaterProvider =
    Provider<ActivityUpdater>((ref) => ActivityUpdater(ref.watch(dioProvider)));
