import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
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
    expect(payload.template).toBe('angular-cli');
    expect(payload.dependencies['@angular-helpers/browser-web-apis']).toBe('latest');
    expect(payload.dependencies['@angular/core']).toBeDefined();
    expect(payload.files['src/app/app.component.ts']).toContain(
      "templateUrl: './app.component.html'",
    );
    expect(payload.files['src/app/app.component.html']).toBe(
      '<p>State: {{ visibility.state() }}</p>',
    );
    expect(payload.files['src/main.ts']).toContain('PageVisibilityDemoComponent');
    expect(payload.files['src/index.html']).toContain(
      '<app-page-visibility-demo></app-page-visibility-demo>',
    );
  });

  it('includes extra peer dependencies when provided', () => {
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
});
