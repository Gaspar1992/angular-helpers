import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PopupDismissDirective, type PopupDismissEvent } from './popup-dismiss.directive';

@Component({
  imports: [PopupDismissDirective],
  template: `
    <div
      class="popup-host"
      [appPopupDismiss]="open()"
      [restoreFocusOnEscape]="restoreOnEscape()"
      [restoreFocusTarget]="trigger"
      (popupDismiss)="onDismiss($event)"
    >
      <button #trigger type="button" (click)="open.set(true)">Trigger</button>
      @if (open()) {
        <div role="menu">
          <button type="button" class="item-1">Item 1</button>
          <button type="button" class="item-2">Item 2</button>
        </div>
      }
    </div>
    <button type="button" class="outside-btn">Outside</button>
  `,
})
class PopupHostComponent {
  readonly open = signal(false);
  readonly restoreOnEscape = signal(true);
  readonly events: PopupDismissEvent[] = [];

  onDismiss(event: PopupDismissEvent): void {
    this.events.push(event);
    this.open.set(false);
  }
}

describe('PopupDismissDirective', () => {
  it('dismisses on outside pointer click and ignores clicks inside the host', () => {
    const fixture = TestBed.createComponent(PopupHostComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    const outsideBtn = fixture.nativeElement.querySelector('.outside-btn') as HTMLButtonElement;

    // Inactive popup ignores outside clicks
    outsideBtn.click();
    expect(fixture.componentInstance.events).toEqual([]);

    trigger.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(true);

    // Click inside menu does not dismiss
    const item1 = fixture.nativeElement.querySelector('.item-1') as HTMLButtonElement;
    item1.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(true);
    expect(fixture.componentInstance.events).toEqual([]);

    // Click outside dismisses
    outsideBtn.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(false);
    expect(fixture.componentInstance.events).toEqual([
      { reason: 'outside-click', restoreFocus: false },
    ]);
  });

  it('dismisses on Escape with optional focus restoration', () => {
    const fixture = TestBed.createComponent(PopupHostComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const item1 = fixture.nativeElement.querySelector('.item-1') as HTMLButtonElement;
    item1.focus();
    expect(document.activeElement).toBe(item1);

    const escEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    item1.dispatchEvent(escEvent);
    fixture.detectChanges();

    expect(escEvent.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.open()).toBe(false);
    expect(fixture.componentInstance.events).toEqual([{ reason: 'escape', restoreFocus: true }]);
    expect(document.activeElement).toBe(trigger);

    // When restoreFocusOnEscape is false, Escape closes without restoring focus
    fixture.componentInstance.restoreOnEscape.set(false);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();

    const outsideBtn = fixture.nativeElement.querySelector('.outside-btn') as HTMLButtonElement;
    outsideBtn.focus();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();

    expect(fixture.componentInstance.open()).toBe(false);
    expect(fixture.componentInstance.events.at(-1)).toEqual({
      reason: 'escape',
      restoreFocus: false,
    });
    expect(document.activeElement).toBe(outsideBtn);
  });

  it('dismisses on Tab without preventing default navigation', () => {
    const fixture = TestBed.createComponent(PopupHostComponent);
    fixture.detectChanges();

    fixture.componentInstance.open.set(true);
    fixture.detectChanges();

    const item1 = fixture.nativeElement.querySelector('.item-1') as HTMLButtonElement;
    const tabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    item1.dispatchEvent(tabEvent);
    fixture.detectChanges();

    expect(tabEvent.defaultPrevented).toBe(false);
    expect(fixture.componentInstance.open()).toBe(false);
    expect(fixture.componentInstance.events).toEqual([{ reason: 'tab', restoreFocus: false }]);
  });

  it('dismisses on focusout when focus leaves the host, and ignores internal or null relatedTarget', () => {
    const fixture = TestBed.createComponent(PopupHostComponent);
    fixture.detectChanges();

    fixture.componentInstance.open.set(true);
    fixture.detectChanges();

    const host = fixture.nativeElement.querySelector('.popup-host') as HTMLElement;
    const item1 = fixture.nativeElement.querySelector('.item-1') as HTMLButtonElement;
    const item2 = fixture.nativeElement.querySelector('.item-2') as HTMLButtonElement;
    const outsideBtn = fixture.nativeElement.querySelector('.outside-btn') as HTMLButtonElement;

    // Moving focus within host does not dismiss
    host.dispatchEvent(new FocusEvent('focusout', { relatedTarget: item2, bubbles: true }));
    expect(fixture.componentInstance.open()).toBe(true);

    // Null relatedTarget (e.g., Safari button click quirk) does not dismiss
    host.dispatchEvent(new FocusEvent('focusout', { relatedTarget: null, bubbles: true }));
    expect(fixture.componentInstance.open()).toBe(true);

    // Moving focus outside host dismisses
    item1.dispatchEvent(new FocusEvent('focusout', { relatedTarget: outsideBtn, bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(false);
    expect(fixture.componentInstance.events).toEqual([{ reason: 'focusout', restoreFocus: false }]);
  });
});
