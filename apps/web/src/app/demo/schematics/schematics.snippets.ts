import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/schematics';

export const SCHEMATICS_SNIPPETS = {
  schematicOptions: {
    id: 'schematics-options',
    title: 'Schematic Options',
    icon: '🎛️',
    description:
      'Configure ng-add, api-service, and signal-store flags to tailor generated Angular CLI commands and scaffolding.',
    packageName: PKG,
    docsRoute: '/docs/schematics',
    sourcePath: 'libs/schematics/src/ng-add/index.ts',
    tsCode: `import { Component, computed, signal } from '@angular/core';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly projectName = signal('my-angular-app');
  readonly skipInstall = signal(false);

  readonly cliCommand = computed(() => {
    const parts = ['ng add @angular-helpers/schematics'];
    if (this.projectName().trim()) {
      parts.push(\`--project=\${this.projectName().trim()}\`);
    }
    if (this.skipInstall()) {
      parts.push('--skip-install');
    }
    return parts.join(' ');
  });
}`,
    htmlCode: `<input [value]="projectName()" (input)="projectName.set($any($event.target).value)" />
<label>
  <input type="checkbox" [checked]="skipInstall()" (change)="skipInstall.set($any($event.target).checked)" />
  --skip-install
</label>
<pre>{{ cliCommand() }}</pre>`,
  },
  cliPreview: {
    id: 'schematics-cli-preview',
    title: 'Angular CLI Command & Generated Files',
    icon: '🛠️',
    description:
      'Preview generated TypeScript services, signal stores, and unit test specs alongside the exact Angular CLI command.',
    packageName: PKG,
    docsRoute: '/docs/schematics',
    sourcePath: 'libs/schematics/src/api-service/index.ts',
    tsCode: `import { Component, computed, signal } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly platform = injectPlatform();
  readonly serviceName = signal('location-tracker');
  readonly status = signal<'ready' | 'unsupported'>(
    this.platform.isBrowser ? 'ready' : 'unsupported',
  );

  readonly command = computed(
    () => \`ng generate @angular-helpers/schematics:api-service \${this.serviceName()} --api=geolocation\`,
  );
}`,
    htmlCode: `<p>Platform status: {{ status() }}</p>
<pre>{{ command() }}</pre>`,
  },
} satisfies Record<string, DemoCardConfig>;
