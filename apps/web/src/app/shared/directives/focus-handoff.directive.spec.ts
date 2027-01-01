import { Component, ElementRef, PLATFORM_ID, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { FocusHandoffDirective, type FocusHandoffTiming } from './focus-handoff.directive';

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
        [appFocusHandoffWhen]="enabled()"
        [appFocusHandoffTiming]="timing()"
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
      [appFocusHandoffTiming]="timing()"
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
  `,
})
class FocusHandoffHostComponent {
  readonly searchInputRef = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  readonly showUnmountBtn = signal(true);
  readonly isDisabled = signal(false);
  readonly isAriaDisabled = signal(false);
  readonly showFallbackBtn = signal(true);
  readonly enabled = signal(true);
  readonly timing = signal<FocusHandoffTiming>('afterNextRender');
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

  it('does not move focus when appFocusHandoffWhen is false', () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.componentInstance.enabled.set(false);
      fixture.detectChanges();

      const btn = el.querySelector<HTMLButtonElement>('[data-testid="unmount-btn"]')!;
      const input = el.querySelector<HTMLInputElement>('#handoff-search')!;

      btn.focus();
      btn.click();
      fixture.detectChanges();

      expect(document.activeElement).not.toBe(input);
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

  it('supports microtask timing mode', async () => {
    const fixture = TestBed.createComponent(FocusHandoffHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.componentInstance.timing.set('microtask');
      fixture.detectChanges();

      const btn = el.querySelector<HTMLButtonElement>('[data-testid="unmount-btn"]')!;
      const input = el.querySelector<HTMLInputElement>('#handoff-search')!;

      btn.focus();
      btn.click();
      fixture.detectChanges();
      await Promise.resolve();

      expect(document.activeElement).toBe(input);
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
});
