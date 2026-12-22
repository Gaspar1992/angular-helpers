import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { BlogPostComponent } from './blog-post.component';
import type { BlogPostData } from '../../services/blog-post.resolver';

describe('BlogPostComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    announceMock = vi.fn();
    writeTextMock = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    TestBed.configureTestingModule({
      imports: [BlogPostComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  function createPostData(): BlogPostData {
    const sanitizer = TestBed.inject(DomSanitizer);
    return {
      meta: {
        slug: 'test-post',
        title: 'Test Post',
        publishedAt: '2026-01-01',
        tags: ['Angular'],
        excerpt: 'Test excerpt',
      },
      html: sanitizer.bypassSecurityTrustHtml(`
        <div class="code-block-wrapper">
          <div class="code-header">
            <span class="lang-badge">ts</span>
            <button type="button" class="copy-btn">Copy</button>
          </div>
          <pre><code>const x = 42;</code></pre>
        </div>
      `),
      readingTimeMinutes: 2,
    };
  }

  it('announces copy confirmation via LiveAnnouncerService and resets button text', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', createPostData());
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    expect(copyBtn).not.toBeNull();
    expect(copyBtn.textContent).toBe('Copy');

    copyBtn.click();
    await Promise.resolve();

    expect(writeTextMock).toHaveBeenCalledWith('const x = 42;');
    expect(copyBtn.textContent).toBe('Copied!');
    expect(announceMock).toHaveBeenCalledWith('Code copied to clipboard');

    vi.advanceTimersByTime(2000);
    expect(copyBtn.textContent).toBe('Copy');
  });

  it('ignores clicks outside .copy-btn', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', createPostData());
    fixture.detectChanges();

    const heading = fixture.nativeElement.querySelector('h1') as HTMLElement;
    heading.click();
    await Promise.resolve();

    expect(writeTextMock).not.toHaveBeenCalled();
    expect(announceMock).not.toHaveBeenCalled();
  });
});
