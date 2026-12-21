import 'package:flutter/material.dart';

import '../../core/models/models.dart';
import '../../core/theme/app_theme.dart';
import 'interactive_plan_view.dart';

/// Dynamic Apartment Building — a procedural tower rendered straight
/// from the wing's cached floor list. No elevation image or network
/// fetch is required, so Plan View on the Wing screen is always
/// available — including fully offline.
///
/// Highest floor on top, ground floor at the entrance, basements under
/// a ground line. Bands never shrink below [_minBandHeight]; tall towers
/// scroll inside the viewport, short towers stay centred.
class ApartmentTowerView extends StatefulWidget {
  const ApartmentTowerView({
    super.key,
    required this.floors,
    required this.onOpen,
    this.onInspect,
  });

  final List<HierarchyFloor> floors;
  final void Function(HierarchyFloor floor, [Offset? focal]) onOpen;

  /// Tap-1 hook — fired on band selection so the host can pre-warm the
  /// floor's flats provider + plan image before the card is opened.
  final void Function(HierarchyFloor floor)? onInspect;

  static const double _minBandHeight = 58;

  @override
  State<ApartmentTowerView> createState() => _ApartmentTowerViewState();
}

class _ApartmentTowerViewState extends State<ApartmentTowerView> {
  int? _selected;

  @override
  Widget build(BuildContext context) {
    // Highest floor first — terrace up top, basements at the bottom.
    final ordered = [...widget.floors]..sort((a, b) =>
        floorSortKey(b.floorIdentifier, b.displayName)
            .compareTo(floorSortKey(a.floorIdentifier, a.displayName)));
    if (ordered.isEmpty) return const SizedBox.shrink();

    final firstBasement = ordered
        .indexWhere((f) => floorSortKey(f.floorIdentifier, f.displayName) < 0);
    final selected = _selected != null && _selected! < ordered.length
        ? ordered[_selected!]
        : null;

    return Column(children: [
      Expanded(
        child: LayoutBuilder(builder: (context, constraints) {
          final content = _tower(ordered, firstBasement);
          final needsScroll =
              ordered.length * ApartmentTowerView._minBandHeight + 60 >
                  constraints.maxHeight;
          return Container(
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFBAE0F5)),
              gradient: const LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [Color(0xFFF0F8FD), Colors.white],
              ),
            ),
            child: needsScroll
                ? SingleChildScrollView(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: content)
                : Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: content,
                    ),
                  ),
          );
        }),
      ),
      const SizedBox(height: 8),
      const _TowerLegend(),
      const SizedBox(height: 10),
      selected == null
          ? Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.hairline),
              ),
              child: const Text(
                'Tap any floor on the building to inspect it',
                textAlign: TextAlign.center,
                style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: AppColors.muted),
              ),
            )
          : _FloorCard(
              floor: selected,
              onOpen: () => _open(ordered, _selected!),
            ),
    ]);
  }

  void _open(List<HierarchyFloor> ordered, int i) => widget.onOpen(
      ordered[i], Offset(0, ((i + 0.5) / ordered.length) * 2 - 1));

  Widget _tower(List<HierarchyFloor> ordered, int firstBasement) {
    return Column(mainAxisSize: MainAxisSize.min, children: [
      // Rooftop parapet cap.
      Container(
        margin: const EdgeInsets.symmetric(horizontal: 64),
        height: 7,
        decoration: const BoxDecoration(
          color: Color(0xFF93C5E4),
          borderRadius: BorderRadius.vertical(top: Radius.circular(4)),
        ),
      ),
      for (var i = 0; i < ordered.length; i++) ...[
        _FloorBand(
          floor: ordered[i],
          selected: i == _selected,
          isTop: i == 0,
          // Second tap on the highlighted band opens it — same as the
          // card below.
          onTap: () {
            if (i == _selected) return _open(ordered, i);
            setState(() => _selected = i);
            widget.onInspect?.call(ordered[i]);
          },
        ),
        if (i == ordered.length - 1 && firstBasement == -1 ||
            firstBasement > 0 && i == firstBasement - 1)
          const _GroundLine(),
      ],
    ]);
  }
}

