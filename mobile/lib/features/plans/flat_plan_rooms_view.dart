import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/models/models.dart';
import '../../core/models/plan_models.dart';
import '../../core/motion/app_motion.dart';
import '../../core/offline/cache_db.dart';
import '../../core/offline/offline_widgets.dart';
import '../../core/offline/sync_providers.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../activities/edit_lock_widgets.dart';
import '../activities/status_update_sheet.dart';
import '../hierarchy/hierarchy_providers.dart';
import '../photos/photo_providers.dart';
import '../photos/photo_widgets.dart';
import 'interactive_plan_view.dart';
import 'plan_file_cache.dart';
import 'plan_hit_test.dart';
import 'plan_prefetch.dart';

/// Screen 4 of the reference: split Flat Layout (top) + inline Room
/// Checklist sheet (bottom). Tapping a room zone opens its checklist
/// sheet without leaving the layout; the zone recolours live when a
/// status save lands (online or queued) via `patchProgressCaches`.
class FlatPlanRoomsView extends ConsumerStatefulWidget {
  const FlatPlanRoomsView({
    super.key,
    required this.plan,
    required this.zones,
    required this.flatId,
    required this.canUpdate,
    required this.context_,
    required this.onOpenRoom,
    this.inFullscreen = false,
  });

  final VisualPlanModel plan;
  final List<PlanZoneItem<dynamic>> zones;
  final String flatId;
  final bool canUpdate;
  final HierarchyContext context_;

  /// "Full Room View" — pushes the existing room detail route.
  final void Function(PlanZoneItem<dynamic> zone) onOpenRoom;

  /// True while hosted inside the landscape full-screen page — the
  /// rotate button then exits instead of pushing another page.
  final bool inFullscreen;

  @override
  ConsumerState<FlatPlanRoomsView> createState() => _FlatPlanRoomsViewState();
}

class _FlatPlanRoomsViewState extends ConsumerState<FlatPlanRoomsView> {
  int? _selected;
  String? _selectedActivityId;

  PlanZoneItem<dynamic>? get _zone =>
      _selected != null && _selected! < widget.zones.length
          ? widget.zones[_selected!]
          : null;

  HierarchyRoom? get _room => _zone?.value as HierarchyRoom?;

  @override
  Widget build(BuildContext context) {
    final file = ref.watch(planImageFileProvider(widget.plan));
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 0, 6, 0),
      child: file.when(
        loading: () => const Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(),
              SizedBox(height: 12),
              Text('Loading drawing…',
                  style: TextStyle(color: AppColors.muted)),
            ],
          ),
        ),
        error: (_, __) => const Center(
          child: Text('Drawing not downloaded yet.',
              style: TextStyle(color: AppColors.muted)),
        ),
        data: (File? f) {
          if (f == null) {
            return const Center(
              child: Text('Drawing not downloaded yet.',
                  style: TextStyle(color: AppColors.muted)),
            );
          }
          final zone = _zone;
          final landscape =
              MediaQuery.orientationOf(context) == Orientation.landscape;
          final planView = InteractivePlanView<dynamic>(
            plan: widget.plan,
            image: planImageProvider(f),
            zones: widget.zones,
            childNoun: 'Room',
            selectedIndex: _selected,
            onSelected: (i) => setState(() {
              _selected = i;
              _selectedActivityId = null;
            }),
            // Warm the room's checklist provider the instant the zone is
            // touched so the bottom sheet opens with cached data.
            onInspect: (z) {
              final room = z.value as HierarchyRoom?;
              if (room != null) {
                ref.read(roomDetailProvider(room.id).future).ignore();
              }
            },
            onOpen: (_, z) => widget.onOpenRoom(z),
            isFullscreen: widget.inFullscreen,
            focusSelectedZone: true,
            openOnSecondTap: false,
            onFullscreen: widget.inFullscreen
                ? () => Navigator.of(context).maybePop()
                : () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        fullscreenDialog: true,
                        builder: (_) => _FlatLandscapePage(
                          plan: widget.plan,
                          zones: widget.zones,
                          flatId: widget.flatId,
                          canUpdate: widget.canUpdate,
                          context_: widget.context_,
                          onOpenRoom: widget.onOpenRoom,
                        ),
                      ),
                    ),
            selectionFooter: (z) => z == null
                ? Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                        horizontal: 16, vertical: 12),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: AppColors.hairline),
                    ),
                    child: const Text(
                      'Tap a room on the layout to see its checklist',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                          color: AppColors.muted),
                    ),
                  )
                : const SizedBox.shrink(),
          );
          final sheet = zone == null
              ? null
              : _RoomChecklistSheet(
                  key: ValueKey(_room!.id),
                  zone: zone,
                  room: _room!,
                  flatId: widget.flatId,
                  canUpdate: widget.canUpdate,
                  context_: widget.context_,
                  selectedActivityId: _selectedActivityId,
                  onSelectActivity: (id) =>
                      setState(() => _selectedActivityId = id),
                  onClose: () => setState(() {
                    _selected = null;
                    _selectedActivityId = null;
                  }),
                  onOpenRoom: () => widget.onOpenRoom(zone),
                  sideBySide: landscape,
                );
          // ── landscape: flat layout left (~55%) | checklist right (~45%) ──
          if (landscape) {
            return Row(children: [
              Expanded(flex: sheet == null ? 100 : 55, child: planView),
              if (sheet != null) ...[
                const SizedBox(width: 10),
                Expanded(flex: 45, child: sheet),
              ],
            ]);
          }
          // ── portrait: flat layout top ~45%, sheet bottom ~55% ──
          // Animating the flex weights lets the layout shrink and the
          // checklist rise in one 260ms spatial step instead of a hard cut.
          return AnimatedFraction(
            value: zone == null ? 100 : 45,
            builder: (context, planFlex) {
              final sheetFlex = (100 - planFlex).round();
              return Column(children: [
                Flexible(flex: planFlex.round(), child: planView),
                if (sheetFlex > 0)
                  Flexible(
                    flex: sheetFlex,
                    child: AnimatedSwitcher(
                      duration: AppMotion.reduced(context)
                          ? Duration.zero
                          : const Duration(milliseconds: 260),
                      transitionBuilder: (child, animation) => SlideTransition(
                        position: Tween(
                          begin: const Offset(0, 0.14),
                          end: Offset.zero,
                        ).animate(CurvedAnimation(
                          parent: animation,
                          curve: Curves.easeOutCubic,
                        )),
                        child: FadeTransition(opacity: animation, child: child),
                      ),
                      child: sheet ?? const SizedBox.shrink(),
                    ),
                  ),
              ]);
            },
          );
        },
      ),
    );
  }
}

