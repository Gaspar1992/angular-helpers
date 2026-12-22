import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WidgetErrorFallbackComponent } from './widget-error-fallback.component';

@Component({
  selector: 'app-test-crashy-widget',
  template: `<span>{{ renderContent() }}</span>`,
})
class CrashyWidgetComponent {
  readonly shouldCrash = input<boolean>(false);

  protected renderContent(): string {
    if (this.shouldCrash()) {
      throw new TypeError('Simulated widget failure');
    }
    return 'Widget healthy';
  }
}

@Component({
  imports: [CrashyWidgetComponent, WidgetErrorFallbackComponent],
  template: `
    <div id="isolated-zone">
      @boundary {
        <app-test-crashy-widget [shouldCrash]="crashFirst()" />
      } @error (let err) {
        <app-widget-error-fallback
          [error]="err"
          widgetName="Crashy Card"
          [compact]="true"
          (retry)="recoverAndReset($reset)"
        />
      }
    </div>
    <div id="sibling-zone">
      <button type="button" id="sibling-btn" (click)="siblingClicks.set(siblingClicks() + 1)">
        Sibling clicks: {{ siblingClicks() }}
      </button>
    </div>
  `,
})
class BoundaryHostComponent {
  readonly crashFirst = signal(true);
  readonly siblingClicks = signal(0);
  readonly resetSpy = vi.fn();

  protected recoverAndReset(reset: () => void): void {
    this.crashFirst.set(false);
    this.resetSpy();
    reset();
  }
}

describe('WidgetErrorFallbackComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WidgetErrorFallbackComponent, BoundaryHostComponent],
      providers: [provideRouter([{ path: 'demo', children: [] }])],
    }).compileComponents();
  });

  it('renders plain-language copy with role="alert" and hides raw error details inside collapsed <details>', () => {
    const fixture = TestBed.createComponent(WidgetErrorFallbackComponent);
    fixture.componentRef.setInput('error', new TypeError('raw internal failure'));
    fixture.componentRef.setInput('widgetName', 'Camera API');
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alert).toBeTruthy();
    expect(alert.classList.contains('p-5')).toBe(true);
    expect(alert.textContent).toContain('Camera API');
    expect(alert.textContent).toContain('Unexpected widget state');

    const details = fixture.nativeElement.querySelector('details') as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    const code = details.querySelector('code') as HTMLElement;
    expect(code.textContent?.trim()).toBe('TypeError: raw internal failure');
  });

  it('supports explicit title, fallbackTitle for unknown errors, and hiding technical details', () => {
    const fixture = TestBed.createComponent(WidgetErrorFallbackComponent);
    fixture.componentRef.setInput('error', new Error('obscure crash'));
    fixture.componentRef.setInput('fallbackTitle', 'Unable to load demo');
    fixture.componentRef.setInput('showTechnicalDetails', false);
    fixture.detectChanges();

    const heading = fixture.nativeElement.querySelector('h3') as HTMLElement;
    expect(heading.textContent?.trim()).toBe('Unable to load demo');
    expect(fixture.nativeElement.querySelector('details')).toBeNull();

    fixture.componentRef.setInput('title', 'Explicit Title Override');
    fixture.detectChanges();
    expect(heading.textContent?.trim()).toBe('Explicit Title Override');
  });

  it('emits retry and homeClick events when controls are clicked', () => {
    const fixture = TestBed.createComponent(WidgetErrorFallbackComponent);
    fixture.componentRef.setInput('error', new Error('Oops'));
    fixture.componentRef.setInput('homeLink', '/demo');
    fixture.componentRef.setInput('homeLabel', 'Back to Demos');
    fixture.detectChanges();

    const retrySpy = vi.fn();
    const homeSpy = vi.fn();
    fixture.componentInstance.retry.subscribe(retrySpy);
    fixture.componentInstance.homeClick.subscribe(homeSpy);

    const retryBtn = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    retryBtn.click();
    expect(retrySpy).toHaveBeenCalledTimes(1);

    const homeLink = fixture.nativeElement.querySelector('a') as HTMLAnchorElement;
    expect(homeLink.textContent?.trim()).toBe('Back to Demos');
    homeLink.click();
    expect(homeSpy).toHaveBeenCalledTimes(1);
  });

  it('isolates widget failures in @boundary while sibling widgets remain interactive and recovers via $reset()', () => {
    const fixture = TestBed.createComponent(BoundaryHostComponent);
    fixture.detectChanges();

    const isolated = fixture.nativeElement.querySelector('#isolated-zone') as HTMLElement;
    expect(isolated.querySelector('[role="alert"]')).toBeTruthy();
    expect(isolated.textContent).toContain('Crashy Card');

    // Sibling remains interactive
    const siblingBtn = fixture.nativeElement.querySelector('#sibling-btn') as HTMLButtonElement;
    siblingBtn.click();
    fixture.detectChanges();
    expect(siblingBtn.textContent).toContain('Sibling clicks: 1');

    // Retry resets the boundary in place
    const retryBtn = isolated.querySelector('button') as HTMLButtonElement;
    retryBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.resetSpy).toHaveBeenCalledTimes(1);
    expect(isolated.querySelector('[role="alert"]')).toBeNull();
    expect(isolated.textContent).toContain('Widget healthy');
  });
});
