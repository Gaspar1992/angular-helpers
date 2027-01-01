import { signal } from '@angular/core';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PackageSwitcherComponent } from './package-switcher.component';
import { DOCS_NAV_LIBRARIES, type LibraryNav } from '../../config/docs-nav.data';
import { DocsVersionService } from '../../services/docs-version.service';

describe('PackageSwitcherComponent', () => {
  let fixture: ComponentFixture<PackageSwitcherComponent>;
  let navigateMock: ReturnType<typeof vi.fn>;
  let versionQueryParamsSignal: ReturnType<typeof signal<Record<string, string> | null>>;

  function setup(
    activeLibrary: LibraryNav | null = DOCS_NAV_LIBRARIES[1],
    initialVersionQueryParams: Record<string, string> | null = null,
    isApiExplorer = false,
    isGettingStarted = false,
  ): void {
    navigateMock = vi.fn().mockResolvedValue(true);
    versionQueryParamsSignal = signal<Record<string, string> | null>(initialVersionQueryParams);

    TestBed.configureTestingModule({
      imports: [PackageSwitcherComponent],
      providers: [
        { provide: Router, useValue: { navigate: navigateMock } },
        {
          provide: DocsVersionService,
          useValue: { versionQueryParams: versionQueryParamsSignal },
        },
      ],
    });

    fixture = TestBed.createComponent(PackageSwitcherComponent);
    fixture.componentRef.setInput('libraries', DOCS_NAV_LIBRARIES);
    fixture.componentRef.setInput('activeLibrary', activeLibrary);
    fixture.componentRef.setInput('isApiExplorer', isApiExplorer);
    fixture.componentRef.setInput('isGettingStarted', isGettingStarted);
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('should render combobox trigger with active library label and ARIA attributes', () => {
    setup(DOCS_NAV_LIBRARIES[1]);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBeNull();
    expect(trigger.getAttribute('aria-activedescendant')).toBeNull();
    expect(trigger.textContent).toContain('Browser Web APIs');
  });

  it('should display All Packages when activeLibrary is null', () => {
    setup(null);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    expect(trigger.textContent).toContain('All Packages');
  });

  it('should open listbox with All Packages, Getting Started, API Explorer, and all nine libraries on click', () => {
    setup(DOCS_NAV_LIBRARIES[1]);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe('package-switcher-listbox');

    const options = Array.from(
      fixture.nativeElement.querySelectorAll('[role="option"]'),
    ) as HTMLLIElement[];
    expect(options.length).toBe(DOCS_NAV_LIBRARIES.length + 3);
    expect(options[0].textContent).toContain('All Packages');
    expect(options[1].id).toBe('package-option-getting-started');
    expect(options[1].textContent).toContain('Getting Started');
    expect(options[2].id).toBe('package-option-api-explorer');
    expect(options[2].textContent).toContain('API Explorer');
    expect(options[2].querySelector('app-package-icon svg circle')).toBeTruthy();
    expect(options[4].getAttribute('aria-selected')).toBe('true');
    expect(options[4].textContent).toContain('Browser Web APIs');
  });

  it('should display Getting Started as active option when isGettingStarted is true and preserve version params on click', () => {
    setup(null, { v: '21' }, false, true);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    expect(trigger.textContent).toContain('Getting Started');
    expect(trigger.getAttribute('aria-label')).toBe(
      'Getting Started, switch documentation package',
    );

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-getting-started');

    const gsOption = fixture.nativeElement.querySelector(
      '#package-option-getting-started',
    ) as HTMLLIElement;
    expect(gsOption.getAttribute('aria-selected')).toBe('true');
    expect(gsOption.textContent).toContain('✓');

    gsOption.click();
    fixture.detectChanges();
    expect(navigateMock).toHaveBeenCalledWith(['/docs/getting-started'], {
      queryParams: { v: '21' },
    });
  });

  it('should display API Explorer as active option with checkmark when isApiExplorer is true', () => {
    setup(null, null, true);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    expect(trigger.textContent).toContain('API Explorer');
    expect(trigger.querySelector('app-package-icon svg circle')).toBeTruthy();

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-api-explorer');

    const explorerOption = fixture.nativeElement.querySelector(
      '#package-option-api-explorer',
    ) as HTMLLIElement;
    expect(explorerOption.getAttribute('aria-selected')).toBe('true');
    expect(explorerOption.textContent).toContain('✓');
  });

  it('should navigate to /docs/api with versionQueryParams when API Explorer option is clicked', () => {
    setup(DOCS_NAV_LIBRARIES[0]);
    const navigateSpy = vi.fn();
    fixture.componentInstance.navigate.subscribe(navigateSpy);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const explorerOption = fixture.nativeElement.querySelector(
      '#package-option-api-explorer',
    ) as HTMLLIElement;
    explorerOption.click();
    fixture.detectChanges();

    expect(navigateMock).toHaveBeenCalledWith(['/docs/api'], {
      queryParams: null,
    });
    expect(navigateSpy).toHaveBeenCalledOnce();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('should navigate with versionQueryParams (null when unversioned) and emit navigate on option click', () => {
    setup(DOCS_NAV_LIBRARIES[1]);
    const navigateSpy = vi.fn();
    fixture.componentInstance.navigate.subscribe(navigateSpy);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const securityOption = fixture.nativeElement.querySelector(
      '#package-option-security',
    ) as HTMLLIElement;
    securityOption.click();
    fixture.detectChanges();

    expect(navigateMock).toHaveBeenCalledWith(['/docs/security'], {
      queryParams: null,
    });
    expect(navigateSpy).toHaveBeenCalledOnce();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('should preserve only explicit version query param when switching packages', () => {
    setup(DOCS_NAV_LIBRARIES[1], { v: '21' });

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const securityOption = fixture.nativeElement.querySelector(
      '#package-option-security',
    ) as HTMLLIElement;
    securityOption.click();
    fixture.detectChanges();

    expect(navigateMock).toHaveBeenCalledWith(['/docs/security'], {
      queryParams: { v: '21' },
    });
  });

  it('should support full keyboard navigation (ArrowDown, ArrowUp, Home, End, Enter, Space, Escape)', () => {
    setup(DOCS_NAV_LIBRARIES[1]);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    const focusSpy = vi.spyOn(trigger, 'focus');

    // Open with ArrowDown -> highlights active option (browser-web-apis)
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-browser-web-apis');

    // Home -> All Packages
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-all-packages');

    // ArrowUp wraps to last library (schematics)
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-schematics');

    // ArrowDown wraps back to All Packages
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-all-packages');

    // End -> last library
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-schematics');

    // Escape closes dropdown, stops propagation, and restores focus
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    const stopPropSpy = vi.spyOn(escEvent, 'stopPropagation');
    trigger.dispatchEvent(escEvent);
    fixture.detectChanges();
    expect(escEvent.defaultPrevented).toBe(true);
    expect(stopPropSpy).toHaveBeenCalledOnce();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(focusSpy).toHaveBeenCalled();

    // Open with Space, jump Home, select /docs with Enter
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', cancelable: true }));
    fixture.detectChanges();

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    fixture.detectChanges();
    expect(navigateMock).toHaveBeenCalledWith(['/docs'], { queryParams: null });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('should select option with Space key when open and ignore unrelated keys when closed', () => {
    setup(null);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;

    // Unrelated key when closed does nothing
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Open with Enter
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Move down to Getting Started and select with Space
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-getting-started');
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
    fixture.detectChanges();

    expect(navigateMock).toHaveBeenCalledWith(['/docs/getting-started'], { queryParams: null });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('should close dropdown on outside click', () => {
    setup(DOCS_NAV_LIBRARIES[0]);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    document.body.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('should close open listbox on Tab without preventing default navigation', () => {
    setup(DOCS_NAV_LIBRARIES[0]);

    const trigger = fixture.nativeElement.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    trigger.dispatchEvent(tabEvent);
    fixture.detectChanges();

    expect(tabEvent.defaultPrevented).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBeNull();
  });

  it('should compute an accessible name starting with the visible active label and update on input change', () => {
    setup(null);

    const trigger = fixture.nativeElement.querySelector(
      '#package-switcher-trigger',
    ) as HTMLButtonElement;
    expect(trigger.getAttribute('aria-label')).toBe('All Packages, switch documentation package');
    expect(trigger.getAttribute('aria-label')?.startsWith('All Packages')).toBe(true);

    fixture.componentRef.setInput('activeLibrary', DOCS_NAV_LIBRARIES[0]);
    fixture.detectChanges();

    const expectedLabel = DOCS_NAV_LIBRARIES[0].label;
    expect(trigger.getAttribute('aria-label')).toBe(
      `${expectedLabel}, switch documentation package`,
    );
    expect(trigger.getAttribute('aria-label')?.startsWith(expectedLabel)).toBe(true);

    trigger.click();
    fixture.detectChanges();

    const listbox = fixture.nativeElement.querySelector('#package-switcher-listbox') as HTMLElement;
    expect(listbox.getAttribute('aria-label')).toBe('Documentation packages');
  });

  it('should display unavailable package identity with v22 badge while listing only available packages', async () => {
    const { AngularVersion } = await import('../../services/docs-version.service');
    const { getNavLibrariesForVersion } = await import('../../config/docs-nav.data');
    const yjsLibrary = DOCS_NAV_LIBRARIES.find((lib) => lib.id === 'yjs')!;
    const availableLibraries = getNavLibrariesForVersion(AngularVersion.v21).filter(
      (lib) => lib.id !== 'yjs',
    );

    setup(yjsLibrary, { v: '21' });
    fixture.componentRef.setInput('libraries', availableLibraries);
    fixture.componentRef.setInput('isUnavailableInVersion', true);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector(
      '#package-switcher-trigger',
    ) as HTMLButtonElement;
    expect(trigger.textContent).toContain('Yjs CRDT');
    expect(trigger.textContent).not.toContain('All Packages');
    expect(trigger.getAttribute('aria-label')).toBe(
      'Yjs CRDT (v22 only), switch documentation package',
    );

    const badge = trigger.querySelector('[data-testid="package-switcher-version-badge"]');
    expect(badge?.textContent?.trim()).toBe('v22');

    // Open with ArrowDown -> highlights All Packages (index 0) and lists only available libraries
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('package-option-all-packages');

    const options = Array.from(
      fixture.nativeElement.querySelectorAll('[role="option"]'),
    ) as HTMLLIElement[];
    expect(options.length).toBe(availableLibraries.length + 3);
    expect(options.some((opt) => opt.id === 'package-option-yjs')).toBe(false);
    expect(options.every((opt) => opt.getAttribute('aria-selected') === 'false')).toBe(true);
  });
});
