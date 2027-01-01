import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  DOCUMENT,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, vi, afterEach } from 'vitest';

import { injectFileDialog } from './inject-file-dialog';

function createMockFileList(files: File[]): FileList {
  const list: Record<number | string | symbol, unknown> = {
    length: files.length,
    item(index: number): File | null {
      return files[index] ?? null;
    },
    [Symbol.iterator]: function* () {
      for (const file of files) {
        yield file;
      }
    },
  };
  for (let i = 0; i < files.length; i++) {
    list[i] = files[i];
  }
  return list as unknown as FileList;
}

function setInputFiles(input: HTMLInputElement, files: FileList | null): void {
  Object.defineProperty(input, 'files', {
    value: files,
    configurable: true,
  });
}

describe('injectFileDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context without an explicit injector', () => {
    expect(() => injectFileDialog()).toThrow(/injectFileDialog/);
  });

  it('should work outside an injection context when an explicit injector is provided', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const input = document.createElement('input');
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});

    const dialog = injectFileDialog({ injector, input, accept: 'image/*' });
    dialog.open();

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(input.accept).toBe('image/*');
    expect(input.multiple).toBe(true);

    dialog.stop();
  });

  it('should create a detached <input type="file"> via DOCUMENT and apply options on open()', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    let createdInput: HTMLInputElement | null = null;
    const originalCreateElement = doc.createElement.bind(doc);
    vi.spyOn(doc, 'createElement').mockImplementation(((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'input') {
        createdInput = el as HTMLInputElement;
        vi.spyOn(createdInput, 'click').mockImplementation(() => {});
      }
      return el;
    }) as typeof doc.createElement);

    TestBed.runInInjectionContext(() => {
      const dialog = injectFileDialog({
        accept: '.pdf,.docx',
        multiple: false,
        capture: 'environment',
        directory: true,
      });

      expect(createdInput).not.toBeNull();
      expect(createdInput!.isConnected).toBe(false);
      expect(createdInput!.type).toBe('file');

      dialog.open();

      expect(createdInput!.click).toHaveBeenCalledTimes(1);
      expect(createdInput!.accept).toBe('.pdf,.docx');
      expect(createdInput!.multiple).toBe(false);
      expect(createdInput!.getAttribute('capture')).toBe('environment');
      expect(createdInput!.webkitdirectory).toBe(true);

      // Per-call localOptions override defaults without mutating defaults
      dialog.open({
        accept: 'image/png',
        multiple: true,
        capture: undefined,
        directory: false,
      });

      expect(createdInput!.click).toHaveBeenCalledTimes(2);
      expect(createdInput!.accept).toBe('image/png');
      expect(createdInput!.multiple).toBe(true);
      expect(createdInput!.hasAttribute('capture')).toBe(false);
      expect(createdInput!.webkitdirectory).toBe(false);

      // Subsequent open() restores original defaults
      dialog.open();
      expect(createdInput!.accept).toBe('.pdf,.docx');
      expect(createdInput!.multiple).toBe(false);
      expect(createdInput!.getAttribute('capture')).toBe('environment');
      expect(createdInput!.webkitdirectory).toBe(true);
    });
  });

  it('should update files() on change, invoke onChange listeners, and support unsubscribe', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const input = document.createElement('input');
    const file1 = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    const file2 = new File(['world'], 'world.txt', { type: 'text/plain' });

    TestBed.runInInjectionContext(() => {
      const dialog = injectFileDialog({ input });
      const listener = vi.fn();
      const unsubscribe = dialog.onChange(listener);

      expect(dialog.files()).toBeNull();

      const list1 = createMockFileList([file1]);
      setInputFiles(input, list1);
      input.dispatchEvent(new Event('change'));

      expect(dialog.files()).toBe(list1);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(list1);

      unsubscribe();

      const list2 = createMockFileList([file2]);
      setInputFiles(input, list2);
      input.dispatchEvent(new Event('change'));

      expect(dialog.files()).toBe(list2);
      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  it('should clear files() and input.value on reset() and support open({ reset: true })', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const input = document.createElement('input');
    vi.spyOn(input, 'click').mockImplementation(() => {});
    const file = new File(['data'], 'data.json', { type: 'application/json' });

    TestBed.runInInjectionContext(() => {
      const dialog = injectFileDialog({ input });
      const onChangeSpy = vi.fn();
      dialog.onChange(onChangeSpy);

      const list = createMockFileList([file]);
      setInputFiles(input, list);
      input.dispatchEvent(new Event('change'));
      expect(dialog.files()).toBe(list);
      expect(onChangeSpy).toHaveBeenCalledTimes(1);

      // Manual reset clears files and notifies onChange(null)
      dialog.reset();
      expect(dialog.files()).toBeNull();
      expect(input.value).toBe('');
      expect(onChangeSpy).toHaveBeenCalledTimes(2);
      expect(onChangeSpy).toHaveBeenLastCalledWith(null);

      // Resetting again when already empty does not spuriously emit onChange
      dialog.reset();
      expect(onChangeSpy).toHaveBeenCalledTimes(2);

      // open({ reset: true }) resets before clicking
      setInputFiles(input, list);
      input.dispatchEvent(new Event('change'));
      expect(dialog.files()).toBe(list);

      dialog.open({ reset: true });
      expect(dialog.files()).toBeNull();
      expect(input.click).toHaveBeenCalledTimes(1);
    });
  });

  it('should initialize files() from initialFiles (File[] and FileList)', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const file1 = new File(['a'], 'a.txt', { type: 'text/plain' });
    const file2 = new File(['b'], 'b.txt', { type: 'text/plain' });

    TestBed.runInInjectionContext(() => {
      const fromArray = injectFileDialog({ initialFiles: [file1, file2] });
      expect(fromArray.files()?.length).toBe(2);
      expect(fromArray.files()?.item(0)).toBe(file1);
      expect(fromArray.files()?.item(1)).toBe(file2);

      const existingList = createMockFileList([file1]);
      const fromFileList = injectFileDialog({ initialFiles: existingList });
      expect(fromFileList.files()).toBe(existingList);
    });
  });

  it('should invoke onCancel listeners on native cancel event and support unsubscribe', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const input = document.createElement('input');

    TestBed.runInInjectionContext(() => {
      const dialog = injectFileDialog({ input });
      const cancelSpy = vi.fn();
      const unsubscribe = dialog.onCancel(cancelSpy);

      input.dispatchEvent(new Event('cancel'));
      expect(cancelSpy).toHaveBeenCalledTimes(1);

      unsubscribe();
      input.dispatchEvent(new Event('cancel'));
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('should remove listeners and release input reference on stop() and DestroyRef destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const input = document.createElement('input');
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => {});
    const removeSpy = vi.spyOn(input, 'removeEventListener');
    const onChangeSpy = vi.fn();
    const onCancelSpy = vi.fn();

    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    let dialog!: ReturnType<typeof injectFileDialog>;

    runInInjectionContext(childInjector, () => {
      dialog = injectFileDialog({ input });
      dialog.onChange(onChangeSpy);
      dialog.onCancel(onCancelSpy);
    });

    childInjector.destroy();

    expect(removeSpy).toHaveBeenCalledWith('change', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('cancel', expect.any(Function));

    // After destroy, open/reset/events/registering new listeners are safe no-ops
    dialog.open();
    expect(clickSpy).not.toHaveBeenCalled();

    input.dispatchEvent(new Event('change'));
    input.dispatchEvent(new Event('cancel'));
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(onCancelSpy).not.toHaveBeenCalled();

    expect(() => dialog.reset()).not.toThrow();
    expect(() => dialog.stop()).not.toThrow();
    expect(() => dialog.onChange(() => {})()).not.toThrow();
    expect(() => dialog.onCancel(() => {})()).not.toThrow();
  });

  it('should be a safe no-op during SSR without touching DOM APIs', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    const createSpy = vi.spyOn(doc, 'createElement');
    const file = new File(['ssr'], 'ssr.txt', { type: 'text/plain' });

    TestBed.runInInjectionContext(() => {
      const dialog = injectFileDialog({ initialFiles: [file] });

      expect(createSpy).not.toHaveBeenCalled();
      expect(dialog.files()?.length).toBe(1);
      expect(dialog.files()?.item(0)).toBe(file);

      expect(() => dialog.open()).not.toThrow();
      expect(() => dialog.reset()).not.toThrow();
      expect(() => dialog.onChange(() => {})()).not.toThrow();
      expect(() => dialog.onCancel(() => {})()).not.toThrow();
      expect(() => dialog.stop()).not.toThrow();
    });
  });
});
