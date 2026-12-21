import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/models/models.dart';
import '../../core/motion/app_motion.dart';
import '../../core/models/plan_models.dart';
import '../../core/theme/app_theme.dart';
import 'plan_hit_test.dart';

/// Zone visual language — icon + colour + text, never colour alone
/// (sunlight readability for field engineers).
class ZoneStyle {
  const ZoneStyle({
    required this.fill,
    required this.stroke,
    required this.solid,
    required this.statusLabel,
    required this.icon,
  });
  final Color fill;
  final Color stroke;

  /// Solid pill/badge colour behind the white status text.
  final Color solid;
  final String statusLabel;
  final IconData icon;
}

/// Unified status palette (shared with the web ERP):
///   Completed  → green  #16A34A
///   Ongoing    → amber  #D97706
///   On Hold    → red    #DC2626
///   No Work    → slate  #64748B
/// Fills stay translucent (≤25%) so the drawing stays readable in sun.
ZoneStyle zoneStyleFor(SiteProgress? p) {
  if (p == null || !p.configured || (p.statusCounts?.total ?? 0) == 0) {
    return const ZoneStyle(
      fill: Color(0x3D64748B), // slate 24%
      stroke: Color(0xFF64748B),
      solid: Color(0xFF64748B),
      statusLabel: 'No Work',
      icon: Icons.radio_button_unchecked,
    );
  }
  final percent = p.percent ?? 0;
  if (percent >= 100) {
    return const ZoneStyle(
      fill: Color(0x3D16A34A), // green 24%
      stroke: AppColors.green,
      solid: Color(0xFF16A34A),
      statusLabel: 'Completed',
      icon: Icons.check_circle,
    );
  }
  if ((p.statusCounts?.onHold ?? 0) > 0) {
    return const ZoneStyle(
      fill: Color(0x3DDC2626), // red 24%
      stroke: Color(0xFFDC2626),
      solid: Color(0xFFDC2626),
      statusLabel: 'On Hold',
      icon: Icons.pause_circle_filled,
    );
  }
  if (percent > 0) {
    return const ZoneStyle(
      fill: Color(0x3DD97706), // amber 24%
      stroke: Color(0xFFD97706),
      solid: Color(0xFFD97706),
      statusLabel: 'Ongoing',
      icon: Icons.play_circle_filled,
    );
  }
  return const ZoneStyle(
    fill: Color(0x3D64748B),
    stroke: Color(0xFF64748B),
    solid: Color(0xFF64748B),
    statusLabel: 'No Work',
    icon: Icons.radio_button_unchecked,
  );
}

/// The text inside a zone's solid pill badge.
String zonePillText(SiteProgress? p) {
  if (p == null || !p.configured || (p.statusCounts?.total ?? 0) == 0) {
    return '0%';
  }
  final percent = p.percent ?? 0;
  if (percent >= 100) return '100%';
  if ((p.statusCounts?.onHold ?? 0) > 0) return 'On Hold';
  return '${percent.round()}%';
}

/// Segmented "Map View | List View" switcher — big, high-contrast.
class MapListToggle extends StatelessWidget {
  const MapListToggle({
    super.key,
    required this.mapEnabled,
    required this.mapSelected,
    required this.onChanged,
  });

  /// False → List is forced; the Map segment renders disabled.
  final bool mapEnabled;
  final bool mapSelected;
  final void Function(bool map) onChanged;

