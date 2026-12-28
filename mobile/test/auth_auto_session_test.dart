import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/auth/auth_controller.dart';
import 'package:saec_progress/core/auth/token_store.dart';
import 'package:saec_progress/core/models/models.dart';

import 'fake_secure_storage.dart';

class _FakeAdapter implements HttpClientAdapter {
  _FakeAdapter(this.serve);

  final Future<ResponseBody> Function(RequestOptions options) serve;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    await requestStream?.drain<void>();
    return serve(options);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(Map<String, dynamic> body, int status) =>
    ResponseBody.fromString(
      _encode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );

String _encode(Map<String, dynamic> body) {
  // tiny encoder — the test payloads contain no characters needing escape
  final entries = body.entries
      .map((e) => '"${e.key}":${_enc(e.value)}')
      .join(',');
  return '{$entries}';
}

String _enc(Object? v) {
  if (v == null) return 'null';
  if (v is Map) return _encode(v as Map<String, dynamic>);
  if (v is List) return '[${v.map(_enc).join(',')}]';
  if (v is bool || v is num) return '$v';
  return '"$v"';
}

const _sessionBody = {
  'accessToken': 'auto-access',
  'accessTokenExpiresAt': '2099-01-01T00:00:00Z',
  'tokenType': 'Bearer',
  'refreshToken': 'auto-refresh',
  'refreshTokenExpiresAt': '2099-01-02T00:00:00Z',
  'user': {
    'id': 'u-field',
    'email': 'field@saec.test',
    'name': 'Field Engineer',
    'role': 'STAFF',
  },
};

ProviderContainer _container(
  FakeSecureStorage storage,
  Future<ResponseBody> Function(RequestOptions) serve,
) {
  final dio = Dio(BaseOptions(baseUrl: 'http://test'));
  dio.httpClientAdapter = _FakeAdapter(serve);
  return ProviderContainer(overrides: [
    tokenStoreProvider.overrideWithValue(TokenStore(storage)),
    plainDioProvider.overrideWithValue(dio),
  ]);
}

Future<void> _settle(ProviderContainer c) async {
  for (var i = 0; i < 100; i++) {
    if (c.read(authControllerProvider) is! AuthUnknown) return;
    await Future<void>.delayed(const Duration(milliseconds: 10));
  }
}

void main() {
  group('AuthController — bypass login (kBypassLoginScreen)', () {
    test('fresh device mints a session via /auth/auto-session and is '
        'signed in without login()', () async {
      var autoCalls = 0;
      var loginCalls = 0;
      final storage = FakeSecureStorage();
      final c = _container(storage, (opts) async {
        if (opts.path.endsWith('/auth/auto-session')) {
          autoCalls++;
          return _json(_sessionBody, 200);
        }
        if (opts.path.endsWith('/auth/login')) loginCalls++;
        return _json(const {}, 404);
      });
      addTearDown(c.dispose);

      expect(c.read(authControllerProvider), isA<AuthUnknown>());
      await _settle(c);

      final state = c.read(authControllerProvider);
      expect(state, isA<AuthSignedIn>());
      expect((state as AuthSignedIn).user.email, 'field@saec.test');
      expect(autoCalls, 1);
      expect(loginCalls, 0);
      // Session persisted — next launch skips the network entirely.
      expect(await storage.read(key: 'saec.access_token'), 'auto-access');
      expect(await storage.read(key: 'saec.refresh_token'), 'auto-refresh');
    });

    test('server 404 AUTO_LOGIN_DISABLED falls back to signed out '
        '(LoginScreen)', () async {
      final storage = FakeSecureStorage();
      final c = _container(storage, (opts) async {
        if (opts.path.endsWith('/auth/auto-session')) {
          return _json(const {
            'error': {
              'code': 'AUTO_LOGIN_DISABLED',
              'message': 'Direct login is disabled.',
            }
          }, 404);
        }
        return _json(const {}, 404);
      });
      addTearDown(c.dispose);
      c.read(authControllerProvider); // trigger build → _restore

      await _settle(c);
      expect(c.read(authControllerProvider), isA<AuthSignedOut>());
    });

    test('network failure falls back to signed out instead of crashing',
        () async {
      final storage = FakeSecureStorage();
      final c = _container(storage, (opts) async {
        throw DioException(
          requestOptions: opts,
          type: DioExceptionType.connectionError,
          error: 'offline',
        );
      });
      addTearDown(c.dispose);
      c.read(authControllerProvider); // trigger build → _restore

      await _settle(c);
      expect(c.read(authControllerProvider), isA<AuthSignedOut>());
    });

    test('existing stored session signs in without calling auto-session',
        () async {
      var autoCalls = 0;
      final storage = FakeSecureStorage();
      const user = MobileUser(
          id: 'u1', email: 'qa@saec.test', name: 'QA', role: 'STAFF');
      await TokenStore(storage).save(
        accessToken: 'cached-access',
        accessTokenExpiresAt: '2099-01-01T00:00:00Z',
        refreshToken: 'cached-refresh',
        user: user,
      );
      final c = _container(storage, (opts) async {
        autoCalls++;
        return _json(const {}, 500);
      });
      addTearDown(c.dispose);
      c.read(authControllerProvider); // trigger build → _restore

      await _settle(c);
      expect(c.read(authControllerProvider), isA<AuthSignedIn>());
      expect(autoCalls, 0);
    });

    test('sessionExpired quietly re-mints a session instead of signing out',
        () async {
      var autoCalls = 0;
      final storage = FakeSecureStorage();
      const user = MobileUser(
          id: 'u1', email: 'qa@saec.test', name: 'QA', role: 'STAFF');
      await TokenStore(storage).save(
        accessToken: 'old-access',
        accessTokenExpiresAt: '2099-01-01T00:00:00Z',
        refreshToken: 'old-refresh',
        user: user,
      );
      final c = _container(storage, (opts) async {
        if (opts.path.endsWith('/auth/auto-session')) {
          autoCalls++;
          return _json(_sessionBody, 200);
        }
        return _json(const {}, 404);
      });
      addTearDown(c.dispose);
      c.read(authControllerProvider); // trigger build → _restore

      await _settle(c);
      expect(c.read(authControllerProvider), isA<AuthSignedIn>());

      await c.read(authControllerProvider.notifier).sessionExpired();
      expect(autoCalls, 1);
      final state = c.read(authControllerProvider);
      expect(state, isA<AuthSignedIn>());
      expect(await storage.read(key: 'saec.access_token'), 'auto-access');
    });
  });
}
