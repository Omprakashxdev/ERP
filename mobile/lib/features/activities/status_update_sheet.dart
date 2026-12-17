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
import '../reports/reports_screen.dart' show summaryProvider;
import '../sites/site_providers.dart';
import 'activity_providers.dart';
import 'progress_cache_patch.dart';

/// Large-button status picker bottom sheet — Not Started / In Progress /
/// On Hold / Completed + optional note + Save. Uses the exact same
/// PATCH + `revision` + offline-queue + `patchProgressCaches` contract
/// as [ActivityDetailScreen], so the flat split-view sheet can update a
/// room's zone colour instantly without leaving the plan.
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
      });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
        content: Text(res.alreadyApplied
            ? 'Already saved — progress confirmed.'
            : 'Progress saved.'),
        behavior: SnackBarBehavior.floating,
      ));
      _done();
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
        setState(() => _eventId = null);
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text(
              'Saved on device — will sync when you are back online.'),
          behavior: SnackBarBehavior.floating,
        ));
        _done();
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
          ),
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
