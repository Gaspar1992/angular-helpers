import { Component, computed, inject, viewChild } from '@angular/core';
import { CodeBlockComponent } from '../../docs/shared/code-block/code-block.component';
import { DemoCardComponent } from '../shared/demo-card.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { TESTING_SNIPPETS } from './testing.snippets';
import { TestingBrowserMocksWidgetComponent } from './widgets/testing-browser-mocks-widget.component';
import { TestingSignalAssertionsWidgetComponent } from './widgets/testing-signal-assertions-widget.component';

@Component({
  selector: 'app-testing-demo',
  imports: [
    DemoHeroComponent,
    DemoCardComponent,
    CodeBlockComponent,
    TestingBrowserMocksWidgetComponent,
    TestingSignalAssertionsWidgetComponent,
  ],
  template: `
    <div class="demo-page flex flex-col gap-6">
      <app-demo-hero
        icon="🧪"
        eyebrow="@angular-helpers/testing"
        title="Testing Utilities Playground"
        subtitle="Trigger deterministic browser API mocks and verify Angular Signal state streams without mutating globalThis."
        [tags]="[
          { label: 'provideBrowserApiMocks()', tone: 'primary' },
          { label: 'createMockStorage()', tone: 'secondary' },
          { label: 'createMockSignal()', tone: 'accent' },
          { label: 'withFlushedEffects()', tone: 'success' },
        ]"
      />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <app-testing-browser-mocks-widget [showSnippet]="false" />
        <app-testing-signal-assertions-widget [showSnippet]="false" />
      </div>

      <!-- Generated TestBed Setup Snippet -->
      <app-demo-card [demo]="snippets.vitestSnippet" data-testid="testing-snippet-card">
        <app-code-block
          [code]="generatedTestSnippet()"
          language="typescript"
          filename="my-service.spec.ts"
        />
      </app-demo-card>
    </div>
  `,
})
export class TestingDemoComponent {
  private readonly deepLink = inject(DemoDeepLinkService);
  protected readonly snippets = TESTING_SNIPPETS;
  constructor() {
    this.deepLink.connect({ section: 'testing' });
  }

  private readonly browserMocksWidget = viewChild(TestingBrowserMocksWidgetComponent);
  private readonly signalAssertionsWidget = viewChild(TestingSignalAssertionsWidgetComponent);

  protected readonly generatedTestSnippet = computed(() => {
    const mocks = this.browserMocksWidget();
    const signals = this.signalAssertionsWidget();
    const mockOnline = mocks?.mockOnline() ?? true;
    const mockPathname = mocks?.mockPathname() ?? '/dashboard';
    const storageMap = mocks?.storageMap() ?? { theme: 'dark', token: 'mock-jwt-123' };
    const storageJson = JSON.stringify(storageMap, null, 6);
    const recorded = signals?.emissions() ?? [0];
    const initialValue = recorded[0] ?? 0;
    const transitions = recorded.slice(1);
    const emissionsJson = JSON.stringify(recorded);
    const stepLines = transitions
      .map((val) => `withFlushedEffects(() => count.set(${val}));`)
      .join('\n');
    const flushSection = stepLines ? `\n${stepLines}` : '';
    return `import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  provideBrowserApiMocks,
  createMockSignal,
  withFlushedEffects,
} from '@angular-helpers/testing';

TestBed.configureTestingModule({
  providers: [
    provideBrowserApiMocks({
      navigator: { onLine: ${mockOnline} },
      location: { pathname: '${mockPathname}' },
      localStorage: ${storageJson},
    }),
  ],
});

const count = createMockSignal(${initialValue});
const emissions: number[] = [];
TestBed.runInInjectionContext(() => {
  effect(() => emissions.push(count()));
});
TestBed.tick();${flushSection}
expect(emissions).toEqual(${emissionsJson});`;
  });
}
