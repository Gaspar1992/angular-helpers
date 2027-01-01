import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, vi } from 'vitest';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(() => ({
      text: signal<string | null>(null).asReadonly(),
      error: signal<string | null>(null).asReadonly(),
      busy: signal(false).asReadonly(),
      isSupported: signal(true).asReadonly(),
      writeText: vi.fn().mockResolvedValue(true),
      readText: vi.fn().mockResolvedValue(null),
    })),
  };
});

import { injectClipboard, LiveAnnouncerService, WINDOW } from '@angular-helpers/browser-web-apis';
import { DocsApiTableComponent } from './docs-api-table.component';
import {
  type ApiSymbolMap,
  buildRowAnchorId,
  formatDescriptionWithWbr,
  isValidSymbolIdentifier,
  splitCodeWrapSegments,
  stripGenericParams,
  tokenizeApiCode,
  tokenizeApiCodeWithWrap,
} from './docs-api-symbol.utils';
import {
  INPUTS_COLUMNS,
  METHODS_COLUMNS,
  type ApiColumn,
  type ApiRow,
} from '../../models/doc-meta.model';

describe('DocsApiTableComponent', () => {
  const columns: ApiColumn[] = [
    { key: 'signature', header: 'Signature', cellClass: 'code-sig' },
    { key: 'returns', header: 'Returns', cellClass: 'code-ret' },
    { key: 'description', header: 'Description', cellClass: 'docs-cell-desc' },
  ];

  const rows: ApiRow[] = [
    {
      signature: 'doWork()',
      returns: 'void',
      description: '<strong>Performs</strong> work',
    },
  ];

  it('should render table headers, code cells, and description HTML cells without no-scrollbar', () => {
    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', columns);
    fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('ariaLabel', 'Methods table');
    fixture.detectChanges();

    const region = fixture.nativeElement.querySelector('[role="region"]') as HTMLElement;
    expect(region.getAttribute('aria-label')).toBe('Methods table');
    expect(region.classList.contains('no-scrollbar')).toBe(false);

    const headers = fixture.nativeElement.querySelectorAll('th');
    expect(headers.length).toBe(columns.length);

    const codeCells = fixture.nativeElement.querySelectorAll('tbody code');
    expect(codeCells.length).toBe(2);
    expect(codeCells[0].textContent).toBe('doWork()');
    expect(codeCells[1].textContent).toBe('void');

    const descSpan = fixture.nativeElement.querySelector('tbody .docs-cell-desc');
    expect(descSpan.innerHTML).toContain('<strong>Performs</strong> work');
  });

  it('should apply colgroup widths and wide table class for 4-column methods tables', () => {
    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', METHODS_COLUMNS);
    fixture.componentRef.setInput('rows', [
      {
        name: 'getCurrentPosition',
        signature: 'getCurrentPosition(options?: PositionOptions): Promise<GeolocationPosition>',
        returns: 'Promise<GeolocationPosition>',
        description: 'Resolves once with the current position.',
      },
    ]);
    fixture.detectChanges();

    const table = fixture.nativeElement.querySelector('table') as HTMLTableElement;
    expect(table.classList.contains('api-table-wide')).toBe(true);

    const colWidths = Array.from(
      fixture.nativeElement.querySelectorAll('colgroup col') as NodeListOf<HTMLTableColElement>,
    ).map((col) => col.style.width);
    expect(colWidths).toEqual(['25%', '29%', '22%', '24%']);
  });

  it('should show right-edge scroll fade only when container has horizontal overflow remaining', () => {
    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', METHODS_COLUMNS);
    fixture.componentRef.setInput('rows', []);
    fixture.detectChanges();

    const container = fixture.nativeElement.querySelector('.api-table-container') as HTMLElement;
    Object.defineProperty(container, 'scrollWidth', { configurable: true, value: 900 });
    Object.defineProperty(container, 'clientWidth', { configurable: true, value: 600 });
    Object.defineProperty(container, 'scrollLeft', {
      configurable: true,
      writable: true,
      value: 0,
    });

    container.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="api-table-scroll-fade"]'),
    ).not.toBeNull();

    container.scrollLeft = 300;
    container.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="api-table-scroll-fade"]')).toBeNull();
  });

  it('should assign deterministic section-scoped row IDs and deduplicate colliding member names', () => {
    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', METHODS_COLUMNS);
    fixture.componentRef.setInput('anchorPrefix', 'methods');
    fixture.componentRef.setInput('rows', [
      {
        name: 'testRegex',
        signature: 'testRegex(pattern: string): boolean',
        returns: 'boolean',
        description: 'Tests a pattern.',
      },
      {
        name: 'testRegex',
        signature: 'testRegex(pattern: RegExp): boolean',
        returns: 'boolean',
        description: 'Overload accepting RegExp.',
      },
      {
        name: 'testRegex',
        signature: 'testRegex(pattern: string, input: string): boolean',
        returns: 'boolean',
        description: 'Third overload.',
      },
    ]);
    fixture.detectChanges();

    const rowIds = Array.from(
      fixture.nativeElement.querySelectorAll('tbody tr') as NodeListOf<HTMLTableRowElement>,
    ).map((tr) => tr.id);

    expect(rowIds).toEqual(['methods-test-regex', 'methods-test-regex-2', 'methods-test-regex-3']);
  });

  it('should render copyable row permalinks with Copied badge and screen-reader announcement', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(true);
    const announceMock = vi.fn();

    vi.mocked(injectClipboard).mockReturnValue({
      text: signal<string | null>(null).asReadonly(),
      error: signal<string | null>(null).asReadonly(),
      busy: signal(false).asReadonly(),
      isSupported: signal(true).asReadonly(),
      writeText: writeTextMock,
      readText: vi.fn().mockResolvedValue(null),
    });

    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [
        provideRouter([]),
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        {
          provide: WINDOW,
          useValue: {
            location: {
              origin: 'https://angular-helpers.dev',
              pathname: '/docs/security/regex-security',
              search: '?v=22',
              hash: '',
            },
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', METHODS_COLUMNS);
    fixture.componentRef.setInput('anchorPrefix', 'methods');
    fixture.componentRef.setInput('rows', [
      {
        name: 'testRegex',
        signature: 'testRegex(input: string): boolean',
        returns: 'boolean',
        description: 'Safely tests a regex.',
      },
    ]);
    fixture.detectChanges();

    const permalink = fixture.nativeElement.querySelector(
      'tbody tr#methods-test-regex a[data-testid="heading-permalink"]',
    ) as HTMLAnchorElement;
    expect(permalink).not.toBeNull();
    expect(permalink.getAttribute('aria-label')).toBe('Copy link to testRegex');
    expect(permalink.getAttribute('href')).toContain('#methods-test-regex');

    permalink.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith(
      'https://angular-helpers.dev/docs/security/regex-security?v=22#methods-test-regex',
    );
    expect(announceMock).toHaveBeenCalledWith('Link to testRegex copied to clipboard');
    expect(
      fixture.nativeElement
        .querySelector('[data-testid="heading-permalink-copied"]')
        ?.textContent?.trim(),
    ).toBe('Copied');
  });

  it('should render RouterLink anchors for matched symbols in signature, type, and returns cells only', () => {
    const symbolMap: ApiSymbolMap = new Map([
      ['StorageResourceOptions', { route: [], fragment: 'storage-resource-options-t-r' }],
      ['WorkerPool', { route: ['/docs/core/worker-pool'], queryParams: { v: '21' } }],
      ['target', { route: ['/docs/core/target'], queryParams: null }],
    ]);

    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', METHODS_COLUMNS);
    fixture.componentRef.setInput('anchorPrefix', 'methods');
    fixture.componentRef.setInput('symbolMap', symbolMap);
    fixture.componentRef.setInput('rows', [
      {
        name: 'target',
        signature:
          "create<T, R>(options: StorageResourceOptions<T, R> | 'WorkerPool'): WorkerPool<T>",
        returns: 'Promise<WorkerPool | null>',
        description: 'Creates a resource.',
      },
    ]);
    fixture.detectChanges();

    const cells = fixture.nativeElement.querySelectorAll('tbody td');

    // Name cell must NOT link its own name even if present in symbolMap
    expect(cells[0].querySelectorAll('a.api-symbol-link').length).toBe(0);
    expect(cells[0].querySelector('code')?.textContent).toBe('target');

    // Signature cell links StorageResourceOptions (same-page) and WorkerPool (portal), but NOT 'WorkerPool' string literal
    const sigLinks = Array.from(
      cells[1].querySelectorAll('a.api-symbol-link') as NodeListOf<HTMLAnchorElement>,
    );
    expect(sigLinks.map((a) => a.textContent)).toEqual(['StorageResourceOptions', 'WorkerPool']);
    expect(sigLinks[0].getAttribute('href')).toContain('#storage-resource-options-t-r');
    expect(sigLinks[1].getAttribute('href')).toBe('/docs/core/worker-pool?v=21');
    expect(cells[1].querySelector('code')?.textContent).toBe(
      "create<T, R>(options: StorageResourceOptions<T, R> | 'WorkerPool'): WorkerPool<T>",
    );

    // Returns cell links WorkerPool and leaves Promise and null as plain text
    const retLinks = Array.from(
      cells[2].querySelectorAll('a.api-symbol-link') as NodeListOf<HTMLAnchorElement>,
    );
    expect(retLinks.map((a) => a.textContent)).toEqual(['WorkerPool']);
    expect(cells[2].querySelector('code')?.textContent).toBe('Promise<WorkerPool | null>');
  });

  it('should link symbols in input type cells while leaving defaultValue plain text', () => {
    const symbolMap: ApiSymbolMap = new Map([
      ['WorkerPool', { route: ['/docs/core/worker-pool'], queryParams: null }],
    ]);

    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', INPUTS_COLUMNS);
    fixture.componentRef.setInput('anchorPrefix', 'inputs');
    fixture.componentRef.setInput('symbolMap', symbolMap);
    fixture.componentRef.setInput('rows', [
      {
        name: 'pool',
        type: 'WorkerPool | undefined',
        defaultValue: 'WorkerPool',
        description: 'Optional worker pool instance.',
      },
    ]);
    fixture.detectChanges();

    const cells = fixture.nativeElement.querySelectorAll('tbody td');
    expect(cells[1].querySelectorAll('a.api-symbol-link').length).toBe(1);
    expect(cells[2].querySelectorAll('a.api-symbol-link').length).toBe(0);
  });

  it('should render Deprecated badge, deprecated row styling, and inline migration hint for deprecated rows', () => {
    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', METHODS_COLUMNS);
    fixture.componentRef.setInput('anchorPrefix', 'methods');
    fixture.componentRef.setInput('rows', [
      {
        name: 'getStatus',
        signature: 'getStatus(workerName: string): Observable<WorkerStatus>',
        returns: 'Observable<WorkerStatus>',
        description:
          'Returns an Observable emitting lifecycle status transitions for the named Web Worker.',
        deprecated: {
          message:
            'Use `getStatusSignal` instead. Kept as an Observable for backward compatibility.',
          replacement: 'getStatusSignal',
          since: 'v22',
        },
      },
      {
        name: 'getStatusSignal',
        signature: 'getStatusSignal(workerName: string): Signal<WorkerStatus>',
        returns: 'Signal<WorkerStatus>',
        description: 'Returns a reactive Angular Signal tracking worker status.',
      },
    ]);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const deprecatedRow = host.querySelector('tbody tr#methods-get-status') as HTMLTableRowElement;
    const activeRow = host.querySelector(
      'tbody tr#methods-get-status-signal',
    ) as HTMLTableRowElement;

    expect(deprecatedRow.classList.contains('api-row-deprecated')).toBe(true);
    expect(deprecatedRow.getAttribute('data-deprecated')).toBe('true');
    expect(deprecatedRow.querySelector('code')?.classList.contains('api-symbol-deprecated')).toBe(
      true,
    );

    const badge = deprecatedRow.querySelector('[data-testid="api-row-deprecated-badge"]');
    expect(badge?.textContent?.trim()).toBe('Deprecated');
    expect(badge?.getAttribute('aria-label')).toBe('Deprecated');

    const note = deprecatedRow.querySelector('[data-testid="api-row-deprecated-note"]');
    expect(note).toBeTruthy();
    expect(note?.getAttribute('role')).toBe('note');
    expect(note?.textContent).toContain('Deprecated (v22):');
    expect(note?.textContent).toContain('getStatusSignal');
    expect(note?.querySelector('code.docs-inline-code')?.textContent).toBe('getStatusSignal');

    // Active row should not have deprecated styling, badge, or note
    expect(activeRow.classList.contains('api-row-deprecated')).toBe(false);
    expect(activeRow.querySelector('[data-testid="api-row-deprecated-badge"]')).toBeNull();
    expect(activeRow.querySelector('[data-testid="api-row-deprecated-note"]')).toBeNull();
  });

  it('should render semantic <wbr> opportunities in code and description cells without altering textContent', () => {
    const symbolMap: ApiSymbolMap = new Map([
      ['GeolocationPosition', { route: ['/docs/browser-web-apis/geolocation'], queryParams: null }],
    ]);

    TestBed.configureTestingModule({
      imports: [DocsApiTableComponent],
      providers: [provideRouter([])],
    });

    const signature = 'getCurrentPosition(options?: PositionOptions): Promise<GeolocationPosition>';
    const returns = 'Promise<GeolocationPosition>';
    const description =
      'Returns the underlying native navigator.geolocation object and emits IntersectionObserverEntry[].';

    const fixture = TestBed.createComponent(DocsApiTableComponent);
    fixture.componentRef.setInput('columns', METHODS_COLUMNS);
    fixture.componentRef.setInput('symbolMap', symbolMap);
    fixture.componentRef.setInput('rows', [
      {
        name: 'getCurrentPosition',
        signature,
        returns,
        description,
      },
    ]);
    fixture.detectChanges();

    const cells = fixture.nativeElement.querySelectorAll(
      'tbody td',
    ) as NodeListOf<HTMLTableCellElement>;

    // Name cell: camelCase <wbr> opportunities, identical textContent, no zero-width spaces
    const nameCode = cells[0].querySelector('code') as HTMLElement;
    expect(nameCode.textContent).toBe('getCurrentPosition');
    expect(nameCode.textContent).not.toContain('\u200B');
    expect(nameCode.querySelectorAll('wbr').length).toBeGreaterThan(0);

    // Signature cell: <wbr> after '(' and '<' and inside linked GeolocationPosition, identical textContent
    const sigCode = cells[1].querySelector('code') as HTMLElement;
    expect(sigCode.textContent).toBe(signature);
    expect(sigCode.textContent).not.toContain('\u200B');
    expect(sigCode.querySelectorAll('wbr').length).toBeGreaterThan(0);
    const sigLink = sigCode.querySelector('a.api-symbol-link') as HTMLAnchorElement;
    expect(sigLink).not.toBeNull();
    expect(sigLink.textContent).toBe('GeolocationPosition');
    expect(sigLink.querySelectorAll('wbr').length).toBe(1);

    // Returns cell: <wbr> between Promise< and linked GeolocationPosition, identical textContent
    const retCode = cells[2].querySelector('code') as HTMLElement;
    expect(retCode.textContent).toBe(returns);
    expect(retCode.textContent).not.toContain('\u200B');
    expect(retCode.querySelectorAll('wbr').length).toBeGreaterThanOrEqual(2);

    // Description cell: <wbr> after navigator. and at camelCase transitions, identical textContent
    const descSpan = cells[3].querySelector('.docs-cell-desc') as HTMLElement;
    expect(descSpan.textContent).toBe(description);
    expect(descSpan.textContent).not.toContain('\u200B');
    expect(descSpan.innerHTML).toContain('navigator.<wbr>geolocation');
    expect(descSpan.innerHTML).toContain('Intersection<wbr>Observer<wbr>Entry[]');
  });
});

