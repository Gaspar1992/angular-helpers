import {
  Directive,
  ElementRef,
  inject,
  type OnDestroy,
  type OnInit,
  PLATFORM_ID,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FullscreenService } from '../services/fullscreen.service';
import { Subscription } from 'rxjs';

@Directive({
  selector: '[fullscreenFocus]',
  host: {
    '(click)': 'onClick()',
    '(keydown)': 'handleKeyDown($event)',
  },
})
export class FullscreenFocusDirective implements OnInit, OnDestroy {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly elementRef = inject(ElementRef);
  private readonly fullscreenService = inject(FullscreenService);

  private isBrowser = false;
  private watchSub: Subscription | null = null;
  private isFullscreenActive = false;
  private previousActiveElement: HTMLElement | null = null;

  constructor() {
    this.isBrowser = isPlatformBrowser(this.platformId);
  }

  ngOnInit(): void {
    if (this.isBrowser) {
      this.watchSub = this.fullscreenService.watch().subscribe((isFullscreen) => {
        const wasFullscreenActive = this.isFullscreenActive;
        const nextFullscreenActive =
          isFullscreen &&
          this.fullscreenService.fullscreenElement === this.elementRef.nativeElement;

        if (!wasFullscreenActive && nextFullscreenActive) {
          if (!this.previousActiveElement && document.activeElement instanceof HTMLElement) {
            this.previousActiveElement = document.activeElement;
          }
        } else if (wasFullscreenActive && !nextFullscreenActive) {
          const elementToRestore = this.previousActiveElement;
          this.previousActiveElement = null;
          if (elementToRestore?.isConnected) {
            elementToRestore.focus();
          }
        }

        this.isFullscreenActive = nextFullscreenActive;
      });
    }
  }

  ngOnDestroy(): void {
    if (this.watchSub) {
      this.watchSub.unsubscribe();
    }
    this.previousActiveElement = null;
  }

  async onClick(): Promise<void> {
    if (this.isBrowser) {
      const wasFullscreenActive = this.isFullscreenActive;
      if (!wasFullscreenActive) {
        this.previousActiveElement =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }

      try {
        await this.fullscreenService.toggle(this.elementRef.nativeElement);
      } catch {
        if (!wasFullscreenActive && !this.isFullscreenActive) {
          this.previousActiveElement = null;
        }
        // Fullscreen could be blocked or rejected by the browser
      }
    }
  }

  handleKeyDown(event: KeyboardEvent): void {
    if (!this.isFullscreenActive) return;

    if (event.key === 'Tab') {
      const focusables = this.getFocusableElements();
      if (focusables.length === 0) {
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        // Shift + Tab (backward focus transition)
        if (active === first || !this.elementRef.nativeElement.contains(active)) {
          last.focus();
          event.preventDefault();
        }
      } else {
        // Tab (forward focus transition)
        if (active === last || !this.elementRef.nativeElement.contains(active)) {
          first.focus();
          event.preventDefault();
        }
      }
    }
  }

  private getFocusableElements(): HTMLElement[] {
    const selectors = [
      'a[href]',
      'area[href]',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      'button:not([disabled])',
      'iframe',
      'object',
      'embed',
      '[contenteditable]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');

    const list = Array.from(
      this.elementRef.nativeElement.querySelectorAll(selectors),
    ) as HTMLElement[];
    return list.filter((el) => el.offsetWidth > 0 && el.offsetHeight > 0);
  }
}
