import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { injectClipboardCopy, type ClipboardCopyOptions } from './clipboard-copy';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

let hostCounter = 0;

function createHostComponent(options?: ClipboardCopyOptions) {
  const selector = `test-clipboard-copy-host-${++hostCounter}`;

  @Component({
    selector,
    template: '',
  })
  class TestClipboardCopyHostComponent {
    readonly clipboardCopy = injectClipboardCopy(options);
  }

  return TestBed.createComponent(TestClipboardCopyHostComponent);
}

describe('injectClipboardCopy', () => {
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as never);

    TestBed.configureTestingModule({
      providers: [
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    TestBed.resetTestingModule();
  });

  it('copies text, updates copied state, invokes onSuccess, announces, and resets after default 2000ms', async () => {
    const onSuccess = vi.fn();
    const fixture = createHostComponent();
    const { clipboardCopy } = fixture.componentInstance;

    const ok = await clipboardCopy.copy({
      text: 'const answer = 42;',
      successAnnouncement: 'Code copied to clipboard',
      onSuccess,
    });

    expect(ok).toBe(true);
    expect(writeTextMock).toHaveBeenCalledWith('const answer = 42;');
    expect(clipboardCopy.copied()).toBe(true);
    expect(clipboardCopy.copyFailed()).toBe(false);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(announceMock).toHaveBeenCalledWith('Code copied to clipboard');

    vi.advanceTimersByTime(1999);
    expect(clipboardCopy.copied()).toBe(true);

    vi.advanceTimersByTime(1);
    expect(clipboardCopy.copied()).toBe(false);
  });

  it('supports keyed state and reactive resetMs signal', async () => {
    const resetMs = signal(1200);
    const fixture = createHostComponent({ resetMs });
    const { clipboardCopy } = fixture.componentInstance;

    await clipboardCopy.copy({
      key: 'item-a',
      text: 'alpha',
    });

    expect(clipboardCopy.copied()).toBe(true);
    expect(clipboardCopy.copiedKey()).toBe('item-a');
    expect(clipboardCopy.failedKey()).toBeNull();

    vi.advanceTimersByTime(1200);
    expect(clipboardCopy.copied()).toBe(false);
    expect(clipboardCopy.copiedKey()).toBeNull();

    resetMs.set(500);
    await clipboardCopy.copy({
      key: 'item-b',
      text: 'beta',
    });
    expect(clipboardCopy.copiedKey()).toBe('item-b');

    vi.advanceTimersByTime(500);
    expect(clipboardCopy.copiedKey()).toBeNull();
  });

  it('forwards legacy: true to injectClipboard when configured', () => {
    createHostComponent({ legacy: true, resetMs: 1800 });
    expect(injectClipboard).toHaveBeenCalledWith({ legacy: true });
  });

  it('handles writeText returning false and rejecting, clears prior copied state, announces failure, and resets', async () => {
    writeTextMock
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('Permission denied'));

    const onSuccess = vi.fn();
    const fixture = createHostComponent({ resetMs: 1800 });
    const { clipboardCopy } = fixture.componentInstance;

    await clipboardCopy.copy({
      key: 'first',
      text: 'one',
      onSuccess,
    });
    expect(clipboardCopy.copied()).toBe(true);
    expect(clipboardCopy.copiedKey()).toBe('first');

    vi.advanceTimersByTime(500);
    const okFalse = await clipboardCopy.copy({
      key: 'second',
      text: 'two',
      failureAnnouncement: 'Copy failed',
      onSuccess,
    });

    expect(okFalse).toBe(false);
    expect(clipboardCopy.copied()).toBe(false);
    expect(clipboardCopy.copiedKey()).toBeNull();
    expect(clipboardCopy.copyFailed()).toBe(true);
    expect(clipboardCopy.failedKey()).toBe('second');
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(announceMock).toHaveBeenCalledWith('Copy failed');

    vi.advanceTimersByTime(1799);
    expect(clipboardCopy.copyFailed()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(clipboardCopy.copyFailed()).toBe(false);
    expect(clipboardCopy.failedKey()).toBeNull();

    const okReject = await clipboardCopy.copy({
      key: 'third',
      text: 'three',
      failureAnnouncement: 'Rejected copy',
    });
    expect(okReject).toBe(false);
    expect(clipboardCopy.copyFailed()).toBe(true);
    expect(clipboardCopy.failedKey()).toBe('third');
    expect(announceMock).toHaveBeenCalledWith('Rejected copy');
  });

  it('surfaces failure state, announces failure, and resets when clipboard.isSupported() is false in browser', async () => {
    vi.mocked(injectClipboard).mockReturnValue({
      isSupported: signal(false).asReadonly(),
      writeText: writeTextMock,
    } as never);

    const fixture = createHostComponent({ resetMs: 2000 });
    const { clipboardCopy } = fixture.componentInstance;

    const ok = await clipboardCopy.copy({
      key: 'unsupported-key',
      text: 'unsupported',
      successAnnouncement: 'Copied',
      failureAnnouncement: 'Failed',
    });

    expect(ok).toBe(false);
    expect(writeTextMock).not.toHaveBeenCalled();
    expect(clipboardCopy.copied()).toBe(false);
    expect(clipboardCopy.copyFailed()).toBe(true);
    expect(clipboardCopy.failedKey()).toBe('unsupported-key');
    expect(announceMock).toHaveBeenCalledWith('Failed');

    vi.advanceTimersByTime(2000);
    expect(clipboardCopy.copyFailed()).toBe(false);
    expect(clipboardCopy.failedKey()).toBeNull();
  });

  it('replaces pending reset timer on rapid re-copy without resetting early', async () => {
    const fixture = createHostComponent({ resetMs: 1800 });
    const { clipboardCopy } = fixture.componentInstance;

    await clipboardCopy.copy({ text: 'first' });
    vi.advanceTimersByTime(1200);

    await clipboardCopy.copy({ text: 'second' });
    vi.advanceTimersByTime(1000);
    expect(clipboardCopy.copied()).toBe(true);

    vi.advanceTimersByTime(800);
    expect(clipboardCopy.copied()).toBe(false);
  });

  it('clears state and pending timers when reset() is called explicitly', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const fixture = createHostComponent({ resetMs: 2000 });
    const { clipboardCopy } = fixture.componentInstance;

    await clipboardCopy.copy({ key: 'k1', text: 'hello' });
    expect(clipboardCopy.copied()).toBe(true);

    clearTimeoutSpy.mockClear();
    clipboardCopy.reset();

    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(clipboardCopy.copied()).toBe(false);
    expect(clipboardCopy.copiedKey()).toBeNull();
    expect(clipboardCopy.copyFailed()).toBe(false);
    expect(clipboardCopy.failedKey()).toBeNull();
  });

  it('guards against destroy during async write and clears pending timers on destroy', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    let resolveWrite!: (value: boolean) => void;
    writeTextMock.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveWrite = resolve;
        }),
    );

    const onSuccess = vi.fn();
    const fixture = createHostComponent({ resetMs: 2000 });
    const { clipboardCopy } = fixture.componentInstance;

    const pending = clipboardCopy.copy({
      key: 'pending',
      text: 'slow',
      successAnnouncement: 'Copied',
      onSuccess,
    });

    fixture.destroy();
    resolveWrite(true);
    const result = await pending;

    expect(result).toBe(false);
    expect(clipboardCopy.copied()).toBe(false);
    expect(clipboardCopy.copiedKey()).toBeNull();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(announceMock).not.toHaveBeenCalled();

    // Calling copy after destroy is a no-op
    writeTextMock.mockClear();
    const afterDestroy = await clipboardCopy.copy({ text: 'after' });
    expect(afterDestroy).toBe(false);
    expect(writeTextMock).not.toHaveBeenCalled();

    // Active copy timer is cleared on destroy
    writeTextMock.mockResolvedValueOnce(true);
    const fixture2 = createHostComponent({ resetMs: 2000 });
    await fixture2.componentInstance.clipboardCopy.copy({ text: 'active-copy' });
    clearTimeoutSpy.mockClear();
    fixture2.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // Active failure timer is cleared on destroy
    writeTextMock.mockResolvedValueOnce(false);
    const fixture3 = createHostComponent({ resetMs: 2000 });
    await fixture3.componentInstance.clipboardCopy.copy({ text: 'active-failure' });
    clearTimeoutSpy.mockClear();
    fixture3.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('reflects underlying injectClipboard copied signal on the first microtask while guarded by busy, error, and reset', async () => {
    const busy = signal(false);
    const error = signal<string | null>(null);
    const underlyingCopied = signal(false);
    let resolveNavWrite!: () => void;

    vi.mocked(injectClipboard).mockReturnValue({
      busy: busy.asReadonly(),
      error: error.asReadonly(),
      copied: underlyingCopied.asReadonly(),
      isSupported: signal(true).asReadonly(),
      writeText: vi.fn(async () => {
        busy.set(true);
        await new Promise<void>((resolve) => {
          resolveNavWrite = resolve;
        });
        error.set(null);
        underlyingCopied.set(true);
        busy.set(false);
        return true;
      }),
    } as never);

    const fixture = createHostComponent({ resetMs: 2000 });
    const { clipboardCopy } = fixture.componentInstance;

    const pending = clipboardCopy.copy({ text: 'https://example.com' });
    // Still in flight (busy === true): copied must remain false even if underlyingCopied were true
    expect(clipboardCopy.copied()).toBe(false);

    // Resolve inner write: after a single microtask, underlyingCopied is true and busy is false
    resolveNavWrite();
    await Promise.resolve();
    expect(clipboardCopy.copied()).toBe(true);

    // After copy() finishes, copiedKey takes over and stays true until resetMs elapses
    await pending;
    expect(clipboardCopy.copied()).toBe(true);

    // Explicit reset clears copied even while underlyingCopied is still true
    clipboardCopy.reset();
    expect(clipboardCopy.copied()).toBe(false);
  });
});
