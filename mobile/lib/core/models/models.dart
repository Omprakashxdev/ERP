// Plain models matching the Brick 4 mobile API contracts.
// Every field maps to a real ERP column — no client-side invention.
import 'dart:ui' show Offset;

import 'plan_models.dart';

class MobileUser {
  const MobileUser({
    required this.id,
    required this.email,
    required this.name,
    required this.role,
  });

  final String id;
  final String email;
  final String? name;
  final String role;

  String get displayName => (name != null && name!.trim().isNotEmpty)
      ? name!
      : email.split('@').first;

  String get initials {
    final parts = displayName.trim().split(RegExp(r'\s+'));
    if (parts.length >= 2) {
      return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
    }
    return displayName.substring(0, 1).toUpperCase();
  }

  factory MobileUser.fromJson(Map<String, dynamic> j) => MobileUser(
        id: j['id'] as String,
        email: j['email'] as String,
        name: j['name'] as String?,
        role: j['role'] as String,
      );

  Map<String, dynamic> toJson() =>
      {'id': id, 'email': email, 'name': name, 'role': role};
}

/// Authoritative per-status activity counts (server-provided; absent on
/// pre-5C backends — callers must not synthesize them).
class StatusCounts {
  const StatusCounts({
    required this.notStarted,
    required this.inProgress,
    required this.onHold,
    required this.completed,
  });

  final int notStarted;
  final int inProgress;
  final int onHold;
  final int completed;

  int get total => notStarted + inProgress + onHold + completed;

  factory StatusCounts.fromJson(Map<String, dynamic>? j) => StatusCounts(
        notStarted: (j?['notStarted'] as num?)?.toInt() ?? 0,
        inProgress: (j?['inProgress'] as num?)?.toInt() ?? 0,
        onHold: (j?['onHold'] as num?)?.toInt() ?? 0,
        completed: (j?['completed'] as num?)?.toInt() ?? 0,
      );
}

/// Server-authoritative rollup: {totalActivities, completedActivities,
/// configuredRooms, unconfiguredRooms, percent|null, statusCounts?}
class SiteProgress {
  const SiteProgress({
    required this.totalActivities,
    required this.completedActivities,
    required this.configuredRooms,
    required this.unconfiguredRooms,
    required this.percent,
    this.statusCounts,
  });

  final int totalActivities;
  final int completedActivities;
  final int configuredRooms;
  final int unconfiguredRooms;
  final double? percent;
  final StatusCounts? statusCounts;

  bool get configured => percent != null;
  int get totalRooms => configuredRooms + unconfiguredRooms;

  static const empty = SiteProgress(
    totalActivities: 0,
    completedActivities: 0,
    configuredRooms: 0,
    unconfiguredRooms: 0,
    percent: null,
  );

  factory SiteProgress.fromJson(Map<String, dynamic>? j) {
    if (j == null) return empty;
    return SiteProgress(
      totalActivities: (j['totalActivities'] as num?)?.toInt() ?? 0,
      completedActivities: (j['completedActivities'] as num?)?.toInt() ?? 0,
      configuredRooms: (j['configuredRooms'] as num?)?.toInt() ?? 0,
      unconfiguredRooms: (j['unconfiguredRooms'] as num?)?.toInt() ?? 0,
      percent: (j['percent'] as num?)?.toDouble(),
      statusCounts: j['statusCounts'] == null
          ? null
          : StatusCounts.fromJson(j['statusCounts'] as Map<String, dynamic>),
    );
  }
}

enum SiteStatus { planned, active, onHold, completed, archived, unknown }

SiteStatus siteStatusFrom(String? raw) => switch (raw) {
      'PLANNED' => SiteStatus.planned,
      'ACTIVE' => SiteStatus.active,
      'ON_HOLD' => SiteStatus.onHold,
      'COMPLETED' => SiteStatus.completed,
      'ARCHIVED' => SiteStatus.archived,
      _ => SiteStatus.unknown,
    };

String siteStatusLabel(SiteStatus s) => switch (s) {
      SiteStatus.planned => 'Planned',
      SiteStatus.active => 'Ongoing',
      SiteStatus.onHold => 'On Hold',
      SiteStatus.completed => 'Completed',
      SiteStatus.archived => 'Archived',
      SiteStatus.unknown => '—',
    };

class AssignedSite {
  const AssignedSite({
    required this.id,
    required this.siteCode,
    required this.siteName,
    required this.status,
    required this.city,
    required this.state,
    required this.coverImagePath,
    this.coverUrl,
    required this.canUpdate,
    required this.progress,
    this.accessRole = 'SITE_ENGINEER',
    this.workTypeLabel,
    this.serviceTypeLabel,
  });

