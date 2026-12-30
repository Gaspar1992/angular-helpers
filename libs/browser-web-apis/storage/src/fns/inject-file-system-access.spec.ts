import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WINDOW } from '@angular-helpers/core';
import { injectFileSystemAccess } from './inject-file-system-access';

describe('injectFileSystemAccess', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectFileSystemAccess()).toThrow(/injectFileSystemAccess/);
  });

  it('should open files, save files, open directories, and read file contents', async () => {
    const file = new File(['hello world'], 'greeting.txt', { type: 'text/plain' });
    const mockWritable = {
      write: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const mockDirHandle = {
      kind: 'directory',
      name: 'docs',
    } as unknown as FileSystemDirectoryHandle;

    const mockWindow = {
      showOpenFilePicker: vi.fn().mockResolvedValue([{ getFile: vi.fn().mockResolvedValue(file) }]),
      showSaveFilePicker: vi
        .fn()
        .mockResolvedValue({ createWritable: vi.fn().mockResolvedValue(mockWritable) }),
      showDirectoryPicker: vi.fn().mockResolvedValue(mockDirHandle),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const fs = injectFileSystemAccess();
      expect(fs.isSupported()).toBe(true);
      expect(fs.files()).toEqual([]);
      expect(fs.busy()).toBe(false);
      expect(fs.error()).toBeNull();

      const opened = await fs.openFile({ multiple: false });
      expect(opened).toEqual([file]);
      expect(fs.files()).toEqual([file]);
      expect(fs.busy()).toBe(false);

      const saved = await fs.saveFile('saved text', { suggestedName: 'out.txt' });
      expect(saved).toBe(true);
      expect(mockWritable.write).toHaveBeenCalledWith('saved text');
      expect(mockWritable.close).toHaveBeenCalled();

      const dir = await fs.openDirectory({ mode: 'read' });
      expect(dir).toBe(mockDirHandle);

      const mockFile = {
        text: vi.fn().mockResolvedValue('hello world'),
        arrayBuffer: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]).buffer),
      } as unknown as File;
      expect(await fs.readFileAsText(mockFile)).toBe('hello world');
      expect((await fs.readFileAsArrayBuffer(mockFile)).byteLength).toBe(3);
    });
  });

  it('should treat AbortError cancellations silently without setting error', async () => {
    const abortError = new DOMException('Cancelled', 'AbortError');
    const mockWindow = {
      showOpenFilePicker: vi.fn().mockRejectedValue(abortError),
      showSaveFilePicker: vi.fn().mockRejectedValue(abortError),
      showDirectoryPicker: vi.fn().mockRejectedValue(abortError),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const fs = injectFileSystemAccess();
      expect(await fs.openFile()).toEqual([]);
      expect(fs.error()).toBeNull();

      expect(await fs.saveFile('data')).toBe(false);
      expect(fs.error()).toBeNull();

      expect(await fs.openDirectory()).toBeNull();
      expect(fs.error()).toBeNull();
    });
  });

  it('should capture unexpected errors', async () => {
    const mockWindow = {
      showOpenFilePicker: vi.fn().mockRejectedValue(new Error('disk failure')),
      showSaveFilePicker: vi.fn().mockRejectedValue(new Error('save failure')),
      showDirectoryPicker: vi.fn().mockRejectedValue(new Error('dir failure')),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const fs = injectFileSystemAccess();
      expect(await fs.openFile()).toEqual([]);
      expect(fs.error()).toBe('disk failure');

      expect(await fs.saveFile('x')).toBe(false);
      expect(fs.error()).toBe('save failure');

      expect(await fs.openDirectory()).toBeNull();
      expect(fs.error()).toBe('dir failure');
    });
  });

  it('should be SSR-safe on server platform and support custom injector', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const fs = injectFileSystemAccess({ injector: child });
    expect(fs.isSupported()).toBe(false);
    expect(await fs.openFile()).toEqual([]);
    expect(fs.error()).toContain('not supported');
    expect(await fs.saveFile('x')).toBe(false);
    expect(await fs.openDirectory()).toBeNull();

    child.destroy();
  });
});