/// Slide-up style white sheet: room activities + sticky action bar.
class _RoomChecklistSheet extends ConsumerWidget {
  const _RoomChecklistSheet({
    super.key,
    required this.zone,
    required this.room,
    required this.flatId,
    required this.canUpdate,
    required this.context_,
    required this.selectedActivityId,
    required this.onSelectActivity,
    required this.onClose,
    required this.onOpenRoom,
    this.sideBySide = false,
  });

  final PlanZoneItem<dynamic> zone;
  final HierarchyRoom room;
  final String flatId;
  final bool canUpdate;
  final HierarchyContext context_;
  final String? selectedActivityId;
  final ValueChanged<String> onSelectActivity;
  final VoidCallback onClose;
  final VoidCallback onOpenRoom;

  /// Landscape split: panel sits beside the layout, not under it.
  final bool sideBySide;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(roomDetailProvider(room.id));
    final pct = zone.progress?.percent;
    final canEdit = detail.valueOrNull?.canUpdate ?? canUpdate;

    return Container(
      margin: sideBySide
          ? const EdgeInsets.all(8)
          : const EdgeInsets.only(top: 10, bottom: 8),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: sideBySide
            ? BorderRadius.circular(20)
            : const BorderRadius.vertical(top: Radius.circular(20)),
        border: Border.all(color: AppColors.hairline),
        boxShadow: const [
          BoxShadow(color: Colors.black26, blurRadius: 10),
        ],
      ),
      child: Column(children: [
        // ── sheet header ──
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 6, 4),
          child: Row(children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${room.roomName} Activities'
                    '${pct != null ? ' (${pct.round()}%)' : ''}',
                    style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink),
                  ),
                ],
              ),
            ),
            IconButton(
              onPressed: onClose,
              icon: const Icon(Icons.close, size: 22),
              tooltip: 'Close checklist',
              color: AppColors.muted,
            ),
          ]),
        ),
        const Divider(height: 1, color: AppColors.hairline),
        // ── activities ──
        Expanded(
          child: detail.when(
            loading: () => const ListSkeleton(count: 3, cardHeight: 56),
            error: (e, _) => Center(
              child: Text(
                e is ApiException ? e.message : 'Failed to load.',
                style: const TextStyle(color: AppColors.muted),
              ),
            ),
            data: (d) => d.activities.isEmpty
                ? const Center(
                    child: Text('No checklist on this room yet.',
                        style: TextStyle(color: AppColors.muted)))
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
                    itemCount: d.activities.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 6),
                    itemBuilder: (_, i) => _SheetActivityRow(
                      activity: d.activities[i],
                      selected: d.activities[i].id == selectedActivityId,
                      onTap: () => onSelectActivity(d.activities[i].id),
                      canUpdate: canEdit,
                      onUpdate: !canEdit || d.activities[i].isLockedForUser
                          ? null
                          : () async {
                              final saved = await showStatusUpdateSheet(
                                context,
                                activity: d.activities[i],
                                roomId: room.id,
                                context_: context_,
                              );
                              if (saved) {
                                ref.invalidate(roomDetailProvider(room.id));
                              }
                            },
                    ),
                  ),
          ),
        ),
        // ── sticky action bar ──
        const Divider(height: 1, color: AppColors.hairline),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            child: canEdit
                ? _SheetActionBar(
                    room: room,
                    detail: detail.valueOrNull,
                    selectedActivityId: selectedActivityId,
                    context_: context_,
                    onOpenRoom: onOpenRoom,
                  )
                // View-only (e.g. Client): no edit actions, but the full
                // read-only room screen stays one tap away.
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Row(children: [
                        Icon(Icons.visibility_outlined,
                            color: AppColors.muted, size: 18),
                        SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'View only — you can review but not update.',
                            style:
                                TextStyle(fontSize: 13.5, color: AppColors.ink),
                          ),
                        ),
                      ]),
                      const SizedBox(height: 8),
                      FilledButton.icon(
                        onPressed: onOpenRoom,
                        icon: const Icon(Icons.open_in_new, size: 18),
                        label: const Text('Full Room View',
                            style: TextStyle(
                                fontSize: 15, fontWeight: FontWeight.w800)),
                        style: FilledButton.styleFrom(
                          backgroundColor: AppColors.ink,
                          minimumSize: const Size(0, 48),
                          shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    ],
                  ),
          ),
        ),
      ]),
    );
  }
}

