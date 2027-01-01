import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { SchematicsDemoComponent } from './schematics-demo.component';

describe('SchematicsDemoComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    announceMock = vi.fn();
    TestBed.configureTestingModule({
      imports: [SchematicsDemoComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('switches between ng-add, api-service, and signal-store schematics and updates CLI command', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelectorAll('app-demo-card').length).toBe(1);
    expect(host.querySelectorAll('section.demo-card').length).toBe(0);
    expect(
      host.querySelector('app-demo-card [data-testid="schematics-options-card"]'),
    ).not.toBeNull();
    expect(
      host.querySelector('app-demo-card [data-testid="schematics-preview-card"]'),
    ).not.toBeNull();

    const cmd = host.querySelector('[data-testid="schematics-cli-command"]') as HTMLElement;
    expect(cmd.textContent?.trim()).toBe('ng add @angular-helpers/schematics');

    const apiTab = host.querySelector(
      '[data-testid="schematics-tab-api-service"]',
    ) as HTMLButtonElement;
    apiTab.click();
    fixture.detectChanges();
    expect(cmd.textContent?.trim()).toContain(
      'ng generate @angular-helpers/schematics:api-service location-tracker',
    );
    expect(host.textContent).toContain('location-tracker.service.ts');

    const storeTab = host.querySelector(
      '[data-testid="schematics-tab-signal-store"]',
    ) as HTMLButtonElement;
    storeTab.click();
    fixture.detectChanges();
    expect(cmd.textContent?.trim()).toContain(
      'ng generate @angular-helpers/schematics:signal-store tasks',
    );
    expect(host.textContent).toContain('tasks.store.ts');
  });

  it('updates ng-add CLI options and switches generated file tabs', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const cmd = host.querySelector('[data-testid="schematics-cli-command"]') as HTMLElement;

    const projectInput = host.querySelector('#ng-add-project') as HTMLInputElement;
    projectInput.value = 'demo-app';
    projectInput.dispatchEvent(new Event('input'));

    const skipInstall = host.querySelector('input[type="checkbox"]') as HTMLInputElement;
    skipInstall.checked = true;
    skipInstall.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(cmd.textContent?.trim()).toBe(
      'ng add @angular-helpers/schematics --project=demo-app --skip-install',
    );

    const fileButtons = Array.from(
      host.querySelectorAll('[data-testid="schematics-preview-card"] button'),
    ).filter((btn) => btn.textContent?.includes('package.json'));
    (fileButtons[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.textContent).toContain('@angular-helpers/browser-web-apis');
  });

  it('configures api-service options including custom preset, flat, skip-tests, and empty fallbacks', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const cmd = host.querySelector('[data-testid="schematics-cli-command"]') as HTMLElement;

    (host.querySelector('[data-testid="schematics-tab-api-service"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const nameInput = host.querySelector('#api-name') as HTMLInputElement;
    nameInput.value = 'myCustomApi';
    nameInput.dispatchEvent(new Event('input'));

    const presetSelect = host.querySelector('#api-preset') as HTMLSelectElement;
    presetSelect.value = 'custom';
    presetSelect.dispatchEvent(new Event('change'));

    const pathInput = host.querySelector('#api-path') as HTMLInputElement;
    pathInput.value = 'src/app/custom/';
    pathInput.dispatchEvent(new Event('input'));

    const checkboxes = Array.from(
      host.querySelectorAll('[data-testid="schematics-options-card"] input[type="checkbox"]'),
    ) as HTMLInputElement[];
    checkboxes[0].checked = true;
    checkboxes[0].dispatchEvent(new Event('change'));
    checkboxes[1].checked = true;
    checkboxes[1].dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(cmd.textContent?.trim()).toBe(
      'ng generate @angular-helpers/schematics:api-service my-custom-api --path=src/app/custom/ --flat --skip-tests',
    );
    expect(host.textContent).toContain('src/app/custom/my-custom-api.service.ts');
    expect(host.textContent).not.toContain('my-custom-api.service.spec.ts');

    // Empty name & path fall back to defaults
    nameInput.value = '   ';
    nameInput.dispatchEvent(new Event('input'));
    pathInput.value = '';
    pathInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(cmd.textContent?.trim()).toBe(
      'ng generate @angular-helpers/schematics:api-service location-tracker --flat --skip-tests',
    );
    expect(host.textContent).toContain('src/app/services/location-tracker.service.ts');
  });

  it('configures signal-store options including entity, flat, skip-tests, and empty fallbacks', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const cmd = host.querySelector('[data-testid="schematics-cli-command"]') as HTMLElement;

    (
      host.querySelector('[data-testid="schematics-tab-signal-store"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    const nameInput = host.querySelector('#store-name') as HTMLInputElement;
    nameInput.value = 'cartItems';
    nameInput.dispatchEvent(new Event('input'));

    const entityInput = host.querySelector('#store-entity') as HTMLInputElement;
    entityInput.value = 'CartProduct';
    entityInput.dispatchEvent(new Event('input'));

    const pathInput = host.querySelector('#store-path') as HTMLInputElement;
    pathInput.value = 'src/app/state/';
    pathInput.dispatchEvent(new Event('input'));

    const checkboxes = Array.from(
      host.querySelectorAll('[data-testid="schematics-options-card"] input[type="checkbox"]'),
    ) as HTMLInputElement[];
    checkboxes[0].checked = true;
    checkboxes[0].dispatchEvent(new Event('change'));
    checkboxes[1].checked = true;
    checkboxes[1].dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(cmd.textContent?.trim()).toBe(
      'ng generate @angular-helpers/schematics:signal-store cart-items --entity=CartProduct --path=src/app/state/ --flat --skip-tests',
    );
    expect(host.textContent).toContain('src/app/state/cart-items.store.ts');
    expect(host.textContent).not.toContain('cart-items.store.spec.ts');

    // Empty inputs fall back to defaults
    nameInput.value = '';
    nameInput.dispatchEvent(new Event('input'));
    entityInput.value = '  ';
    entityInput.dispatchEvent(new Event('input'));
    pathInput.value = '';
    pathInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(cmd.textContent?.trim()).toBe(
      'ng generate @angular-helpers/schematics:signal-store tasks --flat --skip-tests',
    );
    expect(host.textContent).toContain('src/app/stores/tasks.store.ts');
  });

  it('clamps selectedFileIndex when --skip-tests removes .spec.ts and does not jump back when re-enabled', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const getFileTabs = (): HTMLButtonElement[] =>
      Array.from(host.querySelectorAll('[data-testid="schematics-preview-card"] button')).filter(
        (btn): btn is HTMLButtonElement =>
          btn.getAttribute('data-testid') !== 'schematics-copy-command' &&
          !btn.closest('app-code-block'),
      );

    const scenarios: ReadonlyArray<{
      tabTestId: string;
      primaryFileSuffix: string;
      specFileSuffix: string;
      primaryCodeSnippet: string;
      specCodeSnippet: string;
    }> = [
      {
        tabTestId: 'schematics-tab-api-service',
        primaryFileSuffix: '.service.ts',
        specFileSuffix: '.service.spec.ts',
        primaryCodeSnippet: "@Injectable({ providedIn: 'root' })",
        specCodeSnippet: "describe('LocationTrackerService'",
      },
      {
        tabTestId: 'schematics-tab-signal-store',
        primaryFileSuffix: '.store.ts',
        specFileSuffix: '.store.spec.ts',
        primaryCodeSnippet: 'export class TasksStore',
        specCodeSnippet: "describe('TasksStore'",
      },
    ];

    for (const scenario of scenarios) {
      (host.querySelector(`[data-testid="${scenario.tabTestId}"]`) as HTMLButtonElement).click();
      fixture.detectChanges();

      let tabs = getFileTabs();
      expect(tabs.length).toBe(2);
      expect(tabs[0].textContent).toContain(scenario.primaryFileSuffix);
      expect(tabs[1].textContent).toContain(scenario.specFileSuffix);
      expect(tabs[0].classList.contains('bg-primary/15')).toBe(true);
      expect(tabs[1].classList.contains('bg-primary/15')).toBe(false);

      // Select the .spec.ts tab
      tabs[1].click();
      fixture.detectChanges();
      expect(tabs[0].classList.contains('bg-primary/15')).toBe(false);
      expect(tabs[1].classList.contains('bg-primary/15')).toBe(true);
      expect(host.querySelector('app-code-block')?.textContent).toContain(scenario.specCodeSnippet);

      // Enable --skip-tests: sole remaining tab must stay active
      const checkboxes = Array.from(
        host.querySelectorAll('[data-testid="schematics-options-card"] input[type="checkbox"]'),
      ) as HTMLInputElement[];
      const skipTestsCheckbox = checkboxes[1];
      skipTestsCheckbox.checked = true;
      skipTestsCheckbox.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      tabs = getFileTabs();
      expect(tabs.length).toBe(1);
      expect(tabs[0].textContent).toContain(scenario.primaryFileSuffix);
      expect(tabs[0].classList.contains('bg-primary/15')).toBe(true);
      expect(tabs[0].classList.contains('bg-base-200/70')).toBe(false);
      expect(host.querySelector('app-code-block')?.textContent).toContain(
        scenario.primaryCodeSnippet,
      );

      // Disable --skip-tests: selection must stay on the primary tab instead of jumping back to .spec.ts
      skipTestsCheckbox.checked = false;
      skipTestsCheckbox.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      tabs = getFileTabs();
      expect(tabs.length).toBe(2);
      expect(tabs[0].classList.contains('bg-primary/15')).toBe(true);
      expect(tabs[1].classList.contains('bg-primary/15')).toBe(false);
      expect(host.querySelector('app-code-block')?.textContent).toContain(
        scenario.primaryCodeSnippet,
      );
    }
  });

  it('preserves .spec.ts tab selection when other options change and resets on schematic switch', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const getFileTabs = (): HTMLButtonElement[] =>
      Array.from(host.querySelectorAll('[data-testid="schematics-preview-card"] button')).filter(
        (btn): btn is HTMLButtonElement =>
          btn.getAttribute('data-testid') !== 'schematics-copy-command' &&
          !btn.closest('app-code-block'),
      );

    // Switch to api-service and select .spec.ts tab
    (host.querySelector('[data-testid="schematics-tab-api-service"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    getFileTabs()[1].click();
    fixture.detectChanges();
    expect(getFileTabs()[1].classList.contains('bg-primary/15')).toBe(true);

    // Modify name, preset, path, and --flat while .spec.ts is selected
    const apiNameInput = host.querySelector('#api-name') as HTMLInputElement;
    apiNameInput.value = 'geo-watcher';
    apiNameInput.dispatchEvent(new Event('input'));

    const apiPresetSelect = host.querySelector('#api-preset') as HTMLSelectElement;
    apiPresetSelect.value = 'clipboard';
    apiPresetSelect.dispatchEvent(new Event('change'));

    const apiPathInput = host.querySelector('#api-path') as HTMLInputElement;
    apiPathInput.value = 'src/app/browser';
    apiPathInput.dispatchEvent(new Event('input'));

    const apiFlatCheckbox = host.querySelectorAll(
      '[data-testid="schematics-options-card"] input[type="checkbox"]',
    )[0] as HTMLInputElement;
    apiFlatCheckbox.checked = true;
    apiFlatCheckbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const apiTabs = getFileTabs();
    expect(apiTabs.length).toBe(2);
    expect(apiTabs[0].classList.contains('bg-primary/15')).toBe(false);
    expect(apiTabs[1].classList.contains('bg-primary/15')).toBe(true);
    expect(apiTabs[1].textContent?.trim()).toBe('src/app/browser/geo-watcher.service.spec.ts');
    expect(host.querySelector('app-code-block')?.textContent).toContain(
      "describe('GeoWatcherService'",
    );

    // Switching schematic resets selected tab to index 0
    (
      host.querySelector('[data-testid="schematics-tab-signal-store"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    let storeTabs = getFileTabs();
    expect(storeTabs.length).toBe(2);
    expect(storeTabs[0].classList.contains('bg-primary/15')).toBe(true);
    expect(storeTabs[1].classList.contains('bg-primary/15')).toBe(false);

    // Select .store.spec.ts and change store options
    storeTabs[1].click();
    fixture.detectChanges();

    const storeNameInput = host.querySelector('#store-name') as HTMLInputElement;
    storeNameInput.value = 'orders';
    storeNameInput.dispatchEvent(new Event('input'));

    const storeEntityInput = host.querySelector('#store-entity') as HTMLInputElement;
    storeEntityInput.value = 'OrderRecord';
    storeEntityInput.dispatchEvent(new Event('input'));

    const storeFlatCheckbox = host.querySelectorAll(
      '[data-testid="schematics-options-card"] input[type="checkbox"]',
    )[0] as HTMLInputElement;
    storeFlatCheckbox.checked = true;
    storeFlatCheckbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    storeTabs = getFileTabs();
    expect(storeTabs[0].classList.contains('bg-primary/15')).toBe(false);
    expect(storeTabs[1].classList.contains('bg-primary/15')).toBe(true);
    expect(storeTabs[1].textContent?.trim()).toBe('src/app/stores/orders.store.spec.ts');
    expect(host.querySelector('app-code-block')?.textContent).toContain("describe('OrdersStore'");
  });

  it('copies the generated Angular CLI command to clipboard and resets copied state', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const copyBtn = host.querySelector(
      '[data-testid="schematics-copy-command"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('ng add @angular-helpers/schematics');
    expect(announceMock).toHaveBeenCalledWith('Angular CLI schematic command copied to clipboard');
    expect(copyBtn.textContent?.trim()).toBe('Copied');

    // Rapid second click extends timer instead of resetting early
    vi.advanceTimersByTime(1000);
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    vi.advanceTimersByTime(1000);
    fixture.detectChanges();
    expect(copyBtn.textContent?.trim()).toBe('Copied');

    vi.advanceTimersByTime(800);
    fixture.detectChanges();
    expect(copyBtn.textContent?.trim()).toBe('Copy');
  });

  it('shows Copy failed and announces failure when CLI command copy rejects, clearing prior copied state and timers on destroy', async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Clipboard denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const copyBtn = host.querySelector(
      '[data-testid="schematics-copy-command"]',
    ) as HTMLButtonElement;

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(copyBtn.textContent?.trim()).toBe('Copied');

    vi.advanceTimersByTime(500);
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(copyBtn.textContent?.trim()).toBe('Copy failed');
    expect(announceMock).toHaveBeenCalledWith(
      'Failed to copy Angular CLI schematic command to clipboard',
    );

    clearTimeoutSpy.mockClear();
    fixture.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('falls back to legacy execCommand when navigator.clipboard is missing and handles roving focus tab selection safely', async () => {
    vi.useFakeTimers();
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
      const fixture = TestBed.createComponent(SchematicsDemoComponent);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      const copyBtn = host.querySelector(
        '[data-testid="schematics-copy-command"]',
      ) as HTMLButtonElement;
      expect(() => copyBtn.click()).not.toThrow();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();

      expect(execCommandMock).toHaveBeenCalledWith('copy');
      expect(copyBtn.textContent?.trim()).toBe('Copied');
      expect(announceMock).toHaveBeenCalledWith(
        'Angular CLI schematic command copied to clipboard',
      );

      // When execCommand also fails, show Copy failed and announce failure
      execCommandMock.mockReturnValueOnce(false);
      announceMock.mockClear();
      copyBtn.click();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();

      expect(copyBtn.textContent?.trim()).toBe('Copy failed');
      expect(announceMock).toHaveBeenCalledWith(
        'Failed to copy Angular CLI schematic command to clipboard',
      );

      const component = fixture.componentInstance as unknown as {
        selectSchematicByIndex: (index: number) => void;
      };
      component.selectSchematicByIndex(1);
      fixture.detectChanges();
      expect(
        host.querySelector('[data-testid="schematics-cli-command"]')?.textContent?.trim(),
      ).toContain('api-service');

      component.selectSchematicByIndex(99);
      fixture.detectChanges();
      expect(
        host.querySelector('[data-testid="schematics-cli-command"]')?.textContent?.trim(),
      ).toContain('api-service');
    } finally {
      Object.defineProperty(document, 'execCommand', {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
    }
  });

  it('shows authentic @angular-helpers/schematics snippets for each schematic without injectPlatform', async () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const getViewTab = (label: string): HTMLButtonElement =>
      Array.from(host.querySelectorAll('app-demo-card [role="tab"]')).find(
        (btn) => btn.textContent?.trim() === label,
      ) as HTMLButtonElement;

    const scenarios: ReadonlyArray<{
      tabTestId: string;
      expectedTs: string;
      expectedHtml: string;
      expectedTsFilename: string;
    }> = [
      {
        tabTestId: 'schematics-tab-ng-add',
        expectedTs: 'ng add @angular-helpers/schematics',
        expectedHtml: 'cliCommand()',
        expectedTsFilename: 'schematics-ng-add.component.ts',
      },
      {
        tabTestId: 'schematics-tab-api-service',
        expectedTs: 'ng generate @angular-helpers/schematics:api-service',
        expectedHtml: 'apiPreset()',
        expectedTsFilename: 'schematics-api-service.component.ts',
      },
      {
        tabTestId: 'schematics-tab-signal-store',
        expectedTs: 'ng generate @angular-helpers/schematics:signal-store',
        expectedHtml: 'entityName()',
        expectedTsFilename: 'schematics-signal-store.component.ts',
      },
    ];

    for (const scenario of scenarios) {
      (host.querySelector(`[data-testid="${scenario.tabTestId}"]`) as HTMLButtonElement).click();
      fixture.detectChanges();

      getViewTab('TypeScript').click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const tsPanel = host.querySelector('app-demo-card [id$="-panel-ts"]') as HTMLElement;
      expect(tsPanel.textContent).toContain(scenario.expectedTs);
      expect(tsPanel.textContent).toContain(scenario.expectedTsFilename);
      expect(tsPanel.textContent).not.toContain('injectPlatform');
      expect(tsPanel.textContent).not.toContain('@angular-helpers/core');

      getViewTab('HTML').click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const htmlPanel = host.querySelector('app-demo-card [id$="-panel-html"]') as HTMLElement;
      expect(htmlPanel.textContent).toContain(scenario.expectedHtml);
      expect(htmlPanel.textContent).not.toContain('injectPlatform');
    }
  });
});
