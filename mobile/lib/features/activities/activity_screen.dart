import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/models/models.dart';
import '../../core/motion/app_motion.dart';
import '../../core/offline/cache_db.dart';
import '../../core/offline/offline_widgets.dart';
import '../../core/offline/sync_providers.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../hierarchy/hierarchy_providers.dart';
import '../hierarchy/hierarchy_screens.dart' show HierarchyCrumbs;
import '../photos/photo_providers.dart';
import '../photos/photo_widgets.dart';
import '../reports/reports_screen.dart' show summaryProvider;
import '../sites/site_providers.dart';
import 'activity_providers.dart';
import 'edit_lock_widgets.dart';
import 'progress_cache_patch.dart';

/// Route payload for the activity detail screen.
typedef ActivityDetailArgs = ({
  RoomActivity activity,
  String roomId,
  bool canUpdate,
  HierarchyContext context_,
});

/// Activity detail — read-only status/history for viewers; for
/// `canUpdate` users, a status picker + optional note + Save Progress.
///
/// Concurrency contract: one stable eventId per intended change (regen
/// only when the target status changes or a save completes), a 409 STALE
/// surfaces the server's authoritative status and forces re-review, and
/// the save button is inert while a request is in flight.
class ActivityDetailScreen extends ConsumerStatefulWidget {
  const ActivityDetailScreen({super.key, required this.args});
  final ActivityDetailArgs args;

  @override
  ConsumerState<ActivityDetailScreen> createState() =>
      _ActivityDetailScreenState();
}

class _ActivityDetailScreenState extends ConsumerState<ActivityDetailScreen> {
  late ActivityStatus _current = widget.args.activity.status;
  late int _revision = widget.args.activity.revision;
  late ActivityStatus _selected = _current;
  late List<CheckItem> _checkItems = List.of(widget.args.activity.checkItems);
  final Set<String> _toggling = {};
  final _note = TextEditingController();
  String? _eventId;
  bool _saving = false;
  String? _conflict;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  void _pick(ActivityStatus s) {
    setState(() {
      _selected = s;
      _conflict = null;
      // A new intended change gets a fresh operation id.
      _eventId = null;
    });
  }

  void _refreshRelated() {
    final ctx = widget.args.context_;
    ref.invalidate(roomDetailProvider(widget.args.roomId));
    ref.invalidate(activityHistoryProvider(widget.args.activity.id));
    if (ctx.siteId != null) {
      ref.invalidate(siteDetailProvider(ctx.siteId!));
    }
    ref.invalidate(assignedSitesProvider);
    ref.invalidate(summaryProvider);
    // Progress rollups changed at every ancestor level — family
    // invalidation refetches whichever levels are still watched.
    ref.invalidate(flatRoomsProvider);
    ref.invalidate(floorFlatsProvider);
    ref.invalidate(wingFloorsProvider);
  }

  Future<void> _refresh() async {
    _refreshRelated();
    final a = widget.args.activity;
    ref.invalidate(
        photosProvider((target: PhotoTarget.activity, targetId: a.id)));
    ref.invalidate(
        photoOpsProvider((target: PhotoTarget.activity, targetId: a.id)));
    ref.invalidate(roomDetailProvider(widget.args.roomId));
    await ref.read(roomDetailProvider(widget.args.roomId).future);
  }

