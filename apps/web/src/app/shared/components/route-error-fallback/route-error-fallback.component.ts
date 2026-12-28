import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { WidgetErrorFallbackComponent } from '../widget-error-fallback/widget-error-fallback.component';

@Component({
  selector: 'app-route-error-fallback',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WidgetErrorFallbackComponent],
  template: `
    <div class="py-16 px-4 max-w-2xl mx-auto">
      <app-widget-error-fallback
        [error]="error()"
        fallbackTitle="Something went wrong loading this page"
        homeLink="/"
        homeLabel="Back to Home"
        (retry)="retryNavigation()"
      />
    </div>
  `,
})
export class RouteErrorFallbackComponent {
  readonly error = input<unknown>();
  private readonly router = inject(Router);

  protected retryNavigation(): void {
    const targetUrl = this.router.url || '/';
    void this.router.navigateByUrl(targetUrl, { onSameUrlNavigation: 'reload' });
  }
}
