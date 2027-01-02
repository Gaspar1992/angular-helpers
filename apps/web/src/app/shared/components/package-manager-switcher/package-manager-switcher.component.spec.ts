import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  PackageManagerSwitcherComponent,
  type PackageInstallOption,
} from './package-manager-switcher.component';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { AnalyticsService } from '../../../core/services/analytics.service';
import {
  PackageManagerService,
  type PackageManager,
} from '../../../core/services/package-manager.service';

describe('PackageManagerSwitcherComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    announceMock = vi.fn();
    TestBed.configureTestingModule({
      imports: [PackageManagerSwitcherComponent],
      providers: [
        PackageManagerService,
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
    });
    localStorage.clear();
  });

  it('renders all five managers (ng add, pnpm, npm, yarn, bun) and wires roving focus and ARIA attributes', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/storage');
    fixture.detectChanges();

    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    expect(container.getAttribute('lang')).toBe('en');

    const tabs = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;

    expect(tabs.map((t) => t.textContent?.trim())).toEqual([
      'ng add',
      'pnpm',
      'npm',
      'yarn',
      'bun',
    ]);
    // Default is pnpm (index 1)
    expect(tabs[0].id).toMatch(/-tab-ng-add$/);
    expect(tabs[1].getAttribute('tabindex')).toBe('0');
    expect(tabs[0].getAttribute('tabindex')).toBe('-1');
    expect(tabs[1].getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[1].id);

    tabs[1].focus();
    tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();

    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('tabindex')).toBe('0');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0].id);
    expect(panel.querySelector('code')?.textContent?.trim()).toBe(
      'ng add @angular-helpers/storage',
    );
    expect(localStorage.getItem('ah-preferred-pm')).toBe('ng add');
  });

  it('supports compact layout and optional package selector', () => {
    const options: PackageInstallOption[] = [
      { label: 'Browser Web APIs', npmPackage: '@angular-helpers/browser-web-apis' },
      { label: 'Security', npmPackage: '@angular-helpers/security' },
    ];
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
    fixture.componentRef.setInput('compact', true);
    fixture.componentRef.setInput('packages', options);
    fixture.detectChanges();

    const emitted: string[] = [];
    fixture.componentInstance.pkgChange.subscribe((v) => emitted.push(v));

    const select = fixture.nativeElement.querySelector(
      'select[aria-label="Select package"]',
    ) as HTMLSelectElement;
    expect(select).toBeTruthy();
    expect(select.options.length).toBe(2);

    select.value = '@angular-helpers/security';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(emitted).toEqual(['@angular-helpers/security']);
    expect(
      fixture.nativeElement.querySelector('[data-testid="install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/security');

    // Stacked compact layout: controls sit above full-width command box without inline row or max-w cap
    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;
    expect(container.classList.contains('@3xl:flex-row')).toBe(false);
    expect(container.classList.contains('lg:flex-row')).toBe(false);
    expect(panel.classList.contains('w-full')).toBe(true);
    expect(panel.classList.contains('lg:max-w-[420px]')).toBe(false);
  });

  it('uses container-query inline layout for compact single-package mode', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;
    expect(host.classList.contains('@container')).toBe(true);
    expect(container.classList.contains('@3xl:flex-row')).toBe(true);
    expect(container.classList.contains('lg:flex-row')).toBe(false);
    expect(panel.classList.contains('@3xl:flex-1')).toBe(true);
  });

  it('copies the active ng add command and announces confirmation via LiveAnnouncerService', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/storage');
    fixture.detectChanges();

    const ngAddTab = fixture.nativeElement.querySelectorAll(
      'button[role="tab"]',
    )[0] as HTMLButtonElement;
    ngAddTab.click();
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Copy install command"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('ng add @angular-helpers/storage');
    expect(copyBtn.getAttribute('aria-label')).toBe('Copied install command');
    expect(announceMock).toHaveBeenCalledWith('ng add install command copied to clipboard');

    vi.advanceTimersByTime(1800);
    fixture.detectChanges();
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy install command');
  });

  it('resets copy timer on repeated copy, clears copied state on manager change, ignores empty select values, and cleans up timer on destroy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const options: PackageInstallOption[] = [
      { label: 'Browser Web APIs', npmPackage: '@angular-helpers/browser-web-apis' },
      { label: 'Storage', npmPackage: '@angular-helpers/storage' },
    ];
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
    fixture.componentRef.setInput('packages', options);
    fixture.detectChanges();

    // Repeated copy before timer expires clears previous timer
    await fixture.componentInstance.copy();
    await fixture.componentInstance.copy();
    fixture.detectChanges();
    const copyBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Copied install command"]',
    ) as HTMLButtonElement;
    expect(copyBtn).toBeTruthy();

    // Switching package manager resets copied state and clears pending timer
    const npmTab = fixture.nativeElement.querySelectorAll(
      'button[role="tab"]',
    )[2] as HTMLButtonElement;
    npmTab.click();
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('button[aria-label="Copy install command"]'),
    ).toBeTruthy();

    // Empty select value is ignored
    const emitted: string[] = [];
    fixture.componentInstance.pkgChange.subscribe((v) => emitted.push(v));
    const select = fixture.nativeElement.querySelector(
      'select[aria-label="Select package"]',
    ) as HTMLSelectElement;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(emitted).toEqual([]);

    // Destroying while a copy timer is active clears the timer cleanly
    await fixture.componentInstance.copy();
    expect(() => fixture.destroy()).not.toThrow();
  });

  it('falls back to legacy execCommand when navigator.clipboard is unavailable, shows failure feedback when both fail, and guards post-destroy writes', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const originalExecCommand = document.execCommand;
    const execCommandMock = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    Object.defineProperty(document, 'execCommand', {
      value: execCommandMock,
      configurable: true,
      writable: true,
    });

    try {
      const legacyFixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      legacyFixture.componentRef.setInput('pkg', '@angular-helpers/core');
      legacyFixture.detectChanges();

      const legacyOk = await legacyFixture.componentInstance.copy();
      legacyFixture.detectChanges();
      expect(legacyOk).toBe(true);
      expect(execCommandMock).toHaveBeenCalledWith('copy');
      expect(announceMock).toHaveBeenCalledWith('pnpm install command copied to clipboard');

      announceMock.mockClear();

      // When both navigator.clipboard and execCommand fail, show Copy failed state and announce failure
      const failedOk = await legacyFixture.componentInstance.copy();
      legacyFixture.detectChanges();
      expect(failedOk).toBe(false);
      const copyBtn = legacyFixture.nativeElement.querySelector(
        'button[aria-label="Copy failed for install command"]',
      ) as HTMLButtonElement | null;
      expect(copyBtn).toBeTruthy();
      expect(copyBtn?.textContent?.trim()).toBe('Copy failed');
      expect(copyBtn?.classList.contains('text-error')).toBe(true);
      expect(announceMock).toHaveBeenCalledWith('Failed to copy pnpm install command to clipboard');

      vi.advanceTimersByTime(1800);
      legacyFixture.detectChanges();
      expect(copyBtn?.textContent?.trim()).toBe('Copy');
      expect(copyBtn?.classList.contains('text-error')).toBe(false);
    } finally {
      Object.defineProperty(document, 'execCommand', {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
    }

    announceMock.mockClear();

    // Destroy during pending writeText suppresses announcements and timers
    let resolveWrite!: () => void;
    const writeText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const pendingFixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    pendingFixture.componentRef.setInput('pkg', '@angular-helpers/core');
    pendingFixture.detectChanges();

    const pendingCopy = pendingFixture.componentInstance.copy();
    pendingFixture.destroy();
    resolveWrite();
    const ok = await pendingCopy;

    expect(ok).toBe(false);
    expect(announceMock).not.toHaveBeenCalled();
  });

  it('stacks controls above an unclipped command panel in compact mode when multiple packages are provided', () => {
    const options: PackageInstallOption[] = [
      { label: 'Core Foundation', npmPackage: '@angular-helpers/core' },
      { label: 'Browser Web APIs', npmPackage: '@angular-helpers/browser-web-apis' },
    ];
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/core');
    fixture.componentRef.setInput('compact', true);
    fixture.componentRef.setInput('packages', options);
    fixture.detectChanges();

    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;
    const code = panel.querySelector('code') as HTMLElement;

    expect(container.classList.contains('flex-col')).toBe(true);
    expect(container.classList.contains('@3xl:flex-row')).toBe(false);
    expect(container.classList.contains('lg:flex-row')).toBe(false);
    expect(panel.classList.contains('lg:max-w-[420px]')).toBe(false);
    expect(code.classList.contains('whitespace-normal')).toBe(true);
    expect(code.classList.contains('break-words')).toBe(true);
  });

  it('uses container-query inline layout for single-package compact mode without a 420px cap', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();

    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;

    expect(container.classList.contains('@3xl:flex-row')).toBe(true);
    expect(panel.classList.contains('@3xl:flex-1')).toBe(true);
    expect(panel.classList.contains('lg:max-w-[420px]')).toBe(false);
  });

  it('wraps install commands cleanly with whitespace-normal and break-words and keeps tabs on a single row', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
    fixture.detectChanges();

    const tablist = fixture.nativeElement.querySelector('[role="tablist"]') as HTMLElement;
    const code = fixture.nativeElement.querySelector(
      '[data-testid="install-command"]',
    ) as HTMLElement;
    expect(tablist.classList.contains('flex-nowrap')).toBe(true);
    expect(tablist.classList.contains('flex-wrap')).toBe(false);
    expect(code).toBeTruthy();
    expect(code.classList.contains('whitespace-normal')).toBe(true);
    expect(code.classList.contains('break-words')).toBe(true);
    expect(code.classList.contains('whitespace-nowrap')).toBe(false);
    expect(code.classList.contains('overflow-x-auto')).toBe(false);
  });

  it('makes the install command keyboard-focusable via ScrollableRegionDirective when overflowing', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');

    const code = fixture.nativeElement.querySelector('code') as HTMLElement;
    Object.defineProperty(code, 'scrollWidth', { value: 420, configurable: true });
    Object.defineProperty(code, 'clientWidth', { value: 240, configurable: true });

    fixture.detectChanges();

    expect(code.getAttribute('tabindex')).toBe('0');
    expect(code.getAttribute('role')).toBe('region');
    expect(code.getAttribute('aria-label')).toBe(
      'Install command for @angular-helpers/browser-web-apis',
    );
  });

  it('supports stacked and embedded compact mode for narrow card containers while preserving roving focus', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/worker-http');
    fixture.componentRef.setInput('compact', true);
    fixture.componentRef.setInput('stacked', true);
    fixture.componentRef.setInput('embedded', true);
    fixture.componentRef.setInput('commandTestId', 'sidebar-install-command');
    fixture.detectChanges();

    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    const tablist = fixture.nativeElement.querySelector('[role="tablist"]') as HTMLElement;
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;
    const tabs = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];

    expect(container.classList.contains('lg:flex-row')).toBe(false);
    expect(container.classList.contains('border')).toBe(false);
    expect(container.classList.contains('bg-base-200')).toBe(false);
    expect(tablist.classList.contains('w-full')).toBe(true);
    expect(tablist.classList.contains('bg-base-100')).toBe(true);
    expect(panel.classList.contains('w-full')).toBe(true);
    expect(
      fixture.nativeElement
        .querySelector('[data-testid="sidebar-install-command"]')
        ?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/worker-http');

    // Keyboard roving focus still switches managers and persists to localStorage
    tabs[1].focus();
    tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(
      fixture.nativeElement
        .querySelector('[data-testid="sidebar-install-command"]')
        ?.textContent?.trim(),
    ).toBe('npm install @angular-helpers/worker-http');
    expect(localStorage.getItem('ah-preferred-pm')).toBe('npm');
  });

  it('tracks copy_install_command analytics event when copying the install command', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/core');
    fixture.detectChanges();

    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');

    const ok = await fixture.componentInstance.copy();
    expect(ok).toBe(true);
    expect(trackEventSpy).toHaveBeenCalledWith('copy_install_command', {
      package: '@angular-helpers/core',
      package_manager: 'pnpm',
      source: 'package-manager-switcher',
    });
  });

  it('renders Spanish copy button, ARIA labels, and live announcement on /es', async () => {
    @Component({ template: '' })
    class DummyRouteComponent {}

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    TestBed.resetTestingModule();
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [PackageManagerSwitcherComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
        ]),
        PackageManagerService,
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');

    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
    fixture.componentRef.setInput('packages', [
      { label: 'APIs del navegador', npmPackage: '@angular-helpers/browser-web-apis' },
      { label: 'Seguridad', npmPackage: '@angular-helpers/security' },
    ]);
    fixture.detectChanges();

    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    expect(container.getAttribute('lang')).toBe('es');

    expect(
      fixture.nativeElement.querySelector('[role="tablist"][aria-label="Gestor de paquetes"]'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('select[aria-label="Seleccionar paquete"]'),
    ).not.toBeNull();

    const copyBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Copiar comando de instalación"]',
    ) as HTMLButtonElement | null;
    expect(copyBtn).not.toBeNull();
    expect(copyBtn?.textContent?.trim()).toBe('Copiar');

    copyBtn!.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(copyBtn?.textContent?.trim()).toBe('Copiado');
    expect(copyBtn?.getAttribute('aria-label')).toBe('Comando de instalación copiado');
    expect(announceMock).toHaveBeenCalledWith(
      'Comando de instalación de pnpm copiado al portapapeles',
    );
    window.sessionStorage.clear();
  });

  it('aligns Spanish copy-failed aria-label with visible label on /es when copy fails', async () => {
    @Component({ template: '' })
    class DummyRouteComponent {}

    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const originalExecCommand = document.execCommand;
    const execCommandMock = vi.fn().mockReturnValue(false);
    Object.defineProperty(document, 'execCommand', {
      value: execCommandMock,
      configurable: true,
      writable: true,
    });

    TestBed.resetTestingModule();
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [PackageManagerSwitcherComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
        ]),
        PackageManagerService,
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });

    try {
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/es');

      const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
      fixture.detectChanges();

      const ok = await fixture.componentInstance.copy();
      fixture.detectChanges();

      expect(ok).toBe(false);
      const copyBtn = fixture.nativeElement.querySelector(
        'button[aria-label="Error al copiar el comando de instalación"]',
      ) as HTMLButtonElement | null;
      expect(copyBtn).not.toBeNull();
      expect(copyBtn?.textContent?.trim()).toBe('Error al copiar');
      expect(copyBtn?.getAttribute('aria-label')?.startsWith('Error al copiar')).toBe(true);
      expect(copyBtn?.classList.contains('text-error')).toBe(true);
      expect(announceMock).toHaveBeenCalledWith(
        'No se pudo copiar el comando de instalación de pnpm al portapapeles',
      );

      vi.advanceTimersByTime(1800);
      fixture.detectChanges();
      expect(copyBtn?.textContent?.trim()).toBe('Copiar');
      expect(copyBtn?.getAttribute('aria-label')).toBe('Copiar comando de instalación');
      expect(copyBtn?.classList.contains('text-error')).toBe(false);
    } finally {
      Object.defineProperty(document, 'execCommand', {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
      window.sessionStorage.clear();
    }
  });

  describe('SSR hydration class cleanup', () => {
    function createFixtureWithSsrTabClasses(options: {
      persistedPm: PackageManager;
      compact?: boolean;
      embedded?: boolean;
    }) {
      localStorage.setItem('ah-preferred-pm', options.persistedPm);
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [PackageManagerSwitcherComponent],
        providers: [
          PackageManagerService,
          {
            provide: LiveAnnouncerService,
            useValue: { announce: announceMock, clear: vi.fn() },
          },
        ],
      });

      const originalCreateElement = document.createElement.bind(document);
      let createdButtonIndex = 0;
      const createElementSpy = vi
        .spyOn(document, 'createElement')
        .mockImplementation((tagName: string, elementOptions?: ElementCreationOptions) => {
          const el = originalCreateElement(tagName, elementOptions);
          if (tagName.toLowerCase() === 'button' && createdButtonIndex < 5) {
            // Simulate SSR-rendered classes where 'pnpm' (index 1) was active on the server
            if (createdButtonIndex === 1) {
              el.classList.add('font-bold', 'bg-primary', 'text-primary-content');
            } else {
              el.classList.add(
                options.compact ? 'font-medium' : 'font-bold',
                'text-base-content/60',
                'hover:text-base-content',
              );
            }
            createdButtonIndex++;
          }
          return el;
        });

      try {
        const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
        fixture.componentRef.setInput('pkg', '@angular-helpers/storage');
        if (options.compact !== undefined) {
          fixture.componentRef.setInput('compact', options.compact);
        }
        if (options.embedded !== undefined) {
          fixture.componentRef.setInput('embedded', options.embedded);
        }
        fixture.detectChanges();
        return fixture;
      } finally {
        createElementSpy.mockRestore();
      }
    }

    it.each<PackageManager>(['ng add', 'npm', 'yarn', 'bun'])(
      'clears stale SSR active classes from pnpm when %s is persisted in localStorage',
      (persistedPm) => {
        const fixture = createFixtureWithSsrTabClasses({ persistedPm });
        const tabs = Array.from(
          fixture.nativeElement.querySelectorAll('button[role="tab"]'),
        ) as HTMLButtonElement[];

        const activeTabs = tabs.filter((tab) => tab.classList.contains('bg-primary'));
        expect(activeTabs.map((tab) => tab.textContent?.trim())).toEqual([persistedPm]);

        for (const tab of tabs) {
          const isActive = tab.textContent?.trim() === persistedPm;
          expect(tab.classList.contains('bg-primary')).toBe(isActive);
          expect(tab.classList.contains('text-primary-content')).toBe(isActive);
          expect(tab.classList.contains('text-base-content/60')).toBe(!isActive);
          expect(tab.classList.contains('hover:text-base-content')).toBe(!isActive);
          expect(tab.classList.contains('font-bold')).toBe(true);
          expect(tab.classList.contains('font-medium')).toBe(false);
        }
      },
    );

    it('switches inactive pnpm tab cleanly from SSR font-bold to font-medium in compact mode', () => {
      const fixture = createFixtureWithSsrTabClasses({ persistedPm: 'npm', compact: true });
      const tabs = Array.from(
        fixture.nativeElement.querySelectorAll('button[role="tab"]'),
      ) as HTMLButtonElement[];

      const pnpmTab = tabs.find((tab) => tab.textContent?.trim() === 'pnpm')!;
      const npmTab = tabs.find((tab) => tab.textContent?.trim() === 'npm')!;

      expect(npmTab.classList.contains('bg-primary')).toBe(true);
      expect(npmTab.classList.contains('text-primary-content')).toBe(true);
      expect(npmTab.classList.contains('font-bold')).toBe(true);
      expect(npmTab.classList.contains('font-medium')).toBe(false);
      expect(npmTab.classList.contains('text-base-content/60')).toBe(false);
      expect(npmTab.classList.contains('hover:text-base-content')).toBe(false);

      expect(pnpmTab.classList.contains('bg-primary')).toBe(false);
      expect(pnpmTab.classList.contains('text-primary-content')).toBe(false);
      expect(pnpmTab.classList.contains('font-bold')).toBe(false);
      expect(pnpmTab.classList.contains('font-medium')).toBe(true);
      expect(pnpmTab.classList.contains('text-base-content/60')).toBe(true);
      expect(pnpmTab.classList.contains('hover:text-base-content')).toBe(true);
    });

    it('keeps font-bold on all tabs in embedded mode while leaving active styles only on the persisted tab', () => {
      const fixture = createFixtureWithSsrTabClasses({ persistedPm: 'bun', embedded: true });
      const tabs = Array.from(
        fixture.nativeElement.querySelectorAll('button[role="tab"]'),
      ) as HTMLButtonElement[];

      for (const tab of tabs) {
        const isActive = tab.textContent?.trim() === 'bun';
        expect(tab.classList.contains('bg-primary')).toBe(isActive);
        expect(tab.classList.contains('text-primary-content')).toBe(isActive);
        expect(tab.classList.contains('text-base-content/60')).toBe(!isActive);
        expect(tab.classList.contains('hover:text-base-content')).toBe(!isActive);
        expect(tab.classList.contains('font-bold')).toBe(true);
        expect(tab.classList.contains('font-medium')).toBe(false);
      }
    });
  });

  describe('release channel formatting and indicators', () => {
    it('keeps bare package names and omits channel badge for latest packages', () => {
      const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      fixture.componentRef.setInput('pkg', '@angular-helpers/core');
      fixture.componentRef.setInput('releaseChannel', 'latest');
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('[data-testid="install-command"]')?.textContent?.trim(),
      ).toBe('pnpm add @angular-helpers/core');
      expect(
        fixture.nativeElement.querySelector('[data-testid="install-channel-badge"]'),
      ).toBeNull();
    });

    it('appends @next across all five managers and shows prerelease badge for next channel', () => {
      const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      fixture.componentRef.setInput('pkg', '@angular-helpers/ai');
      fixture.componentRef.setInput('releaseChannel', 'next');
      fixture.detectChanges();

      const badge = fixture.nativeElement.querySelector(
        '[data-testid="install-channel-badge"]',
      ) as HTMLElement | null;
      expect(badge?.textContent?.trim()).toBe('Prerelease (@next)');

      const tabs = Array.from(
        fixture.nativeElement.querySelectorAll('button[role="tab"]'),
      ) as HTMLButtonElement[];
      const expectedCommands = [
        'ng add @angular-helpers/ai@next',
        'pnpm add @angular-helpers/ai@next',
        'npm install @angular-helpers/ai@next',
        'yarn add @angular-helpers/ai@next',
        'bun add @angular-helpers/ai@next',
      ];

      tabs.forEach((tab, idx) => {
        tab.click();
        fixture.detectChanges();
        expect(
          fixture.nativeElement
            .querySelector('[data-testid="install-command"]')
            ?.textContent?.trim(),
        ).toBe(expectedCommands[idx]);
      });
    });

    it('shows Coming in next release badge without @next tag for unpublished channel', () => {
      const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      fixture.componentRef.setInput('pkg', '@angular-helpers/core');
      fixture.componentRef.setInput('releaseChannel', 'unpublished');
      fixture.detectChanges();

      const badge = fixture.nativeElement.querySelector(
        '[data-testid="install-channel-badge"]',
      ) as HTMLElement | null;
      expect(badge?.textContent?.trim()).toBe('Coming in next release');
      expect(
        fixture.nativeElement.querySelector('[data-testid="install-command"]')?.textContent?.trim(),
      ).toBe('pnpm add @angular-helpers/core');
    });

    it('does not duplicate @next when pkg already includes a dist-tag', () => {
      const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      fixture.componentRef.setInput('pkg', '@angular-helpers/ai@next');
      fixture.componentRef.setInput('releaseChannel', 'next');
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('[data-testid="install-command"]')?.textContent?.trim(),
      ).toBe('pnpm add @angular-helpers/ai@next');
    });

    it('renders localized Spanish prerelease and unpublished badges inside lang="es" on /es', async () => {
      @Component({ template: '' })
      class DummyRouteComponent {}

      TestBed.resetTestingModule();
      window.sessionStorage.clear();
      TestBed.configureTestingModule({
        imports: [PackageManagerSwitcherComponent],
        providers: [
          provideRouter([
            { path: '', component: DummyRouteComponent },
            { path: 'es', component: DummyRouteComponent },
          ]),
          PackageManagerService,
          {
            provide: LiveAnnouncerService,
            useValue: { announce: announceMock, clear: vi.fn() },
          },
        ],
      });

      const router = TestBed.inject(Router);
      await router.navigateByUrl('/es');

      const nextFixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      nextFixture.componentRef.setInput('pkg', '@angular-helpers/ai');
      nextFixture.componentRef.setInput('releaseChannel', 'next');
      nextFixture.detectChanges();

      const nextContainer = nextFixture.nativeElement.firstElementChild as HTMLElement;
      expect(nextContainer.getAttribute('lang')).toBe('es');
      expect(
        nextFixture.nativeElement
          .querySelector('[data-testid="install-channel-badge"]')
          ?.textContent?.trim(),
      ).toBe('Prelanzamiento (@next)');
      expect(nextFixture.nativeElement.textContent).not.toContain('Prerelease (@next)');

      const unpublishedFixture = TestBed.createComponent(PackageManagerSwitcherComponent);
      unpublishedFixture.componentRef.setInput('pkg', '@angular-helpers/core');
      unpublishedFixture.componentRef.setInput('releaseChannel', 'unpublished');
      unpublishedFixture.detectChanges();

      const unpublishedContainer = unpublishedFixture.nativeElement
        .firstElementChild as HTMLElement;
      expect(unpublishedContainer.getAttribute('lang')).toBe('es');
      expect(
        unpublishedFixture.nativeElement
          .querySelector('[data-testid="install-channel-badge"]')
          ?.textContent?.trim(),
      ).toBe('Disponible en la próxima versión');

      window.sessionStorage.clear();
    });
  });
});
