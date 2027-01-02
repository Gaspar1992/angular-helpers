import { Component, ElementRef, PLATFORM_ID, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { FocusHandoffDirective } from './focus-handoff.directive';

@Component({
  imports: [FocusHandoffDirective],
  template: `
    <input #searchInput id="handoff-search" type="text" aria-label="Search" />
    <button type="button" id="other-btn">Other</button>
    <button type="button" id="disabled-target" disabled>Disabled Target</button>
    <button type="button" id="fallback-target">Fallback Target</button>

    @if (showUnmountBtn()) {
      <button
        type="button"
        data-testid="unmount-btn"
        [appFocusHandoff]="'#handoff-search'"
        (click)="showUnmountBtn.set(false)"
      >
        Clear
      </button>
    }

    <button
      type="button"
      data-testid="disable-btn"
      [disabled]="isDisabled()"
      [appFocusHandoff]="searchInputRef()"
      (click)="isDisabled.set(true)"
    >
      Disable Self
    </button>

    <button
      type="button"
      data-testid="aria-disabled-btn"
      [attr.aria-disabled]="isAriaDisabled() ? 'true' : null"
      [appFocusHandoff]="'#handoff-search'"
      (click)="isAriaDisabled.set(true)"
    >
      Aria Disable Self
    </button>

    @if (showFallbackBtn()) {
      <button
        type="button"
        data-testid="fallback-btn"
        [appFocusHandoff]="['#missing-el', '#disabled-target', '#fallback-target']"
        (click)="showFallbackBtn.set(false)"
      >
        Fallback
      </button>
    }

    <main id="handoff-main">Main landmark</main>
    <div id="tabbable-region" tabindex="0">Tabbable region</div>

    @if (showLandmarkBtn()) {
      <button
        type="button"
        data-testid="landmark-btn"
        appFocusHandoff="#handoff-main"
        (click)="showLandmarkBtn.set(false)"
      >
        Dismiss to Main
      </button>
    }

    @if (showTabbableRegionBtn()) {
      <button
        type="button"
        data-testid="tabbable-region-btn"
        appFocusHandoff="#tabbable-region"
        (click)="showTabbableRegionBtn.set(false)"
      >
        Dismiss to Region
      </button>
    }

    <section class="demo-card" data-testid="card-with-control">
      <button type="button" id="card-roving-inactive" tabindex="-1">Inactive Tab</button>
      <div hidden>
        <button type="button" id="card-hidden-btn">Hidden</button>
      </div>
      <button type="button" id="card-primary-action">Card Action</button>
      @if (showContainerBtn()) {
        <button
          type="button"
          data-testid="container-btn"
          [appFocusHandoff]="null"
          [appFocusHandoffContainer]="['.demo-card']"
          appFocusHandoffFallback="#handoff-main"
          (click)="showContainerBtn.set(false)"
        >
          Dismiss In Card
        </button>
      }
    </section>

    <section class="empty-card" data-testid="empty-card">
      @if (showEmptyContainerBtn()) {
        <button
          type="button"
          data-testid="empty-container-btn"
          [appFocusHandoff]="null"
          [appFocusHandoffContainer]="['.empty-card']"
          appFocusHandoffFallback="#handoff-main"
          (click)="showEmptyContainerBtn.set(false)"
        >
          Dismiss In Empty Card
        </button>
      }
    </section>
  `,
})
class FocusHandoffHostComponent {
  readonly searchInputRef = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  readonly showUnmountBtn = signal(true);
  readonly isDisabled = signal(false);
  readonly isAriaDisabled = signal(false);
  readonly showFallbackBtn = signal(true);
  readonly showLandmarkBtn = signal(true);
  readonly showTabbableRegionBtn = signal(true);
  readonly showContainerBtn = signal(true);
  readonly showEmptyContainerBtn = signal(true);
}

describe('FocusHandoffDirective', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('transfers focus to selector target when the focused button unmounts', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const btn = el.querySelector<HTMLButtonElement>('[data-testid="unmount-btn"]')!;
      const input = el.querySelector<HTMLInputElement>('#handoff-search')!;

      btn.focus();
      expect(document.activeElement).toBe(btn);

      btn.click();
      fixture.detectChanges();

      expect(el.querySelector('[data-testid="unmount-btn"]')).toBeNull();
      expect(document.activeElement).toBe(input);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('transfers focus to ElementRef target when the focused button becomes natively disabled', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const btn = el.querySelector<HTMLButtonElement>('[data-testid="disable-btn"]')!;
      const input = el.querySelector<HTMLInputElement>('#handoff-search')!;

      btn.focus();
      expect(document.activeElement).toBe(btn);

      btn.click();
      fixture.detectChanges();

      expect(btn.disabled).toBe(true);
      expect(document.activeElement).toBe(input);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('keeps focus on a surviving button that only toggles aria-disabled="true"', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const btn = el.querySelector<HTMLButtonElement>('[data-testid="aria-disabled-btn"]')!;
      btn.focus();
      expect(document.activeElement).toBe(btn);

      btn.click();
      fixture.detectChanges();

      expect(btn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(btn);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('does not move focus when another element owns document.activeElement at click time', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const btn = el.querySelector<HTMLButtonElement>('[data-testid="unmount-btn"]')!;
      const otherBtn = el.querySelector<HTMLButtonElement>('#other-btn')!;

      otherBtn.focus();
      expect(document.activeElement).toBe(otherBtn);

      btn.click();
      fixture.detectChanges();

      expect(document.activeElement).toBe(otherBtn);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('resolves prioritized fallback targets skipping missing and disabled elements', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const btn = el.querySelector<HTMLButtonElement>('[data-testid="fallback-btn"]')!;
      const fallback = el.querySelector<HTMLButtonElement>('#fallback-target')!;

      btn.focus();
      btn.click();
      fixture.detectChanges();

      expect(document.activeElement).toBe(fallback);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('is SSR-safe when PLATFORM_ID is server', () => {
    TestBed.configureTestingModule({
      imports: [FocusHandoffHostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="unmount-btn"]',
    ) as HTMLButtonElement;

    expect(() => {
      btn.click();
      fixture.detectChanges();
    }).not.toThrow();

    fixture.destroy();
  });

  it('sets tabindex="-1" on a non-focusable landmark target only when it lacks native focusability and tabindex', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const main = el.querySelector<HTMLElement>('#handoff-main')!;
      const tabbableRegion = el.querySelector<HTMLElement>('#tabbable-region')!;
      const input = el.querySelector<HTMLInputElement>('#handoff-search')!;

      expect(main.hasAttribute('tabindex')).toBe(false);

      const landmarkBtn = el.querySelector<HTMLButtonElement>('[data-testid="landmark-btn"]')!;
      landmarkBtn.focus();
      landmarkBtn.click();
      fixture.detectChanges();

      expect(main.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(main);

      // Existing tabindex="0" must not be overwritten with "-1"
      const regionBtn = el.querySelector<HTMLButtonElement>('[data-testid="tabbable-region-btn"]')!;
      regionBtn.focus();
      regionBtn.click();
      fixture.detectChanges();

      expect(tabbableRegion.getAttribute('tabindex')).toBe('0');
      expect(document.activeElement).toBe(tabbableRegion);

      // Natively focusable elements must not receive tabindex="-1"
      const unmountBtn = el.querySelector<HTMLButtonElement>('[data-testid="unmount-btn"]')!;
      unmountBtn.focus();
      unmountBtn.click();
      fixture.detectChanges();

      expect(input.hasAttribute('tabindex')).toBe(false);
      expect(document.activeElement).toBe(input);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('resolves nearest visible focusable control in enclosing container and falls back to landmark when container has none', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const containerBtn = el.querySelector<HTMLButtonElement>('[data-testid="container-btn"]')!;
      const cardAction = el.querySelector<HTMLButtonElement>('#card-primary-action')!;

      containerBtn.focus();
      containerBtn.click();
      fixture.detectChanges();

      // Skips tabindex="-1" and hidden controls to land on the card's visible action button
      expect(document.activeElement).toBe(cardAction);

      // Empty container falls back to appFocusHandoffFallback (#handoff-main)
      const emptyContainerBtn = el.querySelector<HTMLButtonElement>(
        '[data-testid="empty-container-btn"]',
      )!;
      const main = el.querySelector<HTMLElement>('#handoff-main')!;

      emptyContainerBtn.focus();
      emptyContainerBtn.click();
      fixture.detectChanges();

      expect(main.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(main);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });
});