  final String id;
  final String siteCode;
  final String siteName;
  final SiteStatus status;
  final String? city;
  final String? state;
  final String? coverImagePath;

  /// Authenticated relative endpoint — fetch with bearer token, never
  /// via plain Image.network.
  final String? coverUrl;
  final bool canUpdate;
  final SiteProgress progress;

  /// PROJECT_MANAGER | SITE_ENGINEER | CLIENT — CLIENT is always
  /// view-only (canUpdate is forced false by the server).
  final String accessRole;

  /// "Building (BLD)" / "Road" … and "PMC (DPR + Supervision)" …
  final String? workTypeLabel;
  final String? serviceTypeLabel;

  bool get isViewOnly => !canUpdate;

  String get locationLabel =>
      [city, state].where((p) => p != null && p.isNotEmpty).join(', ');

  factory AssignedSite.fromJson(Map<String, dynamic> j) => AssignedSite(
        id: j['id'] as String,
        siteCode: j['siteCode'] as String? ?? '',
        siteName: j['siteName'] as String? ?? '',
        status: siteStatusFrom(j['status'] as String?),
        city: j['city'] as String?,
        state: j['state'] as String?,
        coverImagePath: j['coverImagePath'] as String?,
        coverUrl: j['coverUrl'] as String?,
        canUpdate: j['canUpdate'] as bool? ?? false,
        progress: SiteProgress.fromJson(j['progress'] as Map<String, dynamic>?),
        accessRole: j['accessRole'] as String? ?? 'SITE_ENGINEER',
        workTypeLabel: j['workTypeLabel'] as String?,
        serviceTypeLabel: j['serviceTypeLabel'] as String?,
      );
}

class SiteDetail {
  const SiteDetail({
    required this.id,
    required this.siteCode,
    required this.siteName,
    required this.status,
    this.description,
    this.address,
    this.city,
    this.state,
    this.coverImagePath,
    this.coverUrl,
    required this.wingsCount,
    required this.progress,
    this.visualPlan,
    this.workTypeLabel,
    this.serviceTypeLabel,
  });

  final String id;
  final String siteCode;
  final String siteName;
  final SiteStatus status;
  final String? description;
  final String? address;
  final String? city;
  final String? state;
  final String? coverImagePath;
  final String? coverUrl;
  final int wingsCount;
  final SiteProgress progress;

  /// Assigned SITE-level drawing (Brick 5) — null until an admin
  /// maps this site.
  final VisualPlanModel? visualPlan;

  /// FLOW.xlsx classification labels (null on older servers).
  final String? workTypeLabel;
  final String? serviceTypeLabel;

  factory SiteDetail.fromJson(Map<String, dynamic> j, SiteProgress p) =>
      SiteDetail(
        id: j['id'] as String,
        siteCode: j['siteCode'] as String? ?? '',
        siteName: j['siteName'] as String? ?? '',
        status: siteStatusFrom(j['status'] as String?),
        description: j['description'] as String?,
        address: j['address'] as String?,
        city: j['city'] as String?,
        state: j['state'] as String?,
        coverImagePath: j['coverImagePath'] as String?,
        coverUrl: j['coverUrl'] as String?,
        wingsCount: (j['wingsCount'] as num?)?.toInt() ?? 0,
        progress: p,
        visualPlan: visualPlanFrom(j['visualPlan']),
        workTypeLabel: j['workTypeLabel'] as String?,
        serviceTypeLabel: j['serviceTypeLabel'] as String?,
      );
}

class Wing {
  const Wing({
    required this.id,
    required this.code,
    required this.name,
    required this.floorsCount,
    required this.isActive,
    required this.progress,
    this.hotspot,
  });

  final String id;
  final String code;
  final String name;
  final int floorsCount;
  final bool isActive;
  final SiteProgress? progress;

  /// Zone on the site's master plan (Brick 5) — null when unmapped or
  /// when the site switched drawings.
  final HotspotModel? hotspot;

  factory Wing.fromJson(Map<String, dynamic> j) => Wing(
        id: j['id'] as String,
        code: j['code'] as String? ?? '',
        name: j['name'] as String? ?? '',
        floorsCount: (j['floorsCount'] as num?)?.toInt() ?? 0,
        isActive: j['isActive'] as bool? ?? true,
        progress: j['progress'] == null
            ? null
            : SiteProgress.fromJson(j['progress'] as Map<String, dynamic>),
        hotspot: hotspotFrom(j['hotspot']),
      );
}

