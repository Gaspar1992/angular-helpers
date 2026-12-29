import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/schematics';

export const SCHEMATICS_SNIPPETS = {
  'ng-add': {
    id: 'schematics-ng-add',
    title: 'Angular CLI Command & Generated Files',
    icon: '🛠️',
    description:
      'Configure ng-add flags and preview the exact Angular CLI command and app configuration changes.',
    packageName: PKG,
    docsRoute: '/docs/schematics/ng-add',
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

  readonly appConfigPreview = \`import { ApplicationConfig } from '@angular/core';
import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';

export const appConfig: ApplicationConfig = {
  providers: [provideBrowserWebApis()],
};\`;
}`,
    htmlCode: `<label>
  Project name
  <input [value]="projectName()" (input)="projectName.set($any($event.target).value)" />
</label>
<label>
  <input
    type="checkbox"
    [checked]="skipInstall()"
    (change)="skipInstall.set($any($event.target).checked)"
  />
  --skip-install
</label>
<pre><code>{{ cliCommand() }}</code></pre>
<pre><code>{{ appConfigPreview }}</code></pre>`,
  },
  'api-service': {
    id: 'schematics-api-service',
    title: 'Angular CLI Command & Generated Files',
    icon: '🛠️',
    description:
      'Configure api-service flags and preview the exact Angular CLI command and generated service files.',
    packageName: PKG,
    docsRoute: '/docs/schematics/api-service',
    sourcePath: 'libs/schematics/src/api-service/index.ts',
    tsCode: `import { Component, computed, signal } from '@angular/core';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly serviceName = signal('location-tracker');
  readonly apiPreset = signal('geolocation');
  readonly targetPath = signal('src/app/services');
  readonly flat = signal(false);
  readonly skipTests = signal(false);

  readonly cliCommand = computed(() => {
    const parts = [\`ng generate @angular-helpers/schematics:api-service \${this.serviceName()}\`];
    if (this.apiPreset() !== 'custom') {
      parts.push(\`--api=\${this.apiPreset()}\`);
    }
    if (this.targetPath().trim()) {
      parts.push(\`--path=\${this.targetPath().trim()}\`);
    }
    if (this.flat()) {
      parts.push('--flat');
    }
    if (this.skipTests()) {
      parts.push('--skip-tests');
    }
    return parts.join(' ');
  });
}`,
    htmlCode: `<label>
  Service name
  <input [value]="serviceName()" (input)="serviceName.set($any($event.target).value)" />
</label>
<label>
  API preset
  <input [value]="apiPreset()" (input)="apiPreset.set($any($event.target).value)" />
</label>
<pre><code>{{ cliCommand() }}</code></pre>`,
  },
  'signal-store': {
    id: 'schematics-signal-store',
    title: 'Angular CLI Command & Generated Files',
    icon: '🛠️',
    description:
      'Configure signal-store flags and preview the exact Angular CLI command and generated signal store files.',
    packageName: PKG,
    docsRoute: '/docs/schematics/signal-store',
    sourcePath: 'libs/schematics/src/signal-store/index.ts',
    tsCode: `import { Component, computed, signal } from '@angular/core';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly storeName = signal('tasks');
  readonly entityName = signal('TaskItem');
  readonly targetPath = signal('src/app/stores');
  readonly flat = signal(false);
  readonly skipTests = signal(false);

  readonly cliCommand = computed(() => {
    const parts = [\`ng generate @angular-helpers/schematics:signal-store \${this.storeName()}\`];
    if (this.entityName().trim()) {
      parts.push(\`--entity=\${this.entityName().trim()}\`);
    }
    if (this.targetPath().trim()) {
      parts.push(\`--path=\${this.targetPath().trim()}\`);
    }
    if (this.flat()) {
      parts.push('--flat');
    }
    if (this.skipTests()) {
      parts.push('--skip-tests');
    }
    return parts.join(' ');
  });
}`,
    htmlCode: `<label>
  Store name
  <input [value]="storeName()" (input)="storeName.set($any($event.target).value)" />
</label>
<label>
  Entity interface
  <input [value]="entityName()" (input)="entityName.set($any($event.target).value)" />
</label>
<pre><code>{{ cliCommand() }}</code></pre>`,
  },
} satisfies Record<'ng-add' | 'api-service' | 'signal-store', DemoCardConfig>;
