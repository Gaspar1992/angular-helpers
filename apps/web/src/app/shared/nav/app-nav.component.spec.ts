import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, vi } from 'vitest';
import { AppNavComponent } from './app-nav.component';
import { SearchService } from '../../core/services/search.service';

describe('AppNavComponent', () => {
  it('mounts OfflineBadgeComponent and its persistent status live region immediately', () => {
    TestBed.configureTestingModule({
      imports: [AppNavComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            open: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(AppNavComponent);
    fixture.detectChanges();

    const offlineBadge = fixture.nativeElement.querySelector('app-offline-badge');
    const statusRegion = offlineBadge?.querySelector('[role="status"]');

    expect(offlineBadge).not.toBeNull();
    expect(statusRegion).not.toBeNull();
    expect(statusRegion?.getAttribute('aria-live')).toBe('polite');
    expect(statusRegion?.getAttribute('aria-atomic')).toBe('true');
  });
});
