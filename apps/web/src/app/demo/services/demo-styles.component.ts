import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Loads the shared `.demo-surface`-scoped demo stylesheet once when rendered
 * inside `DemoLayoutComponent` (or any external host embedding a demo surface).
 */
@Component({
  selector: 'app-demo-styles',
  template: '',
  styleUrl: './demo.styles.css',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    style: 'display: none',
  },
})
export class DemoStylesComponent {}
