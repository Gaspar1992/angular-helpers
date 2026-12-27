import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AnalyticsService } from '../../core/services/analytics.service';
import { StackBlitzService } from './stackblitz.service';

describe('StackBlitzService', () => {
  let service: StackBlitzService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(StackBlitzService);
  });

  it('builds a runnable Angular payload with package dependencies and component files', () => {
    const payload = service.buildPayload({
      title: 'Page Visibility',
      packageName: '@angular-helpers/browser-web-apis',
      tsCode: `import { Component } from '@angular/core';
import { injectPageVisibility } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-page-visibility-demo',
  templateUrl: './page-visibility.component.html',
})
export class PageVisibilityDemoComponent {
  readonly visibility = injectPageVisibility();
}`,
      htmlCode: '<p>State: {{ visibility.state() }}</p>',
    });

    expect(payload.title).toBe('Page Visibility — Angular Helpers');
    expect(payload.template).toBe('node');
    expect(payload.dependencies['@angular-helpers/browser-web-apis']).toBe('latest');
    expect(payload.dependencies['@angular-helpers/core']).toBe('latest');
    expect(payload.dependencies['@angular/core']).toBe('^22.3.3');
    expect(payload.dependencies['zone.js']).toBeUndefined();
    const pkgJson = JSON.parse(payload.files['package.json']) as {
      devDependencies: Record<string, string>;
    };
    expect(Object.keys(pkgJson.devDependencies).sort()).toEqual([
      '@angular/build',
      '@angular/cli',
      '@angular/compiler-cli',
      'typescript',
    ]);
    expect(pkgJson.devDependencies['@angular/cli']).toBe('^22.3.1');
    expect(pkgJson.devDependencies['@angular/build']).toBe('^22.3.1');
    expect(pkgJson.devDependencies['@angular/compiler-cli']).toBe('^22.3.3');
    expect(pkgJson.devDependencies['typescript']).toBe('~6.0.3');
    const angularJson = JSON.parse(payload.files['angular.json']) as {
      projects: { demo: { architect: { build: { builder: string } } } };
    };
    expect(angularJson.projects.demo.architect.build.builder).toBe('@angular/build:application');
    expect(payload.files['src/app/app.component.ts']).toContain(
      "templateUrl: './app.component.html'",
    );
    expect(payload.files['src/app/app.component.html']).toBe(
      '<p>State: {{ visibility.state() }}</p>',
    );
    expect(payload.files['src/main.ts']).not.toContain("import 'zone.js'");
    expect(payload.files['src/main.ts']).toContain('PageVisibilityDemoComponent');
    expect(payload.files['src/index.html']).toContain(
      '<app-page-visibility-demo></app-page-visibility-demo>',
    );
  });

  it('automatically injects peer dependencies for each package and normalizes sub-entry points', () => {
    const baseTs = `@Component({ selector: 'app-demo', template: '' }) export class AppComponent {}`;

    const yjs = service.buildPayload({
      title: 'Yjs Collab',
      packageName: '@angular-helpers/yjs',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(yjs.dependencies['@angular-helpers/yjs']).toBe('latest');
    expect(yjs.dependencies['yjs']).toBe('^13.6.31');
    expect(yjs.dependencies['y-indexeddb']).toBe('^9.0.12');
    expect(yjs.dependencies['y-protocols']).toBe('^1.0.7');
    expect(yjs.dependencies['y-websocket']).toBe('^3.0.0');

    const ol = service.buildPayload({
      title: 'OpenLayers',
      packageName: '@angular-helpers/openlayers',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(ol.dependencies['@angular-helpers/openlayers']).toBe('latest');
    expect(ol.dependencies['ol']).toBe('^10.11.0');

    const workerHttp = service.buildPayload({
      title: 'Worker HTTP',
      packageName: '@angular-helpers/worker-http',
      tsCode: `${baseTs}\nconst w = new URL('./echo.worker', import.meta.url);\n// HttpClient`,
      htmlCode: '',
    });
    expect(workerHttp.dependencies['@angular-helpers/worker-http']).toBe('latest');
    expect(workerHttp.dependencies['@angular-helpers/core']).toBe('latest');
    expect(workerHttp.dependencies['seroval']).toBe('^1.7.6');
    expect(workerHttp.dependencies['@toon-format/toon']).toBe('^2.3.1');
    expect(workerHttp.dependencies['web-streams-polyfill']).toBe('^4.3.0');
    expect(workerHttp.files['src/app/echo.worker.ts']).toContain("addEventListener('message'");
    expect(workerHttp.files['src/main.ts']).toContain('provideHttpClient()');

    const storage = service.buildPayload({
      title: 'Storage',
      packageName: '@angular-helpers/storage',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(storage.dependencies['@angular-helpers/storage']).toBe('latest');
    expect(storage.dependencies['@angular-helpers/core']).toBe('latest');
    expect(storage.dependencies['@toon-format/toon']).toBe('^2.3.1');

    const signalForms = service.buildPayload({
      title: 'Signal Forms',
      packageName: '@angular-helpers/security/signal-forms',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(signalForms.dependencies['@angular-helpers/security']).toBe('latest');
    expect(signalForms.dependencies['@angular-helpers/core']).toBe('latest');
    expect(signalForms.dependencies['@angular-helpers/security/signal-forms']).toBeUndefined();
  });

  it('includes extra peer dependencies when provided and lets them override defaults', () => {
    const payload = service.buildPayload({
      title: 'OpenLayers Map',
      packageName: '@angular-helpers/openlayers',
      extraDependencies: { ol: '^10.0.0' },
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-map-demo', templateUrl: './map.component.html' })
export class MapDemoComponent {}`,
      htmlCode: '<ol-map />',
    });

    expect(payload.dependencies['@angular-helpers/openlayers']).toBe('latest');
    expect(payload.dependencies['ol']).toBe('^10.0.0');
  });

  it('submits a hidden form to StackBlitz and removes it from the DOM', () => {
    const submitSpy = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});

    service.openDemo({
      title: 'Clipboard',
      packageName: '@angular-helpers/browser-web-apis',
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-clip', template: '<p>hi</p>' })
export class ClipDemoComponent {}`,
      htmlCode: '<p>hi</p>',
    });

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('form[action="https://stackblitz.com/run"]')).toBeNull();
    submitSpy.mockRestore();
  });

  it('is a no-op on server platforms and handles components without templateUrl/template', () => {
    const payload = service.buildPayload({
      title: 'Minimal',
      packageName: '@angular-helpers/core',
      tsCode: 'export class MinimalComponent {}',
      htmlCode: '<p>minimal</p>',
    });
    expect(payload.files['src/app/app.component.ts']).toBe('export class MinimalComponent {}');
    expect(payload.files['src/main.ts']).toContain('MinimalComponent');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const serverService = TestBed.inject(StackBlitzService);
    const submitSpy = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    serverService.openDemo({
      title: 'SSR',
      packageName: '@angular-helpers/core',
      tsCode: 'export class SsrComponent {}',
      htmlCode: '',
    });
    expect(submitSpy).not.toHaveBeenCalled();
    submitSpy.mockRestore();
  });

  it('emits configured DI providers in main.ts and merges extraFiles into payload.files', () => {
    const payload = service.buildPayload({
      title: 'Security + Worker',
      packageName: '@angular-helpers/security',
      providers: [
        {
          importFrom: '@angular-helpers/security',
          imports: ['provideSecurity', 'withWebCrypto'],
          expression: 'provideSecurity(withWebCrypto())',
        },
        {
          importFrom: '@angular-helpers/security',
          imports: ['provideSecurity', 'withJwt'],
          expression: 'provideSecurity(withJwt())',
        },
      ],
      extraFiles: {
        'src/app/custom.worker.ts': "addEventListener('message', () => postMessage('ok'));",
      },
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-sec', templateUrl: './app.component.html' })
export class SecDemoComponent {}`,
      htmlCode: '<p>sec</p>',
    });

    expect(payload.files['src/main.ts']).toContain(
      "import { provideSecurity, withWebCrypto, withJwt } from '@angular-helpers/security';",
    );
    expect(payload.files['src/main.ts']).toContain(
      'providers: [provideSecurity(withWebCrypto()), provideSecurity(withJwt())]',
    );
    expect(payload.files['src/app/custom.worker.ts']).toContain("postMessage('ok')");
  });

  it('tracks open_stackblitz analytics event when opening a demo in browser', () => {
    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');
    const submitSpy = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});

    service.openDemo({
      title: 'Page Visibility',
      packageName: '@angular-helpers/browser-web-apis',
      tsCode: 'export class DemoComponent {}',
      htmlCode: '<p>demo</p>',
    });

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(trackEventSpy).toHaveBeenCalledWith('open_stackblitz', {
      title: 'Page Visibility',
      package: '@angular-helpers/browser-web-apis',
    });
    submitSpy.mockRestore();
  });

  it('handles empty, unscoped, and single-segment scoped package names cleanly', () => {
    const baseTs = `@Component({ selector: 'app-demo', template: '' }) export class AppComponent {}`;

    const emptyPkg = service.buildPayload({
      title: 'Empty Package',
      packageName: '   ',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(emptyPkg.dependencies['']).toBeUndefined();
    expect(emptyPkg.dependencies['@angular/core']).toBe('^22.3.3');

    const unscoped = service.buildPayload({
      title: 'Unscoped Package',
      packageName: 'custom-pkg/subpath',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(unscoped.dependencies['custom-pkg']).toBe('latest');
    expect(unscoped.dependencies['custom-pkg/subpath']).toBeUndefined();

    const singleSegmentScope = service.buildPayload({
      title: 'Single Segment Scope',
      packageName: '@scope-only',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(singleSegmentScope.dependencies['@scope-only']).toBe('latest');
  });
});
