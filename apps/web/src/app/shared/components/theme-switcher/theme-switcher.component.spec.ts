import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { type ThemePreference, ThemeService } from '../../../core/services/theme.service';
import { ThemeSwitcherComponent } from './theme-switcher.component';

describe('ThemeSwitcherComponent', () => {
  const preference = signal<ThemePreference>('system');
  const resolvedTheme = signal<'light' | 'dark'>('dark');
  let setPreferenceSpy: ReturnType<typeof vi.fn>;
  let announceSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    preference.set('system');
    resolvedTheme.set('dark');
    setPreferenceSpy = vi.fn((next: ThemePreference) => {
      preference.set(next);
      if (next === 'light' || next === 'dark') {
        resolvedTheme.set(next);
      }
    });
    announceSpy = vi.fn();

    TestBed.configureTestingModule({
      imports: [ThemeSwitcherComponent],
      providers: [
        {
          provide: ThemeService,
          useValue: {
            preference: preference.asReadonly(),
            resolvedTheme: resolvedTheme.asReadonly(),
            setPreference: setPreferenceSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders accessible popover trigger, opens menu, navigates with keyboard, and restores focus on Escape', async () => {
    const fixture = TestBed.createComponent(ThemeSwitcherComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-label')).toContain('System');
    expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();

    const triggerIcon = trigger.querySelector('svg');
    expect(triggerIcon?.getAttribute('width')).toBe('16');
    expect(triggerIcon?.getAttribute('height')).toBe('16');
    expect(triggerIcon?.getAttribute('aria-hidden')).toBe('true');

    // Open menu via click
    trigger.click();
    fixture.detectChanges();
    await Promise.resolve();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const menu = fixture.nativeElement.querySelector('[role="menu"]') as HTMLElement;
    expect(menu).toBeTruthy();

    const items = Array.from(
      menu.querySelectorAll('[role="menuitemradio"]'),
    ) as HTMLButtonElement[];
    expect(items.map((item) => item.textContent?.trim())).toEqual(['System', 'Light', 'Dark']);
    expect(items[0].getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(items[0]);

    for (const item of items) {
      const icon = item.querySelector('span svg');
      expect(icon?.getAttribute('width')).toBe('15');
      expect(icon?.getAttribute('height')).toBe('15');
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
    }

    // ArrowDown moves to Light, End moves to Dark, Home moves to System
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);

    items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[2]);

    items[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);

    // ArrowUp wraps to Dark
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[2]);

    // Escape closes menu and restores focus to trigger
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('opens popover on ArrowDown (focusing first item) and ArrowUp (focusing last item) from trigger', async () => {
    const fixture = TestBed.createComponent(ThemeSwitcherComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;

    const downEvent = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
    trigger.dispatchEvent(downEvent);
    fixture.detectChanges();
    await Promise.resolve();

    expect(downEvent.defaultPrevented).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    let items = Array.from(
      fixture.nativeElement.querySelectorAll('[role="menuitemradio"]'),
    ) as HTMLButtonElement[];
    expect(document.activeElement).toBe(items[0]);

    // Close and reopen with ArrowUp -> focuses last item (Dark)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    const upEvent = new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true });
    trigger.dispatchEvent(upEvent);
    fixture.detectChanges();
    await Promise.resolve();

    expect(upEvent.defaultPrevented).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    items = Array.from(
      fixture.nativeElement.querySelectorAll('[role="menuitemradio"]'),
    ) as HTMLButtonElement[];
    expect(document.activeElement).toBe(items[items.length - 1]);
  });

  it('selects theme from popover, announces change via LiveAnnouncerService, and closes on outside click', async () => {
    const fixture = TestBed.createComponent(ThemeSwitcherComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();
    await Promise.resolve();

    const lightBtn = Array.from(
      fixture.nativeElement.querySelectorAll('[role="menuitemradio"]'),
    ).find((el) => (el as HTMLElement).textContent?.trim() === 'Light') as HTMLButtonElement;
    expect(lightBtn).toBeTruthy();

    lightBtn.click();
    fixture.detectChanges();

    expect(setPreferenceSpy).toHaveBeenCalledWith('light');
    expect(announceSpy).toHaveBeenCalledWith('Theme set to Light');
    expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopen and click outside to dismiss
    trigger.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeTruthy();

    document.body.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();
  });

  it('renders mobile segmented control variant with 3 radio buttons and announces selection', () => {
    const fixture = TestBed.createComponent(ThemeSwitcherComponent);
    fixture.componentRef.setInput('variant', 'segmented');
    fixture.detectChanges();

    const radiogroup = fixture.nativeElement.querySelector('[role="radiogroup"]') as HTMLElement;
    expect(radiogroup).toBeTruthy();

    const radios = Array.from(radiogroup.querySelectorAll('[role="radio"]')) as HTMLButtonElement[];
    expect(radios.map((radio) => radio.textContent?.trim())).toEqual(['System', 'Light', 'Dark']);
    expect(radios[0].getAttribute('aria-checked')).toBe('true');

    for (const radio of radios) {
      const icon = radio.querySelector('svg');
      expect(icon?.getAttribute('width')).toBe('15');
      expect(icon?.getAttribute('height')).toBe('15');
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
    }

    radios[2].click();
    fixture.detectChanges();

    expect(setPreferenceSpy).toHaveBeenCalledWith('dark');
    expect(announceSpy).toHaveBeenCalledWith('Theme set to Dark');
    expect(radios[2].getAttribute('aria-checked')).toBe('true');
  });

  it('omits aria-controls when collapsed, sets tabindex="-1" on menu items, and closes on Tab and focusout', async () => {
    const fixture = TestBed.createComponent(ThemeSwitcherComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-controls')).toBeNull();

    trigger.click();
    fixture.detectChanges();
    await Promise.resolve();

    expect(trigger.getAttribute('aria-controls')).toBe('theme-switcher-menu');

    const items = Array.from(
      fixture.nativeElement.querySelectorAll('[role="menuitemradio"]'),
    ) as HTMLButtonElement[];
    expect(items.every((item) => item.getAttribute('tabindex') === '-1')).toBe(true);

    // Tab closes the menu without blocking native focus movement
    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    items[0].dispatchEvent(tabEvent);
    fixture.detectChanges();

    expect(tabEvent.defaultPrevented).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();

    // Reopen and verify focusout outside the switcher closes the menu
    trigger.click();
    fixture.detectChanges();
    await Promise.resolve();
    expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeTruthy();

    const outsideButton = document.createElement('button');
    document.body.appendChild(outsideButton);
    try {
      const activeItem = fixture.nativeElement.querySelector(
        '[role="menuitemradio"]',
      ) as HTMLButtonElement;
      activeItem.dispatchEvent(
        new FocusEvent('focusout', { relatedTarget: outsideButton, bubbles: true }),
      );
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[role="menu"]')).toBeNull();
    } finally {
      outsideButton.remove();
    }
  });

  it('supports roving tabindex and Arrow/Home/End keyboard selection in segmented radiogroup mode', () => {
    const fixture = TestBed.createComponent(ThemeSwitcherComponent);
    fixture.componentRef.setInput('variant', 'segmented');
    fixture.detectChanges();

    const radios = Array.from(
      fixture.nativeElement.querySelectorAll('[role="radiogroup"] [role="radio"]'),
    ) as HTMLButtonElement[];

    expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);

    radios[0].focus();
    radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(setPreferenceSpy).toHaveBeenLastCalledWith('light');
    expect(document.activeElement).toBe(radios[1]);
    expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);

    radios[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();

    expect(setPreferenceSpy).toHaveBeenLastCalledWith('dark');
    expect(document.activeElement).toBe(radios[2]);
    expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);

    radios[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();

    expect(setPreferenceSpy).toHaveBeenLastCalledWith('system');
    expect(document.activeElement).toBe(radios[0]);
    expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);

    radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();

    expect(setPreferenceSpy).toHaveBeenLastCalledWith('dark');
    expect(document.activeElement).toBe(radios[2]);

    radios[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();

    expect(setPreferenceSpy).toHaveBeenLastCalledWith('light');
    expect(document.activeElement).toBe(radios[1]);
  });
});
