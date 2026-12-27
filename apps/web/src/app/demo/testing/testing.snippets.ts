import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/testing';

export const TESTING_SNIPPETS = {
  browserApiMocks: {
    id: 'testing-browser-api-mocks',
    title: 'Browser API Mocks Harness',
    icon: '🧪',
    description:
      'Simulate offline states, custom routes, and isolated in-memory localStorage entries via DI overrides.',
    packageName: PKG,
    docsRoute: '/docs/testing',
    sourcePath: 'libs/testing/src/browser-api-mocks.ts',
    providers: [
      {
        importFrom: '@angular-helpers/testing',
        imports: ['provideBrowserApiMocks'],
        expression:
          "provideBrowserApiMocks({ navigator: { onLine: true }, location: { pathname: '/dashboard' }, localStorage: { theme: 'dark' } })",
      },
    ],
    tsCode: `import { Component, computed, signal } from '@angular/core';
import { createUniversalLocation, createUniversalNavigator } from '@angular-helpers/core';
import { createMockStorage } from '@angular-helpers/testing';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly mockOnline = signal(true);
  readonly mockPathname = signal('/dashboard');
  private readonly mockStorage = createMockStorage({ theme: 'dark' });

  readonly summary = computed(() => {
    const nav = { ...createUniversalNavigator(), onLine: this.mockOnline() };
    const loc = { ...createUniversalLocation(), pathname: this.mockPathname() };
    return \`online=\${nav.onLine} · path="\${loc.pathname}" · theme="\${this.mockStorage.getItem('theme')}"\`;
  });

  toggleOnline(): void {
    this.mockOnline.update((online) => !online);
  }
}`,
    htmlCode: `<button (click)="toggleOnline()">Toggle Online ({{ mockOnline() }})</button>
<p>{{ summary() }}</p>`,
  },
  signalAssertions: {
    id: 'testing-signal-assertions',
    title: 'Signal Stream Assertions',
    icon: '📡',
    description:
      'Emit state transitions into a mock signal and verify synchronous emission sequences with createMockSignal() and withFlushedEffects().',
    packageName: PKG,
    docsRoute: '/docs/testing',
    sourcePath: 'libs/testing/src/signal-testing.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { createMockSignal } from '@angular-helpers/testing';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly count = createMockSignal(0);
  readonly emissions = signal<readonly number[]>([0]);

  emitNext(delta: number): void {
    const next = this.count() + delta;
    this.count.set(next);
    this.emissions.update((log) => [...log, next]);
  }
}`,
    htmlCode: `<button (click)="emitNext(1)">Emit +1</button>
<p>Count: {{ count() }}</p>
<p>Emissions: {{ emissions().join(', ') }}</p>`,
  },
  vitestSnippet: {
    id: 'testing-vitest-snippet',
    title: 'Generated Vitest / TestBed Snippet',
    icon: '📋',
    description:
      'Copyable Vitest and Angular TestBed setup synchronized with your mock browser state and recorded signal emissions.',
    packageName: PKG,
    docsRoute: '/docs/testing',
    sourcePath: 'libs/testing/src/public-api.ts',
    tsCode: `import { Component, computed, signal } from '@angular/core';
import { createMockSignal } from '@angular-helpers/testing';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly count = createMockSignal(0);
  readonly emissions = signal<readonly number[]>([0]);

  readonly snippet = computed(() => {
    const steps = this.emissions()
      .slice(1)
      .map((val) => \`withFlushedEffects(() => count.set(\${val}));\`)
      .join('\\n');
    return \`const count = createMockSignal(0);\\n\${steps}\`;
  });
}`,
    htmlCode: `<pre>{{ snippet() }}</pre>`,
  },
} satisfies Record<string, DemoCardConfig>;
