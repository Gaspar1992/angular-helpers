import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-route-error-fallback',
  imports: [RouterLink],
  template: `
    <div class="py-16 px-4 max-w-2xl mx-auto">
      <div class="p-6 bg-error/10 border border-error/20 rounded-2xl flex flex-col gap-3">
        <div class="flex items-center gap-3 text-error">
          <span class="text-2xl" aria-hidden="true">⚠️</span>
          <h2 class="text-lg font-bold m-0">Something went wrong loading this page</h2>
        </div>
        <p class="text-sm text-base-content/80 m-0">
          An unexpected error occurred:
          <code class="px-2 py-0.5 bg-base-300 rounded font-mono text-xs">{{
            errorMessage()
          }}</code>
        </p>
        <div class="mt-2 flex gap-3">
          <a routerLink="/" class="btn btn-sm btn-outline">Back to Home</a>
          <button type="button" (click)="reload()" class="btn btn-sm btn-primary">Retry</button>
        </div>
      </div>
    </div>
  `,
})
export class RouteErrorFallbackComponent {
  readonly error = input<unknown>();

  protected readonly errorMessage = computed(() => {
    const err = this.error();
    if (err instanceof Error) {
      return err.message || 'Unknown error';
    }
    return String(err ?? 'Unknown error');
  });

  protected reload(): void {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }
}