  static bool _sameCheckItems(List<CheckItem> a, List<CheckItem> b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i].id != b[i].id || a[i].isChecked != b[i].isChecked) {
        return false;
      }
    }
    return true;
  }

  /// Toggle one QA checkpoint — optimistic locally, confirmed online or
  /// queued through the durable offline chain on a dead link.
  Future<void> _toggleCheck(CheckItem ci, bool value) async {
    if (_toggling.contains(ci.id)) return;
    final before = _checkItems;
    setState(() {
      _toggling.add(ci.id);
      _checkItems = [
        for (final c in _checkItems)
          c.id == ci.id
              ? c.copy(
                  isChecked: value, checkedAt: value ? DateTime.now() : null)
              : c,
      ];
    });
    try {
      await ref.read(activityUpdaterProvider).updateCheckItem(
            activityId: widget.args.activity.id,
            checkItemId: ci.id,
            isChecked: value,
          );
      await patchCheckItemCache(
        ref.read,
        roomId: widget.args.roomId,
        activityId: widget.args.activity.id,
        checkItemId: ci.id,
        isChecked: value,
      );
      if (!mounted) return;
      ref.invalidate(roomDetailProvider(widget.args.roomId));
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'NETWORK') {
        await ref.read(syncServiceProvider).enqueueCheckItem(
              activityId: widget.args.activity.id,
              checkItemId: ci.id,
              isChecked: value,
              roomId: widget.args.roomId,
              siteId: widget.args.context_.siteId,
            );
        await patchCheckItemCache(
          ref.read,
          roomId: widget.args.roomId,
          activityId: widget.args.activity.id,
          checkItemId: ci.id,
          isChecked: value,
        );
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content:
              Text('Saved on device — will sync when you are back online.'),
          behavior: SnackBarBehavior.floating,
        ));
      } else {
        setState(() => _checkItems = before);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(e.message),
          behavior: SnackBarBehavior.floating,
        ));
      }
    } finally {
      if (mounted) setState(() => _toggling.remove(ci.id));
    }
  }

  Future<void> _save() async {
    if (_saving) return;
    final note = _note.text.trim();
    if (_selected == _current && note.isEmpty) return;
    setState(() {
      _saving = true;
      _conflict = null;
    });
    final eventId = _eventId ??= ref.read(activityUpdaterProvider).newEventId();
    final previousStatus = _current;
    try {
      final res = await ref.read(activityUpdaterProvider).updateStatus(
            activityId: widget.args.activity.id,
            status: _selected,
            expectedRevision: _revision,
            eventId: eventId,
            note: note.isEmpty ? null : note,
          );
      if (!mounted) return;
      setState(() {
        _saving = false;
        _current = res.status;
        _revision = res.revision;
        _selected = res.status;
        _eventId = null;
        _note.clear();
      });
      // Recolour map zones instantly: room gets the server's
      // authoritative rollup; ancestors get the same ±1 delta —
      // unless this write was already counted by an earlier attempt.
      await patchProgressCaches(
        ref.read,
        roomId: widget.args.roomId,
        activityId: widget.args.activity.id,
        previous: res.alreadyApplied ? res.status : previousStatus,
        next: res.status,
        context_: widget.args.context_,
        roomProgress: res.roomProgress,
      );
      if (!mounted) return;
      _refreshRelated();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text(res.alreadyApplied
            ? 'Already saved — progress confirmed.'
            : 'Progress saved.'),
        behavior: SnackBarBehavior.floating,
      ));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      if (e.code == 'NETWORK') {
        // Server unreachable — persist the intended update durably
        // before claiming anything. "Saved on device" only shows
        // after the queue row exists.
        await ref.read(syncServiceProvider).enqueue(
              activityId: widget.args.activity.id,
              status: _selected,
              expectedRevision: _revision,
              note: note.isEmpty ? null : note,
              roomId: widget.args.roomId,
              siteId: widget.args.context_.siteId,
              eventId: eventId,
            );
        if (!mounted) return;
        // Same instant recolour for the queued path — the durable op
        // row now exists, so reflecting it locally is safe.
        await patchProgressCaches(
          ref.read,
          roomId: widget.args.roomId,
          activityId: widget.args.activity.id,
          previous: previousStatus,
          next: _selected,
          context_: widget.args.context_,
        );
        if (!mounted) return;
        setState(() {
          _eventId = null;
          _note.clear();
        });
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content:
              Text('Saved on device — will sync when you are back online.'),
          behavior: SnackBarBehavior.floating,
        ));
        return;
      }
      if (e.status == 409) {
        // Someone else wrote first — surface their confirmed state and
        // make the user review before re-submitting. Never clobber.
        final cur = e.details;
        final curStatus = activityStatusFrom(
            cur?['currentStatus'] as String? ?? cur?['status'] as String?);
        setState(() {
          _conflict = curStatus == ActivityStatus.unknown
              ? 'This activity was just changed by someone else. '
                  'Please review the latest status before saving.'
              : 'This activity was just changed by someone else — it is '
                  'now "${activityStatusLabel(curStatus)}". '
                  'Review and save again if your change still applies.';
          if (curStatus != ActivityStatus.unknown) {
            _current = curStatus;
            _selected = curStatus;
          }
          final rev = (cur?['currentRevision'] as num?)?.toInt();
          if (rev != null) _revision = rev;
        });
        _refreshRelated();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(e.message),
          behavior: SnackBarBehavior.floating,
        ));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.args.activity;
    final ctx = widget.args.context_;
    final canUpdateSite = widget.args.canUpdate;
    final dirty = _selected != _current || _note.text.trim().isNotEmpty;
    final ops =
        ref.watch(activityOpsProvider(a.id)).valueOrNull ?? const <PendingOp>[];
    // Reconcile the header with the freshest room snapshot — a synced
    // queue or another engineer's change must update the confirmed
    // status without clobbering an in-progress local selection.
    final freshRoom =
        ref.watch(roomDetailProvider(widget.args.roomId)).valueOrNull;
    // Next-day edit lock from the freshest snapshot — a locked item keeps
    // status and QA checks read-only instead of failing on submit.
    final live =
        freshRoom?.activities.where((x) => x.id == a.id).firstOrNull ?? a;
    final canEdit = canUpdateSite && !live.isLockedForUser;
    if (freshRoom != null) {
      final fresh = freshRoom.activities.where((x) => x.id == a.id).firstOrNull;
      if (fresh != null && fresh.revision != _revision) {
        final keep = _selected == _current; // picker untouched
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted) return;
          setState(() {
            _current = fresh.status;
            _revision = fresh.revision;
            if (keep) _selected = fresh.status;
          });
        });
      }
      // Server truth refreshes checkpoints too — unless a local toggle
      // is still queued/in-flight for this activity.
      final hasLocalCheckOps = ops.any((o) =>
          o.opType == OpType.checkItem &&
          (o.state == OpState.pending || o.state == OpState.syncing));
      if (fresh != null &&
          !hasLocalCheckOps &&
          _toggling.isEmpty &&
          !_sameCheckItems(fresh.checkItems, _checkItems)) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted) return;
          setState(() => _checkItems = List.of(fresh.checkItems));
        });
      }
    }
    final pendingOps = ops
        .where((o) => o.state == OpState.pending || o.state == OpState.syncing)
        .toList();
    final conflictOps = ops.where((o) => o.state == OpState.conflict).toList();
    final failedOps = ops.where((o) => o.state == OpState.failed).toList();
    return Scaffold(
      appBar: AppBar(
        leading: const BackButton(),
        title: Text(a.name,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
      ),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const OfflineBanner(),
            if (ctx.crumbs.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: HierarchyCrumbs(context_: ctx, current: a.name),
              ),
            AppCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(a.name,
                            style: const TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                                color: AppColors.ink)),
                      ),
                      StatusChip.activity(_current),
                    ],
                  ),
                  if (canEdit)
                    EditLockNote(activity: live, canUpdate: canUpdateSite),
                  if ((a.description ?? '').isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(a.description!,
                          style: const TextStyle(
                              fontSize: 13, color: AppColors.muted)),
                    ),
                  if (a.quantityLabel != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: AppColors.card,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: AppColors.hairline),
                        ),
                        child: Text('Planned: ${a.quantityLabel}',
                            style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                color: AppColors.ink)),
                      ),
                    ),
                  if (a.startDate != null || a.endDate != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        [
                          if (a.startDate != null)
                            'Started ${_day(a.startDate!)}',
                          if (a.endDate != null)
                            'Completed ${_day(a.endDate!)}',
                        ].join('  ·  '),
                        style: const TextStyle(
                            fontSize: 12, color: AppColors.muted),
                      ),
                    ),
                  if (a.updatedAt != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text('Last updated ${_ago(a.updatedAt!)}',
                          style: const TextStyle(
                              fontSize: 11, color: AppColors.faint)),
                    ),
                  if (pendingOps.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 10),
                      child: Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          for (final o in pendingOps) PendingSyncChip(op: o),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            for (final o in conflictOps)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: ConflictCard(op: o),
              ),
            for (final o in failedOps)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: _FailedOpCard(op: o),
              ),
            if (_checkItems.isNotEmpty) ...[
              const SizedBox(height: 20),
              _CheckItemSection(
                items: _checkItems,
                status: _current,
                canUpdate: canEdit,
                toggling: _toggling,
                pendingOps: ops
                    .where((o) =>
                        o.opType == OpType.checkItem &&
                        o.state != OpState.synced)
                    .toList(),
                onToggle: _toggleCheck,
              ),
            ],
            const SizedBox(height: 20),
            if (canEdit) ...[
              const Text('Update status',
                  style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: AppColors.ink)),
              const SizedBox(height: 10),
              for (final s in const [
                ActivityStatus.notStarted,
                ActivityStatus.inProgress,
                ActivityStatus.completed,
                ActivityStatus.onHold,
              ])
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: _StatusOption(
                    status: s,
                    selected: _selected == s,
                    onTap: _saving ? null : () => _pick(s),
                  ),
                ),
              const SizedBox(height: 6),
              TextField(
                controller: _note,
                enabled: !_saving,
                maxLines: 3,
                minLines: 2,
                maxLength: 500,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  hintText: 'Progress note (optional)',
                  alignLabelWithHint: true,
                ),
              ),
              if (_conflict != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: AppCard(
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.warning_amber_rounded,
                            color: AppColors.amberText, size: 20),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(_conflict!,
                              style: const TextStyle(
                                  fontSize: 13, color: AppColors.ink)),
                        ),
                      ],
                    ),
                  ),
                ),
              PrimaryButton(
                label: 'Save Progress',
                icon: Icons.check,
                loading: _saving,
                onPressed: dirty ? _save : null,
              ),
            ] else if (canUpdateSite)
              EditLockNote(activity: live, canUpdate: true, detailed: true)
            else
              const AppCard(
                child: Row(
                  children: [
                    Icon(Icons.visibility_outlined,
                        color: AppColors.faint, size: 18),
                    SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'You have view-only access to this site.',
                        style: TextStyle(fontSize: 13, color: AppColors.muted),
                      ),
                    ),
                  ],
                ),
              ),
            PhotoSection(
              target: PhotoTarget.activity,
              targetId: a.id,
              // Photo evidence is never locked — only Clients can't upload.
              canUpdate: canUpdateSite,
            ),
            const SizedBox(height: 20),
            const Text('History',
                style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink)),
            const SizedBox(height: 10),
            _HistoryList(activityId: a.id),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }
}

