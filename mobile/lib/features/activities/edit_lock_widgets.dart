import 'package:flutter/material.dart';

import '../../core/models/models.dart';
import '../../core/theme/app_theme.dart';

/// Next-day edit lock UI (FLOW.xlsx): a calm badge when a Site Engineer's
/// edit window has closed, or a subtle deadline line while it is open.
/// Renders nothing for view-only users (they never edit) and for work
/// that has no deadline.
class EditLockNote extends StatelessWidget {
  const EditLockNote({
    super.key,
    required this.activity,
    required this.canUpdate,
    this.detailed = false,
  });

  final RoomActivity activity;

  /// Whether the user may update this site at all (Client = false).
  final bool canUpdate;

  /// Full-width explanation card (activity screen) instead of a chip.
  final bool detailed;

  @override
  Widget build(BuildContext context) {
    if (!canUpdate) return const SizedBox.shrink();
    if (activity.isLockedForUser) {
      if (!detailed) return const LockedBadge();
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFCBD5E1)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.lock_outline, size: 22, color: AppColors.ink),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Locked · Contact PM',
                      style: TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink)),
                  const SizedBox(height: 4),
                  Text(
                    activity.lockReason ??
                        'Edit window closed (allowed until next day 11:59 PM). '
                            'Ask your Project Manager to update.',
                    style: const TextStyle(
                        fontSize: 14.5, height: 1.3, color: AppColors.ink),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }
    final until = activity.editableUntil;
    if (until == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        const Icon(Icons.schedule, size: 15, color: AppColors.muted),
        const SizedBox(width: 4),
        Flexible(
          child: Text(editableUntilLabel(until),
              style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppColors.muted)),
        ),
      ]),
    );
  }
}

/// Compact "Locked · Contact PM" chip for activity rows.
class LockedBadge extends StatelessWidget {
  const LockedBadge({super.key});

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(top: 4),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
          color: const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: const Color(0xFFCBD5E1)),
        ),
        child: const Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.lock_outline, size: 14, color: AppColors.ink),
          SizedBox(width: 4),
          Flexible(
            child: Text('Locked · Contact PM',
                style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink)),
          ),
        ]),
      );
}

/// Calm "View Only" pill for the site header (Client assignments).
class ViewOnlyPill extends StatelessWidget {
  const ViewOnlyPill({super.key});

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'View only — you can browse but not change progress',
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: const Color(0xFFE0F2FE),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: const Color(0xFF7DD3FC)),
          ),
          child: const ExcludeSemantics(
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.visibility_outlined,
                  size: 16, color: Color(0xFF075985)),
              SizedBox(width: 5),
              Text('View Only',
                  style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF075985))),
            ]),
          ),
        ),
      );
}
