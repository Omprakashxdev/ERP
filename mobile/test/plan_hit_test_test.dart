import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/models/plan_models.dart';
import 'package:saec_progress/features/plans/plan_hit_test.dart';

HotspotModel _rect(double x1, double y1, double x2, double y2) =>
    HotspotModel(
      shape: HotspotShape.rect,
      points: [
        Offset(x1, y1),
        Offset(x2, y1),
        Offset(x2, y2),
        Offset(x1, y2),
      ],
      labelAnchor: Offset((x1 + x2) / 2, (y1 + y2) / 2),
    );

PlanZoneItem<String> _zone(String id, HotspotModel? h) =>
    PlanZoneItem(value: id, label: id, hotspot: h);

void main() {
  group('buildHotspotPath', () {
    test('converts normalized points to canvas space and closes', () {
      final h = _rect(0.1, 0.2, 0.5, 0.6);
      final p = buildHotspotPath(h, const Size(400, 200));
      expect(p.contains(const Offset(40, 40)), isTrue); // 0.1,0.2
      expect(p.contains(const Offset(200, 120)), isTrue); // 0.5,0.6 corner edge
      expect(p.contains(const Offset(20, 20)), isFalse);
    });

    test('empty points produce an empty path', () {
      const h = HotspotModel(
          shape: HotspotShape.polygon, points: [], labelAnchor: Offset.zero);
      final p = buildHotspotPath(h, const Size(100, 100));
      expect(p.contains(const Offset(50, 50)), isFalse);
    });
  });

  group('findHitZone', () {
    test('RECT hit across different canvas aspect ratios', () {
      final zones = [_zone('kitchen', _rect(0.1, 0.1, 0.5, 0.5))];
      // Normalized centre of the zone is (0.3, 0.3) regardless of size.
      expect(
        findHitZone(const Offset(120, 90), const Size(400, 300), zones),
        'kitchen',
      );
      expect(
        findHitZone(const Offset(90, 120), const Size(300, 400), zones),
        'kitchen',
      );
      // Outside the zone.
      expect(
        findHitZone(const Offset(320, 240), const Size(400, 300), zones),
        isNull,
      );
    });

    test('POLYGON hit-testing respects the actual outline', () {
      const tri = HotspotModel(
        shape: HotspotShape.polygon,
        points: [Offset(0.1, 0.8), Offset(0.5, 0.1), Offset(0.9, 0.8)],
        labelAnchor: Offset(0.5, 0.6),
      );
      final zones = [_zone('hall', tri)];
      const size = Size(400, 400);
      // Inside the triangle.
      expect(findHitZone(const Offset(200, 240), size, zones), 'hall');
      // Inside the bounding box but outside the triangle.
      expect(findHitZone(const Offset(80, 120), size, zones), isNull);
    });

    test('out-of-bounds taps return null', () {
      final zones = [_zone('a', _rect(0, 0, 1, 1))];
      const size = Size(200, 200);
      expect(findHitZone(const Offset(-10, 100), size, zones), isNull);
      expect(findHitZone(const Offset(100, 250), size, zones), isNull);
      expect(findHitZone(const Offset(50, 50), Size.zero, zones), isNull);
    });

    test('overlapping zones resolve to the smaller zone', () {
      final zones = [
        _zone('big', _rect(0, 0, 1, 1)),
        _zone('small', _rect(0.4, 0.4, 0.6, 0.6)),
      ];
      const size = Size(300, 300);
      expect(findHitZone(const Offset(150, 150), size, zones), 'small');
      // Tap in the big zone only.
      expect(findHitZone(const Offset(30, 30), size, zones), 'big');
    });

    test('unmapped children are never hit', () {
      final zones = [_zone('unmapped', null)];
      expect(
        findHitZone(const Offset(50, 50), const Size(100, 100), zones),
        isNull,
      );
    });
  });
}
