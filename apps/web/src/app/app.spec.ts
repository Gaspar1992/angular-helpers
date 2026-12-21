import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { App } from './app';
import { SearchService, type SearchStatus } from './core/services/search.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

describe('App', () => {
  it('does not import from the root @angular-helpers/browser-web-apis barrel', () => {
    const appSource = readFileSync(resolve(process.cwd(), 'apps/web/src/app/app.ts'), 'utf-8');

    expect(appSource).not.toMatch(/from\s+['"]@angular-helpers\/browser-web-apis['"]/);
    expect(appSource).toMatch(/from\s+['"]@angular-helpers\/browser-web-apis\/a11y['"]/);
  });

  it('creates the root shell and toggles search on Cmd/Ctrl+K', () => {
    const toggle = vi.fn();

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: () => false,
            toggle,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
    fixture.componentInstance.onWindowKeydown(event);

    expect(event.defaultPrevented).toBe(true);
    expect(toggle).toHaveBeenCalledTimes(1);
  });
});

describe('App deferred search modal states', () => {
  const isOpen = signal(false);
  const closeSpy = vi.fn(() => isOpen.set(false));
  const toggleSpy = vi.fn(() => isOpen.update((v) => !v));

  beforeEach(() => {
    isOpen.set(false);
    closeSpy.mockClear();
    toggleSpy.mockClear();

    TestBed.configureTestingModule({
      imports: [App],
      deferBlockBehavior: DeferBlockBehavior.Manual,
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen,
            query: signal(''),
            searching: signal(false),
            status: signal<SearchStatus>('idle'),
            errorMessage: signal<string | null>(null),
            results: signal([]),
            open: vi.fn(() => isOpen.set(true)),
            close: closeSpy,
            toggle: toggleSpy,
            retry: vi.fn(),
            clearQuery: vi.fn(),
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: vi.fn(),
            clear: vi.fn(),
          },
        },
      ],
    });
  });

  it('renders @loading state and @error fallback dialog with Retry and Close actions', async () => {
    const fixture = TestBed.createComponent(App);
    isOpen.set(true);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    // There are 2 defer blocks: offline-badge in AppNavComponent and search-modal in App
    const searchDefer = deferBlocks[deferBlocks.length - 1];

    await searchDefer.render(DeferBlockState.Loading);
    expect(fixture.nativeElement.textContent).toContain('Loading search');

    await searchDefer.render(DeferBlockState.Error);
    const errorDialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    expect(errorDialog).toBeTruthy();
    expect(errorDialog.textContent).toContain('Unable to load search');

    const buttons = Array.from(errorDialog.querySelectorAll('button')) as HTMLButtonElement[];
    const retryBtn = buttons.find((b) => b.textContent?.trim() === 'Retry');
    const closeBtn = buttons.find((b) => b.textContent?.trim() === 'Close');
    expect(retryBtn).toBeTruthy();
    expect(closeBtn).toBeTruthy();

    // Clicking Retry recreates the defer block attempt
    retryBtn!.click();
    fixture.detectChanges();
    expect(isOpen()).toBe(true);

    // Re-enter error state and click Close
    const retryBlocks = await fixture.getDeferBlocks();
    await retryBlocks[retryBlocks.length - 1].render(DeferBlockState.Error);
    const closeAfterRetry = Array.from(
      fixture.nativeElement.querySelectorAll('[role="dialog"] button'),
    ).find((b: any) => b.textContent?.trim() === 'Close') as HTMLButtonElement;
    closeAfterRetry.click();
    fixture.detectChanges();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
  });
});