/// GET /wings/:wingId/floors item:
/// {id, floorIdentifier, displayName, displayOrder, isActive, flatsCount, progress}
class HierarchyFloor {
  const HierarchyFloor({
    required this.id,
    required this.floorIdentifier,
    required this.displayName,
    required this.isActive,
    required this.flatsCount,
    required this.progress,
    this.hotspot,
  });

  final String id;
  final String floorIdentifier;
  final String? displayName;
  final bool isActive;
  final int flatsCount;
  final SiteProgress? progress;
  final HotspotModel? hotspot;

  /// Human-friendly title — "Floor 0", "Floor -1", "Terrace" — never a
  /// bare number or cryptic identifier (matches web floorDisplayLabel).
  String get label => floorTitle(floorIdentifier, displayName);

  factory HierarchyFloor.fromJson(Map<String, dynamic> j) => HierarchyFloor(
        id: j['id'] as String,
        floorIdentifier: j['floorIdentifier'] as String? ?? '',
        displayName: j['displayName'] as String?,
        isActive: j['isActive'] as bool? ?? true,
        flatsCount: (j['flatsCount'] as num?)?.toInt() ?? 0,
        progress: j['progress'] == null
            ? null
            : SiteProgress.fromJson(j['progress'] as Map<String, dynamic>),
        hotspot: hotspotFrom(j['hotspot']),
      );
}

/// Bottom-to-top sort key for floor bands — basements negative ("B2"
/// → -2), numbered floors literal, terrace topmost.
int floorSortKey(String floorIdentifier, String? displayName) {
  final id = floorIdentifier.trim().toUpperCase();
  if (id == 'T' ||
      id == 'TERRACE' ||
      (displayName ?? '').trim().toUpperCase() == 'TERRACE') {
    return 1 << 30;
  }
  final basement = RegExp(r'^B(\d{1,2})$').firstMatch(id);
  if (basement != null) return -int.parse(basement.group(1)!);
  final n = int.tryParse(id);
  if (n != null) return n;
  return (1 << 30) - 1;
}

/// Human-friendly floor title — "Floor 0", "Floor -1", "Terrace".
String floorTitle(String floorIdentifier, String? displayName) {
  final id = floorIdentifier.trim().toUpperCase();
  final name = (displayName ?? '').trim();
  if (id == 'T' || id == 'TERRACE' || name.toUpperCase() == 'TERRACE') {
    return 'Terrace';
  }
  final basement = RegExp(r'^B(\d{1,2})$').firstMatch(id);
  if (basement != null) return 'Floor -${basement.group(1)}';
  if (name.isNotEmpty && int.tryParse(name) == null) return name;
  final n = int.tryParse(name.isNotEmpty ? name : floorIdentifier.trim());
  return n != null ? 'Floor $n' : 'Floor $floorIdentifier';
}

/// GET /floors/:floorId/flats item:
/// {id, flatNumber, flatType, displayOrder, isActive, roomsCount, progress}
class HierarchyFlat {
  const HierarchyFlat({
    required this.id,
    required this.flatNumber,
    required this.flatType,
    required this.isActive,
    required this.roomsCount,
    required this.progress,
    this.hotspot,
  });

  final String id;
  final String flatNumber;
  final String? flatType;
  final bool isActive;
  final int roomsCount;
  final SiteProgress? progress;
  final HotspotModel? hotspot;

  factory HierarchyFlat.fromJson(Map<String, dynamic> j) => HierarchyFlat(
        id: j['id'] as String,
        flatNumber: j['flatNumber'] as String? ?? '',
        flatType: j['flatType'] as String?,
        isActive: j['isActive'] as bool? ?? true,
        roomsCount: (j['roomsCount'] as num?)?.toInt() ?? 0,
        progress: j['progress'] == null
            ? null
            : SiteProgress.fromJson(j['progress'] as Map<String, dynamic>),
        hotspot: hotspotFrom(j['hotspot']),
      );
}

/// GET /flats/:flatId/rooms item:
/// {id, roomName, roomType, displayOrder, isActive, progress}
class HierarchyRoom {
  const HierarchyRoom({
    required this.id,
    required this.roomName,
    required this.roomType,
    required this.isActive,
    required this.progress,
    this.hotspot,
  });

  final String id;
  final String roomName;
  final String? roomType;
  final bool isActive;
  final SiteProgress? progress;
  final HotspotModel? hotspot;

