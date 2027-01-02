const STORAGE_ENVELOPE_MARKER = '__ah_storage_envelope__';

function matchesQuotaMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  if (
    normalized.includes('quotaexceedederror') ||
    normalized.includes('ns_error_dom_quota_reached')
  ) {
    return true;
  }
  return normalized.includes('quota') && normalized.includes('exceeded');
}

/**
 * Normalizes `QuotaExceededError` variants across Chromium, Firefox, Safari/WebKit,
 * DOMException constructors, and serialized Web Worker error messages.
 */
export function isQuotaExceededError(error: unknown, depth = 0): boolean {
  if (error === null || error === undefined || depth > 3) {
    return false;
  }

  if (typeof error === 'string') {
    return matchesQuotaMessage(error);
  }

  if (typeof error !== 'object') {
    return false;
  }

  const candidate = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
    cause?: unknown;
  };

  if (candidate.name === 'QuotaExceededError' || candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return true;
  }

  // Legacy DOMException codes: 22 (QUOTA_EXCEEDED_ERR), 1014 (NS_ERROR_DOM_QUOTA_REACHED)
  if (candidate.code === 22 || candidate.code === 1014) {
    return true;
  }

  if (typeof candidate.message === 'string' && matchesQuotaMessage(candidate.message)) {
    return true;
  }

  if (candidate.cause !== undefined && candidate.cause !== error) {
    return isQuotaExceededError(candidate.cause, depth + 1);
  }

  return false;
}

/**
 * Returns `true` when `value` is a codec `StorageEnvelope` whose `expiresAt` timestamp has passed.
 */
export function isExpiredStorageEnvelope(value: unknown, now = Date.now()): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record[STORAGE_ENVELOPE_MARKER] === 1 &&
    typeof record['expiresAt'] === 'number' &&
    now >= record['expiresAt']
  );
}
