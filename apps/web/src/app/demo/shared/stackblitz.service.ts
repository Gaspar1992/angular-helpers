import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';

export interface StackBlitzDemoOptions {
  title: string;
  description?: string;
  packageName: string;
  tsCode: string;
  htmlCode: string;
  extraDependencies?: Readonly<Record<string, string>>;
}

export interface StackBlitzPayload {
  title: string;
  description: string;
  template: 'angular-cli';
  dependencies: Record<string, string>;
  files: Record<string, string>;
}

const STACKBLITZ_RUN_URL = 'https://stackblitz.com/run';

const BASE_ANGULAR_DEPENDENCIES: Readonly<Record<string, string>> = {
  '@angular/common': '^20.0.0',
  '@angular/compiler': '^20.0.0',
  '@angular/core': '^20.0.0',
  '@angular/forms': '^20.0.0',
  '@angular/platform-browser': '^20.0.0',
  '@angular/router': '^20.0.0',
  rxjs: '^7.8.0',
  tslib: '^2.8.0',
  'zone.js': '^0.15.0',
};

@Injectable({ providedIn: 'root' })
export class StackBlitzService {
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);

  buildPayload(options: StackBlitzDemoOptions): StackBlitzPayload {
    const dependencies: Record<string, string> = {
      ...BASE_ANGULAR_DEPENDENCIES,
      [options.packageName]: 'latest',
      ...options.extraDependencies,
    };

    const className = this.extractExportedClassName(options.tsCode) ?? 'AppComponent';
    const selector = this.extractSelector(options.tsCode) ?? 'app-root';
    const normalizedTs = this.normalizeComponentTs(options.tsCode, options.htmlCode);

    const mainTs = [
      "import 'zone.js';",
      "import { bootstrapApplication } from '@angular/platform-browser';",
      `import { ${className} } from './app/app.component';`,
      '',
      `bootstrapApplication(${className}).catch((err) => console.error(err));`,
      '',
    ].join('\n');

    const indexHtml = [
      '<!doctype html>',
      '<html lang="en">',
      '  <head>',
      '    <meta charset="utf-8" />',
      `    <title>${this.escapeHtml(options.title)} — Angular Helpers</title>`,
      '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
      '  </head>',
      '  <body>',
      `    <${selector}></${selector}>`,
      '  </body>',
      '</html>',
      '',
    ].join('\n');

    const stylesCss = [
      ':root {',
      '  color-scheme: dark;',
      '  font-family: Inter, system-ui, -apple-system, sans-serif;',
      '}',
      'body {',
      '  margin: 0;',
      '  padding: 1.5rem;',
      '  background: rgb(6 9 14);',
      '  color: rgb(243 244 246);',
      '}',
      'button {',
      '  cursor: pointer;',
      '  padding: 0.5rem 1rem;',
      '  border-radius: 0.5rem;',
      '  border: 1px solid rgba(255, 255, 255, 0.15);',
      '  background: rgb(14 165 233);',
      '  color: rgb(6 9 14);',
      '  font-weight: 600;',
      '}',
      'pre {',
      '  background: rgb(15 20 28);',
      '  padding: 1rem;',
      '  border-radius: 0.75rem;',
      '  overflow-x: auto;',
      '}',
      '',
    ].join('\n');

    const packageJson = JSON.stringify(
      {
        name: `angular-helpers-demo-${this.slugify(options.title)}`,
        version: '0.0.0',
        private: true,
        scripts: {
          ng: 'ng',
          start: 'ng serve',
          build: 'ng build',
        },
        dependencies,
      },
      null,
      2,
    );

    const tsconfigJson = JSON.stringify(
      {
        compileOnSave: false,
        compilerOptions: {
          outDir: './dist/out-tsc',
          strict: true,
          target: 'ES2022',
          module: 'ES2022',
          moduleResolution: 'bundler',
          experimentalDecorators: true,
        },
      },
      null,
      2,
    );

    const angularJson = JSON.stringify(
      {
        $schema: './node_modules/@angular/cli/lib/config/schema.json',
        version: 1,
        newProjectRoot: 'projects',
        projects: {
          demo: {
            projectType: 'application',
            root: '',
            sourceRoot: 'src',
            architect: {
              build: {
                builder: '@angular-devkit/build-angular:application',
                options: {
                  outputPath: 'dist/demo',
                  index: 'src/index.html',
                  browser: 'src/main.ts',
                  tsConfig: 'tsconfig.json',
                  styles: ['src/styles.css'],
                },
              },
            },
          },
        },
      },
      null,
      2,
    );

    return {
      title: `${options.title} — Angular Helpers`,
      description:
        options.description ?? `Interactive Angular Helpers demo for ${options.packageName}`,
      template: 'angular-cli',
      dependencies,
      files: {
        'package.json': packageJson,
        'angular.json': angularJson,
        'tsconfig.json': tsconfigJson,
        'src/index.html': indexHtml,
        'src/styles.css': stylesCss,
        'src/main.ts': mainTs,
        'src/app/app.component.ts': normalizedTs,
        'src/app/app.component.html': options.htmlCode,
      },
    };
  }

  openDemo(options: StackBlitzDemoOptions): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const payload = this.buildPayload(options);
    const form = this.document.createElement('form');
    form.method = 'post';
    form.action = STACKBLITZ_RUN_URL;
    form.target = '_blank';
    form.style.display = 'none';

    const appendField = (name: string, value: string): void => {
      const input = this.document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    };

    appendField('project[title]', payload.title);
    appendField('project[description]', payload.description);
    appendField('project[template]', payload.template);
    appendField('project[dependencies]', JSON.stringify(payload.dependencies));

    for (const [filePath, content] of Object.entries(payload.files)) {
      appendField(`project[files][${filePath}]`, content);
    }

    this.document.body.appendChild(form);
    form.submit();
    form.remove();
  }

  private extractExportedClassName(tsCode: string): string | null {
    const match = /export\s+class\s+([A-Za-z0-9_]+)/.exec(tsCode);
    return match ? match[1] : null;
  }

  private extractSelector(tsCode: string): string | null {
    const match = /selector\s*:\s*['"`]([^'"`]+)['"`]/.exec(tsCode);
    return match ? match[1] : null;
  }

  private normalizeComponentTs(tsCode: string, _htmlCode: string): string {
    if (tsCode.includes('templateUrl:') || tsCode.includes('template:')) {
      return tsCode.replace(
        /templateUrl\s*:\s*['"`][^'"`]+['"`]/,
        "templateUrl: './app.component.html'",
      );
    }
    return tsCode;
  }

  private slugify(value: string): string {
    return value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
