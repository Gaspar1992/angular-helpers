import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { DialogFocusTrapDirective } from './dialog-focus-trap.directive';

@Component({
  imports: [DialogFocusTrapDirective],
  template: `
    <div data-app-shell>
      <button type="button" id="bg-btn">Background</button>
    </div>

    @if (open()) {
      <div role="dialog" [appDialogFocusTrap]="open()">
        <input id="first-input" type="text" />
        <button type="button" id="disabled-btn" disabled>Disabled</button>
        <select id="mid-select">
          <option>Option</option>
        </select>
        <a id="last-link" href="#docs">Docs</a>
      </div>
    }
  `,
})
class DialogHostComponent {
  readonly open = signal(true);
}

describe('DialogFocusTrapDirective', () => {
  it('sets inert on background app shell while open and removes it on close', () => {
    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('[data-app-shell]') as HTMLElement;
    expect(shell.hasAttribute('inert')).toBe(true);

    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(false);
  });

  it('traps Tab and Shift+Tab across visible enabled focusable elements', () => {
    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();

    const first = fixture.nativeElement.querySelector('#first-input') as HTMLInputElement;
    const last = fixture.nativeElement.querySelector('#last-link') as HTMLAnchorElement;

    last.focus();
    const tabForward = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabForward);
    expect(tabForward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);

    first.focus();
    const tabBackward = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabBackward);
    expect(tabBackward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);

    // Non-Tab keys are ignored
    const arrowEvent = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(arrowEvent);
    expect(arrowEvent.defaultPrevented).toBe(false);

    // Middle element Tab does not prevent default
    const mid = fixture.nativeElement.querySelector('#mid-select') as HTMLSelectElement;
    mid.focus();
    const tabMid = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabMid);
    expect(tabMid.defaultPrevented).toBe(false);

    // Focus outside container wraps to first on Tab and last on Shift+Tab
    const bgBtn = fixture.nativeElement.querySelector('#bg-btn') as HTMLButtonElement;
    bgBtn.focus();
    const tabFromOutside = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabFromOutside);
    expect(tabFromOutside.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
  });

  it('prevents Tab when dialog has no visible enabled focusable elements and skips hidden/inert ones', () => {
    @Component({
      imports: [DialogFocusTrapDirective],
      template: `
        <div role="dialog" [appDialogFocusTrap]="active()" [inertSelector]="selector()">
          <button type="button" hidden>Hidden attr</button>
          <div inert><button type="button">Inert child</button></div>
          <button type="button" style="display: none">Display none</button>
          <button type="button" style="visibility: hidden">Visibility hidden</button>
        </div>
      `,
    })
    class EmptyDialogHostComponent {
      readonly active = signal(true);
      readonly selector = signal('');
    }

    const fixture = TestBed.createComponent(EmptyDialogHostComponent);
    fixture.detectChanges();

    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(tabEvent);
    expect(tabEvent.defaultPrevented).toBe(true);

    // Inactive trap ignores Tab
    fixture.componentInstance.active.set(false);
    fixture.detectChanges();
    const inactiveTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(inactiveTab);
    expect(inactiveTab.defaultPrevented).toBe(false);
  });
});
