import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DocsLandingComponent } from './docs-landing.component';
import { DocsMarkdownService } from '../../services/docs-markdown.service';
import { PACKAGES } from '../../../core/config/packages.data';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';

describe('DocsLandingComponent', () => {
  let fixture: ComponentFixture<DocsLandingComponent>;
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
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
      imports: [DocsLandingComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DocsLandingComponent);
    fixture.detectChanges();
  });

  it('renders app.config.ts using app-code-block with language badge and copy button', () => {
    const el = fixture.nativeElement as HTMLElement;
    const codeBlock = el.querySelector('app-code-block');
    expect(codeBlock).toBeTruthy();
    expect(codeBlock?.textContent).toContain('TypeScript');
    expect(codeBlock?.textContent).toContain('app.config.ts');
    expect(codeBlock?.textContent).toContain('provideBrowserWebApis()');
  });

  it('gives each package card a non-nested copy button backed by injectClipboard()', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const cards = Array.from(el.querySelectorAll('article'));
    expect(cards.length).toBe(PACKAGES.length);

    // Ensure no button is nested inside an anchor tag (WCAG / Axe compliance)
    const nestedButtons = el.querySelectorAll('a button');
    expect(nestedButtons.length).toBe(0);

    const firstCopyBtn = cards[0].querySelector(
      'button[type="button"]',
    ) as HTMLButtonElement | null;
    expect(firstCopyBtn).toBeTruthy();
    expect(firstCopyBtn?.textContent?.trim()).toBe('Copy');

    firstCopyBtn?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith(`pnpm add ${PACKAGES[0].npmPackage}`);
    expect(firstCopyBtn?.textContent?.trim()).toBe('Copied!');
    expect(announceMock).toHaveBeenCalledWith(
      expect.stringContaining(PACKAGES[0].title ?? PACKAGES[0].name),
    );
  });

  it('updates package card commands when switching package manager to ng add', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const ngAddTab = Array.from(
      el.querySelectorAll<HTMLButtonElement>('app-package-manager-switcher button[role="tab"]'),
    ).find((btn) => btn.textContent?.trim() === 'ng add');
    expect(ngAddTab).toBeTruthy();

    ngAddTab?.click();
    fixture.detectChanges();

    const firstCard = el.querySelector('article') as HTMLElement;
    expect(firstCard.querySelector('code')?.textContent?.trim()).toBe(
      `ng add ${PACKAGES[0].npmPackage}`,
    );

    const firstCopyBtn = firstCard.querySelector('button[type="button"]') as HTMLButtonElement;
    firstCopyBtn.click();
    await Promise.resolve();
    expect(writeTextMock).toHaveBeenCalledWith(`ng add ${PACKAGES[0].npmPackage}`);

    // Repeated copy while timer is active clears previous timer, and destroy cleans up pending timer
    firstCopyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();
    expect(firstCopyBtn.textContent?.trim()).toBe('Copied!');
    expect(() => fixture.destroy()).not.toThrow();
  });

  it('registers structured landing page Markdown with DocsMarkdownService and clears on destroy', () => {
    const markdownService = TestBed.inject(DocsMarkdownService);
    const md = markdownService.toMarkdown('https://example.com/docs');

    expect(md).toContain('# Documentation');
    expect(md).toContain('@angular-helpers/browser-web-apis');
    expect(md).toContain('app.config.ts');

    fixture.destroy();
    expect(markdownService.currentPage()).toBeNull();
  });
});
