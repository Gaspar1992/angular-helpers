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
      'GitHub ↗',
      'LinkedIn ↗',
      'RSS ↗',
      'Report Issue ↗',
    ]);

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

    const issueLink = links.find((a) => a.textContent?.includes('Report Issue'));
    expect(issueLink?.getAttribute('href')).toBe(
      'https://github.com/Gaspar1992/angular-helpers/issues/new',
    );
    expect(issueLink?.getAttribute('target')).toBe('_blank');
    expect(issueLink?.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
