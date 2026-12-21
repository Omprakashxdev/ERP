import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api/api_client.dart';
import '../../core/models/models.dart';
import '../../core/motion/app_motion.dart';
import '../../core/offline/offline_widgets.dart';
import '../../core/offline/sync_providers.dart';
import '../../core/routing/router.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../photos/photo_providers.dart';
import '../photos/photo_widgets.dart';
import '../activities/edit_lock_widgets.dart';
import '../hierarchy/hierarchy_providers.dart';
import '../plans/plan_hit_test.dart';
import '../plans/plan_or_list_view.dart';
import '../plans/plan_prefetch.dart';
import 'site_cover.dart';
import 'site_providers.dart';

/// Site detail — the "Select a block" screen from the reference design.
/// Lists wings (blocks) with live progress; floors land in the next brick.
class SiteDetailScreen extends ConsumerWidget {
  const SiteDetailScreen({super.key, required this.siteId});
  final String siteId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detail = ref.watch(siteDetailProvider(siteId));
    return Scaffold(
      appBar: AppBar(
        leading: const BackButton(),
        title: detail.maybeWhen(
          data: (b) => Text(b.site.siteName,
              style:
                  const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          orElse: () => const Text('Site'),
        ),
        actions: [
          if (detail.valueOrNull?.canUpdate == false)
            const Padding(
              padding: EdgeInsets.only(right: 12),
              child: ViewOnlyPill(),
            ),
        ],
      ),
      body: Column(children: [
        OfflineBanner(cacheKey: siteDetailKey(siteId)),
        Expanded(
          child: detail.when(
            skipLoadingOnRefresh: true,
            loading: () => const ListSkeleton(count: 3, cardHeight: 100),
            error: (e, _) => Center(
              child: Text(
                e is ApiException ? e.message : 'Failed to load site.',
                style: const TextStyle(color: AppColors.muted),
              ),
            ),
            data: (b) {
              void openWing(Wing w, [PlanZoneItem<dynamic>? zone]) {
                final label = w.name.isEmpty ? 'Block ${w.code}' : w.name;
                context
                    .push(
                  Routes.floors(w.id),
                  extra: HierarchyContext(
                      siteId: siteId,
                      siteName: b.site.siteName,
                      wingId: w.id,
                      wingName: label,
                      canUpdate: b.canUpdate,
                      focal: hotspotFocal(zone?.hotspot)),
                )
                    .then((_) {
                  if (context.mounted) {
                    ref.invalidate(siteDetailProvider(siteId));
                  }
                });
              }

              return PlanOrListView(
                plan: b.visualPlan,
                childNoun: 'Wing',
                zones: [
                  for (final w in b.wings)
                    PlanZoneItem<dynamic>(
                      value: w,
                      label: w.name.isEmpty ? 'Block ${w.code}' : w.name,
                      subtitle: '${w.floorsCount} floors',
                      hotspot: w.hotspot,
                      progress: w.progress,
                    ),
                ],
                onOpen: (z) => openWing(z.value as Wing, z),
                // Tap-1 on a wing zone: warm the wing's floors list so
                // the tower renders instantly on Tap-2.
                onInspect: (z) => warmChildBundle(
                    context,
                    ref,
                    wingFloorsProvider((z.value as Wing).id).future,
                    (b) => b.visualPlan),
                header: const [],
                listBody: () => RefreshIndicator(
                  onRefresh: () async {
                    ref.invalidate(siteCoverBytesProvider);
                    ref.invalidate(photosProvider(
                        (target: PhotoTarget.site, targetId: siteId)));
                    ref.invalidate(photoOpsProvider(
                        (target: PhotoTarget.site, targetId: siteId)));
                    ref.invalidate(siteDetailProvider(siteId));
                    await ref.read(siteDetailProvider(siteId).future);
                  },
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(bottom: 16),
                        child: AppCard(
                          child: Row(
                            children: [
                              ProgressRing(
                                  percent: b.site.progress.percent, size: 64),
                              const SizedBox(width: 16),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('${b.site.wingsCount} blocks',
                                        style: const TextStyle(
                                            fontSize: 15,
                                            fontWeight: FontWeight.w700,
                                            color: AppColors.ink)),
                                    const SizedBox(height: 2),
                                    Text(
                                      b.site.progress.configured
                                          ? '${b.site.progress.completedActivities} of ${b.site.progress.totalActivities} activities completed'
                                          : 'Progress not configured',
                                      style: const TextStyle(
                                          fontSize: 12, color: AppColors.muted),
                                    ),
                                    if (b.site.progress.unconfiguredRooms > 0)
                                      Padding(
                                        padding: const EdgeInsets.only(top: 4),
                                        child: Text(
                                          '${b.site.progress.unconfiguredRooms} rooms have no checklist',
                                          style: const TextStyle(
                                              fontSize: 11,
                                              color: AppColors.amberText),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      if (b.site.coverImagePath != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 16),
                          child: _CoverBanner(
                              siteId: siteId, coverKey: b.site.coverImagePath!),
                        ),
                      const Text('Blocks',
                          style: TextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.w800,
                              color: AppColors.ink)),
                      const SizedBox(height: 12),
                      if (b.wings.isEmpty)
                        const AppCard(
                          child: Text('No blocks configured in ERP yet.',
                              style: TextStyle(color: AppColors.muted)),
                        )
                      else
                        for (final w in b.wings) ...[
                          _WingCard(
                              wing: w,
                              siteName: b.site.siteName,
                              siteId: siteId,
                              canUpdate: b.canUpdate,
                              // Edits deeper in the hierarchy (or a
                              // queued sync landing while away) change
                              // this site's rollups — refetch them when
                              // the pushed route pops.
                              onReturn: () =>
                                  ref.invalidate(siteDetailProvider(siteId))),
                          const SizedBox(height: 12),
                        ],
                      PhotoSection(
                        target: PhotoTarget.site,
                        targetId: siteId,
                        canUpdate: b.canUpdate,
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ]),
    );
  }
}

/// Full-width cover banner above the site summary — hides itself when
/// the cover bytes are unavailable rather than showing a broken frame.
class _CoverBanner extends ConsumerWidget {
  const _CoverBanner({required this.siteId, required this.coverKey});
  final String siteId;
  final String coverKey;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final bytes =
        ref.watch(siteCoverBytesProvider((siteId: siteId, coverKey: coverKey)));
    final b = bytes.valueOrNull;
    if (b == null) return const SizedBox.shrink();
    // Retains the old frame while a replacement cover is being fetched,
    // then crossfades — no blank banner between cover versions.
    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: AspectRatio(
        aspectRatio: 16 / 9,
        child: CoverImage(bytes: b, fit: BoxFit.cover),
      ),
    );
  }
}

class _WingCard extends StatelessWidget {
  const _WingCard({
    required this.wing,
    required this.siteName,
    required this.siteId,
    required this.canUpdate,
    this.onReturn,
  });
  final Wing wing;
  final String siteName;
  final String siteId;
  final bool canUpdate;
  final VoidCallback? onReturn;

  @override
  Widget build(BuildContext context) {
    final p = wing.progress;
    final label = wing.name.isEmpty ? 'Block ${wing.code}' : wing.name;
    return AppCard(
      onTap: () {
        context
            .push(
          Routes.floors(wing.id),
          extra: HierarchyContext(
              siteId: siteId,
              siteName: siteName,
              wingId: wing.id,
              wingName: label,
              canUpdate: canUpdate),
        )
            .then((_) {
          if (context.mounted) onReturn?.call();
        });
      },
      padding: const EdgeInsets.all(14),
      child: Column(
        children: [
          Row(
            children: [
              SiteCoverById(siteId: siteId, size: 64),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      label,
                      style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink),
                    ),
                    Text('${wing.floorsCount} floors',
                        style: const TextStyle(
                            fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(child: AppProgressBar(percent: p?.percent)),
                        const SizedBox(width: 10),
                        Text(
                          p?.percent == null ? '—' : '${p!.percent!.round()}%',
                          style: const TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: AppColors.ink),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              if (p?.percent != null)
                ProgressRing(percent: p!.percent, size: 40),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              _mini('${p?.totalActivities ?? 0}', 'Activities'),
              _mini('${p?.completedActivities ?? 0}', 'Done'),
              _mini('${p?.totalRooms ?? 0}', 'Rooms'),
              if (!wing.isActive)
                const StatusChip(kind: StatusKind.neutral, label: 'Inactive'),
            ],
          ),
        ],
      ),
    );
  }

  Widget _mini(String v, String l) => Expanded(
        child: Column(
          children: [
            Text(v,
                style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink)),
            Text(l,
                style: const TextStyle(fontSize: 10, color: AppColors.muted)),
          ],
        ),
      );
}
