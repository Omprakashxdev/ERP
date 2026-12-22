import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { issueRefreshToken, signAccessToken } from "@/lib/mobile/tokens";
import { apiError, apiOk, rateLimitLogin } from "@/lib/mobile/api";

/**
 * POST /api/mobile/v1/auth/auto-session
 * { deviceLabel? } → same payload as /auth/login.
 *
 * Reversible "no login screen" support: issues a real mobile session for
 * the single configured field account WITHOUT a password, but ONLY while
 * the deployment explicitly opts in via MOBILE_AUTO_LOGIN_EMAIL.
 *
 * Fail-closed by design — with the env unset/empty the route returns 404
 * and the app falls back to the normal LoginScreen, so turning login
 * back on is a one-line env change on the server (old APKs degrade
 * gracefully instead of breaking).
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimitLogin(req);
  if (limited) return limited;

  const email = process.env.MOBILE_AUTO_LOGIN_EMAIL?.trim();
  if (!email) {
    return apiError(404, "AUTO_LOGIN_DISABLED", "Direct login is disabled.");
  }

  const user = await prisma.user.findUnique({ where: { email } });
  // Uniform 404 — never reveal whether the configured account exists.
  if (!user || !user.isActive) {
    return apiError(404, "AUTO_LOGIN_DISABLED", "Direct login is disabled.");
  }

  // Optional metadata for the refresh-token audit row.
  let deviceLabel: string | undefined;
  try {
    const body = (await req.json()) as { deviceLabel?: unknown };
    if (typeof body?.deviceLabel === "string" && body.deviceLabel.trim()) {
      deviceLabel = body.deviceLabel.trim().slice(0, 80);
    }
  } catch {
    // Empty / non-JSON body is fine — deviceLabel is optional.
  }

  const [access, refresh] = await Promise.all([
    signAccessToken(user.id, user.role),
    issueRefreshToken(user.id, deviceLabel),
  ]);
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  return apiOk({
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
    tokenType: "Bearer",
    refreshToken: refresh.token,
    refreshTokenExpiresAt: refresh.record.expiresAt.toISOString(),
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
  });
}
