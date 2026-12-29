import { TestBed, ComponentFixture } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { CodeBlockComponent } from './code-block.component';

describe('CodeBlockComponent', () => {
  let writeTextMock: ReturnType<typeof vi.fn>;
  let originalClipboard: Clipboard | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    writeTextMock = vi.fn().mockResolvedValue(undefined);
    originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
    });
  });

  const createFixture = (platformId: string = 'browser'): ComponentFixture<CodeBlockComponent> => {
    TestBed.configureTestingModule({
      imports: [CodeBlockComponent],
      providers: [{ provide: PLATFORM_ID, useValue: platformId }],
    });
    const fixture = TestBed.createComponent(CodeBlockComponent);
    fixture.componentRef.setInput('code', 'const x: number = 42;');
    return fixture;
  };

  it('should render code, normalize language aliases, and format display language', () => {
    const fixture = createFixture('browser');
    fixture.componentRef.setInput('language', 'ts');
    fixture.componentRef.setInput('filename', 'demo.ts');
    fixture.detectChanges();

    const cmp = fixture.componentInstance as any;
    expect(cmp.normalizedLanguage()).toBe('typescript');
    expect(cmp.displayLanguage()).toBe('TypeScript');
    expect(fixture.nativeElement.querySelector('.filename-badge').textContent).toBe('demo.ts');

    fixture.componentRef.setInput('language', 'js');
    fixture.detectChanges();
    expect(cmp.normalizedLanguage()).toBe('javascript');
    expect(cmp.displayLanguage()).toBe('JavaScript');

    fixture.componentRef.setInput('language', 'bash');
    fixture.detectChanges();
    expect(cmp.normalizedLanguage()).toBe('bash');
    expect(cmp.displayLanguage()).toBe('Bash');

    fixture.componentRef.setInput('language', 'plaintext');
    fixture.detectChanges();
    expect(cmp.normalizedLanguage()).toBe('plaintext');
    expect(cmp.displayLanguage()).toBe('Plaintext');
    expect(fixture.nativeElement.querySelector('code').textContent).toContain(
      'const x: number = 42;',
    );
  });

  it('should copy code to clipboard, update aria-label with Copied!, announce via LiveAnnouncerService, and reset copied state after timeout', async () => {
    const fixture = createFixture('browser');
    fixture.componentRef.setInput('language', 'ts');
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy TypeScript code');

    const cmp = fixture.componentInstance as any;
    expect(cmp.copied()).toBe(false);

    await cmp.copy();
    fixture.detectChanges();
    expect(writeTextMock).toHaveBeenCalledWith('const x: number = 42;');
    expect(cmp.copied()).toBe(true);
    expect(copyBtn.getAttribute('aria-label')).toBe('Copied! TypeScript code');

    vi.advanceTimersByTime(60);
    const liveEl = document.querySelector('[data-live-announcer]');
    expect(liveEl?.textContent).toBe('TypeScript code copied to clipboard');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(cmp.copied()).toBe(false);
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy TypeScript code');
  });

  it('should show Copy failed, clear prior copied state, announce failure, and reset after 2000ms when clipboard write rejects', async () => {
    const fixture = createFixture('browser');
    fixture.componentRef.setInput('language', 'ts');
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    const cmp = fixture.componentInstance as any;

    // First copy succeeds
    await cmp.copy();
    fixture.detectChanges();
    expect(cmp.copied()).toBe(true);
    expect(copyBtn.textContent?.trim()).toBe('Copied!');

    // Second copy rejects while copied timer is still active
    vi.advanceTimersByTime(500);
    writeTextMock.mockRejectedValueOnce(new Error('Permission denied'));
    await cmp.copy();
    fixture.detectChanges();

    expect(cmp.copied()).toBe(false);
    expect(cmp.copyFailed()).toBe(true);
    expect(copyBtn.classList.contains('copy-failed')).toBe(true);
    expect(copyBtn.textContent?.trim()).toBe('Copy failed');
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy failed for TypeScript code');

    vi.advanceTimersByTime(60);
    const liveEl = document.querySelector('[data-live-announcer]');
    expect(liveEl?.textContent).toBe('Failed to copy TypeScript code to clipboard');

    // Original copied timer expires at 1500ms without hiding failure early
    vi.advanceTimersByTime(1500);
    fixture.detectChanges();
    expect(cmp.copyFailed()).toBe(true);

    // Failure resets after full 2000ms from failed copy
    vi.advanceTimersByTime(500);
    fixture.detectChanges();
    expect(cmp.copyFailed()).toBe(false);
    expect(copyBtn.classList.contains('copy-failed')).toBe(false);
    expect(copyBtn.textContent?.trim()).toBe('Copy');
  });

  it('should not write to clipboard or schedule timers on server platform', async () => {
    const fixture = createFixture('server');
    fixture.detectChanges();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    expect(writeTextMock).not.toHaveBeenCalled();
    expect(cmp.copied()).toBe(false);
    expect(cmp.copyFailed()).toBe(false);
    expect(setTimeoutSpy).not.toHaveBeenCalled();

    const codeEl: HTMLElement = fixture.nativeElement.querySelector('code');
    expect(codeEl.textContent).toBe('const x: number = 42;');
  });

  it('should fall back to document.execCommand("copy") when navigator.clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    const execCommandMock = vi.fn().mockReturnValue(true);
    const originalExecCommand = document.execCommand;
    Object.defineProperty(document, 'execCommand', {
      value: execCommandMock,
      configurable: true,
      writable: true,
    });

    try {
      const fixture = createFixture('browser');
      fixture.componentRef.setInput('language', 'ts');
      fixture.detectChanges();

      const cmp = fixture.componentInstance as any;
      await cmp.copy();
      fixture.detectChanges();

      expect(execCommandMock).toHaveBeenCalledWith('copy');
      expect(cmp.copied()).toBe(true);
      expect(cmp.copyFailed()).toBe(false);

      vi.advanceTimersByTime(2000);
      fixture.detectChanges();
      expect(cmp.copied()).toBe(false);
    } finally {
      Object.defineProperty(document, 'execCommand', {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
    }
  });

  it('should show failure feedback when navigator.clipboard and execCommand are unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    const fixture = createFixture('browser');
    fixture.detectChanges();

    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    fixture.detectChanges();
    expect(cmp.copied()).toBe(false);
    expect(cmp.copyFailed()).toBe(true);

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(cmp.copyFailed()).toBe(false);
  });

  it('should cancel pending timers on rapid clicks and destroy', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const fixture = createFixture('browser');
    fixture.detectChanges();

    const cmp = fixture.componentInstance as any;

    await cmp.copy();
    expect(cmp.copied()).toBe(true);

    // Rapid second click extends copied duration
    vi.advanceTimersByTime(1500);
    await cmp.copy();
    vi.advanceTimersByTime(1000);
    expect(cmp.copied()).toBe(true);

    // Destroy clears pending copied timer cleanly
    clearTimeoutSpy.mockClear();
    fixture.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // Failure timer also cleans up on destroy
    TestBed.resetTestingModule();
    writeTextMock.mockRejectedValueOnce(new Error('Denied'));
    const fixture2 = createFixture('browser');
    fixture2.detectChanges();
    const cmp2 = fixture2.componentInstance as any;
    await cmp2.copy();
    expect(cmp2.copyFailed()).toBe(true);
    clearTimeoutSpy.mockClear();
    fixture2.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('should hide Open in StackBlitz button by default and show it when showStackBlitz is true', () => {
    const fixture = createFixture('browser');
    fixture.componentRef.setInput('language', 'ts');
    fixture.componentRef.setInput('filename', 'usage.example.ts');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.stackblitz-btn')).toBeNull();

    fixture.componentRef.setInput('showStackBlitz', true);
    fixture.detectChanges();

    const sbBtn = fixture.nativeElement.querySelector(
      '.stackblitz-btn',
    ) as HTMLButtonElement | null;
    expect(sbBtn).toBeTruthy();
    expect(sbBtn?.textContent?.trim()).toContain('Open in StackBlitz');
    expect(sbBtn?.getAttribute('aria-label')).toBe('Open usage.example.ts in StackBlitz');

    fixture.componentRef.setInput('stackBlitzLabel', 'Open in StackBlitz: injectPlatform');
    fixture.detectChanges();
    expect(sbBtn?.getAttribute('aria-label')).toBe('Open in StackBlitz: injectPlatform');
  });

  it('should emit stackBlitzClick when Open in StackBlitz button is clicked', () => {
    const fixture = createFixture('browser');
    fixture.componentRef.setInput('showStackBlitz', true);
    fixture.detectChanges();

    const clickSpy = vi.fn();
    fixture.componentInstance.stackBlitzClick.subscribe(clickSpy);

    const sbBtn = fixture.nativeElement.querySelector('.stackblitz-btn') as HTMLButtonElement;
    sbBtn.click();

    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
