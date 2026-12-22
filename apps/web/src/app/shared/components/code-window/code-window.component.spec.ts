import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CodeWindowComponent, type CodeTab } from './code-window.component';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

describe('CodeWindowComponent', () => {
  const tabs: CodeTab[] = [
    { title: 'app.ts', html: '<span>const a = 1;</span>', raw: 'const a = 1;' },
    { title: 'demo.ts', html: '<span>const b = 2;</span>', raw: 'const b = 2;' },
  ];

  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as any);

    TestBed.configureTestingModule({
      imports: [CodeWindowComponent],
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
  });

  it('wires roving tabindex, arrow navigation, and tabpanel ARIA attributes', () => {
    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.detectChanges();

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;

    expect(tabButtons[0].getAttribute('tabindex')).toBe('0');
    expect(tabButtons[1].getAttribute('tabindex')).toBe('-1');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabButtons[0].id);
    expect(tabButtons[0].getAttribute('aria-controls')).toBe(panel.id);

    tabButtons[0].focus();
    tabButtons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(tabButtons[1].getAttribute('aria-selected')).toBe('true');
    expect(tabButtons[1].getAttribute('tabindex')).toBe('0');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabButtons[1].id);
  });

  it('announces copy confirmation via LiveAnnouncerService and updates copy aria-label', async () => {
    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy code');

    await fixture.componentInstance.copyCode();
    fixture.detectChanges();

    expect(copyBtn.getAttribute('aria-label')).toBe('Copied! Code copied to clipboard');
    expect(announceMock).toHaveBeenCalledWith('app.ts code copied to clipboard');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy code');
  });

  it('emits activeTab model updates on tab click and arrow-key navigation without requiring optional metadata', () => {
    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.detectChanges();

    const emitted: number[] = [];
    const sub = fixture.componentInstance.activeTab.subscribe((index) => emitted.push(index));

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];

    tabButtons[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTab()).toBe(1);

    tabButtons[1].focus();
    tabButtons[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTab()).toBe(0);
    expect(emitted).toEqual([1, 0]);

    sub.unsubscribe();
  });
});
