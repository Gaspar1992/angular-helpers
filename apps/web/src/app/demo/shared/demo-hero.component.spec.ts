import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DemoHeroComponent, type DemoHeroTag } from './demo-hero.component';

@Component({
  imports: [DemoHeroComponent],
  template: `
    <app-demo-hero
      icon="🧪"
      eyebrow="@angular-helpers/security/signal-forms"
      title="Signal Forms Validators"
      [tags]="tags"
    >
      <p data-testid="projected-subtitle">Projected subtitle content</p>
    </app-demo-hero>
  `,
})
class ProjectedHeroHostComponent {
  readonly tags: readonly DemoHeroTag[] = [
    { label: 'strongPassword', tone: 'primary' },
    { label: 'hibpPassword', tone: 'accent' },
  ];
}

describe('DemoHeroComponent', () => {
  it('renders the full subtitle without line clamping', () => {
    const subtitle =
      'Trigger deterministic browser API mocks and verify Angular Signal state streams without mutating globalThis.';

    const fixture = TestBed.createComponent(DemoHeroComponent);
    fixture.componentRef.setInput('icon', '🧪');
    fixture.componentRef.setInput('eyebrow', '@angular-helpers/testing');
    fixture.componentRef.setInput('title', 'Testing Utilities Playground');
    fixture.componentRef.setInput('subtitle', subtitle);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const paragraph = el.querySelector<HTMLParagraphElement>('p');
    expect(paragraph).toBeTruthy();
    expect(paragraph?.textContent?.trim()).toBe(subtitle);
    expect(paragraph?.classList.contains('line-clamp-2')).toBe(false);
    expect(paragraph?.classList.contains('sm:line-clamp-1')).toBe(false);
  });

  it('stacks and wraps multiple feature tags left-aligned without horizontal overflow classes', () => {
    const tags: readonly DemoHeroTag[] = [
      { label: 'provideWorkerHttp()', tone: 'primary' },
      { label: 'withWorkerTransport()', tone: 'secondary' },
      { label: 'withWorkerRetry()', tone: 'accent' },
      { label: 'withWorkerCache()', tone: 'info' },
      { label: 'withWorkerCircuitBreaker()', tone: 'success' },
      { label: 'withWorkerRateLimit()' },
      { label: 'withWorkerHmac()' },
      { label: 'withWorkerMetrics()', tone: 'info' },
    ];

    const fixture = TestBed.createComponent(DemoHeroComponent);
    fixture.componentRef.setInput('eyebrow', '@angular-helpers/worker-http');
    fixture.componentRef.setInput('title', 'Worker HTTP Client');
    fixture.componentRef.setInput('tags', tags);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const layout = el.querySelector<HTMLElement>('header > div');
    expect(layout?.classList.contains('flex-col')).toBe(true);
    expect(layout?.classList.contains('lg:flex-row')).toBe(false);

    const tagsContainer = el.querySelector<HTMLElement>('[data-testid="demo-hero-tags"]');
    expect(tagsContainer).toBeTruthy();
    expect(tagsContainer?.classList.contains('flex-wrap')).toBe(true);
    expect(tagsContainer?.classList.contains('justify-start')).toBe(true);
    expect(tagsContainer?.classList.contains('flex-nowrap')).toBe(false);
    expect(tagsContainer?.classList.contains('lg:max-w-[46%]')).toBe(false);
    expect(tagsContainer?.classList.contains('lg:justify-end')).toBe(false);

    const pills = Array.from(
      tagsContainer?.querySelectorAll<HTMLSpanElement>(':scope > span') ?? [],
    );
    expect(pills).toHaveLength(tags.length);
    expect(pills.map((pill) => pill.textContent?.trim())).toEqual(tags.map((tag) => tag.label));

    const dotClasses = pills.map(
      (pill) => pill.querySelector<HTMLSpanElement>('span')?.className ?? '',
    );
    expect(dotClasses[0]).toContain('bg-primary');
    expect(dotClasses[1]).toContain('bg-secondary');
    expect(dotClasses[2]).toContain('bg-accent');
    expect(dotClasses[3]).toContain('bg-info');
    expect(dotClasses[4]).toContain('bg-success');
    expect(dotClasses[5]).toContain('bg-primary');
  });

  it('omits subtitle and tags container when optional inputs are empty', () => {
    const fixture = TestBed.createComponent(DemoHeroComponent);
    fixture.componentRef.setInput('eyebrow', 'Interactive Demos');
    fixture.componentRef.setInput('title', 'Angular Helpers Playground');
    fixture.componentRef.setInput('badge', '14 routes');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('p')).toBeNull();
    expect(el.querySelector('[data-testid="demo-hero-tags"]')).toBeNull();

    const eyebrow = el.querySelector<HTMLElement>('[data-testid="demo-hero-eyebrow"]');
    expect(eyebrow?.textContent).toContain('Interactive Demos');
    expect(eyebrow?.textContent).toContain('14 routes');
    expect(eyebrow?.classList.contains('inline-flex')).toBe(true);
    expect(eyebrow?.classList.contains('hidden')).toBe(false);
  });

  it('keeps package-prefixed eyebrow visible on mobile while keeping projected content above wrapped tags', () => {
    const fixture = TestBed.createComponent(ProjectedHeroHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const eyebrow = el.querySelector<HTMLElement>('[data-testid="demo-hero-eyebrow"]');
    expect(eyebrow?.classList.contains('inline-flex')).toBe(true);
    expect(eyebrow?.classList.contains('hidden')).toBe(false);
    expect(eyebrow?.classList.contains('lg:inline-flex')).toBe(false);

    const projected = el.querySelector<HTMLElement>('[data-testid="projected-subtitle"]');
    const tags = el.querySelector<HTMLElement>('[data-testid="demo-hero-tags"]');
    expect(projected?.textContent?.trim()).toBe('Projected subtitle content');
    expect(tags).toBeTruthy();
    expect(
      projected && tags
        ? Boolean(projected.compareDocumentPosition(tags) & Node.DOCUMENT_POSITION_FOLLOWING)
        : false,
    ).toBe(true);
  });
});