class _StatusOption extends StatelessWidget {
  const _StatusOption(
      {required this.status, required this.selected, this.onTap});

  final ActivityStatus status;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final t = statusThemeOf(status);
    return Material(
      color: AppColors.card,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: AnimatedContainer(
          duration: AppMotion.reduced(context) ? Duration.zero : AppMotion.fast,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: selected ? t.bg : AppColors.card,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
                color: selected ? t.solid : AppColors.hairline,
                width: selected ? 1.6 : 1),
          ),
          child: Row(
            children: [
              Icon(t.icon, size: 20, color: t.fg),
              const SizedBox(width: 10),
              Expanded(
                child: Text(t.label,
                    style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: selected ? t.fg : AppColors.ink)),
              ),
              AnimatedSwitcher(
                duration:
                    AppMotion.reduced(context) ? Duration.zero : AppMotion.fast,
                child: selected
                    ? Icon(Icons.check_circle,
                        key: const ValueKey('on'), size: 18, color: t.solid)
                    : const SizedBox(
                        key: ValueKey('off'), width: 18, height: 18),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HistoryList extends ConsumerWidget {
  const _HistoryList({required this.activityId});
  final String activityId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final history = ref.watch(activityHistoryProvider(activityId));
    return history.when(
      loading: () => const SkeletonCard(lines: 3),
      error: (_, __) => const SizedBox.shrink(),
      data: (items) {
        if (items.isEmpty) {
          return const AppCard(
            child: Text('No updates recorded yet.',
                style: TextStyle(color: AppColors.muted)),
          );
        }
        return Column(
          children: [
            for (final h in items) ...[
              AppCard(
                padding: const EdgeInsets.all(12),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(statusThemeOf(h.newStatus).icon,
                        size: 18, color: statusThemeOf(h.newStatus).fg),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${activityStatusLabel(h.previousStatus)} → ${activityStatusLabel(h.newStatus)}',
                            style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w700,
                                color: AppColors.ink),
                          ),
                          if ((h.note ?? '').isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 3),
                              child: Text(h.note!,
                                  style: const TextStyle(
                                      fontSize: 12, color: AppColors.muted)),
                            ),
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Text(
                              '${h.changedBy}${h.createdAt != null ? ' · ${_ago(h.createdAt!)}' : ''}',
                              style: const TextStyle(
                                  fontSize: 11, color: AppColors.faint),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
            ],
          ],
        );
      },
    );
  }
}

/// Permanently-failed queued update — shows the reason and offers
/// Discard (the ERP rejected it, so resubmitting unchanged would just
/// fail again; the employee can re-enter the change deliberately).
class _FailedOpCard extends ConsumerWidget {
  const _FailedOpCard({required this.op});
  final PendingOp op;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.redBg,
        borderRadius: BorderRadius.circular(AppRadius.card),
        border: Border.all(color: AppColors.red.withValues(alpha: 0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Update failed to sync: ${activityStatusLabel(op.status)}'
            '${(op.note ?? '').isNotEmpty ? ' — note preserved' : ''}',
            style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w800,
                color: AppColors.ink),
          ),
          if (op.lastError != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(op.lastError!,
                  style: const TextStyle(fontSize: 12, color: AppColors.muted)),
            ),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: () => ref.read(syncServiceProvider).discard(op),
              child: const Text('Discard'),
            ),
          ),
        ],
      ),
    );
  }
}