  factory HierarchyRoom.fromJson(Map<String, dynamic> j) => HierarchyRoom(
        id: j['id'] as String,
        roomName: j['roomName'] as String? ?? '',
        roomType: j['roomType'] as String?,
        isActive: j['isActive'] as bool? ?? true,
        progress: j['progress'] == null
            ? null
            : SiteProgress.fromJson(j['progress'] as Map<String, dynamic>),
        hotspot: hotspotFrom(j['hotspot']),
      );
}

/// ProgressActivityStatus — read-only in this brick.
enum ActivityStatus { notStarted, inProgress, onHold, completed, unknown }

ActivityStatus activityStatusFrom(String? raw) => switch (raw) {
      'NOT_STARTED' => ActivityStatus.notStarted,
      'IN_PROGRESS' => ActivityStatus.inProgress,
      'ON_HOLD' => ActivityStatus.onHold,
      'COMPLETED' => ActivityStatus.completed,
      _ => ActivityStatus.unknown,
    };

/// Wire value for PATCH /activities/:id/status — never send `unknown`.
String? activityStatusToApi(ActivityStatus s) => switch (s) {
      ActivityStatus.notStarted => 'NOT_STARTED',
      ActivityStatus.inProgress => 'IN_PROGRESS',
      ActivityStatus.onHold => 'ON_HOLD',
      ActivityStatus.completed => 'COMPLETED',
      ActivityStatus.unknown => null,
    };

String activityStatusLabel(ActivityStatus s) => switch (s) {
      ActivityStatus.notStarted => 'No Work',
      ActivityStatus.inProgress => 'Ongoing',
      ActivityStatus.onHold => 'On Hold',
      ActivityStatus.completed => 'Completed',
      ActivityStatus.unknown => '—',
    };

/// One QA checkpoint under a work item (FLOW.xlsx sub-checklist).
/// Toggled by site engineers from PATCH
/// /activities/:id/check-items/:checkItemId once the item is Ongoing.
class CheckItem {
  const CheckItem({
    required this.id,
    required this.title,
    required this.sortOrder,
    required this.isChecked,
    this.checkedAt,
    this.remarks,
  });

  final String id;
  final String title;
  final int sortOrder;
  final bool isChecked;
  final DateTime? checkedAt;
  final String? remarks;

  factory CheckItem.fromJson(Map<String, dynamic> j) => CheckItem(
        id: j['id'] as String,
        title: j['title'] as String? ?? '',
        sortOrder: (j['sortOrder'] as num?)?.toInt() ?? 0,
        isChecked: j['isChecked'] as bool? ?? false,
        checkedAt: j['checkedAt'] == null
            ? null
            : DateTime.tryParse(j['checkedAt'] as String),
        remarks: j['remarks'] as String?,
      );

  CheckItem copy({bool? isChecked, DateTime? checkedAt}) => CheckItem(
        id: id,
        title: title,
        sortOrder: sortOrder,
        isChecked: isChecked ?? this.isChecked,
        checkedAt: checkedAt ?? this.checkedAt,
        remarks: remarks,
      );
}

/// GET /rooms/:roomId/activities activity item.
class RoomActivity {
  const RoomActivity({
    required this.id,
    required this.name,
    required this.description,
    required this.status,
    required this.revision,
    required this.updatedAt,
    this.quantity,
    this.unit,
    this.startDate,
    this.endDate,
    this.checkItems = const [],
    this.isLockedForUser = false,
    this.editableUntil,
    this.lockReason,
  });

  final String id;
  final String name;
  final String? description;
  final ActivityStatus status;
  final int revision;
  final DateTime? updatedAt;

  /// Planned BOQ — read-only on mobile (back office owns it).
  final String? quantity;
  final String? unit;
  final DateTime? startDate;
  final DateTime? endDate;

  /// Item-level QA sub-checklist (may be empty).
  final List<CheckItem> checkItems;

  /// Next-day edit lock, computed by the server for THIS user. When
  /// locked, status and QA checks are read-only (a PM must change them).
  final bool isLockedForUser;

  /// Site Engineer deadline (11:59 PM IST the day after completion /
  /// hold) — null when no deadline applies.
  final DateTime? editableUntil;
  final String? lockReason;

  int get checkedCount => checkItems.where((c) => c.isChecked).length;

  /// e.g. `123.45 SQM` — null when the back office hasn't filled BOQ.
  String? get quantityLabel {
    final q = quantity;
    final u = unit;
    if ((q == null || q.isEmpty) && (u == null || u.isEmpty)) return null;
    return [if (q != null && q.isNotEmpty) q, if (u != null) u].join(' ');
  }

