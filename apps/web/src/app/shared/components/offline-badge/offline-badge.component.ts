import { ChangeDetectionStrategy, Component, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

@Component({
  selector: 'app-offline-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:online)': 'online.set(true)',
    '(window:offline)': 'online.set(false)',
  },
  template: `
    <div role="status" aria-live="polite" aria-atomic="true">
      @if (!online()) {
        <div
          class="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warning/15 border border-warning/30 text-warning text-xs font-semibold"
        >
          <span class="w-1.5 h-1.5 rounded-full bg-warning" aria-hidden="true"></span>
          <span>Offline</span>
        </div>
      }
    </div>
  `,
})
export class OfflineBadgeComponent {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  protected readonly online = signal(
    this.isBrowser && typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
}
