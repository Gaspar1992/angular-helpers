import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { RouteErrorFallbackComponent } from './route-error-fallback.component';

describe('RouteErrorFallbackComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouteErrorFallbackComponent],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renders the message from an Error instance', () => {
    const fixture = TestBed.createComponent(RouteErrorFallbackComponent);
    fixture.componentRef.setInput('error', new Error('Route chunk failed'));
    fixture.detectChanges();

    const code = fixture.nativeElement.querySelector('code') as HTMLElement | null;
    expect(code?.textContent?.trim()).toBe('Route chunk failed');
  });

  it('renders a string fallback for non-Error values', () => {
    const fixture = TestBed.createComponent(RouteErrorFallbackComponent);
    fixture.componentRef.setInput('error', 'NG0502');
    fixture.detectChanges();

    const code = fixture.nativeElement.querySelector('code') as HTMLElement | null;
    expect(code?.textContent?.trim()).toBe('NG0502');
  });
});
