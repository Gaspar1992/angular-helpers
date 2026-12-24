import { isPlatformBrowser } from '@angular/common';
import { Directive, ElementRef, PLATFORM_ID, inject, input, output } from '@angular/core';

export type PopupDismissReason = 'outside-click' | 'escape' | 'tab' | 'focusout';

export interface PopupDismissEvent {
  readonly reason: PopupDismissReason;
  readonly restoreFocus: boolean;
}

@Directive({
  selector: '[appPopupDismiss]',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscapeKey($event)',
    '(keydown)': 'handleKeydown($event)',
    '(focusout)': 'onFocusOut($event)',
  },
})
export class PopupDismissDirective {
  readonly active = input<boolean, boolean | ''>(true, {
    alias: 'appPopupDismiss',
    transform: (value) => value !== false,
  });

  readonly restoreFocusOnEscape = input<boolean>(true);
  readonly restoreFocusTarget = input<HTMLElement | null>(null);
  readonly popupDismiss = output<PopupDismissEvent>();

  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly platformId = inject(PLATFORM_ID);

  handleKeydown(event: KeyboardEvent): void {
    if (!this.active() || !isPlatformBrowser(this.platformId)) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.emitDismiss('escape', this.restoreFocusOnEscape());
    } else if (event.key === 'Tab') {
      this.emitDismiss('tab', false);
    }
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.active() || !isPlatformBrowser(this.platformId)) {
      return;
    }

    const target = event.target as Node | null;
    if (target && !this.elementRef.nativeElement.contains(target)) {
      this.emitDismiss('outside-click', false);
    }
  }

  protected onEscapeKey(event: Event): void {
    if (!this.active() || !isPlatformBrowser(this.platformId)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.emitDismiss('escape', this.restoreFocusOnEscape());
  }

  protected onFocusOut(event: FocusEvent): void {
    if (!this.active() || !isPlatformBrowser(this.platformId)) {
      return;
    }

    const relatedTarget = event.relatedTarget as Node | null;
    if (relatedTarget && !this.elementRef.nativeElement.contains(relatedTarget)) {
      this.emitDismiss('focusout', false);
    }
  }

  private emitDismiss(reason: PopupDismissReason, restoreFocus: boolean): void {
    this.popupDismiss.emit({ reason, restoreFocus });
    if (restoreFocus) {
      this.restoreFocusTarget()?.focus();
    }
  }
}
