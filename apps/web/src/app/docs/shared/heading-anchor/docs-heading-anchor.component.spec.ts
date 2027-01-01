import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

import { injectClipboard, LiveAnnouncerService, WINDOW } from '@angular-helpers/browser-web-apis';
import { DocsHeadingAnchorComponent } from './docs-heading-anchor.component';

describe('DocsHeadingAnchorComponent', () => {
  let fixture: ComponentFixture<DocsHeadingAnchorComponent>;
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.useFakeTimers();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();

    vi.mocked(injectClipboard).mockReturnValue({
      text: signal<string | null>(null).asReadonly(),
      error: signal<string | null>(null).asReadonly(),
      busy: signal(false).asReadonly(),
      isSupported: signal(true).asReadonly(),
      writeText: writeTextMock,
      readText: vi.fn().mockResolvedValue(null),
    });

    await TestBed.configureTestingModule({
      imports: [DocsHeadingAnchorComponent],
      providers: [
        provideRouter([]),
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        {
          provide: WINDOW,
          useValue: {
            location: {
              origin: 'https://angular-helpers.dev',
              pathname: '/docs/browser-web-apis/battery',
              search: '?v=22',
            },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DocsHeadingAnchorComponent);
    fixture.componentRef.setInput('fragment', 'methods');
    fixture.componentRef.setInput('label', 'Methods');
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders an accessible permalink anchor with fragment href', () => {
    const anchor = fixture.nativeElement.querySelector(
      'a[data-testid="heading-permalink"]',
    ) as HTMLAnchorElement;
    expect(anchor).not.toBeNull();
    expect(anchor.getAttribute('aria-label')).toBe('Copy link to Methods');
    expect(anchor.getAttribute('href')).toContain('#methods');
    expect(anchor.classList.contains('text-primary')).toBe(true);
    expect(anchor.classList.contains('text-primary/70')).toBe(false);
    expect(anchor.classList.contains('hover:bg-primary/10')).toBe(true);
    expect(anchor.classList.contains('focus-visible:outline-primary')).toBe(true);

    const glyph = anchor.querySelector('span[aria-hidden="true"]');
    expect(glyph?.textContent?.trim()).toBe('#');
  });

  it('copies the full permalink, announces to screen readers, and shows transient Copied badge', async () => {
    const anchor = fixture.nativeElement.querySelector(
      'a[data-testid="heading-permalink"]',
    ) as HTMLAnchorElement;

    anchor.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith(
      'https://angular-helpers.dev/docs/browser-web-apis/battery?v=22#methods',
    );
    expect(announceMock).toHaveBeenCalledWith('Link to Methods copied to clipboard');

    const badge = fixture.nativeElement.querySelector('[data-testid="heading-permalink-copied"]');
    expect(badge?.textContent?.trim()).toBe('Copied');

    const status = fixture.nativeElement.querySelector('[role="status"]');
    expect(status?.textContent?.trim()).toBe('Link to Methods copied to clipboard');

    vi.advanceTimersByTime(1800);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="heading-permalink-copied"]'),
    ).toBeNull();
  });

  it('enables legacy clipboard fallback and shows transient Copy failed badge and announcement when copy fails', async () => {
    expect(injectClipboard).toHaveBeenCalledWith({ legacy: true });
    writeTextMock.mockResolvedValueOnce(false);

    const anchor = fixture.nativeElement.querySelector(
      'a[data-testid="heading-permalink"]',
    ) as HTMLAnchorElement;

    anchor.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="heading-permalink-copied"]'),
    ).toBeNull();
    const failedBadge = fixture.nativeElement.querySelector(
      '[data-testid="heading-permalink-copy-failed"]',
    );
    expect(failedBadge?.textContent?.trim()).toBe('Copy failed');

    const status = fixture.nativeElement.querySelector('[role="status"]');
    expect(status?.textContent?.trim()).toBe('Failed to copy link to Methods to clipboard');
    expect(announceMock).toHaveBeenCalledWith('Failed to copy link to Methods to clipboard');

    vi.advanceTimersByTime(1800);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="heading-permalink-copy-failed"]'),
    ).toBeNull();
  });
});
