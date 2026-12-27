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

    expect(host.querySelectorAll('app-demo-card').length).toBe(2);
    expect(host.querySelectorAll('section.demo-card').length).toBe(0);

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
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('ng add @angular-helpers/schematics');
    expect(announceMock).toHaveBeenCalledWith('Angular CLI schematic command copied to clipboard');
    expect(copyBtn.textContent?.trim()).toBe('Copied');

    vi.advanceTimersByTime(1900);
    fixture.detectChanges();
    expect(copyBtn.textContent?.trim()).toBe('Copy');
  });

  it('handles missing clipboard API and roving focus tab index selection safely', () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const copyBtn = host.querySelector(
      '[data-testid="schematics-copy-command"]',
    ) as HTMLButtonElement;
    expect(() => copyBtn.click()).not.toThrow();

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
  });

  it('exposes tablist/tab/tabpanel ARIA semantics and supports roving focus on generated file tabs', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const tablist = host.querySelector<HTMLElement>(
      '[role="tablist"][aria-label="Generated files"]',
    );
    expect(tablist).not.toBeNull();

    const tabs = Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
    expect(tabs.length).toBe(2);

    const panel = host.querySelector<HTMLElement>('#schematics-file-panel[role="tabpanel"]');
    expect(panel).not.toBeNull();

    expect(tabs[0].id).toBe('schematics-file-tab-0');
    expect(tabs[1].id).toBe('schematics-file-tab-1');
    expect(tabs[0].getAttribute('aria-controls')).toBe('schematics-file-panel');
    expect(tabs[1].getAttribute('aria-controls')).toBe('schematics-file-panel');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('tabindex')).toBe('0');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');
    expect(tabs[1].getAttribute('tabindex')).toBe('-1');
    expect(panel?.getAttribute('aria-labelledby')).toBe('schematics-file-tab-0');

    // Click updates selected state and panel linkage
    tabs[1].click();
    fixture.detectChanges();
    expect(tabs[0].getAttribute('aria-selected')).toBe('false');
    expect(tabs[0].getAttribute('tabindex')).toBe('-1');
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('tabindex')).toBe('0');
    expect(panel?.getAttribute('aria-labelledby')).toBe('schematics-file-tab-1');

    // Keyboard navigation via appRovingFocus (ArrowLeft, ArrowRight, End, Home)
    tabs[1].focus();
    tablist?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('tabindex')).toBe('0');
    expect(panel?.getAttribute('aria-labelledby')).toBe('schematics-file-tab-0');

    tablist?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('tabindex')).toBe('0');
    expect(panel?.getAttribute('aria-labelledby')).toBe('schematics-file-tab-1');

    tablist?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(panel?.getAttribute('aria-labelledby')).toBe('schematics-file-tab-0');

    tablist?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(panel?.getAttribute('aria-labelledby')).toBe('schematics-file-tab-1');
  });
});
