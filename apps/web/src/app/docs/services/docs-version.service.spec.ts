import { TestBed } from '@angular/core/testing';
import { convertToParamMap, NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import {
  AngularVersion,
  DocsVersionService,
  parseDocsVersion,
  resolveDocsVersion,
} from './docs-version.service';

describe('DocsVersionService', () => {
  let service: DocsVersionService;
  let routerSpy: {
    url: string;
    events: Subject<unknown>;
    navigate: ReturnType<typeof vi.fn>;
  };

  function createService(initialUrl = '/docs/core') {
    routerSpy = {
      url: initialUrl,
      events: new Subject<unknown>(),
      navigate: vi.fn().mockResolvedValue(true),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [DocsVersionService, { provide: Router, useValue: routerSpy }],
    });
    return TestBed.inject(DocsVersionService);
  }

  beforeEach(() => {
    service = createService();
  });

  it('should be created and default to v22', () => {
    expect(service).toBeTruthy();
    expect(service.version()).toBe(AngularVersion.v22);
    expect(service.versionQueryParams()).toBeNull();
  });

  it('should initialize to v21 when initial router URL contains ?v=21', () => {
    const v21Service = createService('/docs/browser-web-apis?v=21');
    expect(v21Service.version()).toBe(AngularVersion.v21);
    expect(v21Service.versionQueryParams()).toEqual({ v: '21' });
  });

  it('should expose { v: "22" } only when ?v=22 is explicitly present in the URL', () => {
    const v22Explicit = createService('/docs/core?tab=example&v=22#methods');
    expect(v22Explicit.version()).toBe(AngularVersion.v22);
    expect(v22Explicit.versionQueryParams()).toEqual({ v: '22' });

    const invalidVersion = createService('/docs/core?v=99&tab=example');
    expect(invalidVersion.version()).toBe(AngularVersion.v22);
    expect(invalidVersion.versionQueryParams()).toBeNull();
  });

  it('should update version and versionQueryParams programmatically when setVersion is called', () => {
    service.setVersion(AngularVersion.v21);
    expect(service.version()).toBe(AngularVersion.v21);
    expect(service.versionQueryParams()).toEqual({ v: '21' });
    expect(routerSpy.navigate).toHaveBeenCalledWith([], {
      queryParams: { v: '21' },
      queryParamsHandling: 'merge',
    });

    service.setVersion(AngularVersion.v22);
    expect(service.version()).toBe(AngularVersion.v22);
    expect(service.versionQueryParams()).toEqual({ v: '22' });
    expect(routerSpy.navigate).toHaveBeenLastCalledWith([], {
      queryParams: { v: '22' },
      queryParamsHandling: 'merge',
    });
  });

  it('should sync version and versionQueryParams on NavigationEnd and reset when ?v= is absent or unknown', () => {
    routerSpy.events.next(new NavigationEnd(1, '/docs/core?v=21', '/docs/core?v=21'));
    expect(service.version()).toBe(AngularVersion.v21);
    expect(service.versionQueryParams()).toEqual({ v: '21' });

    // Navigating to an unversioned canonical v22 URL resets active version to v22 and clears versionQueryParams
    routerSpy.events.next(
      new NavigationEnd(2, '/docs/core/signal-state', '/docs/core/signal-state'),
    );
    expect(service.version()).toBe(AngularVersion.v22);
    expect(service.versionQueryParams()).toBeNull();

    // Navigating back to v21 with fragment and extra params sets v21 and scopes versionQueryParams to v only
    routerSpy.events.next(
      new NavigationEnd(
        3,
        '/docs/core/inject-platform?tab=api&v=21#methods',
        '/docs/core/inject-platform?tab=api&v=21#methods',
      ),
    );
    expect(service.version()).toBe(AngularVersion.v21);
    expect(service.versionQueryParams()).toEqual({ v: '21' });

    // Explicit ?v=22 sets versionQueryParams to { v: '22' }
    routerSpy.events.next(new NavigationEnd(4, '/docs/core?v=22', '/docs/core?v=22'));
    expect(service.version()).toBe(AngularVersion.v22);
    expect(service.versionQueryParams()).toEqual({ v: '22' });

    // Unrecognized ?v= value defaults back to v22 and clears versionQueryParams
    routerSpy.events.next(new NavigationEnd(5, '/docs/core?v=99', '/docs/core?v=99'));
    expect(service.version()).toBe(AngularVersion.v22);
    expect(service.versionQueryParams()).toBeNull();
  });
});

describe('resolveDocsVersion', () => {
  it('parses ParamMap and URL strings consistently', () => {
    expect(parseDocsVersion('21')).toBe(AngularVersion.v21);
    expect(parseDocsVersion('22')).toBe(AngularVersion.v22);
    expect(parseDocsVersion(null)).toBe(AngularVersion.v22);
    expect(parseDocsVersion('invalid')).toBe(AngularVersion.v22);

    expect(resolveDocsVersion(convertToParamMap({ v: '21' }))).toBe(AngularVersion.v21);
    expect(resolveDocsVersion(convertToParamMap({ v: '22' }))).toBe(AngularVersion.v22);
    expect(resolveDocsVersion(convertToParamMap({ tab: 'api' }))).toBe(AngularVersion.v22);
    expect(resolveDocsVersion(convertToParamMap({ v: '20' }))).toBe(AngularVersion.v22);

    expect(resolveDocsVersion('/docs/browser-web-apis?v=21')).toBe(AngularVersion.v21);
    expect(resolveDocsVersion('/docs/browser-web-apis?v=21#overview')).toBe(AngularVersion.v21);
    expect(resolveDocsVersion('/docs/browser-web-apis?tab=demo&v=21')).toBe(AngularVersion.v21);
    expect(resolveDocsVersion('/docs/browser-web-apis?v=22')).toBe(AngularVersion.v22);
    expect(resolveDocsVersion('/docs/browser-web-apis')).toBe(AngularVersion.v22);
    expect(resolveDocsVersion('/docs/browser-web-apis#section?v=21')).toBe(AngularVersion.v22);
    expect(resolveDocsVersion('/docs/browser-web-apis?v=unknown')).toBe(AngularVersion.v22);
    expect(resolveDocsVersion(null)).toBe(AngularVersion.v22);
    expect(resolveDocsVersion(undefined)).toBe(AngularVersion.v22);
  });
});