  @override
  Widget build(BuildContext context) {
    Widget seg(
        String label, IconData icon, bool selected, bool enabled, bool value) {
      return Expanded(
        child: Semantics(
          button: true,
          selected: selected,
          label: label,
          child: InkWell(
            borderRadius: BorderRadius.circular(22),
            onTap: enabled ? () => onChanged(value) : null,
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              height: 44,
              decoration: BoxDecoration(
                color: selected ? Colors.white : Colors.transparent,
                borderRadius: BorderRadius.circular(22),
                boxShadow: selected
                    ? const [
                        BoxShadow(
                            color: Colors.black26,
                            blurRadius: 4,
                            offset: Offset(0, 1)),
                      ]
                    : null,
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(icon,
                      size: 18,
                      color: selected
                          ? AppColors.ink
                          : enabled
                              ? AppColors.muted
                              : AppColors.faint),
                  const SizedBox(width: 8),
                  Text(
                    label,
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: selected
                          ? AppColors.ink
                          : enabled
                              ? AppColors.muted
                              : AppColors.faint,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: const Color(0xFFE8EDF2),
        borderRadius: BorderRadius.circular(26),
      ),
      child: Row(children: [
        seg('Plan View', Icons.map_outlined, mapSelected, mapEnabled, true),
        const SizedBox(width: 4),
        seg('List View', Icons.format_list_bulleted, !mapSelected, true, false),
      ]),
    );
  }
}

/// Interactive plan canvas: zoom/pan controls + exact zone hit-testing
/// + two-step tap (select → explicit "Open …" action).
///
/// The [image] is supplied by the caller (FileImage from the disk cache
/// or MemoryImage in tests) so this widget stays pure and testable.
class InteractivePlanView<T> extends StatefulWidget {
  const InteractivePlanView({
    super.key,
    required this.plan,
    required this.image,
    required this.zones,
    required this.onOpen,
    required this.childNoun,
    this.onSwitchToList,
    this.selectedIndex,
    this.onSelected,
    this.selectionFooter,
    this.floatingFooter,
    this.onFullscreen,
    this.isFullscreen = false,
    this.focusSelectedZone = false,
    this.onInspect,
    this.openOnSecondTap = true,
  });

  final VisualPlanModel plan;
  final ImageProvider image;
  final List<PlanZoneItem<T>> zones;
  final void Function(T value, PlanZoneItem<T> zone) onOpen;
  final String childNoun;
  final VoidCallback? onSwitchToList;

  /// Controlled selection — when [onSelected] is provided the parent
  /// owns the selected index (e.g. the flat split-view sheet).
  final int? selectedIndex;
  final ValueChanged<int>? onSelected;

  /// Replaces the default bottom area (hint bar / zone card). Return
  /// `SizedBox.shrink()` to render nothing under the canvas.
  final Widget Function(PlanZoneItem<T>? zone)? selectionFooter;

  /// When set, the selection UI floats over the canvas (top-right dock)
  /// instead of consuming vertical layout space — used by the
  /// landscape full-screen mode where map height is precious.
  final Widget Function(PlanZoneItem<T>? zone)? floatingFooter;

  /// Overrides the rotate/full-screen button action. Null pushes the
  /// built-in landscape page; the flat screen supplies its own page so
  /// the room checklist can share the landscape layout.
  final VoidCallback? onFullscreen;

  /// True while rendering inside the landscape page — flips the rotate
  /// button to an "exit" affordance.
  final bool isFullscreen;

  /// Refits the whole drawing into the current viewport when a zone is
  /// selected — the chosen room stays highlighted and fully framed
  /// instead of zooming past the edges of a shrunken canvas.
  final bool focusSelectedZone;

  /// Tap-1 hook — fired the moment a zone is selected, before the
  /// "Open …" second step, so callers can pre-warm the child screen's
  /// providers and pre-decode its plan drawing.
  final void Function(PlanZoneItem<T> zone)? onInspect;

  /// Tapping the already-selected zone a second time opens it — the
  /// same action as the bottom card. Off on the flat split view, where
  /// a room tap only toggles its inline checklist sheet.
  final bool openOnSecondTap;

  @override
  State<InteractivePlanView<T>> createState() => _InteractivePlanViewState<T>();
}

class _InteractivePlanViewState<T> extends State<InteractivePlanView<T>>
    with SingleTickerProviderStateMixin {
  final TransformationController _controller = TransformationController();
  int? _selected;
  Size _viewport = Size.zero;
  bool _zoomedIn = false;
  bool _refitScheduled = false;
  Matrix4? _animTarget;
  late final AnimationController _matrixController = AnimationController(
    vsync: this,
    duration: AppMotion.med,
  );
  Animation<Matrix4>? _matrixAnimation;

  static const _minScale = 1.0;
  static const _maxScale = 4.0;

  /// Labels switch from compact chips ("WR 2") to full names once the
  /// drawing is zoomed in enough for them to be readable.
  static const _fullLabelScale = 1.6;

  @override
  void initState() {
    super.initState();
    _controller.addListener(_onTransform);
  }

  void _onTransform() {
    final zoomed = _controller.value.getMaxScaleOnAxis() >= _fullLabelScale;
    if (zoomed != _zoomedIn) setState(() => _zoomedIn = zoomed);
  }

  @override
  void didUpdateWidget(covariant InteractivePlanView<T> oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.focusSelectedZone &&
        widget.selectedIndex != oldWidget.selectedIndex &&
        widget.selectedIndex != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _focusZone(widget.selectedIndex!);
      });
    }
  }

  @override
  void dispose() {
    _matrixController.dispose();
    _controller.dispose();
    super.dispose();
  }

  /// Fit-to-viewport ("contain"): the whole drawing is laid out inside
  /// a centred rect that touches the tighter viewport edge, so nothing
  /// is ever clipped and no transform bookkeeping is needed — identity
  /// always means "perfectly fitted". Rotation / resize just relayouts.
  Rect _fitRect(Size viewport, double aspect) {
    var w = viewport.width;
    var h = w / aspect;
    if (h > viewport.height) {
      h = viewport.height;
      w = h * aspect;
    }
    return Rect.fromCenter(
        center: viewport.center(Offset.zero), width: w, height: h);
  }

  void _onFullscreenPressed() {
    final custom = widget.onFullscreen;
    if (custom != null) {
      custom();
      return;
    }
    Navigator.of(context).push(MaterialPageRoute<void>(
      fullscreenDialog: true,
      builder: (_) => _FullscreenPlanPage<T>(view: widget),
    ));
  }

  int get _unmappedCount => widget.zones.where((z) => z.hotspot == null).length;

  void _animateMatrix(Matrix4 target, {Duration duration = AppMotion.med}) {
    if (AppMotion.reduced(context)) {
      _matrixController.stop();
      _animTarget = null;
      _controller.value = target;
      return;
    }
    // A matching tween already in flight (e.g. repeated refits while a
    // sheet is still animating the canvas size) is left running —
    // restarting it every frame would stutter.
    if (_animTarget == target && _matrixController.isAnimating) return;
    _matrixController.stop();
    _animTarget = target;
    _matrixAnimation?.removeListener(_applyMatrix);
    _matrixAnimation = Matrix4Tween(begin: _controller.value, end: target)
        .animate(CurvedAnimation(
      parent: _matrixController,
      curve: Curves.easeOutCubic,
    ));
    _matrixAnimation!.addListener(_applyMatrix);
    _matrixController.duration = duration;
    _matrixController.forward(from: 0).whenComplete(() {
      _animTarget = null;
    });
  }

  void _applyMatrix() {
    final animation = _matrixAnimation;
    if (animation != null) _controller.value = animation.value;
  }

  void _zoomBy(double factor, Size viewport) {
    final current = _controller.value.getMaxScaleOnAxis();
    final next = (current * factor).clamp(_minScale, _maxScale);
    if (next == current) return;
    final c = viewport.center(Offset.zero);
    final ratio = next / current;
    final target = Matrix4.identity()
      ..translateByDouble(c.dx, c.dy, 0, 1)
      ..scaleByDouble(ratio, ratio, 1, 1)
      ..translateByDouble(-c.dx, -c.dy, 0, 1)
      ..multiply(_controller.value);
    _animateMatrix(target);
  }

  /// Selection refits the whole drawing into the visible canvas —
  /// "contain" fit is always identity, so easing back to it guarantees
  /// the tapped room, its badge and every sibling zone stay inside the
  /// (possibly sheet-shrunken) viewport instead of zooming past edges.
  void _focusZone(int index) {
    if (index < 0 || index >= widget.zones.length) return;
    _animateMatrix(Matrix4.identity());
  }

  /// Checklist sheets and rotations resize the canvas mid-session —
  /// refit the drawing to the new viewport so nothing stays clipped or
  /// off-centre. One refit per frame max; the tween itself is deduped
  /// inside [_animateMatrix], so a mid-animation resize still converges
  /// to identity instead of restarting.
  void _scheduleViewportRefit() {
    if (_refitScheduled) return;
    _refitScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _refitScheduled = false;
      if (!mounted || _controller.value == Matrix4.identity()) return;
      _animateMatrix(Matrix4.identity());
    });
  }

  void _onTapUp(TapUpDetails d, Size canvas) {
    final hit = findHitZone(d.localPosition, canvas, widget.zones);
    if (hit == null) return;
    final idx = widget.zones.indexWhere((z) => z.value == hit);
    if (idx < 0) return;
    if (widget.openOnSecondTap && idx == (widget.selectedIndex ?? _selected)) {
      final zone = widget.zones[idx];
      widget.onOpen(zone.value, zone);
      return;
    }
    if (widget.onSelected != null) {
      widget.onSelected!(idx);
    } else {
      setState(() => _selected = idx);
    }
    widget.onInspect?.call(widget.zones[idx]);
  }

  @override
  Widget build(BuildContext context) {
    final plan = widget.plan;
    final aspect = plan.aspectRatio;
    final selIdx = widget.selectedIndex ?? _selected;
    final selected = selIdx != null && selIdx < widget.zones.length
        ? widget.zones[selIdx]
        : null;

    return Column(children: [
      // ── canvas ──
      Expanded(
        child: LayoutBuilder(builder: (context, constraints) {
          final viewport = Size(constraints.maxWidth, constraints.maxHeight);
          final previousViewport = _viewport;
          _viewport = viewport;
          if (previousViewport != Size.zero &&
              ((previousViewport.width - viewport.width).abs() > 2 ||
                  (previousViewport.height - viewport.height).abs() > 2)) {
            _scheduleViewportRefit();
          }
          final draw = _fitRect(viewport, aspect);
          // Hard clip at the canvas bounds — pinch/zoom/pan content and
          // overlay chips can never paint over the Plan/List toggle,
          // toolbar or checklist sheet.
          return ClipRect(
            clipBehavior: Clip.hardEdge,
            child: Stack(children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: Container(
                  color: Colors.white,
                  child: InteractiveViewer(
                    transformationController: _controller,
                    minScale: _minScale,
                    maxScale: _maxScale,
                    clipBehavior: Clip.hardEdge,
                    // The child IS the whole viewport — the drawing sits
                    // centred inside it at its fitted rect, so zooming and
                    // panning can use every pixel of the screen.
                    child: SizedBox(
                      width: viewport.width,
                      height: viewport.height,
                      child: Center(
                        child: GestureDetector(
                          behavior: HitTestBehavior.opaque,
                          onTapUp: (d) => _onTapUp(d, draw.size),
                          child: SizedBox(
                            width: draw.width,
                            height: draw.height,
                            child: RepaintBoundary(
                              child: Stack(children: [
                                Positioned.fill(
                                  child: Image(
                                    image: widget.image,
                                    fit: BoxFit.fill,
                                    gaplessPlayback: true,
                                    filterQuality: FilterQuality.medium,
                                  ),
                                ),
                                Positioned.fill(
                                  child: CustomPaint(
                                    painter: _HotspotPainter(
                                      zones: widget.zones,
                                      selectedIndex: selIdx,
                                    ),
                                  ),
                                ),
                                // Pill labels — always above fills, never
                                // distorted by the image aspect ratio.
                                ..._pills(draw.width, draw.height, selIdx),
                              ]),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              // ── floating selection card (landscape mode) ──
              if (widget.floatingFooter != null)
                Positioned(
                  top: 10,
                  right: 72,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 320),
                    child: widget.floatingFooter!(selected),
                  ),
                ),
              // ── unmapped-children safety chip ──
              if (_unmappedCount > 0 && widget.onSwitchToList != null)
                Positioned(
                  left: 10,
                  top: 10,
                  child: InkWell(
                    onTap: widget.onSwitchToList,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 8),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: AppColors.amber),
                      ),
                      child: Text(
                        '$_unmappedCount item${_unmappedCount == 1 ? '' : 's'} not on map — view in List',
                        style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: AppColors.amberText),
                      ),
                    ),
                  ),
                ),
            ]),
          );
        }),
      ),
      const SizedBox(height: 8),
      // ── docked map toolbar — controls live below the drawing so they
      // never cover zones/rooms. In landscape the top-left
      // "← Back to Portrait" pill is the single exit, so the 4th
      // button is omitted there. ──
      _MapToolbar(
        showRotate: !widget.isFullscreen,
        onZoomOut: () => _zoomBy(1 / 1.4, _viewport),
        onZoomIn: () => _zoomBy(1.4, _viewport),
        onReset: () => _animateMatrix(Matrix4.identity()),
        onRotate: _onFullscreenPressed,
      ),
      const SizedBox(height: 6),
      const Center(child: _LegendStrip()),
      const SizedBox(height: 10),
      // ── two-step bottom card (or parent-provided footer) ──
      widget.floatingFooter != null
          ? const SizedBox.shrink()
          : widget.selectionFooter != null
              ? widget.selectionFooter!(selected)
              : selected == null
                  ? Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 16, vertical: 14),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.hairline),
                      ),
                      child: Text(
                        'Tap any ${widget.childNoun} on the drawing to inspect it',
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                            color: AppColors.muted),
                      ),
                    )
                  : _ZoneCard(
                      zone: selected,
                      childNoun: widget.childNoun,
                      onOpen: () => widget.onOpen(selected.value, selected),
                    ),
    ]);
  }

  /// Zone labels — bold dark names stacked above solid status pills.
  /// Full names are kept whenever they fit their own zone box; only a
  /// genuinely cramped box falls back to a short readable chip. Nearby
  /// badges are nudged in bounded steps so labels like Hall/WR do not
  /// cover each other when zoomed out.
  List<Widget> _pills(double w, double h, int? selectedIndex) {
    const pillH = 46.0;
    final placements = <_PillPlacement>[];
    for (var i = 0; i < widget.zones.length; i++) {
      final z = widget.zones[i];
      if (z.hotspot == null) continue;
      final b = hotspotBounds(z.hotspot!, Size(w, h));
      final compact = !_zoomedIn && _estimatedLabelWidth(z.label) > b.width;
      final label = compact ? _compactLabel(z.label) : z.label;
      final pillW = (26 + _estimatedLabelWidth(label)).clamp(58.0, 120.0);
      final a = z.hotspot!.labelAnchor;
      final base = Rect.fromLTWH(
        (a.dx * w - pillW / 2).clamp(0.0, (w - pillW).clamp(0.0, w)),
        (a.dy * h - pillH / 2).clamp(0.0, (h - pillH).clamp(0.0, h)),
        pillW,
        pillH,
      );
      placements.add(_PillPlacement(
        index: i,
        rect: _nonOverlappingRect(base, placements, Size(w, h)),
        compact: compact,
      ));
    }
    return [
      for (final p in placements)
        _pill(
            widget.zones[p.index], p.index == selectedIndex, p.rect, p.compact),
    ];
  }

  double _estimatedLabelWidth(String label) => label.length * 7.5 + 14;

  Rect _nonOverlappingRect(Rect base, List<_PillPlacement> placed, Size draw) {
    bool fits(Rect r) =>
        r.left >= 0 &&
        r.top >= 0 &&
        r.right <= draw.width &&
        r.bottom <= draw.height &&
        placed.every((p) => !p.rect.inflate(3).overlaps(r));
    final candidates = <Rect>[base];
    for (var i = 1; i <= 4; i++) {
      candidates.add(base.translate(0, i * 30.0));
      candidates.add(base.translate(0, -i * 30.0));
      candidates.add(base.translate(i * 36.0, 0));
      candidates.add(base.translate(-i * 36.0, 0));
    }
    for (final candidate in candidates) {
      if (fits(candidate)) return candidate;
    }
    return base;
  }

  Widget _pill(PlanZoneItem<T> z, bool selected, Rect rect, bool compact) {
    final style = zoneStyleFor(z.progress);
    final label = compact ? _compactLabel(z.label) : z.label;
    return Positioned(
      left: rect.left,
      top: rect.top,
      width: rect.width,
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              constraints: BoxConstraints(maxWidth: rect.width - 2),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.92),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                    height: 1.1),
              ),
            ),
            const SizedBox(height: 2),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2.5),
              decoration: BoxDecoration(
                color: style.solid,
                borderRadius: BorderRadius.circular(10),
                border: selected
                    ? Border.all(color: AppColors.navy, width: 1.6)
                    : null,
                boxShadow: const [
                  BoxShadow(color: Colors.black26, blurRadius: 2),
                ],
              ),
              child: Text(
                zonePillText(z.progress),
                textAlign: TextAlign.center,
                style: const TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                    height: 1.1),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PillPlacement {
  const _PillPlacement({
    required this.index,
    required this.rect,
    required this.compact,
  });
  final int index;
  final Rect rect;
  final bool compact;
}

