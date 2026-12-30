import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DemoFieldComponent } from './demo-field.component';

@Component({
  imports: [DemoFieldComponent],
  template: `
    <app-demo-field
      #field
      fieldId="test-email"
      label="Email Address"
      [hintId]="hintId()"
      [status]="status()"
      statusTestId="test-status"
      [errors]="errors()"
      errorTestId="test-error"
    >
      <input
        id="test-email"
        type="email"
        [attr.aria-invalid]="field.hasError() ? 'true' : null"
        [attr.aria-describedby]="field.describedBy()"
      />
    </app-demo-field>
  `,
})
class HostComponent {
  readonly hintId = signal('');
  readonly status = signal('');
  readonly errors = signal<string[]>([]);
}

describe('DemoFieldComponent', () => {
  it('links label[for] to projected input[id] and updates aria-invalid/aria-describedby with role="alert"', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const label = el.querySelector('label');
    const input = el.querySelector('input');

    expect(label?.getAttribute('for')).toBe('test-email');
    expect(label?.textContent?.trim()).toBe('Email Address');
    expect(input?.getAttribute('aria-invalid')).toBeNull();
    expect(input?.getAttribute('aria-describedby')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();

    fixture.componentInstance.status.set('Checking…');
    fixture.componentInstance.errors.set(['Email is required']);
    fixture.detectChanges();

    const statusEl = el.querySelector('[data-testid="test-status"]');
    const alertEl = el.querySelector('[role="alert"]');
    const errorEl = el.querySelector('[data-testid="test-error"]');

    expect(statusEl?.id).toBe('test-email-status');
    expect(statusEl?.getAttribute('role')).toBe('status');
    expect(alertEl?.id).toBe('test-email-error');
    expect(errorEl?.textContent?.trim()).toBe('Email is required');
    const errorDot = errorEl?.querySelector('span[aria-hidden="true"]');
    expect(errorDot).toBeTruthy();
    expect(errorDot?.classList.contains('animate-pulse')).toBe(false);
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(input?.getAttribute('aria-describedby')).toBe('test-email-status test-email-error');
  });

  it('includes hintId before statusId and errorId in describedBy() and returns null when all are empty', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector('input');

    expect(input?.getAttribute('aria-describedby')).toBeNull();

    fixture.componentInstance.hintId.set('test-email-hint');
    fixture.detectChanges();
    expect(input?.getAttribute('aria-describedby')).toBe('test-email-hint');

    fixture.componentInstance.status.set('Checking…');
    fixture.componentInstance.errors.set(['Email is required']);
    fixture.detectChanges();
    expect(input?.getAttribute('aria-describedby')).toBe(
      'test-email-hint test-email-status test-email-error',
    );

    fixture.componentInstance.hintId.set('   ');
    fixture.componentInstance.status.set('');
    fixture.componentInstance.errors.set([]);
    fixture.detectChanges();
    expect(input?.getAttribute('aria-describedby')).toBeNull();
  });
});
