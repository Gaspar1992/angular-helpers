import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  DOCUMENT,
  EnvironmentInjector,
  PLATFORM_ID,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { injectClipboard } from './inject-clipboard';

describe('injectClipboard', () => {
  let mockClipboard: {
    writeText: ReturnType<typeof vi.fn>;
    readText: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockClipboard = {
      writeText: vi.fn().mockResolvedValue(undefined),
      readText: vi.fn().mockResolvedValue('copied text'),
    };

    vi.stubGlobal('navigator', {
      clipboard: mockClipboard,
    });
    vi.stubGlobal('isSecureContext', true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectClipboard()).toThrow(/injectClipboard/);
  });

  it('should detect support synchronously without waiting for a microtask', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectClipboard();
      expect(ref.isSupported()).toBe(true);
      expect(ref.copied()).toBe(false);
    });
  });

  it('should support writing and reading text in browser environment', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectClipboard();
      await new Promise((resolve) => queueMicrotask(resolve));

      expect(ref.isSupported()).toBe(true);

      const writeSuccess = await ref.writeText('hello');
      expect(writeSuccess).toBe(true);
      expect(ref.text()).toBe('hello');
      expect(ref.copied()).toBe(true);
      expect(ref.error()).toBeNull();

      const readVal = await ref.readText();
      expect(readVal).toBe('copied text');
      expect(ref.text()).toBe('copied text');
    });
  });

  it('should auto-reset copied after default 1500ms and support custom copiedDuring', async () => {
    vi.useFakeTimers();

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const defaultRef = injectClipboard();
      const customRef = injectClipboard({ copiedDuring: 300 });
      expect(defaultRef.copied()).toBe(false);

      await defaultRef.writeText('default duration');
      expect(defaultRef.copied()).toBe(true);

      vi.advanceTimersByTime(1499);
      expect(defaultRef.copied()).toBe(true);

      vi.advanceTimersByTime(1);
      expect(defaultRef.copied()).toBe(false);

      await customRef.writeText('custom duration');
      expect(customRef.copied()).toBe(true);

      vi.advanceTimersByTime(299);
      expect(customRef.copied()).toBe(true);

      vi.advanceTimersByTime(1);
      expect(customRef.copied()).toBe(false);
    });
  });

  it('should reset the copied timer on rapid re-copies so older timers do not clear copied early', async () => {
    vi.useFakeTimers();

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectClipboard({ copiedDuring: 1000 });

      await ref.writeText('first');
      expect(ref.copied()).toBe(true);

      vi.advanceTimersByTime(700);
      expect(ref.copied()).toBe(true);

      await ref.writeText('second');
      expect(ref.copied()).toBe(true);

      vi.advanceTimersByTime(400);
      expect(ref.copied()).toBe(true);

      vi.advanceTimersByTime(600);
      expect(ref.copied()).toBe(false);
    });
  });

  it('should clear pending reset timer on DestroyRef cleanup', async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const ref = injectClipboard({ injector: childInjector, copiedDuring: 1000 });

    await ref.writeText('before destroy');
    expect(ref.copied()).toBe(true);

    childInjector.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    vi.advanceTimersByTime(2000);
    expect(ref.copied()).toBe(true);
  });

  it('should handle write and read errors', async () => {
    mockClipboard.writeText.mockRejectedValue(new Error('Write denied'));
    mockClipboard.readText.mockRejectedValue(new Error('Read denied'));

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectClipboard();
      await new Promise((resolve) => queueMicrotask(resolve));

      const writeSuccess = await ref.writeText('hello');
      expect(writeSuccess).toBe(false);
      expect(ref.copied()).toBe(false);
      expect(ref.error()).toBe('Write denied');

      const readVal = await ref.readText();
      expect(readVal).toBeNull();
      expect(ref.error()).toBe('Read denied');
    });
  });

  it('should fall back to document.execCommand("copy") when legacy is true and navigator.clipboard is missing', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('isSecureContext', false);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(doc, 'execCommand', {
      value: execCommand,
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectClipboard({ legacy: true, copiedDuring: 500 });
      expect(ref.isSupported()).toBe(true);

      const success = await ref.writeText('legacy hello');
      expect(success).toBe(true);
      expect(execCommand).toHaveBeenCalledWith('copy');
      expect(ref.text()).toBe('legacy hello');
      expect(ref.copied()).toBe(true);
      expect(ref.error()).toBeNull();
      expect(doc.querySelector('textarea')).toBeNull();

      vi.advanceTimersByTime(500);
      expect(ref.copied()).toBe(false);

      const readVal = await ref.readText();
      expect(readVal).toBeNull();
      expect(ref.error()).toBe('Clipboard API not supported');
    });
  });

  it('should remove temporary textarea in finally block even if execCommand throws', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('isSecureContext', false);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    const execCommand = vi.fn().mockImplementation(() => {
      throw new Error('execCommand boom');
    });
    Object.defineProperty(doc, 'execCommand', {
      value: execCommand,
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectClipboard({ legacy: true });
      const success = await ref.writeText('should cleanup');
      expect(success).toBe(false);
      expect(ref.copied()).toBe(false);
      expect(ref.error()).toBe('execCommand boom');
      expect(doc.querySelector('textarea')).toBeNull();
    });
  });

  it('should return false when legacy execCommand returns false', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('isSecureContext', false);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    Object.defineProperty(doc, 'execCommand', {
      value: vi.fn().mockReturnValue(false),
      configurable: true,
      writable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectClipboard({ legacy: true });
      const success = await ref.writeText('fails');
      expect(success).toBe(false);
      expect(ref.copied()).toBe(false);
      expect(ref.error()).toBe('Legacy clipboard copy failed');
      expect(doc.querySelector('textarea')).toBeNull();
    });
  });

  it('should sync text on copy and cut events when read is true and clean up listeners on destroy', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const removeListenerSpy = vi.spyOn(doc, 'removeEventListener');

    const ref = injectClipboard({ injector: childInjector, read: true });

    mockClipboard.readText.mockResolvedValueOnce('from copy event');
    doc.dispatchEvent(new Event('copy'));
    await new Promise((resolve) => queueMicrotask(resolve));
    expect(ref.text()).toBe('from copy event');

    mockClipboard.readText.mockResolvedValueOnce('from cut event');
    doc.dispatchEvent(new Event('cut'));
    await new Promise((resolve) => queueMicrotask(resolve));
    expect(ref.text()).toBe('from cut event');

    childInjector.destroy();
    expect(removeListenerSpy).toHaveBeenCalledWith('copy', expect.any(Function));
    expect(removeListenerSpy).toHaveBeenCalledWith('cut', expect.any(Function));

    mockClipboard.readText.mockResolvedValueOnce('after destroy');
    doc.dispatchEvent(new Event('copy'));
    await new Promise((resolve) => queueMicrotask(resolve));
    expect(ref.text()).toBe('from cut event');
  });

  it('should fall back to document selection on copy event when navigator.clipboard is unavailable', () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('isSecureContext', false);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    vi.spyOn(doc, 'getSelection').mockReturnValue({
      toString: () => 'selected via legacy copy',
    } as Selection);

    TestBed.runInInjectionContext(() => {
      const ref = injectClipboard({ read: true, legacy: true });
      doc.dispatchEvent(new Event('copy'));
      expect(ref.text()).toBe('selected via legacy copy');
    });
  });

  it('should return error when unsupported on server platform even when legacy and read are true', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const doc = TestBed.inject(DOCUMENT);
    const addListenerSpy = vi.spyOn(doc, 'addEventListener');

    await TestBed.runInInjectionContext(async () => {
      const ref = injectClipboard({ legacy: true, read: true });
      expect(ref.isSupported()).toBe(false);
      expect(ref.copied()).toBe(false);
      expect(addListenerSpy).not.toHaveBeenCalled();

      const success = await ref.writeText('test');
      expect(success).toBe(false);
      expect(ref.copied()).toBe(false);
      expect(ref.error()).toBe('Clipboard API not supported');

      const read = await ref.readText();
      expect(read).toBeNull();
    });
  });
});
