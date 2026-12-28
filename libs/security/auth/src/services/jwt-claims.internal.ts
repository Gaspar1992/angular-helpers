import type { JwtStandardClaims } from './jwt.service';

/**
 * Evaluates whether decoded JWT claims are expired at `nowMs`.
 * Missing or non-numeric `exp` counts as expired (fail-secure).
 */
export function isClaimsExpired(
  claims: JwtStandardClaims | null | undefined,
  leewaySeconds = 0,
  nowMs = Date.now(),
): boolean {
  if (!claims || typeof claims.exp !== 'number') {
    return true;
  }
  return claims.exp * 1000 <= nowMs - leewaySeconds * 1000;
}

/**
 * Returns milliseconds until decoded JWT claims expire at `nowMs`.
 * Returns `0` when `exp` is missing or non-numeric, and negative when expired.
 */
export function claimsExpiresIn(
  claims: JwtStandardClaims | null | undefined,
  nowMs = Date.now(),
): number {
  if (!claims || typeof claims.exp !== 'number') {
    return 0;
  }
  return claims.exp * 1000 - nowMs;
}
