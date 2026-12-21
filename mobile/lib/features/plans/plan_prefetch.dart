import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/models/plan_models.dart';
import 'plan_file_cache.dart';

/// Longest decode edge for plan drawings. The 2304×1728 site plans
/// stay crisp to ~3x zoom while capping GPU texture memory so scale /
/// fade route transitions composite at 60fps instead of re-rasterizing
/// a 4MB PNG every frame.
const int planDecodeMaxPx = 2048;

/// The single decode configuration shared by every plan `Image` — one
/// cache key means a pre-warmed decode is reused verbatim on navigate.
ImageProvider<Object> planImageProvider(File file) =>
    ResizeImage.resizeIfNeeded(planDecodeMaxPx, null, FileImage(file));

/// Tap-1 of the two-step zone flow: begin warming the child's plan
/// image into Flutter's ImageCache while the engineer reads the
/// selection card, so Tap-2 renders pixels on frame one instead of
/// decoding mid-transition. When the file is not on disk yet the
/// provider read also kicks off its background download.
void warmPlanImage(BuildContext context, WidgetRef ref, VisualPlanModel? plan) {
  if (plan == null) return;
  final file = ref.read(planImageFileProvider(plan)).valueOrNull;
  if (file != null) {
    unawaited(precacheImage(planImageProvider(file), context));
    return;
  }
  ref.read(planImageFileProvider(plan).future).then((f) {
    if (f != null && context.mounted) {
      unawaited(precacheImage(planImageProvider(f), context));
    }
  }).ignore();
}

/// Warm a child provider and, once its bundle resolves, pre-decode the
/// plan drawing it references. Any failure is swallowed — prefetching
/// must never surface errors the real navigation would have handled.
void warmChildBundle<B>(
  BuildContext context,
  WidgetRef ref,
  ProviderListenable<Future<B>> provider,
  VisualPlanModel? Function(B bundle) planOf,
) {
  ref.read(provider).then((b) {
    if (context.mounted) warmPlanImage(context, ref, planOf(b));
  }).ignore();
}