class _SheetActionBar extends ConsumerWidget {
  const _SheetActionBar({
    required this.room,
    required this.detail,
    required this.selectedActivityId,
    required this.context_,
    required this.onOpenRoom,
  });
  final HierarchyRoom room;
  final RoomDetail? detail;
  final String? selectedActivityId;
  final HierarchyContext context_;
  final VoidCallback onOpenRoom;

  RoomActivity? get _selectedActivity {
    final acts = detail?.activities ?? const <RoomActivity>[];
    for (final a in acts) {
      if (a.id == selectedActivityId) return a;
    }
    return null;
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final target = _selectedActivity;
    return Row(children: [
      Expanded(
        child: SizedBox(
          height: 52,
          child: OutlinedButton.icon(
            onPressed: () => openPhotoUpload(
              context,
              ref,
              target != null ? PhotoTarget.activity : PhotoTarget.room,
              target?.id ?? room.id,
            ),
            icon: const Icon(Icons.add_a_photo_outlined, size: 20),
            label: Text(
              target != null ? '+ Photo Evidence' : '+ Room Photo',
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
            ),
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.navy,
              side: const BorderSide(color: AppColors.navy, width: 1.4),
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ),
      ),
      const SizedBox(width: 10),
      Expanded(
        child: SizedBox(
          height: 52,
          child: FilledButton.icon(
            onPressed: onOpenRoom,
            icon: const Icon(Icons.open_in_new, size: 20),
            label: const Text(
              'Full Room View',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
            ),
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.navy,
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ),
      ),
    ]);
  }
}

/// One activity row in the sheet — status icon + bold name + coloured
/// status text + note preview + evidence thumbnails.
class _SheetActivityRow extends ConsumerWidget {
  const _SheetActivityRow({
    required this.activity,
    required this.selected,
    required this.onTap,
    this.onUpdate,
    this.canUpdate = false,
  });
  final RoomActivity activity;
  final bool selected;
  final VoidCallback onTap;
  final bool canUpdate;

  /// Per-card "Update ›" — opens the status sheet straight from this
  /// activity; null in view-only mode.
  final VoidCallback? onUpdate;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = statusThemeOf(activity.status);
    final ops = ref
            .watch(activityOpsProvider(activity.id))
            .valueOrNull
            ?.where((o) => o.state != OpState.synced)
            .toList() ??
        const <PendingOp>[];
    return Material(
      color: selected ? t.bg.withValues(alpha: 0.55) : Colors.white,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 64),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
                color: selected ? t.solid : AppColors.hairline,
                width: selected ? 1.6 : 1),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Icon(t.icon, size: 22, color: t.solid),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(activity.name,
                        style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink)),
                    Text(
                      activityStatusLabel(activity.status).toUpperCase(),
                      style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w800,
                          color: t.solid),
                    ),
                    if ((activity.description ?? '').isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(activity.description!,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                                fontSize: 12, color: AppColors.muted)),
                      ),
                    if (activity.quantityLabel != null ||
                        activity.checkItems.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            if (activity.quantityLabel != null)
                              _MetaPill(
                                  icon: Icons.straighten,
                                  text: activity.quantityLabel!),
                            if (activity.checkItems.isNotEmpty)
                              _MetaPill(
                                  icon: Icons.checklist,
                                  text:
                                      '${activity.checkedCount}/${activity.checkItems.length} checks'),
                            if (activity.startDate != null)
                              _MetaPill(
                                  icon: Icons.calendar_today,
                                  text:
                                      'Started ${activity.startDate!.toLocal().toString().split(' ').first}'),
                          ],
                        ),
                      ),
                    EditLockNote(activity: activity, canUpdate: canUpdate),
                    _ActivityPhotoStrip(activityId: activity.id),
                    if (ops.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            for (final o in ops) PendingSyncChip(op: o),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
              if (onUpdate != null) ...[
                const SizedBox(width: 6),
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: OutlinedButton(
                    onPressed: onUpdate,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.navy,
                      side: const BorderSide(color: AppColors.navy, width: 1.2),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      minimumSize: const Size(0, 44),
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10)),
                    ),
                    child: const Text('Update ›',
                        style: TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Small labelled chip inside an activity card — "123 SQM", "2/3 checks".
class _MetaPill extends StatelessWidget {
  const _MetaPill({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: const Color(0xFFF1F5F9),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: AppColors.hairline),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 12, color: AppColors.muted),
        const SizedBox(width: 4),
        Text(text,
            style: const TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
                color: AppColors.muted)),
      ]),
    );
  }
}

