import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { injectStorageSignal } from './inject-storage-signal';
import { provideStorage } from '../providers';
import { withWorker } from '../features';
import { StorageTransport } from '../services/storage-transport';
import { STORAGE_TRANSPORT } from '../tokens/storage.tokens';

describe('injectStorageSignal drift validation', () => {
  let mockTransport: StorageTransport;

  beforeEach(() => {
    mockTransport = {
      read: vi.fn().mockResolvedValue(undefined),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
    });
  });

  it('should accept valid data according to the schema validator', async () => {
    const validData = { id: 42, role: 'admin' };
    mockTransport.read = vi.fn().mockResolvedValue(validData);

    const validator = (data: any): data is typeof validData => {
      return typeof data === 'object' && data !== null && 'id' in data && 'role' in data;
    };

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal(
        'session-user',
        { id: 0, role: 'guest' },
        {
          storageType: 'local',
          serializer: 'json',
          validator,
        },
      );

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sig()).toEqual(validData);
      expect(sig.error()).toBeNull();
      expect(mockTransport.write).not.toHaveBeenCalled();
    });
  });

  it('should reject invalid data, fallback to default, set error, and run auto-repair write', async () => {
    // Bad data structure (e.g. from an older version of the app)
    const oldCorruptData = { legacyId: 'old-123' };
    mockTransport.read = vi.fn().mockResolvedValue(oldCorruptData);

    interface UserSession {
      id: number;
      role: string;
    }

    const defaultSession: UserSession = { id: 0, role: 'guest' };

    const validator = (data: any): data is UserSession => {
      return typeof data === 'object' && data !== null && 'id' in data && 'role' in data;
    };

    await TestBed.runInInjectionContext(async () => {
      const opts = {
        storageType: 'local',
        serializer: 'json',
        validator,
      } as const;

      const sig = injectStorageSignal('session-user', defaultSession, opts);

      await new Promise((resolve) => setTimeout(resolve, 0));

      // Assert that it fell back to the defaultSession
      expect(sig()).toEqual(defaultSession);

      // Assert that the drift error was set
      expect(sig.error()).not.toBeNull();
      expect(sig.error()?.message).toContain('Schema drift detected');

      // Assert that auto-repair write was triggered with the default session
      expect(mockTransport.write).toHaveBeenCalledWith('session-user', defaultSession, opts);
    });
  });
});

describe('injectStorageSignal worker cross-tab delete and nullable sync', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('resets a non-nullable validated signal to defaultValue with null error on worker delete change event', async () => {
    interface Profile {
      id: number;
      name: string;
    }

    const defaultProfile: Profile = { id: 0, name: 'Anonymous' };
    const storedProfile: Profile = { id: 7, name: 'Ada' };
    const isProfile = (value: unknown): value is Profile =>
      typeof value === 'object' &&
      value !== null &&
      typeof (value as Profile).id === 'number' &&
      typeof (value as Profile).name === 'string';

    const mockWorker = {
      postMessage: vi.fn((msg: { requestId: string; type: string }) => {
        mockWorker.onmessage?.({
          data: {
            type: 'response',
            requestId: msg.requestId,
            payload: msg.type === 'read' ? storedProfile : undefined,
          },
        } as MessageEvent);
      }),
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null as ((event: ErrorEvent) => void) | null,
      terminate: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideStorage(withWorker(() => mockWorker as unknown as Worker))],
    });

    await TestBed.runInInjectionContext(async () => {
      const profile = injectStorageSignal<Profile>('worker-profile', defaultProfile, {
        storageType: 'indexeddb',
        crossTabSync: true,
        validator: isProfile,
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(profile()).toEqual(storedProfile);
      expect(profile.error()).toBeNull();

      // Simulate worker BroadcastChannel forwarding a delete event ({ payload: undefined })
      mockWorker.onmessage?.({
        data: { type: 'change', key: 'worker-profile', payload: undefined },
      } as MessageEvent);

      expect(profile()).toEqual(defaultProfile);
      expect(profile.error()).toBeNull();
    });
  });

  it('preserves null as a valid synced value for nullable signals written through the worker', async () => {
    const isNullableNote = (value: unknown): value is string | null =>
      value === null || typeof value === 'string';

    const mockWorker = {
      postMessage: vi.fn((msg: { requestId: string; type: string }) => {
        mockWorker.onmessage?.({
          data: {
            type: 'response',
            requestId: msg.requestId,
            payload: msg.type === 'read' ? 'initial-note' : undefined,
          },
        } as MessageEvent);
      }),
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null as ((event: ErrorEvent) => void) | null,
      terminate: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideStorage(withWorker(() => mockWorker as unknown as Worker))],
    });

    await TestBed.runInInjectionContext(async () => {
      const note = injectStorageSignal<string | null>('worker-nullable-note', 'default-note', {
        storageType: 'indexeddb',
        crossTabSync: true,
        validator: isNullableNote,
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(note()).toBe('initial-note');

      // Writing null through the worker persists null without triggering deletion reset
      note.set(null);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(note()).toBeNull();
      expect(
        mockWorker.postMessage.mock.calls.some(
          ([msg]) =>
            msg.type === 'write' && msg.key === 'worker-nullable-note' && msg.payload === null,
        ),
      ).toBe(true);

      // Receiving cross-tab null update keeps null instead of resetting to 'default-note'
      note.set('tab-local-note');
      mockWorker.onmessage?.({
        data: { type: 'change', key: 'worker-nullable-note', payload: null },
      } as MessageEvent);

      expect(note()).toBeNull();
      expect(note.error()).toBeNull();
    });
  });
});