describe('docs-api-symbol.utils', () => {
  it('tokenizes TypeScript expressions preserving generics, unions, string literals, punctuation, and whitespace', () => {
    const symbols: ApiSymbolMap = new Map([
      ['StorageSignalOptions', { route: [], fragment: 'storage-signal-options' }],
      ['StorageEnvelope', { route: [], fragment: 'storage-envelope' }],
      ['local', { route: ['/docs/storage/local'], queryParams: null }],
    ]);

    const expr =
      "encode<T>(mode: 'local' | 'session', opts?: Pick<StorageSignalOptions<T>, 'ttl'>): StorageEnvelope<T> | null";
    const tokens = tokenizeApiCode(expr, symbols);

    expect(tokens.map((t) => t.text).join('')).toBe(expr);
    expect(tokens.filter((t) => t.target !== null).map((t) => t.text)).toEqual([
      'StorageSignalOptions',
      'StorageEnvelope',
    ]);
  });

  it('returns plain text fast-path when symbol map is empty or omitted', () => {
    expect(tokenizeApiCode('Promise<string>', null)).toEqual([
      { text: 'Promise<string>', target: null },
    ]);
    expect(tokenizeApiCode('', new Map())).toEqual([]);
  });

  it('strips generic parameters, validates identifiers, and builds deterministic row anchor IDs', () => {
    expect(stripGenericParams('StorageResourceOptions<T, R>')).toBe('StorageResourceOptions');
    expect(stripGenericParams('RegexSecurityConfig')).toBe('RegexSecurityConfig');

    expect(isValidSymbolIdentifier('StorageResourceOptions')).toBe(true);
    expect(isValidSymbolIdentifier('Media Devices')).toBe(false);
    expect(isValidSymbolIdentifier('ng-add')).toBe(false);

    expect(buildRowAnchorId('testRegex', 'methods')).toBe('methods-test-regex');
    expect(buildRowAnchorId('testRegex', '')).toBe('test-regex');
  });

  it('splits code wrap segments after syntax delimiters and before camelCase transitions', () => {
    expect(splitCodeWrapSegments('Promise<GeolocationPosition>')).toEqual([
      'Promise<',
      'Geolocation',
      'Position>',
    ]);
    expect(splitCodeWrapSegments('navigator.geolocation')).toEqual(['navigator.', 'geolocation']);
    expect(splitCodeWrapSegments('doWork()')).toEqual(['do', 'Work()']);
    expect(splitCodeWrapSegments('provideAi(...features: AiFeature[])')).toEqual([
      'provide',
      'Ai(',
      '...',
      'features: Ai',
      'Feature[])',
    ]);
    expect(splitCodeWrapSegments('HTMLDivElement')).toEqual(['HTML', 'Div', 'Element']);
    expect(splitCodeWrapSegments('string|number,boolean:void')).toEqual([
      'string|',
      'number,',
      'boolean:',
      'void',
    ]);
    expect(splitCodeWrapSegments('')).toEqual([]);
  });

  it('preserves RouterLink targets and inserts breakBefore across linked token boundaries', () => {
    const symbols: ApiSymbolMap = new Map([
      ['GeolocationPosition', { route: ['/docs/browser-web-apis/geolocation'], queryParams: null }],
    ]);
    const expr = 'Promise<GeolocationPosition>';
    const tokens = tokenizeApiCodeWithWrap(expr, symbols);

    expect(tokens.map((t) => t.segments.join('')).join('')).toBe(expr);
    expect(tokens).toEqual([
      { text: 'Promise<', target: null, segments: ['Promise<'], breakBefore: false },
      {
        text: 'GeolocationPosition',
        target: { route: ['/docs/browser-web-apis/geolocation'], queryParams: null },
        segments: ['Geolocation', 'Position'],
        breakBefore: true,
      },
      { text: '>', target: null, segments: ['>'], breakBefore: false },
    ]);
  });

  it('formats description HTML with <wbr> for dotted expressions and inline code without corrupting tags or decimals', () => {
    expect(
      formatDescriptionWithWbr('Returns the underlying native navigator.geolocation object.'),
    ).toBe('Returns the underlying native navigator.<wbr>geolocation object.');
    expect(formatDescriptionWithWbr('<strong>Performs</strong> work')).toBe(
      '<strong>Performs</strong> work',
    );
    expect(formatDescriptionWithWbr('Orchestrates via <code>OlTimeService</code> in v22.13.')).toBe(
      'Orchestrates via <code>Ol<wbr>Time<wbr>Service</code> in v22.13.',
    );
    expect(formatDescriptionWithWbr('Configures `AI_CHAT_PERSISTENCE` with `injectChat()`.')).toBe(
      'Configures `AI_<wbr>CHAT_<wbr>PERSISTENCE` with `inject<wbr>Chat()`.',
    );
    expect(formatDescriptionWithWbr('Threshold 0.5 and e.g. smooth scrolling.')).toBe(
      'Threshold 0.5 and e.g. smooth scrolling.',
    );
  });
});