/// Compact chip text for zones too small to host their full name.
/// Readable words stay readable where possible ("Bath 1"); obscure
/// initials are only the fallback for very cramped boxes.
String _compactLabel(String label) {
  const readable = {
    'bath': 'Bath',
    'bathroom': 'Bath',
    'bed': 'Bed',
    'bedroom': 'Bed',
    'corridor': 'Corr',
    'dining': 'Din',
    'entrance': 'Ent',
    'flat': 'Flat',
    'hall': 'Hall',
    'kitchen': 'Kit',
    'living': 'Liv',
    'lobby': 'Lobby',
    'master': 'Mas',
    'office': 'Off',
    'powder': 'Pwd',
    'room': 'RM',
    'study': 'Stu',
    'toilet': 'WC',
    'utility': 'Util',
    'washroom': 'WR',
    'wing': 'Wing',
  };
  final words =
      label.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
  final wordsOut = <String>[];
  final nums = <String>[];
  for (final word in words) {
    if (int.tryParse(word) != null) {
      nums.add(word);
    } else {
      wordsOut.add(word);
    }
  }
  String abbrev;
  if (wordsOut.length == 1) {
    final w = wordsOut.first;
    abbrev =
        readable[w.toLowerCase()] ?? (w.length <= 4 ? w : w.substring(0, 4));
    abbrev = abbrev[0].toUpperCase() + abbrev.substring(1);
  } else if (wordsOut.length > 1) {
    abbrev = readable[wordsOut.first.toLowerCase()] ??
        wordsOut.map((w) => w[0].toUpperCase()).join();
    abbrev = abbrev[0].toUpperCase() + abbrev.substring(1);
  } else {
    abbrev = label;
  }
  return [abbrev, ...nums].join(' ');
}

