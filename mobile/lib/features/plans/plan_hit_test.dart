import 'dart:ui';

import '../../core/models/models.dart';
import '../../core/models/plan_models.dart';

/// A mapped child node bound to its zone geometry — the generic [T]
/// carries whatever the screen needs to open the child (id, label,
/// progress).
class PlanZoneItem<T> {
  const PlanZoneItem({
    required this.value,
    required this.label,
    required this.hotspot,
    this.subtitle,
    this.progress,
  });

  final T value;
  final String label;
  final String? subtitle;
  final HotspotModel? hotspot;
  final SiteProgress? progress;
}

/// Convert normalized 0–1 zone points into a closed [Path] in canvas
/// space. Multiplication only — no transform math needed since the
/// canvas is sized to the image box exactly.
Path buildHotspotPath(HotspotModel hotspot, Size canvasSize) {
  final path = Path();
  if (hotspot.points.isEmpty) return path;
  path.moveTo(
    hotspot.points.first.dx * canvasSize.width,
    hotspot.points.first.dy * canvasSize.height,
  );
  for (var i = 1; i < hotspot.points.length; i++) {
    path.lineTo(
      hotspot.points[i].dx * canvasSize.width,
      hotspot.points[i].dy * canvasSize.height,
    );
  }
  path.close();
  return path;
}

/// Zone bounding box in canvas space — used to size/compact labels and
/// keep them inside the drawing.
Rect hotspotBounds(HotspotModel hotspot, Size canvasSize) {
  var minX = 1.0, minY = 1.0, maxX = 0.0, maxY = 0.0;
  for (final p in hotspot.points) {
    if (p.dx < minX) minX = p.dx;
    if (p.dy < minY) minY = p.dy;
    if (p.dx > maxX) maxX = p.dx;
    if (p.dy > maxY) maxY = p.dy;
  }
  if (minX > maxX || minY > maxY) return Rect.zero;
  return Rect.fromLTRB(minX * canvasSize.width, minY * canvasSize.height,
      maxX * canvasSize.width, maxY * canvasSize.height);
}

/// Polygon area in normalized units — used to order zones so a small
/// room drawn inside a large bounding zone still wins the tap.
double _normalizedArea(HotspotModel h) {
  var area = 0.0;
  final pts = h.points;
  for (var i = 0; i < pts.length; i++) {
    final a = pts[i];
    final b = pts[(i + 1) % pts.length];
    area += a.dx * b.dy - b.dx * a.dy;
  }
  return area.abs() / 2;
}

/// Exact point-in-polygon hit test. Zones are checked smallest-area-
/// first so overlapping hotspots resolve to the most specific child.
/// Returns null when the tap lands on un-mapped plan space.
T? findHitZone<T>(
  Offset localPosition,
  Size canvasSize,
  List<PlanZoneItem<T>> zones,
) {
  if (canvasSize.width <= 0 || canvasSize.height <= 0) return null;
  final mapped = zones.where((z) => z.hotspot != null).toList()
    ..sort((a, b) =>
        _normalizedArea(a.hotspot!).compareTo(_normalizedArea(b.hotspot!)));
  for (final z in mapped) {
    if (buildHotspotPath(z.hotspot!, canvasSize)
        .contains(localPosition)) {
      return z.value;
    }
  }
  return null;
}
