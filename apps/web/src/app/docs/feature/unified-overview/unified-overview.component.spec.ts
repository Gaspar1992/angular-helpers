import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { UnifiedOverviewComponent, type OverviewConfig } from './unified-overview.component';

describe('UnifiedOverviewComponent', () => {
  let fixture: ComponentFixture<UnifiedOverviewComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [UnifiedOverviewComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(UnifiedOverviewComponent);
  });

  it('strips nested anchor tags from service descriptions while preserving inner text', () => {
    const config: OverviewConfig = {
      packageName: 'openlayers',
      npmPackage: '@angular-helpers/openlayers',
      lead: 'OpenLayers wrapper.',
      providerExample: 'const x = 1;',
      serviceGroups: [
        {
          label: 'Core',
          icon: '🗺️',
          items: [
            {
              id: 'map',
              name: 'OlMapComponent',
              description:
                'Root component for <a href="https://openlayers.org/" target="_blank">OpenLayers</a> maps.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('a.demo-card') as HTMLAnchorElement | null;
    expect(card).not.toBeNull();
    expect(card?.querySelector('a')).toBeNull();
    expect(card?.textContent).toContain('Root component for OpenLayers maps.');
  });

  it('formats inline backtick code spans in service descriptions', () => {
    const config: OverviewConfig = {
      packageName: 'core',
      npmPackage: '@angular-helpers/core',
      lead: 'Core utilities.',
      providerExample: 'const x = 1;',
      serviceGroups: [
        {
          label: 'Utilities',
          icon: '⚡',
          items: [
            {
              id: 'signal-helper',
              name: 'signalHelper',
              description: 'Uses `signal()` under the hood.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const code = fixture.nativeElement.querySelector(
      'a.demo-card code.docs-inline-code',
    ) as HTMLElement | null;
    expect(code).not.toBeNull();
    expect(code?.textContent).toBe('signal()');
  });

  it('registers overview config with DocsMarkdownService and clears on destroy', async () => {
    const { DocsMarkdownService } = await import('../../services/docs-markdown.service');
    const markdownService = TestBed.inject(DocsMarkdownService);

    const config: OverviewConfig = {
      packageName: 'core',
      npmPackage: '@angular-helpers/core',
      lead: 'Core utilities.',
      providerExample: 'const x = 1;',
      serviceGroups: [],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    expect(markdownService.toMarkdown()).toContain('# core');
    expect(markdownService.toMarkdown()).toContain('Core utilities.');

    fixture.destroy();
    expect(markdownService.currentPage()).toBeNull();
  });
});
