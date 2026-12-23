import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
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

  it('removes inert from app shell before calling focus() on the previously active element', () => {
    @Component({
      imports: [DialogFocusTrapDirective],
      template: `
        <div data-app-shell>
          <button type="button" id="search-trigger">Search</button>
        </div>

        @if (open()) {
          <div role="dialog" [appDialogFocusTrap]="open()" [restoreFocus]="restoreFocus()">
            <input id="dialog-input" type="text" />
          </div>
        }
      `,
    })
    class RestoreFocusHostComponent {
      readonly open = signal(false);
      readonly restoreFocus = signal(true);
    }

    const fixture = TestBed.createComponent(RestoreFocusHostComponent);
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('[data-app-shell]') as HTMLElement;
    const trigger = fixture.nativeElement.querySelector('#search-trigger') as HTMLButtonElement;
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(true);

    const dialogInput = fixture.nativeElement.querySelector('#dialog-input') as HTMLInputElement;
    dialogInput.focus();
    expect(document.activeElement).toBe(dialogInput);

    let inertDuringFocus: boolean | null = null;
    const originalFocus = trigger.focus.bind(trigger);
    const focusSpy = vi.spyOn(trigger, 'focus').mockImplementation(() => {
      inertDuringFocus = shell.hasAttribute('inert') || ('inert' in shell && shell.inert);
      originalFocus();
    });

    fixture.componentInstance.open.set(false);
    fixture.detectChanges();

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(inertDuringFocus).toBe(false);
    expect(shell.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(trigger);

    // When restoreFocus is false, closing does not call focus()
    focusSpy.mockClear();
    fixture.componentInstance.restoreFocus.set(false);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('handles disconnected or disabled previous focus elements safely without throwing', () => {
    @Component({
      imports: [DialogFocusTrapDirective],
      template: `
        <div data-app-shell>
          @if (showTrigger()) {
            <button type="button" id="ephemeral-trigger">Trigger</button>
          }
        </div>

        @if (open()) {
          <div role="dialog" [appDialogFocusTrap]="open()">
            <button type="button" id="close-btn">Close</button>
          </div>
        }
      `,
    })
    class DisconnectedTriggerHostComponent {
      readonly showTrigger = signal(true);
      readonly open = signal(false);
    }

    const fixture = TestBed.createComponent(DisconnectedTriggerHostComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('#ephemeral-trigger') as HTMLButtonElement;
    trigger.focus();
    const focusSpy = vi.spyOn(trigger, 'focus');

    fixture.componentInstance.open.set(true);
    fixture.detectChanges();

    // Remove the trigger from the DOM before closing the dialog
    fixture.componentInstance.showTrigger.set(false);
    fixture.detectChanges();

    expect(() => {
      fixture.componentInstance.open.set(false);
      fixture.detectChanges();
    }).not.toThrow();

    expect(focusSpy).not.toHaveBeenCalled();

    // Re-add trigger, disable it before closing
    fixture.componentInstance.showTrigger.set(true);
    fixture.detectChanges();
    const trigger2 = fixture.nativeElement.querySelector('#ephemeral-trigger') as HTMLButtonElement;
    trigger2.focus();
    const focusSpy2 = vi.spyOn(trigger2, 'focus');

    fixture.componentInstance.open.set(true);
    fixture.detectChanges();

    trigger2.setAttribute('disabled', '');
    fixture.componentInstance.open.set(false);
    fixture.detectChanges();

    expect(focusSpy2).not.toHaveBeenCalled();
  });

  it('preserves inert across nested focus traps and does not steal focus from another open dialog', () => {
    @Component({
      imports: [DialogFocusTrapDirective],
      template: `
        <div data-app-shell>
          <button type="button" id="root-trigger">Open A</button>
        </div>

        @if (openA()) {
          <div role="dialog" id="dialog-a" [appDialogFocusTrap]="openA()">
            <button type="button" id="a-btn">Inside A</button>
          </div>
        }

        @if (openB()) {
          <div role="dialog" id="dialog-b" [appDialogFocusTrap]="openB()">
            <button type="button" id="b-btn">Inside B</button>
          </div>
        }
      `,
    })
    class NestedDialogsHostComponent {
      readonly openA = signal(false);
      readonly openB = signal(false);
    }

    const fixture = TestBed.createComponent(NestedDialogsHostComponent);
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('[data-app-shell]') as HTMLElement;
    const rootTrigger = fixture.nativeElement.querySelector('#root-trigger') as HTMLButtonElement;
    rootTrigger.focus();

    fixture.componentInstance.openA.set(true);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(true);

    const aBtn = fixture.nativeElement.querySelector('#a-btn') as HTMLButtonElement;
    aBtn.focus();

    fixture.componentInstance.openB.set(true);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(true);

    const bBtn = fixture.nativeElement.querySelector('#b-btn') as HTMLButtonElement;
    bBtn.focus();

    // Closing dialog A while dialog B is focused must keep shell inert and keep focus in dialog B
    fixture.componentInstance.openA.set(false);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(bBtn);

    // Closing dialog B finally clears inert from shell
    fixture.componentInstance.openB.set(false);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(false);
  });

  it('inerts non-ancestor siblings when dialog is nested inside [data-app-shell] and skips data-dialog-backdrop', () => {
    @Component({
      imports: [DialogFocusTrapDirective],
      template: `
        <div data-app-shell>
          <a id="skip-link" href="#main">Skip</a>
          <header id="app-header"><button type="button" id="nav-btn">Nav</button></header>
          <div id="layout-root">
            @if (openNested()) {
              <div id="nested-backdrop" aria-hidden="true" data-dialog-backdrop></div>
              <aside id="nested-dialog" role="dialog" [appDialogFocusTrap]="openNested()">
                <button type="button" id="drawer-first">First</button>
                <button type="button" id="drawer-last">Last</button>
              </aside>
            }
            <main id="page-main"><button type="button" id="main-btn">Main</button></main>
          </div>
        </div>

        @if (openOuter()) {
          <div id="outer-dialog" role="dialog" [appDialogFocusTrap]="openOuter()">
            <button type="button" id="outer-btn">Outer</button>
          </div>
        }
      `,
    })
    class NestedInsideShellHostComponent {
      readonly openNested = signal(false);
      readonly openOuter = signal(false);
    }

    const fixture = TestBed.createComponent(NestedInsideShellHostComponent);
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('[data-app-shell]') as HTMLElement;
    const skipLink = fixture.nativeElement.querySelector('#skip-link') as HTMLElement;
    const header = fixture.nativeElement.querySelector('#app-header') as HTMLElement;
    const layoutRoot = fixture.nativeElement.querySelector('#layout-root') as HTMLElement;
    const main = fixture.nativeElement.querySelector('#page-main') as HTMLElement;

    fixture.componentInstance.openNested.set(true);
    fixture.detectChanges();

    const nestedDialog = fixture.nativeElement.querySelector('#nested-dialog') as HTMLElement;
    const backdrop = fixture.nativeElement.querySelector('#nested-backdrop') as HTMLElement;

    // Ancestors and dialog itself remain non-inert
    expect(shell.hasAttribute('inert')).toBe(false);
    expect(layoutRoot.hasAttribute('inert')).toBe(false);
    expect(nestedDialog.hasAttribute('inert')).toBe(false);
    expect(backdrop.hasAttribute('inert')).toBe(false);

    // Non-ancestor siblings along the path to [data-app-shell] become inert
    expect(main.hasAttribute('inert')).toBe(true);
    expect(header.hasAttribute('inert')).toBe(true);
    expect(skipLink.hasAttribute('inert')).toBe(true);

    // Opening an outer dialog inerts the whole shell without breaking nested ref counts
    fixture.componentInstance.openOuter.set(true);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(true);

    // Closing the outer dialog restores shell while keeping nested siblings inert
    fixture.componentInstance.openOuter.set(false);
    fixture.detectChanges();
    expect(shell.hasAttribute('inert')).toBe(false);
    expect(main.hasAttribute('inert')).toBe(true);
    expect(header.hasAttribute('inert')).toBe(true);

    // Closing the nested dialog removes inert from all sibling elements
    fixture.componentInstance.openNested.set(false);
    fixture.detectChanges();
    expect(main.hasAttribute('inert')).toBe(false);
    expect(header.hasAttribute('inert')).toBe(false);
    expect(skipLink.hasAttribute('inert')).toBe(false);
  });
});
