import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ExternalLinkIconComponent } from './external-link-icon.component';

describe('ExternalLinkIconComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('renders a monochrome decorative SVG with currentColor stroke and default size', () => {
    TestBed.configureTestingModule({
      imports: [ExternalLinkIconComponent],
    });

    const fixture = TestBed.createComponent(ExternalLinkIconComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.getAttribute('aria-hidden')).toBe('true');

    const svg = host.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('stroke')).toBe('currentColor');
    expect(svg?.getAttribute('fill')).toBe('none');
    expect(svg?.getAttribute('width')).toBe('12');
    expect(svg?.getAttribute('height')).toBe('12');
  });

  it('applies custom size and iconClass inputs', () => {
    TestBed.configureTestingModule({
      imports: [ExternalLinkIconComponent],
    });

    const fixture = TestBed.createComponent(ExternalLinkIconComponent);
    fixture.componentRef.setInput('size', 14);
    fixture.componentRef.setInput('iconClass', 'opacity-75');
    fixture.detectChanges();

    const svg = (fixture.nativeElement as HTMLElement).querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('14');
    expect(svg?.getAttribute('height')).toBe('14');
    expect(svg?.getAttribute('class')).toContain('shrink-0');
    expect(svg?.getAttribute('class')).toContain('opacity-75');
  });
});