/// Compact inline evidence thumbnails for an activity (≤3).
class _ActivityPhotoStrip extends ConsumerWidget {
  const _ActivityPhotoStrip({required this.activityId});
  final String activityId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = ref
            .watch(photosProvider(
                (target: PhotoTarget.activity, targetId: activityId)))
            .valueOrNull ??
        const <ProgressPhoto>[];
    if (items.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: SizedBox(
        height: 44,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          itemCount: items.length > 3 ? 3 : items.length,
          separatorBuilder: (_, __) => const SizedBox(width: 6),
          itemBuilder: (_, i) => _ActivityThumb(photoId: items[i].id),
        ),
      ),
    );
  }
}

class _ActivityThumb extends ConsumerWidget {
  const _ActivityThumb({required this.photoId});
  final String photoId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bytes = ref.watch(photoBytesProvider(photoId));
    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: Container(
        width: 44,
        height: 44,
        color: AppColors.hairline,
        child: bytes.when(
          loading: () => const Center(
              child: SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(strokeWidth: 2))),
          error: (_, __) => const Icon(Icons.broken_image_outlined,
              size: 18, color: AppColors.faint),
          data: (b) =>
              Image.memory(b, fit: BoxFit.cover, gaplessPlayback: true),
        ),
      ),
    );
  }
}

/// Landscape full-screen host for the flat layout + room checklist —
/// forces landscape orientation (even with system auto-rotate off),
/// restores portrait on pop, and docks the checklist beside the plan.
class _FlatLandscapePage extends StatefulWidget {
  const _FlatLandscapePage({
    required this.plan,
    required this.zones,
    required this.flatId,
    required this.canUpdate,
    required this.context_,
    required this.onOpenRoom,
  });

  final VisualPlanModel plan;
  final List<PlanZoneItem<dynamic>> zones;
  final String flatId;
  final bool canUpdate;
  final HierarchyContext context_;
  final void Function(PlanZoneItem<dynamic> zone) onOpenRoom;

  @override
  State<_FlatLandscapePage> createState() => _FlatLandscapePageState();
}

class _FlatLandscapePageState extends State<_FlatLandscapePage> {
  @override
  void initState() {
    super.initState();
    SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  }

  @override
  void dispose() {
    SystemChrome.setPreferredOrientations(const [DeviceOrientation.portraitUp]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.manual,
        overlays: SystemUiOverlay.values);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      body: SafeArea(
        child: Stack(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
            child: FlatPlanRoomsView(
              plan: widget.plan,
              zones: widget.zones,
              flatId: widget.flatId,
              canUpdate: widget.canUpdate,
              context_: widget.context_,
              inFullscreen: true,
              // Deeper room screens are portrait-optimised — exit
              // landscape first, then navigate.
              onOpenRoom: (z) {
                Navigator.of(context).pop();
                widget.onOpenRoom(z);
              },
            ),
          ),
          Positioned(
            top: 12,
            left: 12,
            child: Semantics(
              button: true,
              label: 'Back to Portrait',
              child: Material(
                color: Colors.white,
                borderRadius: BorderRadius.circular(24),
                elevation: 4,
                shadowColor: Colors.black38,
                child: InkWell(
                  borderRadius: BorderRadius.circular(24),
                  onTap: () => Navigator.of(context).pop(),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      Icon(Icons.arrow_back, size: 22, color: AppColors.ink),
                      SizedBox(width: 6),
                      Text('Back to Portrait',
                          style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: AppColors.ink)),
                    ]),
                  ),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}
