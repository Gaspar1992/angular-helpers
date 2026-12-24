import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { RovingFocusDirective } from './roving-focus.directive';

@Component({
  imports: [RovingFocusDirective],
  template: `
    <div
      role="tablist"
      appRovingFocus="horizontal"
      (activeIndexChange)="activeTabIndex.set($event)"
    >
      @for (tab of tabs; track tab; let i = $index) {
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="activeTabIndex() === i"
          [attr.tabindex]="activeTabIndex() === i ? 0 : -1"
        >
          {{ tab }}
        </button>
      }
    </div>
  `,
})
class HorizontalHostComponent {
  readonly tabs = ['One', 'Two', 'Three'];
  readonly activeTabIndex = signal(0);
}

@Component({
  imports: [RovingFocusDirective],
  template: `
    <div
      role="menu"
      appRovingFocus="vertical"
      [manageTabindex]="true"
      (activeIndexChange)="lastIndex.set($event)"
    >
      <a role="menuitem" href="#first" tabindex="0">First</a>
      <a role="menuitem" href="#second" tabindex="-1">Second</a>
      <a role="menuitem" href="#third" tabindex="-1">Third</a>
    </div>
  `,
})
class VerticalHostComponent {
  readonly lastIndex = signal(-1);
  readonly roving = viewChild(RovingFocusDirective);
}

describe('RovingFocusDirective', () => {
  it('navigates horizontal tablists with ArrowRight, ArrowLeft, Home, and End', () => {
    const fixture = TestBed.createComponent(HorizontalHostComponent);
    fixture.detectChanges();

    const tabs = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];

    tabs[0].focus();
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTabIndex()).toBe(1);
    expect(document.activeElement).toBe(tabs[1]);

    tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTabIndex()).toBe(2);
    expect(document.activeElement).toBe(tabs[2]);

    tabs[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTabIndex()).toBe(0);
    expect(document.activeElement).toBe(tabs[0]);

    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTabIndex()).toBe(2);
    expect(document.activeElement).toBe(tabs[2]);
  });

  it('navigates vertical menus with ArrowDown, ArrowUp, Home, and End and manages tabindex', () => {
    const fixture = TestBed.createComponent(VerticalHostComponent);
    fixture.detectChanges();

    const items = Array.from(
      fixture.nativeElement.querySelectorAll('a[role="menuitem"]'),
    ) as HTMLAnchorElement[];

    fixture.componentInstance.roving()?.focusFirst();
    expect(document.activeElement).toBe(items[0]);
    expect(items[0].getAttribute('tabindex')).toBe('0');

    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    expect(items[1].getAttribute('tabindex')).toBe('0');
    expect(items[0].getAttribute('tabindex')).toBe('-1');

    items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[2]);

    items[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);

    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[2]);

    items[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);

    // Ignores unrelated keys
    const enterEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    items[0].dispatchEvent(enterEvent);
    expect(enterEvent.defaultPrevented).toBe(false);
  });

  it('handles empty containers and fallback index when no item is focused', () => {
    @Component({
      imports: [RovingFocusDirective],
      template: `
        <div role="tablist" appRovingFocus>
          @if (showItems()) {
            <button type="button" role="tab" tabindex="-1">A</button>
            <button type="button" role="tab" disabled>Disabled</button>
            <button type="button" role="tab" tabindex="-1">B</button>
          }
        </div>
      `,
    })
    class EdgeCaseHostComponent {
      readonly showItems = signal(false);
      readonly roving = viewChild(RovingFocusDirective);
    }

    const fixture = TestBed.createComponent(EdgeCaseHostComponent);
    fixture.detectChanges();

    // Empty container is a safe no-op
    fixture.componentInstance.roving()?.focusFirst();
    const tablist = fixture.nativeElement.querySelector('[role="tablist"]') as HTMLElement;
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    // When items exist without focus or tabindex="0", falls back to index 0 and skips disabled
    fixture.componentInstance.showItems.set(true);
    fixture.detectChanges();
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const enabledTabs = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]:not([disabled])'),
    ) as HTMLButtonElement[];
    expect(document.activeElement).toBe(enabledTabs[1]);
  });

  it('supports both orientation mode with ArrowRight/ArrowDown and ArrowLeft/ArrowUp', () => {
    @Component({
      imports: [RovingFocusDirective],
      template: `
        <div
          role="radiogroup"
          appRovingFocus="both"
          itemSelector="[role='radio']"
          (activeIndexChange)="activeIndex.set($event)"
        >
          @for (item of items; track item; let i = $index) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="activeIndex() === i"
              [attr.tabindex]="activeIndex() === i ? 0 : -1"
            >
              {{ item }}
            </button>
          }
        </div>
      `,
    })
    class RadioGroupHostComponent {
      readonly items = ['System', 'Light', 'Dark'];
      readonly activeIndex = signal(0);
    }

    const fixture = TestBed.createComponent(RadioGroupHostComponent);
    fixture.detectChanges();

    const radios = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="radio"]'),
    ) as HTMLButtonElement[];

    radios[0].focus();
    radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeIndex()).toBe(1);
    expect(document.activeElement).toBe(radios[1]);

    radios[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeIndex()).toBe(2);
    expect(document.activeElement).toBe(radios[2]);

    radios[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeIndex()).toBe(1);
    expect(document.activeElement).toBe(radios[1]);

    radios[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeIndex()).toBe(0);
    expect(document.activeElement).toBe(radios[0]);

    radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeIndex()).toBe(2);
    expect(document.activeElement).toBe(radios[2]);

    radios[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeIndex()).toBe(0);
    expect(document.activeElement).toBe(radios[0]);
  });
});
