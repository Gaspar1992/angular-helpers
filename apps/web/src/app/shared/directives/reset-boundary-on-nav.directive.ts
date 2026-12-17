import { Directive, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';

/**
 * Resets an enclosing `@boundary` error block whenever a router navigation completes,
 * preventing a route-level error from persisting across subsequent route changes.
 */
@Directive({
  selector: '[appResetBoundaryOnNav]',
})
export class ResetBoundaryOnNavDirective {
  readonly resetBoundary = input.required<() => void>({ alias: 'appResetBoundaryOnNav' });
  private readonly router = inject(Router);

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.resetBoundary()();
      });
  }
}