String _ago(DateTime t) {
  final d = DateTime.now().difference(t.toLocal());
  if (d.inMinutes < 1) return 'just now';
  if (d.inHours < 1) return '${d.inMinutes}m ago';
  if (d.inDays < 1) return '${d.inHours}h ago';
  if (d.inDays < 30) return '${d.inDays}d ago';
  return 'on ${t.toLocal().toString().split(' ').first}';
}

String _day(DateTime t) {
  final l = t.toLocal();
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
  return '${l.day} ${months[l.month - 1]}';
}

/// Item-level QA sub-checklist (FLOW.xlsx rule):
/// - NOT_STARTED → subtle read-only hint to start the item first.
/// - IN_PROGRESS / ON_HOLD → big 48dp checkboxes for canUpdate users;
///   queued/offline toggles show a small "queued" note.
/// - COMPLETED → clean read-only summary.
class _CheckItemSection extends StatelessWidget {
  const _CheckItemSection({
    required this.items,
    required this.status,
    required this.canUpdate,
    required this.toggling,
    required this.pendingOps,
    required this.onToggle,
  });

  final List<CheckItem> items;
  final ActivityStatus status;
  final bool canUpdate;
  final Set<String> toggling;
  final List<PendingOp> pendingOps;
  final Future<void> Function(CheckItem item, bool value) onToggle;

