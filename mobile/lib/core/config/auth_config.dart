/// Reversible "no login screen" switch.
///
/// While true, app startup silently fetches a session via
/// `POST /api/mobile/v1/auth/auto-session` (which the server only honours
/// while `MOBILE_AUTO_LOGIN_EMAIL` is configured there) and lands on the
/// Sites list — LoginScreen is never shown. The full password login flow
/// stays in the codebase; if the server later disables auto-session
/// (404), the app falls back to LoginScreen automatically.
///
/// Re-enable the login UI instantly by building with:
///   flutter build apk --dart-define=BYPASS_LOGIN=false
const bool kBypassLoginScreen =
    bool.fromEnvironment('BYPASS_LOGIN', defaultValue: true);
