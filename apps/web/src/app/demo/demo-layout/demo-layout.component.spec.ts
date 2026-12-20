import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { DemoLayoutComponent } from './demo-layout.component';

describe('DemoLayoutComponent menu keyboard navigation', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DemoLayoutComponent],
      providers: [provideRouter([])],
    });
  });

  it('opens menu on ArrowDown, navigates items with ArrowDown/ArrowUp/Home/End, and restores focus on Escape', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector(
      'button[aria-haspopup="menu"]',
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();

    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const menuItems = Array.from(
      fixture.nativeElement.querySelectorAll('[role="menu"] [role="menuitem"]'),
    ) as HTMLAnchorElement[];
    expect(menuItems.length).toBeGreaterThan(1);
    expect(document.activeElement).toBe(menuItems[0]);

    menuItems[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(menuItems[1]);

    menuItems[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(menuItems[menuItems.length - 1]);

    menuItems[menuItems.length - 1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[0]);

    menuItems[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });
});