/// Fixed map toolbar strip — 48dp labelled controls docked below the
/// drawing (never floating over zones). Order: Zoom −, Zoom +, Reset,
/// Landscape (hidden while already in landscape).
class _MapToolbar extends StatelessWidget {
  const _MapToolbar({
    required this.onZoomOut,
    required this.onZoomIn,
    required this.onReset,
    required this.onRotate,
    required this.showRotate,
  });
  final VoidCallback onZoomOut;
  final VoidCallback onZoomIn;
  final VoidCallback onReset;
  final VoidCallback onRotate;
  final bool showRotate;

  @override
  Widget build(BuildContext context) {
    Widget btn(IconData icon, String text, String a11y, VoidCallback onTap) =>
        Expanded(
          child: Semantics(
            button: true,
            label: a11y,
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: onTap,
              child: Container(
                height: 52,
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.hairline),
                ),
                child: ExcludeSemantics(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6),
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(icon, size: 20, color: AppColors.ink),
                          const SizedBox(width: 5),
                          Text(
                            text,
                            style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w800,
                                color: AppColors.ink),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
    return Row(children: [
      btn(Icons.remove, 'Zoom −', 'Zoom out', onZoomOut),
      const SizedBox(width: 8),
      btn(Icons.add, 'Zoom +', 'Zoom in', onZoomIn),
      const SizedBox(width: 8),
      btn(Icons.fit_screen, 'Reset', 'Reset view', onReset),
      if (showRotate) ...[
        const SizedBox(width: 8),
        btn(Icons.screen_rotation, 'Landscape', 'Rotate to landscape',
            onRotate),
      ],
    ]);
  }
}

class _LegendStrip extends StatelessWidget {
  const _LegendStrip();

