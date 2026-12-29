import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api_client.dart';
import '../../core/models/models.dart';
import '../../core/offline/cache_db.dart';
import '../../core/offline/offline_widgets.dart';
import '../../core/offline/sync_providers.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../hierarchy/hierarchy_providers.dart';
import '../photos/photo_widgets.dart';
import '../reports/reports_screen.dart' show summaryProvider;
import '../sites/site_providers.dart';
import 'activity_providers.dart';
import 'progress_cache_patch.dart';

/// Large-button status picker bottom sheet — No Work / Ongoing /
/// On Hold / Completed + optional note + Save. Uses the exact same
/// PATCH + `revision` + offline-queue + `patchProgressCaches` contract
/// as [ActivityDetailScreen], so the flat split-view sheet can update a
/// room's zone colour instantly without leaving the plan.
///
/// Items WITH a sub-checklist get the guided flow instead: tapping
/// "Start Work (Ongoing)" keeps the sheet open and walks the engineer
/// through the item's checkpoints; ticking the last one flips to a
/// green "100% Completed" banner with a photo-evidence CTA.
///
/// Returns `true` when the sheet closed after a save (online or queued).
Future<bool> showStatusUpdateSheet(
  BuildContext context, {
  required RoomActivity activity,
  required String roomId,
  required HierarchyContext context_,
}) async {
  final saved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (_) => StatusUpdateSheet(
      activity: activity,
      roomId: roomId,
      context_: context_,
    ),
  );
  return saved == true;
}

enum _SheetPhase { pick, checklist, done }

class StatusUpdateSheet extends ConsumerStatefulWidget {
  const StatusUpdateSheet({
    super.key,
    required this.activity,
    required this.roomId,
    required this.context_,
  });
  final RoomActivity activity;
  final String roomId;
  final HierarchyContext context_;

  @override
  ConsumerState<StatusUpdateSheet> createState() =>
      _StatusUpdateSheetState();
}

class _StatusUpdateSheetState extends ConsumerState<StatusUpdateSheet> {
  late ActivityStatus _current = widget.activity.status;
  late int _revision = widget.activity.revision;
  late ActivityStatus _selected = _current;
  late List<CheckItem> _checkItems = List.of(widget.activity.checkItems);
  late _SheetPhase _phase = _initialPhase();
  late DateTime? _startDate = widget.activity.startDate;
  late DateTime? _endDate = widget.activity.endDate;
  final Set<String> _toggling = {};
  final _note = TextEditingController();
  String? _eventId;
  bool _saving = false;
  String? _conflict;

  bool get _hasChecklist => widget.activity.checkItems.isNotEmpty;

  /// Server-computed lock + site permission — covers edit-deadline
  /// locks and Client view-only.
  bool get _canEditChecks =>
      widget.context_.canUpdate && !widget.activity.isLockedForUser;

  _SheetPhase _initialPhase() {
    if (!_hasChecklist) return _SheetPhase.pick;
    if (_current == ActivityStatus.completed) return _SheetPhase.done;
    if (_current == ActivityStatus.inProgress) return _SheetPhase.checklist;
    return _SheetPhase.pick;
  }

  int get _checkedCount => _checkItems.where((c) => c.isChecked).length;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  void _pick(ActivityStatus s) {
    setState(() {
      _selected = s;
      _conflict = null;
      _eventId = null;
    });
  }

  void _refreshRelated() {
    final ctx = widget.context_;
    ref.invalidate(roomDetailProvider(widget.roomId));
    ref.invalidate(activityHistoryProvider(widget.activity.id));
    if (ctx.siteId != null) {
      ref.invalidate(siteDetailProvider(ctx.siteId!));
    }
    ref.invalidate(assignedSitesProvider);
    ref.invalidate(summaryProvider);
    ref.invalidate(flatRoomsProvider);
    ref.invalidate(floorFlatsProvider);
    ref.invalidate(wingFloorsProvider);
  }

  void _done() {
    _refreshRelated();
    if (mounted) Navigator.of(context).pop(true);
  }

