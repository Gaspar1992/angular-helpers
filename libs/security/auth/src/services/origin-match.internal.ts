import { DOCUMENT, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export function isHttpProtocol(protocol: string): boolean {
  return protocol === 'http:' || protocol === 'https:';
}

export function normalizeAllowedOrigins(origins?: readonly string[]): ReadonlySet<string> {
  const normalized = new Set<string>();
  if (!origins) return normalized;

  for (const entry of origins) {
    try {
      const parsed = new URL(entry);
      if (isHttpProtocol(parsed.protocol)) {
        normalized.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin entries.
    }
  }

  return normalized;
}

export function resolveCurrentOrigin(): string | null {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId) || typeof window === 'undefined') {
    return null;
  }

  const doc = inject(DOCUMENT, { optional: true });
  const rawOrigin = doc ? doc.location?.origin : window.location?.origin;
  if (!rawOrigin || rawOrigin === 'null') {
    return null;
  }

  try {
    const parsed = new URL(rawOrigin);
    return isHttpProtocol(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function isOriginAllowed(
  requestUrl: string,
  currentOrigin: string,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  try {
    const resolved = new URL(requestUrl, currentOrigin);
    if (!isHttpProtocol(resolved.protocol)) {
      return false;
    }
    return resolved.origin === currentOrigin || allowedOrigins.has(resolved.origin);
  } catch {
    return false;
  }
}