  @override
  Widget build(BuildContext context) {
    Widget item(Color c, String label) => Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 8,
              height: 8,
              decoration: BoxDecoration(color: c, shape: BoxShape.circle),
            ),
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
        color: Colors.white.withValues(alpha: 0.94),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.hairline),
        boxShadow: const [BoxShadow(color: Colors.black12, blurRadius: 3)],
      ),
      child: Wrap(
        spacing: 10,
        runSpacing: 2,
        children: [
          item(const Color(0xFF16A34A), 'Completed'),
          item(const Color(0xFFD97706), 'Ongoing'),
          item(const Color(0xFFDC2626), 'On Hold'),
          item(const Color(0xFF64748B), 'No Work'),
        ],
      ),
    );
  }
}

/// The selected-zone action card — the second step of the two-step tap.
/// Floating white card pinned under the canvas (reference screens 1–3):
/// icon tile · title + progress line + action hint · bold chevron — the
/// whole card is one generous tap target.
class _ZoneCard<T> extends StatelessWidget {
  const _ZoneCard({
    required this.zone,
    required this.childNoun,
    required this.onOpen,
  });
  final PlanZoneItem<T> zone;
  final String childNoun;
  final VoidCallback onOpen;

  static IconData _iconFor(String noun) => switch (noun) {
        'Wing' => Icons.apartment,
        'Floor' => Icons.layers_outlined,
        'Flat' => Icons.door_front_door_outlined,
        _ => Icons.meeting_room_outlined,
      };

