import { TestBed, ComponentFixture } from '@angular/core/testing';
import { PLATFORM_ID, TransferState, makeStateKey } from '@angular/core';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { CodeBlockComponent } from './code-block.component';
import { highlightCodeSync } from './code-highlighter-engine';
import {
  CODE_HIGHLIGHTER_LOADER,
  SERVER_CODE_HIGHLIGHTER,
  createCodeHighlightKey,
} from './code-highlighter.service';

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
    fixture.componentRef.setInput('language', 'ts');
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    fixture.detectChanges();
    expect(cmp.copied()).toBe(false);
    expect(cmp.copyFailed()).toBe(true);
    expect(copyBtn.classList.contains('copy-failed')).toBe(true);
    expect(copyBtn.textContent?.trim()).toBe('Copy failed');

    vi.advanceTimersByTime(60);
    const liveEl = document.querySelector('[data-live-announcer]');
    expect(liveEl?.textContent).toBe('Failed to copy TypeScript code to clipboard');

    vi.advanceTimersByTime(1940);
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

  it('should render highlighted HTML on the server and store it in TransferState', () => {
    const loaderSpy = vi.fn();
    TestBed.configureTestingModule({
      imports: [CodeBlockComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: SERVER_CODE_HIGHLIGHTER, useValue: highlightCodeSync },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const fixture = TestBed.createComponent(CodeBlockComponent);
    const code = 'const count: number = 7;';
    fixture.componentRef.setInput('code', code);
    fixture.componentRef.setInput('language', 'ts');
    fixture.detectChanges();

    const codeEl = fixture.nativeElement.querySelector('code') as HTMLElement;
    expect(codeEl.className).toContain('hljs');
    expect(codeEl.className).toContain('language-typescript');
    expect(codeEl.innerHTML).toContain('hljs-keyword');
    expect(loaderSpy).not.toHaveBeenCalled();

    const transferState = TestBed.inject(TransferState);
    const stateKey = makeStateKey<string>(createCodeHighlightKey('typescript', code));
    expect(transferState.hasKey(stateKey)).toBe(true);
    expect(transferState.get(stateKey, '')).toContain('hljs-keyword');
  });

  it('should reuse TransferState HTML on client hydration without loading highlight.js', () => {
    const loaderSpy = vi.fn();
    TestBed.configureTestingModule({
      imports: [CodeBlockComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const code = 'const hydrated = true;';
    const transferredHtml =
      '<span class="hljs-keyword">const</span> hydrated = <span class="hljs-literal">true</span>;';
    const transferState = TestBed.inject(TransferState);
    transferState.set(
      makeStateKey<string>(createCodeHighlightKey('typescript', code)),
      transferredHtml,
    );

    const fixture = TestBed.createComponent(CodeBlockComponent);
    fixture.componentRef.setInput('code', code);
    fixture.componentRef.setInput('language', 'ts');
    fixture.detectChanges();

    const codeEl = fixture.nativeElement.querySelector('code') as HTMLElement;
    expect(codeEl.innerHTML).toBe(transferredHtml);
    expect(loaderSpy).not.toHaveBeenCalled();
  });

  it('should render escaped plain code immediately on client miss, then highlight after lazy chunk resolves', async () => {
    let resolveLoader!: (mod: { highlightCodeSync: typeof highlightCodeSync }) => void;
    const loaderSpy = vi.fn(
      () =>
        new Promise<{ highlightCodeSync: typeof highlightCodeSync }>((resolve) => {
          resolveLoader = resolve;
        }),
    );

    TestBed.configureTestingModule({
      imports: [CodeBlockComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const fixture = TestBed.createComponent(CodeBlockComponent);
    fixture.componentRef.setInput('code', 'const tag = "<div>hello</div>";');
    fixture.componentRef.setInput('language', 'ts');
    fixture.detectChanges();

    const codeEl = fixture.nativeElement.querySelector('code') as HTMLElement;
    // Immediately shows escaped plain text before lazy chunk resolves
    expect(codeEl.textContent).toBe('const tag = "<div>hello</div>";');
    expect(codeEl.querySelector('div')).toBeNull();
    expect(codeEl.innerHTML).not.toContain('hljs-keyword');
    expect(loaderSpy).toHaveBeenCalledTimes(1);

    resolveLoader({ highlightCodeSync });
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
    fixture.detectChanges();

    expect(codeEl.innerHTML).toContain('hljs-keyword');
    expect(codeEl.textContent).toBe('const tag = "<div>hello</div>";');
  });

  it('should keep escaped plain code visible and copy button functional if lazy chunk load fails', async () => {
    const loaderSpy = vi.fn().mockRejectedValue(new Error('Network error'));

    TestBed.configureTestingModule({
      imports: [CodeBlockComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const fixture = TestBed.createComponent(CodeBlockComponent);
    const code = 'const fallback: Signal<string> = signal("<ok>");';
    fixture.componentRef.setInput('code', code);
    fixture.componentRef.setInput('language', 'ts');
    fixture.detectChanges();

    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    const codeEl = fixture.nativeElement.querySelector('code') as HTMLElement;
    expect(codeEl.textContent).toBe(code);
    expect(codeEl.querySelector('ok')).toBeNull();

    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    fixture.detectChanges();
    expect(writeTextMock).toHaveBeenCalledWith(code);
    expect(cmp.copied()).toBe(true);
  });

  it('should render line-number gutters and highlighted lines for both fallback and highlighted code while keeping clipboard copy clean', async () => {
    let resolveLoader!: (mod: { highlightCodeSync: typeof highlightCodeSync }) => void;
    const loaderSpy = vi.fn(
      () =>
        new Promise<{ highlightCodeSync: typeof highlightCodeSync }>((resolve) => {
          resolveLoader = resolve;
        }),
    );

    TestBed.configureTestingModule({
      imports: [CodeBlockComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const code = ['const a = 1;', 'const b = 2;', 'const c = 3;'].join('\n');
    const fixture = TestBed.createComponent(CodeBlockComponent);
    fixture.componentRef.setInput('code', code);
    fixture.componentRef.setInput('language', 'ts');
    fixture.componentRef.setInput('showLineNumbers', true);
    fixture.componentRef.setInput('highlightLines', '2-3');
    fixture.detectChanges();

    const codeEl = fixture.nativeElement.querySelector('code') as HTMLElement;
    expect(codeEl.classList.contains('has-line-formatting')).toBe(true);
    const initialLines = codeEl.querySelectorAll('.code-line');
    expect(initialLines).toHaveLength(3);
    expect(initialLines[0].tagName).toBe('SPAN');
    expect(initialLines[1].tagName).toBe('MARK');
    expect(initialLines[2].tagName).toBe('MARK');
    expect(codeEl.querySelectorAll('.code-line-number')).toHaveLength(3);
    expect(codeEl.querySelectorAll('mark.code-line-highlighted')).toHaveLength(2);
    expect(codeEl.querySelectorAll('mark.code-line-highlighted .sr-only')).toHaveLength(2);
    expect(codeEl.querySelector('mark.code-line-highlighted .sr-only')?.textContent).toBe(
      'Highlighted line: ',
    );
    expect(codeEl.querySelector('.code-line-number')?.getAttribute('aria-hidden')).toBe('true');

    resolveLoader({ highlightCodeSync });
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
    fixture.detectChanges();

    expect(codeEl.innerHTML).toContain('hljs-keyword');
    expect(codeEl.querySelectorAll('.code-line')).toHaveLength(3);
    expect(codeEl.querySelectorAll('mark.code-line-highlighted')).toHaveLength(2);
    expect(codeEl.querySelectorAll('mark.code-line-highlighted .sr-only')).toHaveLength(2);

    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    expect(writeTextMock).toHaveBeenCalledWith(code);
  });
});
