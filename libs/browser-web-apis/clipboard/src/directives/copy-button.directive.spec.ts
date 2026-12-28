import '@angular/compiler';
import { Component, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CopyButtonDirective } from './copy-button.directive';
import { ClipboardService } from '../services/clipboard.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { render, type RenderResult } from '@angular-helpers/testing';

class MockClipboardService {
  isSupported = vi.fn().mockReturnValue(true);
  writeText = vi.fn().mockResolvedValue(undefined);
  ensureSupported = vi.fn();
}

describe('CopyButtonDirective', () => {
  let result: RenderResult<unknown>;
  let clipboardService: MockClipboardService;

  beforeEach(async () => {
    result = await render(CopyButtonDirective, {
      template: '<button copyButton [copyText]="textToCopy">Copiar</button>',
      providers: [{ provide: ClipboardService, useClass: MockClipboardService }],
      hostProperties: {
        textToCopy: 'Hola mundo',
      },
    });

    clipboardService = result.fixture.debugElement.injector.get(
      ClipboardService,
    ) as unknown as MockClipboardService;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should create and call writeText on click with default legacy false', async () => {
    expect(result.fixture.nativeElement.querySelector('button')).toBeTruthy();

    // Simulate real user click
    result.click('button');

    // Validate the ClipboardService was called with the correct text and options
    expect(clipboardService.writeText).toHaveBeenCalledWith('Hola mundo', { legacy: false });
  });

  it('should expose exportAs, copied signal, copiedChange output, and data-copied attribute with auto-reset', async () => {
    vi.useFakeTimers();

    const copiedEvents: boolean[] = [];
    const mockService = new MockClipboardService();
    const mockAnnouncer = { announce: vi.fn() };

    @Component({
      imports: [CopyButtonDirective],
      template: `
        <button
          #btn="copyButton"
          copyButton
          [copyText]="text"
          [copiedDuring]="500"
          [legacy]="legacy"
          (copiedChange)="onCopiedChange($event)"
        >
          {{ btn.copied() ? 'Copied' : 'Copy' }}
        </button>
      `,
    })
    class HostComponent {
      text = 'hello directive';
      legacy = true;
      readonly directive = viewChild.required(CopyButtonDirective);
      onCopiedChange(value: boolean): void {
        copiedEvents.push(value);
      }
    }

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: ClipboardService, useValue: mockService },
        { provide: LiveAnnouncerService, useValue: mockAnnouncer },
      ],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    const directive = fixture.componentInstance.directive();

    expect(directive.copied()).toBe(false);
    expect(button.getAttribute('data-copied')).toBeNull();
    expect(button.textContent?.trim()).toBe('Copy');

    button.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(mockService.writeText).toHaveBeenCalledWith('hello directive', { legacy: true });
    expect(directive.copied()).toBe(true);
    expect(button.getAttribute('data-copied')).toBe('true');
    expect(button.textContent?.trim()).toBe('Copied');
    expect(copiedEvents).toEqual([true]);

    // Rapid re-click before timer expires should extend the copied window
    vi.advanceTimersByTime(300);
    button.click();
    await Promise.resolve();
    fixture.detectChanges();

    vi.advanceTimersByTime(300);
    fixture.detectChanges();
    expect(directive.copied()).toBe(true);
    expect(button.getAttribute('data-copied')).toBe('true');

    vi.advanceTimersByTime(200);
    fixture.detectChanges();
    expect(directive.copied()).toBe(false);
    expect(button.getAttribute('data-copied')).toBeNull();
    expect(button.textContent?.trim()).toBe('Copy');
    expect(copiedEvents).toEqual([true, true, false]);
  });

  it('should clear active reset timer when destroyed', async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const mockService = new MockClipboardService();

    @Component({
      imports: [CopyButtonDirective],
      template: '<button copyButton copyText="cleanup" [copiedDuring]="1000">Copy</button>',
    })
    class CleanupHostComponent {}

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [CleanupHostComponent],
      providers: [
        { provide: ClipboardService, useValue: mockService },
        { provide: LiveAnnouncerService, useValue: { announce: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(CleanupHostComponent);
    fixture.detectChanges();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    button.click();
    await Promise.resolve();

    fixture.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('should announce error and keep copied false when writeText rejects', async () => {
    const mockService = new MockClipboardService();
    mockService.writeText.mockRejectedValue(new Error('Denied'));
    const mockAnnouncer = { announce: vi.fn() };

    @Component({
      imports: [CopyButtonDirective],
      template: '<button copyButton copyText="secret" copyErrorMessage="Copy failed">Copy</button>',
    })
    class ErrorHostComponent {
      readonly directive = viewChild.required(CopyButtonDirective);
    }

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ErrorHostComponent],
      providers: [
        { provide: ClipboardService, useValue: mockService },
        { provide: LiveAnnouncerService, useValue: mockAnnouncer },
      ],
    });

    const fixture = TestBed.createComponent(ErrorHostComponent);
    fixture.detectChanges();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    button.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(fixture.componentInstance.directive().copied()).toBe(false);
    expect(button.getAttribute('data-copied')).toBeNull();
    expect(mockAnnouncer.announce).toHaveBeenCalledWith('Copy failed');
  });
});
