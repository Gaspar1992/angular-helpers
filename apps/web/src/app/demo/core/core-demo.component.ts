import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { CoreComponentResourceWidgetComponent } from './widgets/core-component-resource-widget.component';
import { CorePlatformWidgetComponent } from './widgets/core-platform-widget.component';
import { CoreSignalsWidgetComponent } from './widgets/core-signals-widget.component';
import { CoreWorkerPoolWidgetComponent } from './widgets/core-worker-pool-widget.component';

@Component({
  selector: 'app-core-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DemoHeroComponent,
    CoreComponentResourceWidgetComponent,
    CoreSignalsWidgetComponent,
    CorePlatformWidgetComponent,
    CoreWorkerPoolWidgetComponent,
  ],
  template: `
    <div class="demo-page flex flex-col gap-6">
      <app-demo-hero
        icon="⚡"
        eyebrow="@angular-helpers/core"
        title="Core Foundation Playground"
        subtitle="Experiment with pure signal operators, dynamic componentResource loading, SSR-safe platform detection tokens, and WorkerPool concurrency."
        [tags]="[
          { label: 'componentResource()', tone: 'primary' },
          { label: 'debouncedSignal()', tone: 'secondary' },
          { label: 'injectPlatform()', tone: 'accent' },
          { label: 'WorkerPool', tone: 'info' },
        ]"
      />

      <app-core-component-resource-widget />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <app-core-signals-widget />
        <app-core-platform-widget />
      </div>

      <app-core-worker-pool-widget />
    </div>
  `,
})
export class CoreDemoComponent {
  private readonly deepLink = inject(DemoDeepLinkService);

  constructor() {
    this.deepLink.connect({ section: 'core' });
  }

  private readonly workerPoolWidget = viewChild.required(CoreWorkerPoolWidgetComponent);

  protected get pool() {
    return this.workerPoolWidget().pool;
  }

  protected runSingleJob(): Promise<void> {
    return this.workerPoolWidget().runSingleJob();
  }
}