  static String _actionFor(String noun) => switch (noun) {
        'Wing' => 'Tap to view Floors',
        'Floor' => 'Tap to view Floor Plan',
        'Flat' => 'Tap to view Room Layout',
        _ => 'Tap to view Room Checklist',
      };

  @override
  Widget build(BuildContext context) {
    final p = zone.progress;
    final style = zoneStyleFor(p);
    final percent = p?.percent;
    final total = p?.statusCounts?.total ?? p?.totalActivities ?? 0;
    final done = p?.statusCounts?.completed ?? p?.completedActivities ?? 0;

    final progressLine = p == null || !p.configured
        ? (zone.subtitle ?? 'No checklist yet')
        : [
            if (zone.subtitle != null) zone.subtitle!,
            if (percent != null)
              '${percent.round()}% complete'
            else
              '$done of $total done',
          ].join(' · ');

    return Semantics(
      button: true,
      label: '${zone.label} — ${_actionFor(childNoun)}',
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
              // ── miniature coloured glyph ──
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: style.fill.withValues(alpha: 0.9),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: style.stroke, width: 1.2),
                ),
                child: Icon(_iconFor(childNoun), size: 26, color: style.solid),
              ),
              const SizedBox(width: 12),
              // ── title · progress · action hint ──
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(zone.label,
                        style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink)),
                    const SizedBox(height: 1),
                    Text(progressLine,
                        style: const TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: AppColors.muted)),
                    const SizedBox(height: 2),
                    Text(_actionFor(childNoun),
                        style: const TextStyle(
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

/// Crisp right-aligned "Open ›" pill — makes the selection card's
/// action unmistakable for senior users.
class OpenPill extends StatelessWidget {
  const OpenPill({super.key});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.fromLTRB(14, 9, 10, 9),
        decoration: BoxDecoration(
          color: AppColors.ink,
          borderRadius: BorderRadius.circular(999),
        ),
        child: const Row(mainAxisSize: MainAxisSize.min, children: [
          Text('Open',
              style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: Colors.white)),
          Icon(Icons.chevron_right, size: 20, color: Colors.white),
        ]),
      );
}

