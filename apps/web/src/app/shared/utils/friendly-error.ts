export type FriendlyErrorKind =
  | 'chunk-load'
  | 'not-allowed'
  | 'security'
  | 'dom'
  | 'type'
  | 'unknown';

export interface FriendlyError {
  readonly kind: FriendlyErrorKind;
  readonly title: string;
  readonly message: string;
  readonly technicalDetails: string | null;
}

const CHUNK_LOAD_PATTERN =
  /chunkloaderror|loading chunk|failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i;

function extractName(error: unknown): string {
  if (error instanceof Error) {
    return error.name || 'Error';
  }
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.name || 'DOMException';
  }
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return '';
}

function extractMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim();
  }
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.message.trim();
  }
  if (typeof error === 'string') {
    return error.trim();
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string') {
      return msg.trim();
    }
  }
  return '';
}

function formatTechnicalDetails(error: unknown, name: string, message: string): string | null {
  if (name && message) {
    return `${name}: ${message}`;
  }
  if (message) {
    return message;
  }
  if (name) {
    return name;
  }
  if (error === null || error === undefined) {
    return null;
  }
  if (typeof error === 'number' || typeof error === 'boolean' || typeof error === 'bigint') {
    return String(error);
  }
  try {
    const serialized = JSON.stringify(error);
    return serialized && serialized !== '{}' ? serialized : null;
  } catch {
    return String(error);
  }
}

/**
 * Converts common browser and runtime exceptions into plain-language user copy,
 * keeping raw technical details separate for optional collapsed inspection.
 */
export function mapFriendlyError(error: unknown): FriendlyError {
  const name = extractName(error);
  const message = extractMessage(error);
  const technicalDetails = formatTechnicalDetails(error, name, message);

  if (
    name === 'ChunkLoadError' ||
    CHUNK_LOAD_PATTERN.test(message) ||
    CHUNK_LOAD_PATTERN.test(name)
  ) {
    return {
      kind: 'chunk-load',
      title: 'Unable to load this section',
      message: 'A required script could not be downloaded. Check your connection and try again.',
      technicalDetails,
    };
  }

  if (name === 'NotAllowedError') {
    return {
      kind: 'not-allowed',
      title: 'Permission required',
      message:
        'Your browser blocked access to this feature. Allow the requested permission and try again.',
      technicalDetails,
    };
  }

  if (name === 'SecurityError') {
    return {
      kind: 'security',
      title: 'Blocked by browser security',
      message:
        'This browser feature requires a secure context (HTTPS) or additional site permissions.',
      technicalDetails,
    };
  }

  const isDomException =
    (typeof DOMException !== 'undefined' && error instanceof DOMException) ||
    name === 'DOMException';

  if (isDomException) {
    return {
      kind: 'dom',
      title: 'Browser feature unavailable',
      message:
        'This interactive feature is not supported or could not be accessed in your current browser environment.',
      technicalDetails,
    };
  }

  if (error instanceof TypeError || name === 'TypeError') {
    return {
      kind: 'type',
      title: 'Unexpected widget state',
      message:
        'This widget encountered unexpected data while updating. Try resetting it to recover.',
      technicalDetails,
    };
  }

  return {
    kind: 'unknown',
    title: 'Something went wrong',
    message:
      'This section ran into an unexpected problem. You can retry in place without reloading the page.',
    technicalDetails,
  };
}
