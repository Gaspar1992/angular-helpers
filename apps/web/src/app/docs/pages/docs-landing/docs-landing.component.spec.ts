import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DocsLandingComponent } from './docs-landing.component';
import { PackageManagerService } from '../../../core/services/package-manager.service';
import { SeoService } from '../../../core/services/seo.service';
import * as browserWebApis from '@angular-helpers/browser-web-apis';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

describe('DocsLandingComponent', () => {
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    writeTextMock = vi.fn().mockResolvedValue(true);
    vi.mocked(browserWebApis.injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as any);

    TestBed.configureTestingModule({
      imports: [DocsLandingComponent],
      providers: [
        provideRouter([]),
        PackageManagerService,
        { provide: SeoService, useValue: { updateMetadata: vi.fn() } },
        {
          provide: browserWebApis.LiveAnnouncerService,
          useValue: { announce: vi.fn(), clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('updates all package card install commands when switching package managers', () => {
    const fixture = TestBed.createComponent(DocsLandingComponent);
    const pmService = TestBed.inject(PackageManagerService);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cardCodes = () =>
      Array.from(el.querySelectorAll('section[aria-labelledby="packages-title"] code')).map((c) =>
        c.textContent?.trim(),
      );

    expect(cardCodes().length).toBeGreaterThan(0);
    expect(cardCodes().every((cmd) => cmd?.startsWith('pnpm add @angular-helpers/'))).toBe(true);

    // Click npm tab in the PackageManagerSwitcherComponent
    const npmTab = Array.from(el.querySelectorAll('button[role="tab"]')).find(
      (btn) => btn.textContent?.trim() === 'npm',
    ) as HTMLButtonElement;
    npmTab.click();
    fixture.detectChanges();

    expect(pmService.current()).toBe('npm');
    expect(cardCodes().every((cmd) => cmd?.startsWith('npm install @angular-helpers/'))).toBe(true);

    // Switch via service to bun
    pmService.setPackageManager('bun');
    fixture.detectChanges();
    expect(cardCodes().every((cmd) => cmd?.startsWith('bun add @angular-helpers/'))).toBe(true);
  });

  it('renders the Angular, Node.js, and RxJS compatibility table', () => {
    const fixture = TestBed.createComponent(DocsLandingComponent);
    fixture.detectChanges();

    const table = fixture.nativeElement.querySelector('table') as HTMLTableElement;
    expect(table).toBeTruthy();

    const text = table.textContent ?? '';
    expect(text).toContain('Angular');
    expect(text).toContain('Node.js');
    expect(text).toContain('RxJS');
    expect(text).toContain('v22 (Current)');
    expect(text).toContain('v21');
    expect(text).toContain('>=24.15.0');
    expect(text).toContain('^7.0.0 || ^8.0.0');
  });

  it('renders app.config.ts using app-code-block with working copy button', async () => {
    const fixture = TestBed.createComponent(DocsLandingComponent);
    fixture.detectChanges();

    const codeBlock = fixture.nativeElement.querySelector('app-code-block') as HTMLElement;
    expect(codeBlock).toBeTruthy();
    expect(codeBlock.querySelector('.filename-badge')?.textContent?.trim()).toBe('app.config.ts');
    expect(codeBlock.querySelector('.lang-badge')?.textContent?.trim()).toBe('TypeScript');

    const copyBtn = codeBlock.querySelector('button.copy-btn') as HTMLButtonElement;
    expect(copyBtn).toBeTruthy();
    copyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('bootstrapApplication'));
    expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('provideWorkerHttpClient'));
  });
});