/// Zone fill painter — polygons at canvas scale, selected zone last
/// (on top) with a bolder border.
class _HotspotPainter<T> extends CustomPainter {
  _HotspotPainter({required this.zones, required this.selectedIndex});
  final List<PlanZoneItem<T>> zones;
  final int? selectedIndex;

  @override
  void paint(Canvas canvas, Size size) {
    for (var i = 0; i < zones.length; i++) {
      final z = zones[i];
      if (z.hotspot == null || i == selectedIndex) continue;
      _paint(canvas, size, z, false);
    }
    if (selectedIndex != null && selectedIndex! < zones.length) {
      final z = zones[selectedIndex!];
      if (z.hotspot != null) _paint(canvas, size, z, true);
    }
  }

  void _paint(Canvas canvas, Size size, PlanZoneItem<T> z, bool selected) {
    final path = buildHotspotPath(z.hotspot!, size);
    final style = zoneStyleFor(z.progress);
    canvas.drawPath(
        path,
        Paint()
          ..color = selected ? style.stroke.withValues(alpha: 0.35) : style.fill
          ..style = PaintingStyle.fill);
    if (selected) {
      // Soft glow halo under the thick selection border.
      canvas.drawPath(
          path,
          Paint()
            ..color = AppColors.blue.withValues(alpha: 0.28)
            ..style = PaintingStyle.stroke
            ..strokeWidth = 11.0
            ..strokeJoin = StrokeJoin.round
            ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6));
    }
    canvas.drawPath(
        path,
        Paint()
          ..color = selected ? const Color(0xFF1D4ED8) : style.stroke
          ..style = PaintingStyle.stroke
          ..strokeWidth = selected ? 4.5 : 2.0
          ..strokeJoin = StrokeJoin.round);
  }

  @override
  bool shouldRepaint(_HotspotPainter<T> old) =>
      old.selectedIndex != selectedIndex || old.zones != zones;
}

