import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { DocsApiTableComponent } from './docs-api-table.component';
import { METHODS_COLUMNS, type ApiColumn, type ApiRow } from '../../models/doc-meta.model';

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
});
