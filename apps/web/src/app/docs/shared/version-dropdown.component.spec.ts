import { VersionDropdownComponent } from './version-dropdown.component';
import { DocsVersionService } from '../services/docs-version.service';
import { render, provideMockService } from '@angular-helpers/testing';
import { signal } from '@angular/core';

describe('VersionDropdownComponent', () => {
  async function setup(customOptions?: { value: any; label: string }[]) {
    const versionSignal = signal('v21');
    const result = await render(VersionDropdownComponent, {
      providers: [
        provideMockService(DocsVersionService, {
          version: versionSignal,
        }),
      ],
      detectInitialChanges: false,
    });

    if (customOptions) {
      (result.component as any).options = customOptions;
    }
    result.fixture.componentRef.changeDetectorRef.markForCheck();
    result.fixture.detectChanges();
    return { ...result, versionSignal };
  }

  it('should create and verify accessible combobox and role="combobox"', async () => {
    const { query } = await setup();
    const triggerBtn = query('[role="combobox"]');
    expect(triggerBtn).toBeTruthy();
    expect(triggerBtn?.getAttribute('aria-haspopup')).toBe('listbox');
    expect(triggerBtn?.getAttribute('aria-expanded')).toBe('false');
  });

  it('should open dropdown and verify options', async () => {
    const { query, queryAll, click } = await setup();
    click('[role="combobox"]');

    const triggerBtn = query('[role="combobox"]');
    expect(triggerBtn?.getAttribute('aria-expanded')).toBe('true');

    expect(query('[role="listbox"]')).toBeTruthy();
    expect(queryAll('[role="option"]').length).toBe(2);
  });

  it('should navigate options on keydown, update aria-activedescendant, support Home/End, and select on Enter', async () => {
    const { query, fixture } = await setup();
    const triggerBtn = query('[role="combobox"]') as HTMLElement;

    expect(triggerBtn.getAttribute('aria-activedescendant')).toBeNull();

    triggerBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('true');
    expect(triggerBtn.getAttribute('aria-activedescendant')).toBe('version-option-v21');

    const checkmark = fixture.nativeElement.querySelector('[role="option"] [aria-hidden="true"]');
    expect(checkmark?.textContent?.trim()).toBe('✓');

    triggerBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    fixture.detectChanges();
    expect(triggerBtn.getAttribute('aria-activedescendant')).toBe('version-option-v22');

    triggerBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    fixture.detectChanges();
    expect(triggerBtn.getAttribute('aria-activedescendant')).toBe('version-option-v21');

    triggerBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    fixture.detectChanges();
    expect(triggerBtn.getAttribute('aria-activedescendant')).toBe('version-option-v22');

    const versionService = fixture.debugElement.injector.get(DocsVersionService);
    triggerBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();

    expect(versionService.setVersion).toHaveBeenCalledWith('v22');
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
    expect(triggerBtn.getAttribute('aria-activedescendant')).toBeNull();
  });

  it('should open dropdown on ArrowUp when closed', async () => {
    const { query, fixture } = await setup();
    const triggerBtn = query('[role="combobox"]') as HTMLElement;

    const arrowUpEvent = new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true });
    triggerBtn.dispatchEvent(arrowUpEvent);
    fixture.detectChanges();

    expect(arrowUpEvent.defaultPrevented).toBe(true);
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('true');
    expect(triggerBtn.getAttribute('aria-activedescendant')).toBe('version-option-v21');
  });

  it('should close dropdown on Escape', async () => {
    const { query, click, fixture } = await setup();
    click('[role="combobox"]');

    const triggerBtn = query('[role="combobox"]') as HTMLElement;
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('true');

    triggerBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
  });

  it('should hide the dropdown completely when only one option is available', async () => {
    const { query } = await setup([{ value: 'v21', label: 'Angular v21' }]);
    expect(query('[role="combobox"]')).toBeNull();
  });

  it('should close open listbox on Tab without blocking native focus movement', async () => {
    const { query, click, fixture } = await setup();
    click('[role="combobox"]');

    const triggerBtn = query('[role="combobox"]') as HTMLElement;
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('true');

    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    triggerBtn.dispatchEvent(tabEvent);
    fixture.detectChanges();

    expect(tabEvent.defaultPrevented).toBe(false);
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('should compute an accessible name starting with the visible Angular version and update when version changes', async () => {
    const { query, click, fixture, versionSignal } = await setup();
    const triggerBtn = query('#version-combobox-trigger') as HTMLButtonElement;

    expect(triggerBtn.textContent).toContain('Angular v21');
    expect(triggerBtn.getAttribute('aria-label')).toBe('Angular v21, select documentation version');
    expect(triggerBtn.getAttribute('aria-label')?.startsWith('Angular v21')).toBe(true);

    versionSignal.set('v22');
    fixture.detectChanges();

    expect(triggerBtn.textContent).toContain('Angular v22');
    expect(triggerBtn.getAttribute('aria-label')).toBe('Angular v22, select documentation version');
    expect(triggerBtn.getAttribute('aria-label')?.startsWith('Angular v22')).toBe(true);

    click('#version-combobox-trigger');
    const listbox = query('#version-listbox') as HTMLElement;
    expect(listbox.getAttribute('aria-label')).toBe('Angular documentation versions');
  });
});