/// Full-screen landscape plan route — forces the device to landscape
/// (works even with system auto-rotate off), hides the app chrome so
/// the drawing fills ~90% of the screen, and always restores portrait
/// when the route leaves the stack.
class _FullscreenPlanPage<T> extends StatefulWidget {
  const _FullscreenPlanPage({required this.view});

  final InteractivePlanView<T> view;

  @override
  State<_FullscreenPlanPage<T>> createState() => _FullscreenPlanPageState<T>();
}

class _FullscreenPlanPageState<T> extends State<_FullscreenPlanPage<T>> {
  @override
  void initState() {
    super.initState();
    SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  }

  @override
  void dispose() {
    // Safety guard: the app can never get stuck in landscape, even if
    // the route is popped by the system back button or a parent.
    SystemChrome.setPreferredOrientations(const [DeviceOrientation.portraitUp]);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.manual,
        overlays: SystemUiOverlay.values);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final view = widget.view;
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Stack(children: [
          Padding(
            padding: const EdgeInsets.all(8),
            child: InteractivePlanView<T>(
              plan: view.plan,
              image: view.image,
              zones: view.zones,
              childNoun: view.childNoun,
              onSwitchToList: view.onSwitchToList,
              selectedIndex: view.selectedIndex,
              onSelected: view.onSelected,
              focusSelectedZone: view.focusSelectedZone,
              onInspect: view.onInspect,
              openOnSecondTap: view.openOnSecondTap,
              isFullscreen: true,
              onFullscreen: () => Navigator.of(context).pop(),
              // Opening a child exits landscape first — the deeper
              // screens are portrait-optimised.
              onOpen: (v, z) {
                Navigator.of(context).pop();
                view.onOpen(v, z);
              },
              floatingFooter: (zone) => zone == null
                  ? const SizedBox.shrink()
                  : _ZoneCard<T>(
                      zone: zone,
                      childNoun: view.childNoun,
                      onOpen: () {
                        Navigator.of(context).pop();
                        view.onOpen(zone.value, zone);
                      },
                    ),
            ),
          ),
          const Positioned(
            top: 12,
            left: 12,
            child: _ExitLandscapePill(),
          ),
        ]),
      ),
    );
  }
}

/// Top-left "← Exit Landscape" pill — 48dp, high contrast.
class _ExitLandscapePill extends StatelessWidget {
  const _ExitLandscapePill();

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Back to Portrait',
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        elevation: 4,
        shadowColor: Colors.black38,
        child: InkWell(
          borderRadius: BorderRadius.circular(24),
          onTap: () => Navigator.of(context).pop(),
          child: const Padding(
            padding: EdgeInsets.symmetric(horizontal: 14, vertical: 11),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.arrow_back, size: 22, color: AppColors.ink),
              SizedBox(width: 6),
              Text('Back to Portrait',
                  style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: AppColors.ink)),
            ]),
          ),
        ),
      ),
    );
  }
}
