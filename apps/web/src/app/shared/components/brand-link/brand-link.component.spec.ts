import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { BrandLinkComponent } from './brand-link.component';

@Component({
  imports: [BrandLinkComponent],
  template: `<app-brand-link [variant]="variant()" [ariaLabel]="ariaLabel()" />`,
})
class BrandLinkHostComponent {
  readonly variant = signal<'nav' | 'demo'>('nav');
  readonly ariaLabel = signal('Angular Helpers home');
}

describe('BrandLinkComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BrandLinkHostComponent],
      providers: [provideRouter([])],
    });
  });

  it('renders nav variant with accessible name and aria-hidden icon', () => {
    const fixture = TestBed.createComponent(BrandLinkHostComponent);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a') as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('aria-label')).toBe('Angular Helpers home');
    expect(link.getAttribute('href')).toBe('/');
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('min-w-11');
    expect(link.classList.contains('shrink-0')).toBe(true);

    const img = link.querySelector('img') as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.getAttribute('aria-hidden')).toBe('true');
    expect(img.getAttribute('alt')).toBe('');
    expect(link.textContent?.trim()).toBe('Angular Helpers');

    const label = link.querySelector('span') as HTMLSpanElement;
    expect(label.classList.contains('whitespace-nowrap')).toBe(true);
    expect(label.classList.contains('truncate')).toBe(false);
  });

  it('renders demo variant with accessible name and aria-hidden lightning emoji', () => {
    const fixture = TestBed.createComponent(BrandLinkHostComponent);
    fixture.componentInstance.variant.set('demo');
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a') as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute('aria-label')).toBe('Angular Helpers home');
    expect(link.getAttribute('href')).toBe('/');

    const iconBox = link.querySelector('.demo-logo-icon') as HTMLElement;
    expect(iconBox).toBeTruthy();
    expect(iconBox.getAttribute('aria-hidden')).toBe('true');

    const emoji = iconBox.querySelector('span') as HTMLElement;
    expect(emoji.getAttribute('aria-hidden')).toBe('true');
    expect(emoji.textContent?.trim()).toBe('⚡');
  });
});
