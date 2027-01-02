import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioTruncatedTitleDirective } from './studio-truncated-title.directive';

@Component({
  imports: [StudioTruncatedTitleDirective],
  template: `
    <button type="button" class="trigger" [appStudioTruncatedTitle]="title" [revealDelayMs]="0">
      {{ title }}
    </button>
  `,
})
class TestHostComponent {
  title = 'Very long document title that overflows the explorer sidebar width';
}

describe('StudioTruncatedTitleDirective', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.querySelectorAll('[role="tooltip"]').forEach((node) => node.remove());
  });

  it('shows a WCAG 1.4.13 tooltip only when truncated and dismisses on Escape', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('.trigger') as HTMLElement;
    Object.defineProperty(button, 'clientWidth', { configurable: true, value: 120 });
    Object.defineProperty(button, 'scrollWidth', { configurable: true, value: 260 });

    button.dispatchEvent(new Event('mouseenter'));
    const tip = document.querySelector('[role="tooltip"]');
    expect(tip).not.toBeNull();
    expect(tip?.textContent).toContain('Very long document title');
    expect(button.getAttribute('aria-describedby')).toBe(tip?.id);

    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(button.getAttribute('aria-describedby')).toBeNull();
  });

  it('does not mount a tooltip when the label is not truncated', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('.trigger') as HTMLElement;
    Object.defineProperty(button, 'clientWidth', { configurable: true, value: 260 });
    Object.defineProperty(button, 'scrollWidth', { configurable: true, value: 200 });

    button.dispatchEvent(new Event('focusin'));
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });
});
