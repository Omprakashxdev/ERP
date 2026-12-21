import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/models/plan_models.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import 'interactive_plan_view.dart';
import 'plan_hit_test.dart';
import 'plan_file_cache.dart';
import 'plan_prefetch.dart';

/// Wraps a hierarchy list screen: adds the "Map View | List View"
/// segmented toggle and renders [InteractivePlanView] when the parent
/// has a drawing with at least one mapped child — otherwise (or on
/// demand) falls back to the exact list the screen already renders.
///
/// Owns the toggle state so host screens stay stateless.
class PlanOrListView extends ConsumerStatefulWidget {
  const PlanOrListView({
    super.key,
    required this.plan,
    required this.zones,
    required this.childNoun,
    required this.onOpen,
    required this.header,
    required this.listBody,
    this.planBodyBuilder,
    this.mapAvailable,
    this.onInspect,
  });

  /// The parent's assigned drawing, or null.
  final VisualPlanModel? plan;

  /// Every active child, mapped or not.
  final List<PlanZoneItem<dynamic>> zones;

  /// Noun used in hints/CTAs — "Wing", "Floor", "Flat", "Room".
  final String childNoun;

  /// The second step of the two-step tap — performs the real
  /// navigation with the existing go_router + HierarchyContext path.
  final void Function(PlanZoneItem<dynamic> zone) onOpen;

  /// Non-scrolling widgets rendered above the toggle (breadcrumbs,
  /// compact header) in both views. Full summary cards belong inside
  /// [listBody] so Plan View keeps maximum canvas space.
  final List<Widget> header;

  /// The existing list content (section title + cards + footers).
  final Widget Function() listBody;

  /// Replaces the default plan canvas area (image load + two-step card)
  /// when the Plan segment is active — used by the flat screen's
  /// split layout + inline room checklist sheet.
  final Widget Function(BuildContext context)? planBodyBuilder;

  /// Force-enables the Plan segment even without an uploaded drawing —
  /// the wing screen builds its tower procedurally from the floors
  /// list, so Plan View is always available there.
  final bool? mapAvailable;

  /// Tap-1 hook — fired on zone selection so the host can pre-warm the
  /// child screen's providers + plan image before Tap-2 navigates.
  final void Function(PlanZoneItem<dynamic> zone)? onInspect;

  @override
  ConsumerState<PlanOrListView> createState() => _PlanOrListViewState();
}

class _PlanOrListViewState extends ConsumerState<PlanOrListView> {
  bool _mapSelected = true;

  bool get _mapEligible =>
      widget.mapAvailable ??
      (widget.plan != null && widget.zones.any((z) => z.hotspot != null));

  bool get _showMap => _mapEligible && _mapSelected;

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      if (widget.header.isNotEmpty)
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
          child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: widget.header),
        ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
        child: MapListToggle(
          mapEnabled: _mapEligible,
          mapSelected: _showMap,
          onChanged: (map) => setState(() => _mapSelected = map),
        ),
      ),
      Expanded(
        child: _showMap
            ? (widget.planBodyBuilder != null
                ? widget.planBodyBuilder!(context)
                : _PlanCanvasArea(
                    plan: widget.plan!,
                    zones: widget.zones,
                    childNoun: widget.childNoun,
                    onOpen: widget.onOpen,
                    onInspect: widget.onInspect,
                    onSwitchToList: () => setState(() => _mapSelected = false),
                  ))
            : widget.listBody(),
      ),
    ]);
  }
}

/// Image loading + error handling around [InteractivePlanView].
class _PlanCanvasArea extends ConsumerWidget {
  const _PlanCanvasArea({
    required this.plan,
    required this.zones,
    required this.childNoun,
    required this.onOpen,
    required this.onSwitchToList,
    this.onInspect,
  });

  final VisualPlanModel plan;
  final List<PlanZoneItem<dynamic>> zones;
  final String childNoun;
  final void Function(PlanZoneItem<dynamic> zone) onOpen;
  final void Function(PlanZoneItem<dynamic> zone)? onInspect;
  final VoidCallback onSwitchToList;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final file = ref.watch(planImageFileProvider(plan));
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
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
        error: (_, __) => _PlanUnavailable(
          planName: plan.name,
          onUseList: onSwitchToList,
          onRetry: () => ref.invalidate(planImageFileProvider(plan)),
        ),
        data: (File? f) => f == null
            ? _PlanUnavailable(
                planName: plan.name,
                onUseList: onSwitchToList,
                onRetry: () => ref.invalidate(planImageFileProvider(plan)),
              )
            : InteractivePlanView<dynamic>(
                plan: plan,
                image: planImageProvider(f),
                zones: zones,
                childNoun: childNoun,
                onSwitchToList: onSwitchToList,
                onOpen: (_, zone) => onOpen(zone),
                onInspect: onInspect,
              ),
      ),
    );
  }
}

/// Friendly fallback when the drawing isn't on disk and can't be
/// fetched (offline / error) — never an infinite spinner.
class _PlanUnavailable extends StatelessWidget {
  const _PlanUnavailable({
    required this.planName,
    required this.onUseList,
    required this.onRetry,
  });
  final String planName;
  final VoidCallback onUseList;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: AppCard(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.map_outlined, size: 48, color: AppColors.faint),
              const SizedBox(height: 12),
              Text(
                'Drawing not downloaded yet — will load when online',
                textAlign: TextAlign.center,
                style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink),
              ),
              const SizedBox(height: 4),
              Text(planName,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 12, color: AppColors.muted)),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                height: 52,
                child: FilledButton.icon(
                  onPressed: onUseList,
                  icon: const Icon(Icons.format_list_bulleted),
                  label: const Text('Use List View',
                      style:
                          TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                ),
              ),
              const SizedBox(height: 8),
              TextButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh),
                label: const Text('Try Again'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
