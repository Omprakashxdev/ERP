import 'dart:ui';

/// Visual plan + hotspot models matching the Brick 5 mobile API
/// contract. Parsing is fully tolerant: payloads from older cached
/// responses (no `visualPlan`/`hotspot` keys) simply produce nulls.
///
/// All hotspot coordinates are normalized to the 0.0–1.0 image box;
/// multiply by the rendered canvas size to draw.

/// A reusable architectural drawing assigned to a hierarchy node.
class VisualPlanModel {
  const VisualPlanModel({
    required this.id,
    required this.name,
    required this.level,
    required this.contentHash,
    required this.width,
    required this.height,
    required this.mimeType,
    required this.contentUrl,
    this.updatedAt,
  });

  final String id;
  final String name;

  /// SITE | WING | FLOOR | FLAT (server enum; kept as raw string).
  final String level;

  /// SHA-256 of the stored bytes — doubles as the disk-cache key.
  final String contentHash;
  final int width;
  final int height;
  final String mimeType;

  /// Authenticated relative endpoint, e.g.
  /// `/api/mobile/v1/plans/<id>/content` — never a public URL.
  final String contentUrl;
  final DateTime? updatedAt;

  double get aspectRatio => height > 0 ? width / height : 1.0;

  factory VisualPlanModel.fromJson(Map<String, dynamic> j) =>
      VisualPlanModel(
        id: j['id'] as String? ?? '',
        name: j['name'] as String? ?? '',
        level: j['level'] as String? ?? '',
        contentHash: j['contentHash'] as String? ?? '',
        width: (j['width'] as num?)?.toInt() ?? 0,
        height: (j['height'] as num?)?.toInt() ?? 0,
        mimeType: j['mimeType'] as String? ?? 'image/png',
        contentUrl: j['contentUrl'] as String? ?? '',
        updatedAt: j['updatedAt'] == null
            ? null
            : DateTime.tryParse(j['updatedAt'] as String),
      );
}

/// Null-safe parser — absent/malformed payloads yield null.
VisualPlanModel? visualPlanFrom(dynamic j) {
  if (j is! Map<String, dynamic>) return null;
  final id = j['id'] as String?;
  final hash = j['contentHash'] as String?;
  if (id == null || id.isEmpty || hash == null || hash.isEmpty) {
    return null;
  }
  return VisualPlanModel.fromJson(j);
}

enum HotspotShape { rect, polygon, unknown }

HotspotShape hotspotShapeFrom(String? raw) => switch (raw) {
      'RECT' => HotspotShape.rect,
      'POLYGON' => HotspotShape.polygon,
      _ => HotspotShape.unknown,
    };

/// A mapped zone on a parent plan — where this child sits on the
/// drawing. `points` and `labelAnchor` are normalized 0.0–1.0.
class HotspotModel {
  const HotspotModel({
    required this.shape,
    required this.points,
    required this.labelAnchor,
  });

  final HotspotShape shape;

  /// Normalized polygon outline (RECT is stored as its 4 corners).
  final List<Offset> points;

  /// Normalized label position — centre of the zone.
  final Offset labelAnchor;
}

/// Null-safe parser; coordinates outside [0, 1] or malformed payloads
/// yield null so a bad zone never crashes a screen.
HotspotModel? hotspotFrom(dynamic j) {
  if (j is! Map<String, dynamic>) return null;
  final shape = hotspotShapeFrom(j['shape'] as String?);
  final rawPoints = j['points'];
  final rawAnchor = j['labelAnchor'];
  if (shape == HotspotShape.unknown ||
      rawPoints is! List ||
      rawAnchor is! List ||
      rawAnchor.length != 2) {
    return null;
  }
  Offset? pointOf(dynamic p) {
    if (p is! List || p.length != 2) return null;
    final x = p[0];
    final y = p[1];
    if (x is! num || y is! num) return null;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    return Offset(x.toDouble(), y.toDouble());
  }

  final anchor = pointOf(rawAnchor);
  if (anchor == null) return null;
  final points = <Offset>[];
  for (final p in rawPoints) {
    final pt = pointOf(p);
    if (pt == null) return null;
    points.add(pt);
  }
  if (points.length < 3) return null;
  return HotspotModel(shape: shape, points: points, labelAnchor: anchor);
}
