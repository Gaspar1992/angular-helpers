import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  DocsMarkdownService,
  type LandingMarkdownData,
  type OverviewMarkdownData,
  type ServiceDetailMarkdownData,
} from './docs-markdown.service';
import { PACKAGES } from '../../core/config/packages.data';

describe('DocsMarkdownService', () => {
  let service: DocsMarkdownService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(DocsMarkdownService);
  });

  it('returns null when no page is registered', () => {
    expect(service.currentPage()).toBeNull();
    expect(service.toMarkdown('https://example.com/docs')).toBeNull();
  });

  it('serializes landing page data with all packages and integration snippet', () => {
    const landing: LandingMarkdownData = {
      kind: 'landing',
      title: 'Documentation',
      description: 'Explore Angular Helpers libraries.',
      packages: PACKAGES,
      integrationTitle: 'Modular by design.',
      integrationDescription: 'Pick only what you need.',
      integrationFilename: 'app.config.ts',
      integrationCode: 'bootstrapApplication(AppComponent, {});',
    };

    service.register(landing);
    const md = service.toMarkdown('https://example.com/docs');

    expect(md).toContain('# Documentation');
    expect(md).toContain('Explore Angular Helpers libraries.');
    expect(md).toContain('- URL: https://example.com/docs');
    expect(md).toContain('## Available Packages');
    for (const pkg of PACKAGES) {
      expect(md).toContain(pkg.npmPackage);
      expect(md).toContain(pkg.installCmd);
    }
    expect(md).toContain('## Modular by design.');
    expect(md).toContain('### `app.config.ts`');
    expect(md).toContain('bootstrapApplication(AppComponent, {});');
  });

  it('serializes overview page data with lead, install command, setup code, and service groups', () => {
    const overview: OverviewMarkdownData = {
      kind: 'overview',
      config: {
        packageName: 'browser-web-apis',
        npmPackage: '@angular-helpers/browser-web-apis',
        lead: 'Angular services for Browser Web APIs.',
        providerExample:
          "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
        serviceGroups: [
          {
            label: 'Media & Device',
            icon: '📷',
            items: [
              {
                id: 'camera',
                name: 'CameraService',
                description: 'Access <a href="https://mdn.io">camera</a> | streams.',
              },
              {
                id: 'eyedropper',
                name: 'EyeDropperService',
                description: 'Sample colors from the screen.',
                experimental: true,
              },
            ],
          },
        ],
      },
    };

    service.register(overview);
    const md = service.toMarkdown('https://example.com/docs/browser-web-apis');

    expect(md).toContain('# browser-web-apis');
    expect(md).toContain('Angular services for Browser Web APIs.');
    expect(md).toContain('- Package: `@angular-helpers/browser-web-apis`');
    expect(md).toContain('- URL: https://example.com/docs/browser-web-apis');
    expect(md).toContain('pnpm add @angular-helpers/browser-web-apis');
    expect(md).toContain(
      "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
    );
    expect(md).toContain('## Media & Device');
    expect(md).toContain('| `CameraService` | Access camera \\| streams. |');
    expect(md).toContain('| `EyeDropperService` (Experimental) | Sample colors from the screen. |');
    expect(md).not.toContain('<a href=');
  });

  it('serializes service detail data with API tables, functional API, interfaces, guides, and notes', () => {
    const detail: ServiceDetailMarkdownData = {
      kind: 'service-detail',
      config: {
        section: 'browser-web-apis',
        backRoute: '/docs/browser-web-apis',
        backLabel: 'browser-web-apis',
        service: {
          id: 'clipboard',
          name: 'ClipboardService',
          description: 'Reactive clipboard wrapper.',
          scope: 'root',
          importPath: '@angular-helpers/browser-web-apis/clipboard',
          browserSupport: 'Chrome 66+, Firefox 63+',
          requiresSecureContext: true,
          inputs: [
            {
              name: 'target',
              type: 'string',
              defaultValue: "'body'",
              description: 'Target selector',
            },
          ],
          outputs: [
            {
              name: 'copied',
              type: 'EventEmitter<string>',
              description: 'Emits copied text',
            },
          ],
          methods: [
            {
              name: 'writeText',
              signature: 'writeText(text: string)',
              returns: 'Promise<boolean>',
              description: 'Writes text to clipboard',
            },
          ],
          example: 'const svc = inject(ClipboardService);',
          fnVersion: {
            name: 'injectClipboard',
            importPath: '@angular-helpers/browser-web-apis',
            returnType: 'ClipboardRef',
            description: 'Signal-based clipboard primitive.',
            fields: [
              {
                name: 'writeText',
                type: '(value: string) => Promise<boolean>',
                description: 'Copies text to clipboard',
              },
            ],
            example: 'const cb = injectClipboard();',
          },
          guides: [
            {
              title: 'Component Pattern',
              description: 'Use in a standalone component.',
              files: [{ name: 'demo.ts', language: 'ts', content: 'export class Demo {}' }],
            },
          ],
          notes: ['Requires HTTPS in production.'],
        },
        interfaces: [
          {
            name: 'ClipboardRef',
            description: 'Return shape of injectClipboard().',
            properties: [{ name: 'busy', type: 'Signal<boolean>', description: 'In-flight state' }],
          },
        ],
      },
    };

    service.register(detail);
    const md = service.toMarkdown('https://example.com/docs/browser-web-apis/clipboard');

    expect(md).toContain('# ClipboardService');
    expect(md).toContain('pnpm add @angular-helpers/browser-web-apis');
    expect(md).toContain(
      "import { ClipboardService } from '@angular-helpers/browser-web-apis/clipboard';",
    );
    expect(md).toContain('## Inputs');
    expect(md).toContain('## Outputs');
    expect(md).toContain('## Methods');
    expect(md).toContain('## Example');
    expect(md).toContain('## Functional API: `injectClipboard`');
    expect(md).toContain('## Interfaces');
    expect(md).toContain('### ClipboardRef');
    expect(md).toContain('## Guides & Patterns');
    expect(md).toContain('#### `demo.ts`');
    expect(md).toContain('## Notes');
    expect(md).toContain('- Requires HTTPS in production.');
  });

  it('only clears when expected entry matches the currently registered page', () => {
    const first: OverviewMarkdownData = {
      kind: 'overview',
      config: {
        packageName: 'core',
        npmPackage: '@angular-helpers/core',
        lead: 'Core',
        providerExample: '',
        serviceGroups: [],
      },
    };
    const second: OverviewMarkdownData = {
      kind: 'overview',
      config: {
        packageName: 'security',
        npmPackage: '@angular-helpers/security',
        lead: 'Security',
        providerExample: '',
        serviceGroups: [],
      },
    };

    service.register(first);
    service.register(second);

    // Clearing the stale first entry must not wipe out the active second entry
    service.clear(first);
    expect(service.currentPage()).toBe(second);

    service.clear(second);
    expect(service.currentPage()).toBeNull();
  });

  it('escapes backslashes before pipes in Markdown table cells', () => {
    const overview: OverviewMarkdownData = {
      kind: 'overview',
      config: {
        packageName: 'test-pkg',
        npmPackage: '@angular-helpers/test-pkg',
        lead: 'Test package.',
        providerExample: '',
        serviceGroups: [
          {
            label: 'Utilities',
            icon: '🔧',
            items: [
              {
                id: 'escape-test',
                name: 'EscapeService',
                description: 'Handles C:\\path and foo\\|bar values.',
              },
            ],
          },
        ],
      },
    };

    service.register(overview);
    const md = service.toMarkdown();

    expect(md).toContain('| `EscapeService` | Handles C:\\\\path and foo\\\\\\|bar values. |');
  });

  it('uses config.providerLanguage for the setup code fence in overview Markdown', () => {
    const schematicsOverview: OverviewMarkdownData = {
      kind: 'overview',
      config: {
        packageName: 'schematics',
        npmPackage: '@angular-helpers/schematics',
        lead: 'Angular CLI schematics.',
        providerExample: 'ng add @angular-helpers/schematics',
        providerLanguage: 'bash',
        providerFilename: 'terminal',
        serviceGroups: [],
      },
    };

    service.register(schematicsOverview);
    const md = service.toMarkdown('https://example.com/docs/schematics');

    expect(md).toContain('## Setup\n\n```bash\nng add @angular-helpers/schematics\n```');
    expect(md).not.toContain('```ts\nng add @angular-helpers/schematics');
  });
});
