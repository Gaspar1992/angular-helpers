export type ApiErrorKind =
  | 'permission-denied'
  | 'not-found'
  | 'not-supported'
  | 'security'
  | 'abort'
  | 'timeout'
  | 'unavailable'
  | 'network'
  | 'unknown';

export type ApiPermissionState = 'granted' | 'prompt' | 'denied';

export interface NormalizedApiError {
  readonly kind: ApiErrorKind;
  readonly title: string;
  readonly message: string;
  readonly recoveryHint: string;
  readonly isPermissionDenied: boolean;
}

export interface ApiPermissionHandle {
  readonly state: ApiPermissionState;
  readonly cleanup: () => void;
}

interface GeolocationErrorLike {
  readonly code: number;
  readonly message?: string;
}

interface NamedErrorLike {
  readonly name: string;
  readonly message?: string;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isGeolocationPositionError(error: unknown): error is GeolocationErrorLike {
  if (!isObjectRecord(error)) {
    return false;
  }
  const code = error['code'];
  if (typeof code !== 'number' || (code !== 1 && code !== 2 && code !== 3)) {
    return false;
  }
  return (
    'PERMISSION_DENIED' in error ||
    'POSITION_UNAVAILABLE' in error ||
    'TIMEOUT' in error ||
    (!('name' in error) && typeof error['message'] === 'string')
  );
}

function hasErrorName(error: unknown): error is NamedErrorLike {
  return isObjectRecord(error) && typeof error['name'] === 'string';
}

function formatApiPrefix(apiName?: string): string {
  return apiName ? `${apiName} ` : '';
}

function formatApiLower(apiName?: string): string {
  return apiName ? apiName.toLowerCase() : 'this feature';
}

export function normalizeApiError(error: unknown, apiName?: string): NormalizedApiError {
  if (isGeolocationPositionError(error)) {
    const rawMessage =
      typeof error.message === 'string' && error.message.trim() ? error.message.trim() : '';
    switch (error.code) {
      case 1:
        return {
          kind: 'permission-denied',
          title: 'Location permission denied',
          message: rawMessage || 'Browser blocked access to your location.',
          recoveryHint: 'Re-enable location access in your browser site settings, then try again.',
          isPermissionDenied: true,
        };
      case 2:
        return {
          kind: 'unavailable',
          title: 'Location unavailable',
          message: rawMessage || 'The device could not determine its current position.',
          recoveryHint:
            'Check that device location services are enabled and you have a GPS or network signal, then retry.',
          isPermissionDenied: false,
        };
      case 3:
        return {
          kind: 'timeout',
          title: 'Location request timed out',
          message: rawMessage || 'Timed out waiting for a location fix.',
          recoveryHint:
            'The browser took too long to determine your position. Move to an area with better signal and retry.',
          isPermissionDenied: false,
        };
    }
  }

  if (hasErrorName(error)) {
    const name = error.name;
    const rawMessage =
      typeof error.message === 'string' && error.message.trim() ? error.message.trim() : '';

    switch (name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return {
          kind: 'permission-denied',
          title: `${formatApiPrefix(apiName)}permission denied`.replace(/^./, (c) =>
            c.toUpperCase(),
          ),
          message: rawMessage || `Permission to use ${formatApiLower(apiName)} was denied.`,
          recoveryHint: `Re-enable ${formatApiLower(apiName)} access in your browser site settings, then try again.`,
          isPermissionDenied: true,
        };
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return {
          kind: 'not-found',
          title: 'No media device found',
          message: rawMessage || 'No compatible camera or microphone was detected on this device.',
          recoveryHint:
            'Connect a camera or microphone and ensure no other application is blocking it, then retry.',
          isPermissionDenied: false,
        };
      case 'NotReadableError':
      case 'TrackStartError':
        return {
          kind: 'unavailable',
          title: 'Device unavailable or in use',
          message: rawMessage || 'The browser could not read from the selected hardware device.',
          recoveryHint: 'Close other applications using the device and click Retry.',
          isPermissionDenied: false,
        };
      case 'OverconstrainedError':
      case 'ConstraintNotSatisfiedError':
        return {
          kind: 'unavailable',
          title: 'Device constraints not satisfied',
          message: rawMessage || 'The selected device does not support the requested constraints.',
          recoveryHint: 'Choose another device or reset the demo and try again.',
          isPermissionDenied: false,
        };
      case 'SecurityError':
        return {
          kind: 'security',
          title: 'Secure context required',
          message: rawMessage || `${apiName || 'This API'} requires HTTPS or a user gesture.`,
          recoveryHint:
            'Open this demo over HTTPS (or localhost) and trigger the action directly from a click.',
          isPermissionDenied: false,
        };
      case 'NotSupportedError':
        return {
          kind: 'not-supported',
          title: `${apiName || 'Feature'} not supported`,
          message: rawMessage || 'This browser or device does not support the requested operation.',
          recoveryHint: 'Check the MDN compatibility link for supported browsers and requirements.',
          isPermissionDenied: false,
        };
      case 'AbortError':
        return {
          kind: 'abort',
          title: 'Operation cancelled',
          message: rawMessage || 'The request was cancelled before completing.',
          recoveryHint: 'Trigger the action again whenever you are ready to retry.',
          isPermissionDenied: false,
        };
      case 'TimeoutError':
        return {
          kind: 'timeout',
          title: 'Request timed out',
          message: rawMessage || 'The operation took too long to complete.',
          recoveryHint: 'Check your connection or device availability and click Retry.',
          isPermissionDenied: false,
        };
      case 'InvalidStateError':
        return {
          kind: 'unavailable',
          title: 'Invalid operation state',
          message: rawMessage || 'The API is not in a valid state for this action.',
          recoveryHint: 'Reset the demo state and try the action again.',
          isPermissionDenied: false,
        };
      case 'NetworkError':
        return {
          kind: 'network',
          title: 'Network connection error',
          message: rawMessage || 'Failed to establish a network connection.',
          recoveryHint: 'Verify your network connection and firewall settings, then retry.',
          isPermissionDenied: false,
        };
    }

    if (rawMessage) {
      const lower = rawMessage.toLowerCase();
      if (
        lower.includes('permission') ||
        lower.includes('denied') ||
        lower.includes('not allowed')
      ) {
        return {
          kind: 'permission-denied',
          title: `${formatApiPrefix(apiName)}permission denied`.replace(/^./, (c) =>
            c.toUpperCase(),
          ),
          message: rawMessage,
          recoveryHint: `Re-enable ${formatApiLower(apiName)} access in your browser site settings, then try again.`,
          isPermissionDenied: true,
        };
      }
      if (
        lower.includes('network') ||
        lower.includes('connection') ||
        lower.includes('failed to fetch')
      ) {
        return {
          kind: 'network',
          title: 'Connection error',
          message: rawMessage,
          recoveryHint: 'Check your network connection and try again.',
          isPermissionDenied: false,
        };
      }
      return {
        kind: 'unknown',
        title: `${apiName || 'Operation'} failed`,
        message: rawMessage,
        recoveryHint: 'Check browser permissions or device settings, then retry or reset.',
        isPermissionDenied: false,
      };
    }
  }

  if (typeof error === 'string' && error.trim()) {
    return {
      kind: 'unknown',
      title: `${apiName || 'Operation'} failed`,
      message: error.trim(),
      recoveryHint: 'Check browser permissions or device settings, then retry or reset.',
      isPermissionDenied: false,
    };
  }

  return {
    kind: 'unknown',
    title: `${apiName || 'Operation'} failed`,
    message: 'An unexpected browser error occurred.',
    recoveryHint: 'Check browser permissions or device settings, then retry or reset.',
    isPermissionDenied: false,
  };
}

export function normalizePermissionState(
  state: PermissionState | NotificationPermission | string | null | undefined,
): ApiPermissionState | null {
  if (state === 'granted') return 'granted';
  if (state === 'denied') return 'denied';
  if (state === 'prompt' || state === 'default') return 'prompt';
  return null;
}

export async function queryApiPermission(
  permissionName: string,
  onChange?: (state: ApiPermissionState) => void,
): Promise<ApiPermissionHandle | null> {
  if (
    typeof navigator === 'undefined' ||
    !('permissions' in navigator) ||
    typeof navigator.permissions?.query !== 'function'
  ) {
    return null;
  }

  try {
    const status = await navigator.permissions.query({
      name: permissionName as PermissionName,
    });
    const initial = normalizePermissionState(status.state);
    if (!initial) {
      return null;
    }

    const listener = (): void => {
      const next = normalizePermissionState(status.state);
      if (next && onChange) {
        onChange(next);
      }
    };

    if (typeof status.addEventListener === 'function') {
      status.addEventListener('change', listener);
      return {
        state: initial,
        cleanup: () => status.removeEventListener('change', listener),
      };
    }

    status.onchange = listener;
    return {
      state: initial,
      cleanup: () => {
        if (status.onchange === listener) {
          status.onchange = null;
        }
      },
    };
  } catch {
    return null;
  }
}
