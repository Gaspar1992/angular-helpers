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

  it('should not set copied to true when clipboard write fails', async () => {
    writeTextMock.mockRejectedValue(new Error('Permission denied'));
    const fixture = createFixture('browser');
    fixture.detectChanges();

    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    expect(cmp.copied()).toBe(false);
  });

  it('should not write to clipboard on server platform', async () => {
    const fixture = createFixture('server');
    fixture.detectChanges();

    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    expect(writeTextMock).not.toHaveBeenCalled();
    expect(cmp.copied()).toBe(false);

    const codeEl: HTMLElement = fixture.nativeElement.querySelector('code');
    expect(codeEl.textContent).toBe('const x: number = 42;');
  });

  it('should return cleanly without copying when navigator.clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    const fixture = createFixture('browser');
    fixture.detectChanges();

    const cmp = fixture.componentInstance as any;
    await cmp.copy();
    expect(cmp.copied()).toBe(false);
  });

  it('should return cleanly when navigator is undefined', async () => {
    const originalNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: undefined,
      configurable: true,
    });
    try {
      const fixture = createFixture('browser');
      fixture.detectChanges();

      const cmp = fixture.componentInstance as any;
      await cmp.copy();
      expect(cmp.copied()).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        value: originalNav,
        configurable: true,
      });
    }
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
