import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DemoActionFeedbackComponent } from './demo-action-feedback.component';
import type { DemoActionFeedback } from './format-browser-api-error';

@Component({
  imports: [DemoActionFeedbackComponent],
  template: `
    <app-demo-action-feedback
      [feedback]="feedback()"
      [dismissible]="dismissible()"
      (dismissed)="dismissCount.set(dismissCount() + 1)"
    />
  `,
})
class HostComponent {
  readonly feedback = signal<DemoActionFeedback | null>(null);
  readonly dismissible = signal(true);
  readonly dismissCount = signal(0);
}

describe('DemoActionFeedbackComponent', () => {
  it('renders nothing when feedback is null', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.feedback')).toBeNull();
  });

  it('renders error banner with role="alert", guidance, and dismiss button', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.feedback.set({
      kind: 'error',
      message: 'Permission for camera was denied.',
      guidance: 'Allow camera access in your browser settings.',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('.feedback');

    expect(banner?.classList.contains('feedback-error')).toBe(true);
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.getAttribute('aria-live')).toBeNull();
    expect(banner?.textContent).toContain('Permission for camera was denied.');
    expect(banner?.textContent).toContain('Allow camera access in your browser settings.');

    const dismissBtn = el.querySelector(
      'button[aria-label="Dismiss message"]',
    ) as HTMLButtonElement;
    expect(dismissBtn).not.toBeNull();
    dismissBtn.click();
    expect(fixture.componentInstance.dismissCount()).toBe(1);
  });

  it('renders info banner with role="status" and aria-live="polite" and respects dismissible=false', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.dismissible.set(false);
    fixture.componentInstance.feedback.set({
      kind: 'info',
      message: 'Color picker was cancelled.',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('.feedback');

    expect(banner?.classList.contains('feedback-info')).toBe(true);
    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.getAttribute('aria-live')).toBe('polite');
    expect(banner?.textContent).toContain('Color picker was cancelled.');
    expect(el.querySelector('button[aria-label="Dismiss message"]')).toBeNull();
  });
});
