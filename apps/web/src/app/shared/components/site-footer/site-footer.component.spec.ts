import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { SiteFooterComponent } from './site-footer.component';

describe('SiteFooterComponent', () => {
  it('renders Docs, Demo, Blog, GitHub, LinkedIn, and RSS navigation links', () => {
    TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();

    const nav = (fixture.nativeElement as HTMLElement).querySelector(
      'nav[aria-label="Footer navigation"]',
    );
    expect(nav).not.toBeNull();

    const links = Array.from(nav!.querySelectorAll<HTMLAnchorElement>('a'));
    const labels = links.map((a) => a.textContent?.replace(/\s+/g, ' ').trim());

    expect(labels).toEqual([
      'Docs',
      'Demo',
      'Blog',
      'Español',
      'README.es.md ↗',
      'GitHub ↗',
      'LinkedIn ↗',
      'RSS ↗',
      'Report Issue ↗',
    ]);

    const esLink = links.find((a) => a.textContent?.trim() === 'Español');
    expect(esLink?.getAttribute('href')).toBe('/es');
    expect(esLink?.getAttribute('hreflang')).toBe('es');

    const readmeEsLink = links.find((a) => a.textContent?.includes('README.es.md'));
    expect(readmeEsLink?.getAttribute('href')).toBe(
      'https://github.com/Gaspar1992/angular-helpers/blob/main/README.es.md',
    );
    expect(readmeEsLink?.getAttribute('target')).toBe('_blank');
    expect(readmeEsLink?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(readmeEsLink?.getAttribute('hreflang')).toBe('es');

    const githubLink = links.find((a) => a.textContent?.includes('GitHub'));
    expect(githubLink?.getAttribute('href')).toBe('https://github.com/Gaspar1992/angular-helpers');
    expect(githubLink?.getAttribute('rel')).toBe('noopener noreferrer');

    const linkedInLink = links.find((a) => a.textContent?.includes('LinkedIn'));
    expect(linkedInLink?.getAttribute('href')).toBe('https://www.linkedin.com/in/grodriguez1992');
    expect(linkedInLink?.getAttribute('target')).toBe('_blank');
    expect(linkedInLink?.getAttribute('rel')).toBe('noopener noreferrer');

    const rssLink = links.find((a) => a.textContent?.includes('RSS'));
    expect(rssLink?.getAttribute('href')).toBe('rss.xml');
    expect(rssLink?.getAttribute('aria-label')).toBe('RSS feed');
    expect(rssLink?.getAttribute('rel')).toBe('noopener noreferrer');

    for (const link of links) {
      expect(link.className).toContain('min-h-11');
      expect(link.className).toContain('min-w-11');
      expect(link.className).toContain('focus-visible:outline-primary');
    }
  });

  it('supports compact variant with reduced padding while keeping all global links and 44px touch targets', () => {
    TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.componentRef.setInput('variant', 'compact');
    fixture.detectChanges();

    const footer = (fixture.nativeElement as HTMLElement).querySelector('footer');
    expect(footer?.getAttribute('data-variant')).toBe('compact');
    expect(footer?.classList.contains('py-4')).toBe(true);
    expect(footer?.classList.contains('py-12')).toBe(false);

    const links = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>(
        'nav[aria-label="Footer navigation"] a',
      ),
    );
    expect(links).toHaveLength(7);
    for (const link of links) {
      expect(link.className).toContain('min-h-11');
      expect(link.className).toContain('min-w-11');
      expect(link.className).toContain('text-xs');
    }
  });
});
