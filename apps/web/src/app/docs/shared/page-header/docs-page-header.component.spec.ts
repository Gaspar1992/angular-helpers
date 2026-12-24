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

  it('should map DI scope values to semantic labels', () => {
    const cases: Array<{ scope: string; expected: string }> = [
      { scope: 'provided', expected: 'Explicit provider' },
      { scope: 'component', expected: 'Component-scoped' },
      { scope: 'root', expected: "providedIn: 'root'" },
    ];

    for (const { scope, expected } of cases) {
      fixture.componentRef.setInput('scope', scope);
      fixture.detectChanges();

      const badge = fixture.nativeElement.querySelector(
        '.header-meta .badge-primary',
      ) as HTMLElement | null;
      expect(badge?.textContent?.trim()).toBe(expected);
      expect(badge?.textContent).not.toContain('providedIn: provided');
    }
  });

  it('should omit metadata row when neither scope nor requiresSecureContext is set', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.header-meta')).toBeNull();
  });
});
