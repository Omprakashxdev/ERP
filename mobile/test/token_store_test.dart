import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saec_progress/core/auth/token_store.dart';
import 'package:saec_progress/core/models/models.dart';

import 'fake_secure_storage.dart';

const _user =
    MobileUser(id: 'u1', email: 'qa@saec.test', name: 'QA', role: 'STAFF');

void main() {
  test('read failure reports no session and wipes entries once', () async {
    final fake = FakeSecureStorage()..dead = true;
    final store = TokenStore(fake);
    expect(await store.hasSession, isFalse);
    expect(await store.accessToken, isNull);
    expect(await store.user, isNull);
    expect(fake.deleteAllCalls, 1);
  });

  test('invalidated keystore values are treated as signed out', () async {
    final fake = FakeSecureStorage();
    await fake.write(key: 'saec.access_token', value: 'stale');
    await fake.write(key: 'saec.refresh_token', value: 'stale');
    await fake.write(key: 'saec.user', value: jsonEncode(_user.toJson()));
    fake.dead = true;
    final store = TokenStore(fake);
    expect(await store.user, isNull);
    expect(await store.hasSession, isFalse);
  });

  test('clear() never throws on a dead keystore', () async {
    final fake = FakeSecureStorage()..dead = true;
    await TokenStore(fake).clear();
  });

  test('save() failure surfaces and wipes corrupted entries', () async {
    final fake = FakeSecureStorage()..dead = true;
    final store = TokenStore(fake);
    await expectLater(
      store.save(
        accessToken: 'a',
        accessTokenExpiresAt: '2099-01-01T00:00:00Z',
        refreshToken: 'r',
        user: _user,
      ),
      throwsA(isA<PlatformException>()),
    );
    expect(fake.deleteAllCalls, 1);
  });

  test('corrupt stored user JSON decodes to no session', () async {
    final fake = FakeSecureStorage();
    await fake.write(key: 'saec.user', value: '{not json');
    final store = TokenStore(fake);
    expect(await store.user, isNull);
  });
}
