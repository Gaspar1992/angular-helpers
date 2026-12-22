import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RouteErrorFallbackComponent } from './route-error-fallback.component';

describe('RouteErrorFallbackComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouteErrorFallbackComponent],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renders plain-language copy by default and hides raw error text inside collapsed details', () => {
    const fixture = TestBed.createComponent(RouteErrorFallbackComponent);
    fixture.componentRef.setInput('error', new Error('Loading chunk 7 failed'));
    fixture.detectChanges();

    const heading = fixture.nativeElement.querySelector('h3') as HTMLElement;
    expect(heading.textContent?.trim()).toBe('Unable to load this section');

    const details = fixture.nativeElement.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    const code = details.querySelector('code') as HTMLElement;
    expect(code.textContent?.trim()).toBe('Error: Loading chunk 7 failed');
  });

  it('renders a fallback title and collapsed technical details for non-Error values', () => {
    const fixture = TestBed.createComponent(RouteErrorFallbackComponent);
    fixture.componentRef.setInput('error', 'NG0502');
    fixture.detectChanges();

    const heading = fixture.nativeElement.querySelector('h3') as HTMLElement;
    expect(heading.textContent?.trim()).toBe('Something went wrong loading this page');

    const details = fixture.nativeElement.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    const code = details.querySelector('code') as HTMLElement;
    expect(code.textContent?.trim()).toBe('NG0502');
  });

  it('retries via in-app Router navigation instead of reloading the browser page', () => {
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(RouteErrorFallbackComponent);
    fixture.componentRef.setInput('error', new Error('Route failed'));
    fixture.detectChanges();

    const retryBtn = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    retryBtn.click();
    expect(navigateSpy).toHaveBeenCalledWith('/', { onSameUrlNavigation: 'reload' });

    vi.spyOn(router, 'url', 'get').mockReturnValue('');
    retryBtn.click();
    expect(navigateSpy).toHaveBeenLastCalledWith('/', { onSameUrlNavigation: 'reload' });
  });
});