  @override
  Widget build(BuildContext context) {
    final done = items.where((c) => c.isChecked).length;
    final interactive = canUpdate && status != ActivityStatus.notStarted;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Item Checklist ($done/${items.length})',
            style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w800,
                color: AppColors.ink)),
        const SizedBox(height: 8),
        if (status == ActivityStatus.notStarted)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              '${items.length} checklist points — mark Ongoing to fill.',
              style: const TextStyle(
                  fontSize: 12.5,
                  fontStyle: FontStyle.italic,
                  color: AppColors.muted),
            ),
          ),
        AppCard(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            children: [
              for (var i = 0; i < items.length; i++) ...[
                if (i > 0) const Divider(height: 1, color: AppColors.hairline),
                _CheckItemRow(
                  item: items[i],
                  enabled: interactive && !toggling.contains(items[i].id),
                  queued: pendingOps.any((o) => o.checkItemId == items[i].id),
                  onToggle: onToggle,
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _CheckItemRow extends StatelessWidget {
  const _CheckItemRow({
    required this.item,
    required this.enabled,
    required this.queued,
    required this.onToggle,
  });

  final CheckItem item;
  final bool enabled;
  final bool queued;
  final Future<void> Function(CheckItem item, bool value) onToggle;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: enabled ? () => onToggle(item, !item.isChecked) : null,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            SizedBox(
              width: 48,
              height: 48,
              child: Center(
                child: Icon(
                  item.isChecked
                      ? Icons.check_box
                      : Icons.check_box_outline_blank,
                  size: 30,
                  color: item.isChecked ? AppColors.green : AppColors.faint,
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(item.title,
                      style: TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w600,
                          color:
                              item.isChecked ? AppColors.muted : AppColors.ink,
                          decoration: item.isChecked
                              ? TextDecoration.lineThrough
                              : null)),
                  if (queued)
                    const Text('Queued — syncs when online',
                        style: TextStyle(
                            fontSize: 11.5, color: AppColors.amberText))
                  else if (item.isChecked && item.checkedAt != null)
                    Text('Ticked ${_day(item.checkedAt!)}',
                        style: const TextStyle(
                            fontSize: 11.5, color: AppColors.faint))
                  else if ((item.remarks ?? '').isNotEmpty)
                    Text(item.remarks!,
                        style: const TextStyle(
                            fontSize: 11.5, color: AppColors.muted)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