class _FloorBand extends StatelessWidget {
  const _FloorBand({
    required this.floor,
    required this.selected,
    required this.isTop,
    required this.onTap,
  });
  final HierarchyFloor floor;
  final bool selected;
  final bool isTop;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final style = zoneStyleFor(floor.progress);
    final pct = floor.progress?.percent;
    final label = _bandLabel(floor);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 28),
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(
              minHeight: ApartmentTowerView._minBandHeight),
          decoration: BoxDecoration(
            color: style.fill,
            border: Border(
              left: BorderSide(color: style.stroke, width: 2),
              right: BorderSide(color: style.stroke, width: 2),
              top: isTop
                  ? BorderSide(color: style.stroke, width: 2)
                  : const BorderSide(color: Color(0xFFCBD8E4)),
              bottom: BorderSide(
                  color: selected ? AppColors.navy : const Color(0xFFCBD8E4),
                  width: selected ? 3 : 1),
            ),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: Row(children: [
            // windows — two per edge, pure decoration
            _windows(),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    label,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink),
                  ),
                  Text(
                    '${floor.flatsCount} ${floor.flatsCount == 1 ? 'Flat' : 'Flats'}',
                    style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        color: AppColors.muted),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(
                color: style.solid,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                pct == null ? '—' : '${pct.round()}%',
                style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w800,
                    color: Colors.white),
              ),
            ),
            const SizedBox(width: 8),
            _windows(),
          ]),
        ),
      ),
    );
  }

  Widget _windows() => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          _win(),
          const SizedBox(height: 3),
          _win(),
        ],
      );

  Widget _win() => Container(
        width: 9,
        height: 7,
        decoration: BoxDecoration(
          color: const Color(0xFFD9ECF9),
          border: Border.all(color: const Color(0xFF9CC8E8)),
          borderRadius: BorderRadius.circular(1),
        ),
      );
}

/// "Floor 04" style band label — two digits for 1–9; ground stays
/// "Floor 0".
String _bandLabel(HierarchyFloor f) {
  final title = f.label;
  final m = RegExp(r'^Floor ([1-9])$').firstMatch(title);
  if (m != null) return 'Floor 0${m.group(1)}';
  return title;
}

class _GroundLine extends StatelessWidget {
  const _GroundLine();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      child: Row(children: [
        Expanded(
            child: Container(
                height: 3,
                decoration: BoxDecoration(
                    color: const Color(0xFF92630E).withValues(alpha: 0.75),
                    borderRadius: BorderRadius.circular(2)))),
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 8),
          child: Text('GROUND LEVEL',
              style: TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1.6,
                  color: Color(0xFF7A520B))),
        ),
        Expanded(
            child: Container(
                height: 3,
                decoration: BoxDecoration(
                    color: const Color(0xFF92630E).withValues(alpha: 0.75),
                    borderRadius: BorderRadius.circular(2)))),
      ]),
    );
  }
}

/// Compact status legend under the tower — same unified palette as the
/// plan views.
class _TowerLegend extends StatelessWidget {
  const _TowerLegend();

  @override
  Widget build(BuildContext context) {
    Widget item(Color c, String label) => Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
            const SizedBox(width: 4),
            Text(label,
                style: const TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink)),
          ],
        );
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.hairline),
      ),
      child: Wrap(spacing: 10, runSpacing: 2, children: [
        item(const Color(0xFF16A34A), 'Completed'),
        item(const Color(0xFFD97706), 'Ongoing'),
        item(const Color(0xFFDC2626), 'On Hold'),
        item(const Color(0xFF64748B), 'No Work'),
      ]),
    );
  }
}

/// Selection card — same two-step-tap language as the plan screens:
/// "Floor 04 · 4 Flats · 46% complete · Tap to view Floor Plan ›".
class _FloorCard extends StatelessWidget {
  const _FloorCard({required this.floor, required this.onOpen});
  final HierarchyFloor floor;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final p = floor.progress;
    final style = zoneStyleFor(p);
    final pct = p?.percent;
    final line = p == null || !p.configured
        ? '${floor.flatsCount} ${floor.flatsCount == 1 ? 'Flat' : 'Flats'} · No checklist yet'
        : [
            '${floor.flatsCount} ${floor.flatsCount == 1 ? 'Flat' : 'Flats'}',
            if (pct != null) '${pct.round()}% complete',
          ].join(' · ');

    return Semantics(
      button: true,
      label: '${floor.label} — Tap to view Floor Plan',
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        elevation: 6,
        shadowColor: Colors.black38,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onOpen,
          child: Container(
            width: double.infinity,
            constraints: const BoxConstraints(minHeight: 64),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: style.stroke, width: 1.4),
            ),
            child: Row(children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: style.fill.withValues(alpha: 0.9),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: style.stroke, width: 1.2),
                ),
                child:
                    Icon(Icons.layers_outlined, size: 26, color: style.solid),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(_bandLabel(floor),
                        style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink)),
                    const SizedBox(height: 1),
                    Text(line,
                        style: const TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: AppColors.muted)),
                    const SizedBox(height: 2),
                    const Text('Tap to view Floor Plan',
                        style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.blue)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              const OpenPill(),
            ]),
          ),
        ),
      ),
    );
  }
}
