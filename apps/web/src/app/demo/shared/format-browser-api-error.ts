export type DemoFeedbackKind = 'error' | 'info';

export interface DemoActionFeedback {
  readonly kind: DemoFeedbackKind;
  readonly message: string;
  readonly guidance?: string;
}

export interface BrowserApiErrorOptions {
  readonly feature: string;
  readonly recoveryHint?: string;
}

interface GeolocationErrorLike {
  readonly code: number;
  readonly name?: string;
  readonly PERMISSION_DENIED?: number;
}

interface SpeechSynthesisErrorLike {
  readonly error: string;
}

interface EventErrorLike {
  readonly type: string;
  readonly target?: unknown;
}

function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isGeolocationPositionError(error: unknown): error is GeolocationErrorLike {
  if (!isObject(error) || typeof error['code'] !== 'number') {
    return false;
  }
  const code = error['code'];
  if (code !== 1 && code !== 2 && code !== 3) {
    return false;
  }
  const name = error['name'];
  return (
    'PERMISSION_DENIED' in error ||
    typeof name !== 'string' ||
    name === '' ||
    name === 'GeolocationPositionError'
  );
}

function isSpeechSynthesisError(error: unknown): error is SpeechSynthesisErrorLike {
  return isObject(error) && typeof error['error'] === 'string' && error['error'].length > 0;
}

function isStreamEventError(error: unknown): error is EventErrorLike {
  if (typeof Event !== 'undefined' && error instanceof Event) {
    return true;
  }
  return isObject(error) && error['type'] === 'error' && 'target' in error;
}

function getErrorName(error: unknown): string | null {
  if (isObject(error) && typeof error['name'] === 'string') {
    return error['name'];
  }
  return null;
}

export function formatBrowserApiError(
  error: unknown,
  options: BrowserApiErrorOptions,
): DemoActionFeedback {
  const { feature, recoveryHint } = options;
  const featureLabel = capitalize(feature);

  if (isGeolocationPositionError(error)) {
    switch (error.code) {
      case 1:
        return {
          kind: 'error',
          message: 'Location access was denied.',
          guidance:
            recoveryHint ??
            'Allow location permission for this site in your browser settings and try again.',
        };
      case 2:
        return {
          kind: 'error',
          message: 'Your current location is unavailable.',
          guidance:
            recoveryHint ??
            'Check that device location services and network connectivity are enabled, then retry.',
        };
      default:
        return {
          kind: 'error',
          message: 'Location request timed out.',
          guidance: recoveryHint ?? 'Move to an area with better signal or try again.',
        };
    }
  }

  if (isSpeechSynthesisError(error)) {
    if (error.error === 'canceled' || error.error === 'interrupted') {
      return {
        kind: 'info',
        message: 'Speech playback was interrupted.',
        guidance: recoveryHint ?? 'Click Speak Text to play it again.',
      };
    }
    if (error.error === 'not-allowed') {
      return {
        kind: 'error',
        message: 'Speech playback was blocked by the browser.',
        guidance: recoveryHint ?? 'Interact with the page and click Speak Text again.',
      };
    }
    return {
      kind: 'error',
      message: 'Speech synthesis could not play the text.',
      guidance:
        recoveryHint ?? 'Choose another voice or check your system audio settings and try again.',
    };
  }

  const name = getErrorName(error);
  switch (name) {
    case 'AbortError':
      return {
        kind: 'info',
        message: `${featureLabel} was cancelled.`,
        guidance: recoveryHint ?? 'You can try again whenever you are ready.',
      };
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return {
        kind: 'error',
        message: `Permission for ${feature} was denied.`,
        guidance:
          recoveryHint ??
          `Allow ${feature} access in your browser site settings, trigger it with a click, and try again.`,
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return {
        kind: 'error',
        message: `No compatible device was found for ${feature}.`,
        guidance: recoveryHint ?? 'Connect or enable the required hardware and try again.',
      };
    case 'NotSupportedError':
      return {
        kind: 'error',
        message: `${featureLabel} is not supported in this browser or context.`,
        guidance:
          recoveryHint ??
          'Try a supported browser (such as Chrome or Edge) or enter fullscreen mode if required.',
      };
    case 'SecurityError':
      return {
        kind: 'error',
        message: `${featureLabel} was blocked by browser security restrictions.`,
        guidance:
          recoveryHint ??
          'Open this page over HTTPS (or localhost) and make sure this tab is active and focused.',
      };
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        kind: 'error',
        message: `Could not access the ${feature} hardware.`,
        guidance: recoveryHint ?? 'Close other applications using the device and try again.',
      };
    case 'InvalidStateError':
      return {
        kind: 'error',
        message: `${featureLabel} cannot run in the current page state.`,
        guidance: recoveryHint ?? 'Keep this tab visible and active, then try again.',
      };
    default:
      break;
  }

  if (isStreamEventError(error)) {
    return {
      kind: 'error',
      message: `The ${feature} connection failed or was interrupted.`,
      guidance:
        recoveryHint ??
        'Check your network connection or server availability and try reconnecting.',
    };
  }

  return {
    kind: 'error',
    message: `Unable to complete ${feature}.`,
    guidance:
      recoveryHint ??
      'Check browser permissions, HTTPS context, or device availability and try again.',
  };
}
