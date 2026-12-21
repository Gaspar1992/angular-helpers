import { describe, expect, it } from 'vitest';
import { formatBrowserApiError } from './format-browser-api-error';

describe('formatBrowserApiError', () => {
  it('maps DOMException names into plain-language messages with guidance', () => {
    const notAllowed = formatBrowserApiError(
      new DOMException('Permission denied', 'NotAllowedError'),
      { feature: 'camera' },
    );
    expect(notAllowed.kind).toBe('error');
    expect(notAllowed.message).toBe('Permission for camera was denied.');
    expect(notAllowed.guidance).toContain('Allow camera access');

    const notFound = formatBrowserApiError(new DOMException('No device', 'NotFoundError'), {
      feature: 'camera',
    });
    expect(notFound.kind).toBe('error');
    expect(notFound.message).toBe('No compatible device was found for camera.');
    expect(notFound.guidance).toContain('hardware');

    const notSupported = formatBrowserApiError(
      new DOMException('Not supported', 'NotSupportedError'),
      { feature: 'screen orientation lock' },
    );
    expect(notSupported.kind).toBe('error');
    expect(notSupported.message).toBe(
      'Screen orientation lock is not supported in this browser or context.',
    );

    const security = formatBrowserApiError(new DOMException('Insecure', 'SecurityError'), {
      feature: 'clipboard write',
    });
    expect(security.kind).toBe('error');
    expect(security.message).toBe('Clipboard write was blocked by browser security restrictions.');
    expect(security.guidance).toContain('HTTPS');

    const notReadable = formatBrowserApiError(new DOMException('Busy', 'NotReadableError'), {
      feature: 'camera',
    });
    expect(notReadable.kind).toBe('error');
    expect(notReadable.message).toBe('Could not access the camera hardware.');

    const invalidState = formatBrowserApiError(new DOMException('Hidden', 'InvalidStateError'), {
      feature: 'screen wake lock',
    });
    expect(invalidState.kind).toBe('error');
    expect(invalidState.message).toBe('Screen wake lock cannot run in the current page state.');
  });

  it('maps AbortError to a quiet info status note instead of an error alert', () => {
    const result = formatBrowserApiError(new DOMException('The user aborted', 'AbortError'), {
      feature: 'color picker',
    });

    expect(result.kind).toBe('info');
    expect(result.message).toBe('Color picker was cancelled.');
    expect(result.guidance).toBe('You can try again whenever you are ready.');
  });

  it('maps GeolocationPositionError codes 1, 2, and 3', () => {
    const denied = formatBrowserApiError(
      { code: 1, PERMISSION_DENIED: 1, message: 'User denied Geolocation' },
      { feature: 'location' },
    );
    expect(denied.kind).toBe('error');
    expect(denied.message).toBe('Location access was denied.');
    expect(denied.guidance).toContain('Allow location permission');

    const unavailable = formatBrowserApiError({ code: 2 }, { feature: 'location' });
    expect(unavailable.kind).toBe('error');
    expect(unavailable.message).toBe('Your current location is unavailable.');

    const timeout = formatBrowserApiError(
      { code: 3, name: 'GeolocationPositionError' },
      { feature: 'location' },
    );
    expect(timeout.kind).toBe('error');
    expect(timeout.message).toBe('Location request timed out.');
  });

  it('maps SpeechSynthesisErrorEvent errors', () => {
    const canceled = formatBrowserApiError({ error: 'canceled' }, { feature: 'speech synthesis' });
    expect(canceled.kind).toBe('info');
    expect(canceled.message).toBe('Speech playback was interrupted.');

    const blocked = formatBrowserApiError(
      { error: 'not-allowed' },
      { feature: 'speech synthesis' },
    );
    expect(blocked.kind).toBe('error');
    expect(blocked.message).toBe('Speech playback was blocked by the browser.');

    const audioBusy = formatBrowserApiError(
      { error: 'audio-busy' },
      { feature: 'speech synthesis' },
    );
    expect(audioBusy.kind).toBe('error');
    expect(audioBusy.message).toBe('Speech synthesis could not play the text.');
  });

  it('maps stream Event errors and respects custom recoveryHint', () => {
    const eventResult = formatBrowserApiError(new Event('error'), {
      feature: 'Server-Sent Events stream',
      recoveryHint: 'Reconnect when the server is reachable.',
    });
    expect(eventResult.kind).toBe('error');
    expect(eventResult.message).toBe(
      'The Server-Sent Events stream connection failed or was interrupted.',
    );
    expect(eventResult.guidance).toBe('Reconnect when the server is reachable.');

    const plainEvent = formatBrowserApiError(
      { type: 'error', target: {} },
      { feature: 'event stream' },
    );
    expect(plainEvent.kind).toBe('error');
    expect(plainEvent.message).toBe('The event stream connection failed or was interrupted.');
  });

  it('falls back to plain language without leaking raw stack traces or internal jargon', () => {
    const err = new TypeError('Cannot read properties of undefined (reading getUserMedia)');
    err.stack = 'TypeError: internal\n    at CameraDemoComponent.start (camera.ts:150:12)';

    const result = formatBrowserApiError(err, { feature: 'camera' });
    expect(result.kind).toBe('error');
    expect(result.message).toBe('Unable to complete camera.');
    expect(result.message).not.toContain('TypeError');
    expect(result.message).not.toContain('getUserMedia');
    expect(result.guidance).not.toContain('camera.ts');

    const primitive = formatBrowserApiError('raw failure', { feature: '' });
    expect(primitive.kind).toBe('error');
    expect(primitive.guidance).toContain('try again');
  });
});
