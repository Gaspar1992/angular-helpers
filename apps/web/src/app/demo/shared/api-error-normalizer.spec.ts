import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeApiError,
  normalizePermissionState,
  queryApiPermission,
} from './api-error-normalizer';

describe('api-error-normalizer', () => {
  const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');

  afterEach(() => {
    if (originalPermissions) {
      Object.defineProperty(navigator, 'permissions', originalPermissions);
    } else {
      Reflect.deleteProperty(navigator, 'permissions');
    }
    vi.restoreAllMocks();
  });

  describe('normalizeApiError', () => {
    it('maps GeolocationPositionError codes 1, 2, and 3', () => {
      const denied = normalizeApiError({
        code: 1,
        PERMISSION_DENIED: 1,
        message: 'User denied Geolocation',
      });
      expect(denied.kind).toBe('permission-denied');
      expect(denied.isPermissionDenied).toBe(true);
      expect(denied.title).toBe('Location permission denied');
      expect(denied.recoveryHint).toContain('browser site settings');

      const unavailable = normalizeApiError({
        code: 2,
        POSITION_UNAVAILABLE: 2,
        message: '',
      });
      expect(unavailable.kind).toBe('unavailable');
      expect(unavailable.isPermissionDenied).toBe(false);
      expect(unavailable.title).toBe('Location unavailable');

      const timeout = normalizeApiError({
        code: 3,
        TIMEOUT: 3,
        message: 'Timeout expired',
      });
      expect(timeout.kind).toBe('timeout');
      expect(timeout.title).toBe('Location request timed out');
      expect(timeout.message).toBe('Timeout expired');
    });

    it('maps DOMException names into plain user messages and recovery hints', () => {
      const notAllowed = normalizeApiError(
        new DOMException('Permission denied', 'NotAllowedError'),
        'Camera',
      );
      expect(notAllowed.kind).toBe('permission-denied');
      expect(notAllowed.isPermissionDenied).toBe(true);
      expect(notAllowed.title).toBe('Camera permission denied');
      expect(notAllowed.recoveryHint).toContain('camera');

      const notFound = normalizeApiError(
        new DOMException('Requested device not found', 'NotFoundError'),
        'Media Recorder',
      );
      expect(notFound.kind).toBe('not-found');
      expect(notFound.title).toBe('No media device found');
      expect(notFound.recoveryHint).toContain('Connect a camera or microphone');

      const notReadable = normalizeApiError(new DOMException('', 'NotReadableError'));
      expect(notReadable.kind).toBe('unavailable');
      expect(notReadable.title).toBe('Device unavailable or in use');

      const overconstrained = normalizeApiError(new DOMException('', 'OverconstrainedError'));
      expect(overconstrained.kind).toBe('unavailable');
      expect(overconstrained.title).toBe('Device constraints not satisfied');

      const security = normalizeApiError(new DOMException('', 'SecurityError'), 'Clipboard');
      expect(security.kind).toBe('security');
      expect(security.title).toBe('Secure context required');

      const notSupported = normalizeApiError(
        new DOMException('', 'NotSupportedError'),
        'EyeDropper',
      );
      expect(notSupported.kind).toBe('not-supported');
      expect(notSupported.title).toBe('EyeDropper not supported');

      const abort = normalizeApiError(new DOMException('', 'AbortError'));
      expect(abort.kind).toBe('abort');
      expect(abort.title).toBe('Operation cancelled');

      const timeout = normalizeApiError(new DOMException('', 'TimeoutError'));
      expect(timeout.kind).toBe('timeout');

      const invalidState = normalizeApiError(new DOMException('', 'InvalidStateError'));
      expect(invalidState.kind).toBe('unavailable');

      const network = normalizeApiError(new DOMException('', 'NetworkError'));
      expect(network.kind).toBe('network');
    });

    it('maps generic Error messages, strings, and unknown values', () => {
      const permError = normalizeApiError(
        new Error('Clipboard read permission denied'),
        'Clipboard',
      );
      expect(permError.kind).toBe('permission-denied');
      expect(permError.isPermissionDenied).toBe(true);

      const netError = normalizeApiError(new Error('Failed to fetch stream'));
      expect(netError.kind).toBe('network');

      const genericError = normalizeApiError(new Error('Something broke'), 'Wake Lock');
      expect(genericError.kind).toBe('unknown');
      expect(genericError.title).toBe('Wake Lock failed');
      expect(genericError.message).toBe('Something broke');

      const stringError = normalizeApiError('Custom failure', 'Speech');
      expect(stringError.title).toBe('Speech failed');
      expect(stringError.message).toBe('Custom failure');

      const unknownError = normalizeApiError(null);
      expect(unknownError.kind).toBe('unknown');
      expect(unknownError.title).toBe('Operation failed');
    });
  });

  describe('normalizePermissionState', () => {
    it('normalizes granted, denied, prompt, default, and invalid states', () => {
      expect(normalizePermissionState('granted')).toBe('granted');
      expect(normalizePermissionState('denied')).toBe('denied');
      expect(normalizePermissionState('prompt')).toBe('prompt');
      expect(normalizePermissionState('default')).toBe('prompt');
      expect(normalizePermissionState('invalid')).toBeNull();
      expect(normalizePermissionState(null)).toBeNull();
    });
  });

  describe('queryApiPermission', () => {
    it('returns null when navigator.permissions is unavailable', async () => {
      Object.defineProperty(navigator, 'permissions', {
        value: undefined,
        configurable: true,
      });

      const handle = await queryApiPermission('geolocation');
      expect(handle).toBeNull();
    });

    it('returns null cleanly when the browser rejects an unsupported descriptor', async () => {
      Object.defineProperty(navigator, 'permissions', {
        value: {
          query: vi.fn().mockRejectedValue(new TypeError('Unsupported permission descriptor')),
        },
        configurable: true,
      });

      const handle = await queryApiPermission('clipboard-read');
      expect(handle).toBeNull();
    });

    it('returns initial state, subscribes to change events, and cleans up via removeEventListener', async () => {
      const listeners: Array<() => void> = [];
      const mockStatus = {
        state: 'prompt' as PermissionState,
        addEventListener: vi.fn((_event: string, cb: () => void) => {
          listeners.push(cb);
        }),
        removeEventListener: vi.fn(),
      };

      Object.defineProperty(navigator, 'permissions', {
        value: {
          query: vi.fn().mockResolvedValue(mockStatus),
        },
        configurable: true,
      });

      const onChange = vi.fn();
      const handle = await queryApiPermission('geolocation', onChange);

      expect(handle?.state).toBe('prompt');
      mockStatus.state = 'denied';
      listeners.forEach((cb) => cb());
      expect(onChange).toHaveBeenCalledWith('denied');

      handle?.cleanup();
      expect(mockStatus.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    });

    it('falls back to onchange property when addEventListener is unavailable', async () => {
      const mockStatus: { state: PermissionState; onchange: (() => void) | null } = {
        state: 'granted',
        onchange: null,
      };

      Object.defineProperty(navigator, 'permissions', {
        value: {
          query: vi.fn().mockResolvedValue(mockStatus),
        },
        configurable: true,
      });

      const onChange = vi.fn();
      const handle = await queryApiPermission('camera', onChange);

      expect(handle?.state).toBe('granted');
      mockStatus.state = 'denied';
      mockStatus.onchange?.();
      expect(onChange).toHaveBeenCalledWith('denied');

      handle?.cleanup();
      expect(mockStatus.onchange).toBeNull();
    });
  });
});
