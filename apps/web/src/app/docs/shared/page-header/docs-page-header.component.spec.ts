import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';
import { DocsPageHeaderComponent } from './docs-page-header.component';
import { DocsHistoryService } from '../../services/docs-history.service';

describe('DocsPageHeaderComponent', () => {
  let fixture: ComponentFixture<DocsPageHeaderComponent>;
  let mockHistoryService: any;
  let mockRouter: any;

  beforeEach(() => {
    mockRouter = {
      url: '/docs/core/worker-pool',
    };

    mockHistoryService = {
      isBookmarked: vi.fn().mockReturnValue(false),
      toggleBookmark: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [DocsPageHeaderComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: DocsHistoryService, useValue: mockHistoryService },
      ],
    });

    fixture = TestBed.createComponent(DocsPageHeaderComponent);
    fixture.componentRef.setInput('title', 'Worker Pool');
    fixture.componentRef.setInput('lead', 'Manage worker threads reactively.');
  });

  it('should render unfilled star button when page is not bookmarked', () => {
    mockHistoryService.isBookmarked.mockReturnValue(false);
    fixture.detectChanges();

    const starSvg = fixture.nativeElement.querySelector('.star-icon');
    expect(starSvg).toBeTruthy();
    expect(starSvg.classList.contains('filled')).toBe(false);
  });

  it('should render filled star button when page is bookmarked', () => {
    mockHistoryService.isBookmarked.mockReturnValue(true);
    fixture.detectChanges();

    const starSvg = fixture.nativeElement.querySelector('.star-icon');
    expect(starSvg).toBeTruthy();
    expect(starSvg.classList.contains('filled')).toBe(true);
  });

  it('should call toggleBookmark on click', () => {
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('.bookmark-btn');
    button.click();

    expect(mockHistoryService.toggleBookmark).toHaveBeenCalledWith('/docs/core/worker-pool');
  });

  it('should render badge as a static span when badgeHref is not provided', () => {
    fixture.componentRef.setInput('badge', 'npm');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('span.badge')?.textContent?.trim()).toBe('npm');
    expect(el.querySelector('a.badge')).toBeNull();
  });

  it('should render badge as an external link when badgeHref is provided', () => {
    fixture.componentRef.setInput('badge', 'npm');
    fixture.componentRef.setInput(
      'badgeHref',
      'https://www.npmjs.com/package/@angular-helpers/core',
    );
    fixture.componentRef.setInput(
      'badgeAriaLabel',
      'npm — view @angular-helpers/core on npmjs.com (opens in a new tab)',
    );
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a.badge') as HTMLAnchorElement | null;
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href')).toBe('https://www.npmjs.com/package/@angular-helpers/core');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('aria-label')).toBe(
      'npm — view @angular-helpers/core on npmjs.com (opens in a new tab)',
    );
    expect(link?.classList.contains('gap-1')).toBe(false);
  });
});