  /// Local mirror of the server auto-transition — decides the parent's
  /// next status after a checkpoint toggle and applies it to sheet state
  /// so the UI flips instantly, online or queued.
  void _applyLocalTransition(ActivityStatus previousStatus) {
    final transition = evaluateSubchecklistTransition(
        _current, _checkedCount, _checkItems.length);
    if (transition == SubchecklistTransition.none) return;
    final now = DateTime.now();
    setState(() {
      if (transition == SubchecklistTransition.autoComplete) {
        _current = ActivityStatus.completed;
        _startDate = _startDate ?? now;
        _endDate = now;
        _phase = _SheetPhase.done;
      } else if (transition == SubchecklistTransition.autoRevert) {
        _current = ActivityStatus.inProgress;
        _endDate = null;
      } else {
        _current = ActivityStatus.inProgress;
        _startDate = _startDate ?? now;
        _phase = _SheetPhase.checklist;
      }
      _selected = _current;
    });
    // Recolour zone badges — same ±1 delta the server will confirm.
    patchProgressCaches(
      ref.read,
      roomId: widget.roomId,
      activityId: widget.activity.id,
      previous: previousStatus,
      next: _current,
      context_: widget.context_,
    );
  }

  /// Toggle one QA checkpoint — optimistic locally, confirmed online or
  /// queued through the durable offline chain on a dead link. The server
  /// auto-starts / auto-completes / auto-reverts the parent inside the
  /// same transaction and returns it in the response.
  Future<void> _toggleCheck(CheckItem ci, bool value) async {
    if (_toggling.contains(ci.id)) return;
    final before = _checkItems;
    final previousStatus = _current;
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
      final res = await ref.read(activityUpdaterProvider).updateCheckItem(
            activityId: widget.activity.id,
            checkItemId: ci.id,
            isChecked: value,
          );
      await patchCheckItemCache(
        ref.read,
        roomId: widget.roomId,
        activityId: widget.activity.id,
        checkItemId: ci.id,
        isChecked: value,
      );
      if (!mounted) return;
      final act = res.activity;
      if (act != null && act.status != previousStatus) {
        await patchProgressCaches(
          ref.read,
          roomId: widget.roomId,
          activityId: widget.activity.id,
          previous: previousStatus,
          next: act.status,
          context_: widget.context_,
        );
        if (!mounted) return;
        setState(() {
          _current = act.status;
          _selected = act.status;
          _revision = act.revision;
          _startDate = act.startDate ?? _startDate;
          _endDate = act.endDate;
          if (act.autoCompleted || act.status == ActivityStatus.completed) {
            _phase = _SheetPhase.done;
          } else if (act.status == ActivityStatus.inProgress) {
            _phase = _SheetPhase.checklist;
          } else {
            _phase = _SheetPhase.pick;
          }
        });
      } else {
        // Same-transition tick — still apply the local mirror in case
        // the server version raced a cache refresh.
        _applyLocalTransition(previousStatus);
      }
      ref.invalidate(roomDetailProvider(widget.roomId));
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'NETWORK') {
        await ref.read(syncServiceProvider).enqueueCheckItem(
              activityId: widget.activity.id,
              checkItemId: ci.id,
              isChecked: value,
              roomId: widget.roomId,
              siteId: widget.context_.siteId,
            );
        await patchCheckItemCache(
          ref.read,
          roomId: widget.roomId,
          activityId: widget.activity.id,
          checkItemId: ci.id,
          isChecked: value,
        );
        if (!mounted) return;
        _applyLocalTransition(previousStatus);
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
    final eventId = _eventId ??=
        ref.read(activityUpdaterProvider).newEventId();
    final previousStatus = _current;
    try {
      final res = await ref.read(activityUpdaterProvider).updateStatus(
            activityId: widget.activity.id,
            status: _selected,
            expectedRevision: _revision,
            eventId: eventId,
            note: note.isEmpty ? null : note,
          );
      if (!mounted) return;
      await patchProgressCaches(
        ref.read,
        roomId: widget.roomId,
        activityId: widget.activity.id,
        previous: res.alreadyApplied ? res.status : previousStatus,
        next: res.status,
        context_: widget.context_,
        roomProgress: res.roomProgress,
      );
      if (!mounted) return;
      setState(() {
        _saving = false;
        _current = res.status;
        _revision = res.revision;
        _selected = res.status;
        _eventId = null;
        _startDate = res.startDate ?? _startDate;
        _endDate = res.endDate;
        // Ongoing + checkpoints → glide into the guided checklist
        // instead of dropping back to the room list.
        if (_hasChecklist &&
            (res.status == ActivityStatus.inProgress ||
                res.status == ActivityStatus.onHold)) {
          _phase = _SheetPhase.checklist;
        } else if (res.status == ActivityStatus.completed) {
          _phase = _SheetPhase.done;
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text(res.alreadyApplied
            ? 'Already saved — progress confirmed.'
            : 'Progress saved.'),
        behavior: SnackBarBehavior.floating,
      ));
      if (_phase == _SheetPhase.pick) _done();
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'NETWORK') {
        await ref.read(syncServiceProvider).enqueue(
              activityId: widget.activity.id,
              status: _selected,
              expectedRevision: _revision,
              note: note.isEmpty ? null : note,
              roomId: widget.roomId,
              siteId: widget.context_.siteId,
              eventId: eventId,
            );
        if (!mounted) return;
        await patchProgressCaches(
          ref.read,
          roomId: widget.roomId,
          activityId: widget.activity.id,
          previous: previousStatus,
          next: _selected,
          context_: widget.context_,
        );
        if (!mounted) return;
        setState(() {
          _eventId = null;
          final queued = _selected;
          _current = queued;
          if (queued == ActivityStatus.inProgress) {
            _startDate = _startDate ?? DateTime.now();
            if (_hasChecklist) _phase = _SheetPhase.checklist;
          } else if (queued == ActivityStatus.completed) {
            _endDate = DateTime.now();
            _phase = _SheetPhase.done;
          }
        });
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text(
              'Saved on device — will sync when you are back online.'),
          behavior: SnackBarBehavior.floating,
        ));
        if (_phase == _SheetPhase.pick) _done();
        return;
      }
      setState(() => _saving = false);
      if (e.status == 409) {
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

  /// Quick-path for the guided flow — "Start Work (Ongoing)" and
  /// "Put On Hold" set the selection and save in one tap.
  Future<void> _saveStatus(ActivityStatus s) {
    _pick(s);
    return _save();
  }

  @override
  Widget build(BuildContext context) {
    final dirty =
        _selected != _current || _note.text.trim().isNotEmpty;
    final ops = ref
            .watch(activityOpsProvider(widget.activity.id))
            .valueOrNull ??
        const <PendingOp>[];
    final pending = ops
        .where((o) =>
            o.state == OpState.pending || o.state == OpState.syncing)
        .toList();

    return Padding(
      padding: EdgeInsets.only(
          bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: AppColors.hairline,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              if (_phase == _SheetPhase.done)
                _buildDonePhase()
              else if (_phase == _SheetPhase.checklist)
                _buildChecklistPhase(pending)
              else
                _buildPickPhase(pending, dirty),
            ],
          ),
        ),
      ),
    );
  }

  // ── Phase 1: status picker ──────────────────────────────────────────

  Widget _buildPickPhase(List<PendingOp> pending, bool dirty) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(widget.activity.name,
            style: const TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w800,
                color: AppColors.ink)),
        const SizedBox(height: 4),
        Row(children: [
          const Text('Current: ',
              style:
                  TextStyle(fontSize: 13, color: AppColors.muted)),
          StatusChip.activity(_current),
        ]),
        if (pending.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                for (final o in pending) PendingSyncChip(op: o),
              ],
            ),
          ),
        const SizedBox(height: 16),
        if (_hasChecklist &&
            _current != ActivityStatus.inProgress &&
            _current != ActivityStatus.completed) ...[
          // Guided entry — one obvious primary action. With a
          // sub-checklist the manual Completed option stays hidden:
          // 100% is reached by ticking every step.
          SizedBox(
            height: 56,
            child: FilledButton.icon(
              onPressed: _saving
                  ? null
                  : () => _saveStatus(ActivityStatus.inProgress),
              icon: _saving
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                          strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.play_arrow_rounded, size: 26),
              label: Text(_saving ? 'Starting…' : 'Start Work (Ongoing)',
                  style: const TextStyle(
                      fontSize: 16, fontWeight: FontWeight.w800)),
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.amberText,
                shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14)),
              ),
            ),
          ),
          const SizedBox(height: 8),
          SizedBox(
            height: 48,
            child: OutlinedButton.icon(
              onPressed: _saving
                  ? null
                  : () => _saveStatus(ActivityStatus.onHold),
              icon: const Icon(Icons.pause_circle_outline, size: 20),
              label: const Text('Put On Hold',
                  style: TextStyle(
                      fontSize: 15, fontWeight: FontWeight.w700)),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.red,
                side: const BorderSide(color: AppColors.red, width: 1.2),
                shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14)),
              ),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            'Complete all ${_checkItems.length} checklist steps to mark 100% done',
            textAlign: TextAlign.center,
            style: const TextStyle(
                fontSize: 12.5, color: AppColors.muted),
          ),
        ] else ...[
          for (final s in const [
            ActivityStatus.notStarted,
            ActivityStatus.inProgress,
            ActivityStatus.completed,
            ActivityStatus.onHold,
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _SheetStatusOption(
                status: s,
                selected: _selected == s,
                onTap: _saving ? null : () => _pick(s),
              ),
            ),
          TextField(
            controller: _note,
            enabled: !_saving,
            maxLines: 2,
            minLines: 2,
            maxLength: 500,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(
              hintText: 'Progress note (optional)',
              alignLabelWithHint: true,
            ),
          ),
        ],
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
        if (!_hasChecklist)
          SizedBox(
            height: 54,
            child: FilledButton.icon(
              onPressed: dirty && !_saving ? _save : null,
              icon: _saving
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                          strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.check, size: 22),
              label: Text(_saving ? 'Saving…' : 'Save Progress',
                  style: const TextStyle(
                      fontSize: 16, fontWeight: FontWeight.w800)),
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.navy,
                shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14)),
              ),
            ),
          ),
      ],
    );
  }

  // ── Phase 2: guided sub-checklist ───────────────────────────────────

  Widget _buildChecklistPhase(List<PendingOp> pending) {
    final done = _checkedCount;
    final total = _checkItems.length;
    final pct = total > 0 ? (done / total * 100).round() : 0;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${widget.activity.name} · ${activityStatusLabel(_current)}'
          '${_startDate != null ? ' · Started ${_day(_startDate!)}' : ''}',
          style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: AppColors.ink),
        ),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: LinearProgressIndicator(
                value: total > 0 ? done / total : 0,
                minHeight: 10,
                backgroundColor: AppColors.hairline,
                valueColor: const AlwaysStoppedAnimation<Color>(
                    AppColors.green),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Text('$done of $total steps done · $pct%',
              style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: AppColors.muted)),
        ]),
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Row(children: [
            if (widget.activity.quantityLabel != null)
              Container(
                padding: const EdgeInsets.symmetric(
                    horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AppColors.hairline),
                ),
                child: Text('BOQ: ${widget.activity.quantityLabel}',
                    style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: AppColors.ink)),
              ),
            const Spacer(),
            // Hold lives up here — the bottom slot is reserved for the
            // safe "Done" action so users can't pause work by accident.
            if (_canEditChecks)
              OutlinedButton.icon(
                onPressed: _saving ? null : _confirmHold,
                icon: const Icon(Icons.pause_circle_outline, size: 16),
                label: const Text('Hold',
                    style: TextStyle(
                        fontSize: 12.5, fontWeight: FontWeight.w700)),
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.red,
                  side: BorderSide(
                      color: AppColors.red.withValues(alpha: 0.5)),
                  visualDensity: VisualDensity.compact,
                  padding: const EdgeInsets.symmetric(
                      horizontal: 10, vertical: 4),
                  minimumSize: const Size(0, 32),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
              ),
          ]),
        ),
        if (pending.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                for (final o in pending) PendingSyncChip(op: o),
              ],
            ),
          ),
        const SizedBox(height: 14),
        for (var i = 0; i < _checkItems.length; i++) ...[
          if (i > 0) const SizedBox(height: 8),
          _SheetCheckCard(
            item: _checkItems[i],
            enabled: _canEditChecks &&
                !_saving &&
                !_toggling.contains(_checkItems[i].id),
            onToggle: _toggleCheck,
          ),
        ],
        const SizedBox(height: 16),
        const Text('Ticks save automatically',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12.5, color: AppColors.muted)),
        const SizedBox(height: 6),
        SizedBox(
          height: 52,
          child: FilledButton(
            onPressed: _done,
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.navy,
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14)),
            ),
            child: const Text('Done',
                style: TextStyle(
                    fontSize: 16, fontWeight: FontWeight.w800)),
          ),
        ),
      ],
    );
  }

  /// Secondary exception action — paused work keeps every ticked step.
  /// Confirmation is required so a stray tap can't pause the item.
  Future<void> _confirmHold() async {
    final reason = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Put ${widget.activity.name} on Hold?'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
                'Your $_checkedCount completed steps will stay saved. '
                'You can resume anytime.'),
            const SizedBox(height: 12),
            TextField(
              controller: reason,
              maxLength: 200,
              decoration: const InputDecoration(
                  hintText: 'Reason (optional)'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: FilledButton.styleFrom(
                backgroundColor: AppColors.red),
            child: const Text('Yes, Put On Hold'),
          ),
        ],
      ),
    );
    final r = reason.text.trim();
    reason.dispose();
    if (confirmed != true || !mounted) return;
    if (r.isNotEmpty) _note.text = r;
    await _saveStatus(ActivityStatus.onHold);
    // Hold confirmed — the item is paused; the engineer is done here.
    if (mounted && _current == ActivityStatus.onHold) _done();
  }

  // ── Phase 3: 100% completed ─────────────────────────────────────────

  Widget _buildDonePhase() {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.greenBg,
            borderRadius: BorderRadius.circular(16),
            border:
                Border.all(color: AppColors.green.withValues(alpha: 0.4)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.check_circle,
                  size: 30, color: AppColors.green),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${widget.activity.name} 100% Completed'
                      '${_endDate != null ? ' · End Date: ${_day(_endDate!)}' : ''}',
                      style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: AppColors.green),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'All ${_checkItems.length} steps done.',
                      style: const TextStyle(
                          fontSize: 13, color: AppColors.ink),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        // The completed steps stay visible — managers and engineers can
        // review what was ticked, and untick (when unlocked) to reopen.
        for (var i = 0; i < _checkItems.length; i++) ...[
          if (i > 0) const SizedBox(height: 8),
          _SheetCheckCard(
            item: _checkItems[i],
            enabled: _canEditChecks &&
                !_saving &&
                !_toggling.contains(_checkItems[i].id),
            onToggle: _toggleCheck,
          ),
        ],
        const SizedBox(height: 14),
        SizedBox(
          height: 56,
          child: FilledButton.icon(
            onPressed: () => openPhotoUpload(
                context, ref, PhotoTarget.activity, widget.activity.id),
            icon: const Icon(Icons.add_a_photo_outlined, size: 22),
            label: const Text('+ Add Geo-Tagged Photo',
                style: TextStyle(
                    fontSize: 16, fontWeight: FontWeight.w800)),
            style: FilledButton.styleFrom(
              backgroundColor: AppColors.green,
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14)),
            ),
          ),
        ),
        const SizedBox(height: 8),
        SizedBox(
          height: 52,
          child: OutlinedButton(
            onPressed: _done,
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.ink,
              side: const BorderSide(color: AppColors.hairline, width: 1.4),
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14)),
            ),
            child: const Text('Done',
                style: TextStyle(
                    fontSize: 16, fontWeight: FontWeight.w800)),
          ),
        ),
      ],
    );
  }
}

