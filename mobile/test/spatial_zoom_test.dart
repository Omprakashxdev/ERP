import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:saec_progress/core/models/models.dart';
import 'package:saec_progress/core/motion/app_motion.dart';

GoRouter _router() => GoRouter(
      initialLocation: '/',
      routes: [
        GoRoute(
          path: '/',
          builder: (context, _) => Scaffold(
            body: Center(
              child: TextButton(
                onPressed: () => context.push(
                  '/child',
                  extra: const HierarchyContext(focal: Offset(0.25, -0.5)),
                ),
                child: const Text('drill down'),
              ),
            ),
          ),
        ),
        GoRoute(
          path: '/child',
          pageBuilder: (context, state) => spatialZoomPage<void>(
            state: state,
            child: const Scaffold(body: Center(child: Text('CHILD PAGE'))),
          ),
        ),
      ],
    );

Widget _app(GoRouter router, {bool reduced = false}) => MaterialApp.router(
      routerConfig: router,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(disableAnimations: reduced),
        child: child ?? const SizedBox.shrink(),
      ),
    );

void main() {
  testWidgets('spatialZoomPage scale-fades from the tapped focal point',
      (tester) async {
    final router = _router();
    await tester.pumpWidget(_app(router));
    await tester.pumpAndSettle();

    await tester.tap(find.text('drill down'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 40));

    // Mid-transition: the incoming page is scaling/fading in, anchored
    // at the focal point carried in HierarchyContext.
    final scales =
        tester.widgetList<ScaleTransition>(find.byType(ScaleTransition));
    expect(
        scales.any((s) => s.alignment == const Alignment(0.25, -0.5)), isTrue);

    await tester.pumpAndSettle();
    expect(find.text('CHILD PAGE'), findsOneWidget);

    // Back navigation pops cleanly to the parent view.
    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('drill down'), findsOneWidget);
    expect(find.text('CHILD PAGE'), findsNothing);
  });

  testWidgets('disableAnimations renders the child instantly — no tween',
      (tester) async {
    final router = _router();
    await tester.pumpWidget(_app(router, reduced: true));
    await tester.pumpAndSettle();

    await tester.tap(find.text('drill down'));
    await tester.pumpAndSettle();

    expect(find.text('CHILD PAGE'), findsOneWidget);
    // Reduced motion → transitionsBuilder returned the bare child, so
    // no scale tween anchored at the tap focal point exists.
    final scales =
        tester.widgetList<ScaleTransition>(find.byType(ScaleTransition));
    expect(
        scales.any((s) => s.alignment == const Alignment(0.25, -0.5)), isFalse);

    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('drill down'), findsOneWidget);
  });
}