  factory RoomActivity.fromJson(Map<String, dynamic> j) => RoomActivity(
        id: j['id'] as String,
        name: j['name'] as String? ?? '',
        description: j['description'] as String?,
        status: activityStatusFrom(j['status'] as String?),
        revision: (j['revision'] as num?)?.toInt() ?? 0,
        updatedAt: j['updatedAt'] == null
            ? null
            : DateTime.tryParse(j['updatedAt'] as String),
        quantity: j['quantity']?.toString(),
        unit: j['unit'] as String?,
        startDate: j['startDate'] == null
            ? null
            : DateTime.tryParse(j['startDate'] as String),
        endDate: j['endDate'] == null
            ? null
            : DateTime.tryParse(j['endDate'] as String),
        checkItems: ((j['checkItems'] as List?) ?? const [])
            .map((e) => CheckItem.fromJson(e as Map<String, dynamic>))
            .toList(),
        isLockedForUser: j['isLockedForUser'] as bool? ?? false,
        editableUntil: j['editableUntil'] == null
            ? null
            : DateTime.tryParse(j['editableUntil'] as String),
        lockReason: j['lockReason'] as String?,
      );
}

/// Sync Center wording when a queued edit reached the server after the
/// Site Engineer's next-day edit window closed (HTTP 423).
const editWindowExpiredSyncMessage =
    'Locked past next-day deadline — ask Project Manager';

/// "Editable until Today 11:59 PM" / "Tomorrow 11:59 PM" / "23 Dec,
/// 11:59 PM" — days counted in IST, matching the server's lock rule.
String editableUntilLabel(DateTime until, {DateTime? now}) {
  const ist = Duration(hours: 5, minutes: 30);
  final u = until.toUtc().add(ist);
  final n = (now ?? DateTime.now()).toUtc().add(ist);
  final days = DateTime.utc(u.year, u.month, u.day)
      .difference(DateTime.utc(n.year, n.month, n.day))
      .inDays;
  final h = u.hour % 12 == 0 ? 12 : u.hour % 12;
  final time =
      '$h:${u.minute.toString().padLeft(2, '0')} ${u.hour < 12 ? 'AM' : 'PM'}';
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  final day = days == 0
      ? 'Today'
      : days == 1
          ? 'Tomorrow'
          : '${u.day} ${months[u.month - 1]},';
  return 'Editable until $day $time';
}

/// Room detail bundle from GET /rooms/:roomId/activities.
class RoomDetail {
  const RoomDetail({
    required this.id,
    required this.roomName,
    required this.roomType,
    required this.isActive,
    required this.checklistName,
    required this.checklistVersion,
    required this.progress,
    required this.activities,
    this.canUpdate = false,
  });

  final String id;
  final String roomName;
  final String? roomType;
  final bool isActive;
  final String? checklistName;
  final int? checklistVersion;
  final SiteProgress progress;
  final List<RoomActivity> activities;
  final bool canUpdate;

  bool get hasChecklist => checklistName != null;
}

/// GET /activities/:id/history entry — immutable transition record.
class ActivityHistoryEntry {
  const ActivityHistoryEntry({
    required this.id,
    required this.previousStatus,
    required this.newStatus,
    required this.note,
    required this.createdAt,
    required this.changedBy,
  });

  final String id;
  final ActivityStatus previousStatus;
  final ActivityStatus newStatus;
  final String? note;
  final DateTime? createdAt;
  final String changedBy;

  factory ActivityHistoryEntry.fromJson(Map<String, dynamic> j) =>
      ActivityHistoryEntry(
        id: j['id'] as String? ?? '',
        previousStatus: activityStatusFrom(j['previousStatus'] as String?),
        newStatus: activityStatusFrom(j['newStatus'] as String?),
        note: j['note'] as String?,
        createdAt: j['createdAt'] == null
            ? null
            : DateTime.tryParse(j['createdAt'] as String),
        changedBy: j['changedBy'] as String? ?? '',
      );
}

/// ProgressPhotoTargetType — SITE | FLAT | ROOM | ACTIVITY.
enum PhotoTarget { site, flat, room, activity }

String photoTargetToApi(PhotoTarget t) => switch (t) {
      PhotoTarget.site => 'SITE',
      PhotoTarget.flat => 'FLAT',
      PhotoTarget.room => 'ROOM',
      PhotoTarget.activity => 'ACTIVITY',
    };

