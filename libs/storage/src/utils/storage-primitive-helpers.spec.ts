import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DestroyRef, Injector, PLATFORM_ID, signal } from '@angular/core';
import { InMemoryStorageTransport } from '@angular-helpers/storage/transports';
import type { StorageTransport } from '../services/storage-transport';
import { STORAGE_LOGGER, STORAGE_TRANSPORT, type StorageLogger } from '../tokens/storage.tokens';
import { StorageSerializers } from './storage-serializers';
import {
  bindCrossTabSync,
  createGenerationGuardedWriter,
  resolveStorageContext,
} from './storage-primitive-helpers';

describe('storage-primitive-helpers', () => {
  let mockTransport: StorageTransport & { onChange?: ReturnType<typeof vi.fn> };
  let mockLogger: StorageLogger;

  beforeEach(() => {
    mockTransport = {
      read: vi.fn().mockResolvedValue(undefined),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      onChange: vi.fn().mockReturnValue(vi.fn()),
    };
    mockLogger = {
      warn: vi.fn(),
      error: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: STORAGE_TRANSPORT, useValue: mockTransport },
        { provide: STORAGE_LOGGER, useValue: mockLogger },
      ],
    });
  });

  describe('resolveStorageContext', () => {
    it('should strip injector, merge defaults, build transport options, and resolve browser context', () => {
      const injector = TestBed.inject(Injector);

      TestBed.runInInjectionContext(() => {
        const ctx = resolveStorageContext({
          injector,
          prefix: 'app',
          mergeDefaults: true,
          removeOnNull: true,
        });

        expect('injector' in ctx.resolvedOptions).toBe(false);
        expect(ctx.resolvedOptions).toEqual({
          storageType: 'local',
          serializer: 'json',
          prefix: 'app',
          mergeDefaults: true,
          removeOnNull: true,
        });
        expect(ctx.transportOptions).toEqual({
          storageType: 'local',
          serializer: 'json',
          prefix: 'app',
        });
        expect(ctx.isBrowser).toBe(true);
        expect(ctx.isServer).toBe(false);
        expect(ctx.crossTabEnabled).toBe(true);
        expect(ctx.transport).toBe(mockTransport);
        expect(ctx.logger).toBe(mockLogger);
      });
    });

    it('should forward custom transport override and ssrInMemory fallback on server', () => {
      const customTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue(undefined),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.runInInjectionContext(() => {
        const ctx = resolveStorageContext(
          { storageType: 'session' },
          { transport: customTransport, ssrInMemory: true },
        );
        expect(ctx.transport).toBe(customTransport);
        expect(ctx.crossTabEnabled).toBe(true);

        const optedOut = resolveStorageContext(
          { storageType: 'session', crossTabSync: false },
          { transport: customTransport, ssrInMemory: true },
        );
        expect(optedOut.crossTabEnabled).toBe(false);
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: STORAGE_TRANSPORT, useValue: mockTransport },
        ],
      });

      TestBed.runInInjectionContext(() => {
        const ctx = resolveStorageContext(
          { storageType: 'local' },
          { transport: customTransport, ssrInMemory: true },
        );
        expect(ctx.isBrowser).toBe(false);
        expect(ctx.isServer).toBe(true);
        expect(ctx.crossTabEnabled).toBe(false);
        expect(ctx.transport).toBeInstanceOf(InMemoryStorageTransport);
      });
    });
  });

  describe('bindCrossTabSync', () => {
    it('should no-op when crossTabEnabled is false or transport.onChange is absent', () => {
      TestBed.runInInjectionContext(() => {
        bindCrossTabSync(
          {
            crossTabEnabled: false,
            transport: mockTransport,
            resolvedOptions: { storageType: 'local', serializer: 'json' },
            transportOptions: { storageType: 'local', serializer: 'json' },
          },
          {
            key: 'k',
            defaultValue: 'd',
            onValue: vi.fn(),
            onDrift: vi.fn(),
          },
        );

        bindCrossTabSync(
          {
            crossTabEnabled: true,
            transport: {
              read: vi.fn(),
              write: vi.fn(),
              delete: vi.fn(),
            },
            resolvedOptions: { storageType: 'local', serializer: 'json' },
            transportOptions: { storageType: 'local', serializer: 'json' },
          },
          {
            key: 'k',
            defaultValue: 'd',
            onValue: vi.fn(),
            onDrift: vi.fn(),
          },
        );

        expect(mockTransport.onChange).not.toHaveBeenCalled();
      });
    });

    it('should subscribe static keys with DestroyRef cleanup and invoke onValue and onDrift', () => {
      let handler: ((val: unknown) => void) | undefined;
      const unsub = vi.fn();
      mockTransport.onChange = vi.fn().mockImplementation((_k, cb) => {
        handler = cb;
        return unsub;
      });
      const onValue = vi.fn();
      const onDrift = vi.fn();

      TestBed.runInInjectionContext(() => {
        const destroyRef = TestBed.inject(DestroyRef);
        const onDestroySpy = vi.spyOn(destroyRef, 'onDestroy');

        bindCrossTabSync(
          {
            crossTabEnabled: true,
            transport: mockTransport,
            resolvedOptions: {
              storageType: 'local',
              serializer: 'json',
              mergeDefaults: true,
              validator: (v): v is { name: string; count: number } =>
                typeof v === 'object' && v !== null && typeof (v as any).name === 'string',
            },
            transportOptions: { storageType: 'local', serializer: 'json' },
          },
          {
            key: 'app:item',
            defaultValue: { name: 'default', count: 0 },
            onValue,
            onDrift,
          },
        );

        expect(mockTransport.onChange).toHaveBeenCalledWith('app:item', expect.any(Function), {
          storageType: 'local',
          serializer: 'json',
        });
        expect(onDestroySpy).toHaveBeenCalledTimes(1);

        handler?.({ name: 'updated' });
        expect(onValue).toHaveBeenLastCalledWith(
          { name: 'updated', count: 0 },
          { value: { name: 'updated', count: 0 }, valid: true, deleted: false },
        );
        expect(onDrift).not.toHaveBeenCalled();

        handler?.('invalid-payload');
        expect(onDrift).toHaveBeenCalledWith('app:item');
        expect(onValue).toHaveBeenLastCalledWith(
          { name: 'default', count: 0 },
          { value: { name: 'default', count: 0 }, valid: false, deleted: false },
        );

        handler?.(undefined);
        expect(onValue).toHaveBeenLastCalledWith(
          { name: 'default', count: 0 },
          { value: { name: 'default', count: 0 }, valid: true, deleted: true },
        );

        for (const call of onDestroySpy.mock.calls) {
          call[0]();
        }
        expect(unsub).toHaveBeenCalledTimes(1);
      });
    });

    it('should re-subscribe reactive keys via effect and run onCleanup teardown', () => {
      const unsubA = vi.fn();
      const unsubB = vi.fn();
      const handlers = new Map<string, (val: unknown) => void>();
      mockTransport.onChange = vi.fn().mockImplementation((k: string, cb) => {
        handlers.set(k, cb);
        return k === 'key-a' ? unsubA : unsubB;
      });

      const activeKey = signal('key-a');
      const onValue = vi.fn();

      TestBed.runInInjectionContext(() => {
        bindCrossTabSync(
          {
            crossTabEnabled: true,
            transport: mockTransport,
            resolvedOptions: { storageType: 'local', serializer: 'json' },
            transportOptions: { storageType: 'local', serializer: 'json' },
          },
          {
            key: () => activeKey(),
            defaultValue: 'init',
            onValue,
            onDrift: vi.fn(),
          },
        );
      });

      TestBed.tick();
      expect(mockTransport.onChange).toHaveBeenCalledWith('key-a', expect.any(Function), {
        storageType: 'local',
        serializer: 'json',
      });

      handlers.get('key-a')?.('from-a');
      expect(onValue).toHaveBeenLastCalledWith('from-a', {
        value: 'from-a',
        valid: true,
        deleted: false,
      });

      activeKey.set('key-b');
      TestBed.tick();
      expect(unsubA).toHaveBeenCalledTimes(1);
      expect(mockTransport.onChange).toHaveBeenCalledWith('key-b', expect.any(Function), {
        storageType: 'local',
        serializer: 'json',
      });
    });
  });

  describe('createGenerationGuardedWriter', () => {
    it('should track generations, encode inline serializer values, and guard write/delete errors', async () => {
      const errorSignal = signal<Error | null>(null);
      const writer = createGenerationGuardedWriter<Date | undefined>(
        'testPrimitive',
        {
          transport: mockTransport,
          resolvedOptions: { storageType: 'local', serializer: StorageSerializers.date },
          transportOptions: { storageType: 'local', serializer: 'json' },
          logger: mockLogger,
        },
        errorSignal,
      );

      const gen1 = writer.nextGeneration();
      expect(writer.isCurrentGeneration(gen1)).toBe(true);

      const date = new Date('2026-08-15T10:00:00.000Z');
      writer.persist('ts', date, gen1);
      expect(mockTransport.write).toHaveBeenCalledWith('ts', date.toISOString(), {
        storageType: 'local',
        serializer: 'json',
      });

      writer.persist('ts', undefined, gen1);
      expect(mockTransport.write).toHaveBeenCalledWith('ts', undefined, {
        storageType: 'local',
        serializer: 'json',
      });

      // Stale write failure must be logged but not overwrite errorSignal
      let rejectStale!: (err: unknown) => void;
      mockTransport.write = vi.fn().mockImplementation(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectStale = reject;
          }),
      );
      const gen2 = writer.nextGeneration();
      expect(writer.isCurrentGeneration(gen1)).toBe(false);
      expect(writer.isCurrentGeneration(gen2)).toBe(true);
      writer.persist('ts', date, gen2);
      const gen3 = writer.nextGeneration();
      rejectStale('stale-error');
      await new Promise((r) => setTimeout(r, 0));
      expect(mockLogger.error).toHaveBeenCalledWith(
        '[testPrimitive] Error writing key: ts',
        'stale-error',
      );
      expect(errorSignal()).toBeNull();

      // Current delete failure normalizes non-Error and updates errorSignal
      mockTransport.delete = vi.fn().mockRejectedValue('delete-failed');
      await writer.deleteKey('ts', gen3);
      expect(mockLogger.error).toHaveBeenCalledWith(
        '[testPrimitive] Error deleting key: ts',
        'delete-failed',
      );
      expect(errorSignal()).toBeInstanceOf(Error);
      expect(errorSignal()?.message).toBe('delete-failed');

      // Current write failure with Error instance preserves the Error
      const writeErr = new Error('disk full');
      mockTransport.write = vi.fn().mockRejectedValue(writeErr);
      const gen4 = writer.nextGeneration();
      writer.persist('ts', date, gen4);
      await new Promise((r) => setTimeout(r, 0));
      expect(errorSignal()).toBe(writeErr);
    });
  });
});