/// 56dp+ tappable checkpoint card — senior-friendly target with a green
/// tint + timestamp once ticked.
class _SheetCheckCard extends StatelessWidget {
  const _SheetCheckCard({
    required this.item,
    required this.enabled,
    required this.onToggle,
  });

  final CheckItem item;
  final bool enabled;
  final Future<void> Function(CheckItem item, bool value) onToggle;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: item.isChecked
          ? AppColors.greenBg
          : AppColors.card,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: enabled ? () => onToggle(item, !item.isChecked) : null,
        child: Container(
          constraints: const BoxConstraints(minHeight: 56),
          padding:
              const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: item.isChecked
                  ? AppColors.green.withValues(alpha: 0.5)
                  : AppColors.hairline,
              width: item.isChecked ? 1.4 : 1,
            ),
          ),
          child: Row(children: [
            Icon(
              item.isChecked
                  ? Icons.check_box
                  : Icons.check_box_outline_blank,
              size: 32,
              color:
                  item.isChecked ? AppColors.green : AppColors.faint,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(item.title,
                      style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                          color: item.isChecked
                              ? AppColors.muted
                              : AppColors.ink)),
                  if (item.isChecked && item.checkedAt != null)
                    Text('Ticked ${_day(item.checkedAt!)}',
                        style: const TextStyle(
                            fontSize: 12, color: AppColors.faint))
                  else if ((item.remarks ?? '').isNotEmpty)
                    Text(item.remarks!,
                        style: const TextStyle(
                            fontSize: 12, color: AppColors.muted)),
                ],
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

class _SheetStatusOption extends StatelessWidget {
  const _SheetStatusOption(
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
        child: Container(
          constraints: const BoxConstraints(minHeight: 52),
          padding:
              const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: selected ? t.bg : AppColors.card,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
                color: selected ? t.solid : AppColors.hairline,
                width: selected ? 1.8 : 1),
          ),
          child: Row(children: [
            Icon(t.icon, size: 22, color: t.fg),
            const SizedBox(width: 10),
            Expanded(
              child: Text(t.label,
                  style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: selected ? t.fg : AppColors.ink)),
            ),
            if (selected)
              Icon(Icons.check_circle, size: 20, color: t.solid),
          ]),
        ),
      ),
    );
  }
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