PhotoTarget photoTargetFrom(String raw) => switch (raw) {
      'FLAT' => PhotoTarget.flat,
      'ROOM' => PhotoTarget.room,
      'ACTIVITY' => PhotoTarget.activity,
      _ => PhotoTarget.site,
    };

/// GET /photos item — metadata only; bytes come from `contentUrl` with auth.
class ProgressPhoto {
  const ProgressPhoto({
    required this.id,
    required this.targetType,
    required this.mimeType,
    required this.fileSize,
    required this.caption,
    required this.uploadedAt,
    required this.uploadedBy,
    required this.contentUrl,
  });

  final String id;
  final String targetType;
  final String mimeType;
  final int fileSize;
  final String? caption;
  final DateTime? uploadedAt;
  final String? uploadedBy;
  final String contentUrl;

  factory ProgressPhoto.fromJson(Map<String, dynamic> j) => ProgressPhoto(
        id: j['id'] as String? ?? '',
        targetType: j['targetType'] as String? ?? '',
        mimeType: j['mimeType'] as String? ?? 'image/jpeg',
        fileSize: (j['fileSize'] as num?)?.toInt() ?? 0,
        caption: j['caption'] as String?,
        uploadedAt: j['uploadedAt'] == null
            ? null
            : DateTime.tryParse(j['uploadedAt'] as String),
        uploadedBy: j['uploadedBy'] as String?,
        contentUrl: j['contentUrl'] as String? ?? '',
      );
}

/// Parent-context passed via go_router `extra` so detail pages can render
/// breadcrumbs without extra API calls. All fields optional — deep links
/// simply render fewer crumbs. [focal] optionally carries the normalized
/// screen position of the tapped zone so the next page can zoom from it.
class HierarchyContext {
  const HierarchyContext({
    this.siteId,
    this.siteName,
    this.wingId,
    this.wingName,
    this.floorId,
    this.floorName,
    this.flatId,
    this.flatName,
    this.roomName,
    this.canUpdate = false,
    this.focal,
  });

  final String? siteId;
  final String? siteName;
  final String? wingId;
  final String? wingName;
  final String? floorId;
  final String? floorName;
  final String? flatId;
  final String? flatName;
  final String? roomName;
  final bool canUpdate;
  final Offset? focal;

  List<String> get crumbs => [
        if (siteName != null && siteName!.isNotEmpty) siteName!,
        if (wingName != null && wingName!.isNotEmpty) wingName!,
        if (floorName != null && floorName!.isNotEmpty) floorName!,
        if (flatName != null && flatName!.isNotEmpty) flatName!,
        if (roomName != null && roomName!.isNotEmpty) roomName!,
      ];

  HierarchyContext withCanUpdate(bool v) => HierarchyContext(
      siteId: siteId,
      siteName: siteName,
      wingId: wingId,
      wingName: wingName,
      floorId: floorId,
      floorName: floorName,
      flatId: flatId,
      flatName: flatName,
      roomName: roomName,
      canUpdate: v);

  HierarchyContext withWing(String name, [String? id]) => HierarchyContext(
      siteId: siteId,
      siteName: siteName,
      wingId: id ?? wingId,
      wingName: name,
      canUpdate: canUpdate);

  HierarchyContext withFloor(String name, [String? id]) => HierarchyContext(
      siteId: siteId,
      siteName: siteName,
      wingId: wingId,
      wingName: wingName,
      floorId: id ?? floorId,
      floorName: name,
      canUpdate: canUpdate);

  HierarchyContext withFlat(String name, [String? id]) => HierarchyContext(
      siteId: siteId,
      siteName: siteName,
      wingId: wingId,
      wingName: wingName,
      floorId: floorId,
      floorName: floorName,
      flatId: id ?? flatId,
      flatName: name,
      canUpdate: canUpdate);

  HierarchyContext withRoom(String name) => HierarchyContext(
      siteId: siteId,
      siteName: siteName,
      wingId: wingId,
      wingName: wingName,
      floorId: floorId,
      floorName: floorName,
      flatId: flatId,
      flatName: flatName,
      roomName: name,
      canUpdate: canUpdate);

  HierarchyContext withFocal(Offset? value) => HierarchyContext(
      siteId: siteId,
      siteName: siteName,
      wingId: wingId,
      wingName: wingName,
      floorId: floorId,
      floorName: floorName,
      flatId: flatId,
      flatName: flatName,
      roomName: roomName,
      canUpdate: canUpdate,
      focal: value);
}
