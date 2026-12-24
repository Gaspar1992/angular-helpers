import { describe, it, expect } from 'vitest';
import { render } from '@angular-helpers/testing';
import { OlBasemapSwitcherComponent } from './basemap-switcher.component';
import type { BasemapConfig } from '../models/basemap-switcher.types';

describe('OlBasemapSwitcherComponent', () => {
  const sampleBasemaps: BasemapConfig[] = [
    { id: 'osm', name: 'OpenStreetMap', type: 'osm' },
    { id: 'satellite', name: 'Satellite', type: 'xyz', url: 'https://satellite.example.com' },
    { id: 'radar', name: 'WMS Radar', type: 'wms', url: 'https://wms.example.com' },
    { id: 'custom', name: 'Custom Map', type: 'custom' as any, icon: '🎨' },
  ];

  it('renders default collapsed state and expands on toggle click', async () => {
    const result = await render(OlBasemapSwitcherComponent, {
      inputs: {
        basemaps: sampleBasemaps,
        activeBasemap: 'osm',
        position: 'bottom-left',
      },
    });

    expect(result.query('.ol-basemap-switcher__panel')).toBeNull();
    expect(result.component.getActiveBasemapName()).toBe('OpenStreetMap');

    // Toggle open
    result.click('.ol-basemap-switcher__toggle');
    expect(result.query('.ol-basemap-switcher__panel')).toBeTruthy();
  });

  it('switches basemap, emits basemapChange, and closes panel', async () => {
    let selectedBasemap: string | null = null;

    const result = await render(OlBasemapSwitcherComponent, {
      inputs: {
        basemaps: sampleBasemaps,
        activeBasemap: 'osm',
      },
      outputs: {
        basemapChange: (id) => (selectedBasemap = id),
      },
    });

    result.component.toggleExpanded();
    result.fixture.detectChanges();

    // Click satellite item
    result.component.switchBasemap(sampleBasemaps[1]);
    expect(selectedBasemap).toBe('satellite');

    result.fixture.detectChanges();
    expect(result.query('.ol-basemap-switcher__panel')).toBeNull();
  });

  it('returns default icons based on basemap type or custom icon', async () => {
    const result = await render(OlBasemapSwitcherComponent, {
      inputs: {
        basemaps: sampleBasemaps,
      },
    });

    expect(result.component.getDefaultIcon(sampleBasemaps[0])).toBe('🗺️');
    expect(result.component.getDefaultIcon(sampleBasemaps[1])).toBe('🛰️');
    expect(result.component.getDefaultIcon(sampleBasemaps[2])).toBe('📡');
    expect(result.component.getDefaultIcon(sampleBasemaps[3])).toBe('🗺️');
  });

  it('applies position classes correctly', async () => {
    const result = await render(OlBasemapSwitcherComponent, {
      inputs: {
        position: 'top-center',
      },
    });

    expect(result.query('.ol-basemap-switcher--top-center')).toBeTruthy();
  });

  it('exposes aria-pressed on items, hides decorative icons, and closes on Escape restoring focus', async () => {
    const result = await render(OlBasemapSwitcherComponent, {
      inputs: {
        basemaps: sampleBasemaps,
        activeBasemap: 'satellite',
      },
    });

    const toggleBtn = result.query('.ol-basemap-switcher__toggle') as HTMLButtonElement;
    expect(toggleBtn.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    result.click('.ol-basemap-switcher__toggle');

    const items = Array.from(
      result.fixture.nativeElement.querySelectorAll(
        '.ol-basemap-switcher__item',
      ) as NodeListOf<HTMLButtonElement>,
    );
    expect(items.map((item) => item.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
      'false',
    ]);

    const icons = Array.from(
      result.fixture.nativeElement.querySelectorAll(
        '.ol-basemap-switcher__icon',
      ) as NodeListOf<HTMLElement>,
    );
    expect(icons.every((icon) => icon.getAttribute('aria-hidden') === 'true')).toBe(true);

    // Escape closes the expanded panel and returns focus to toggle button
    items[0].focus();
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    result.fixture.detectChanges();

    expect(result.query('.ol-basemap-switcher__panel')).toBeNull();
    expect(document.activeElement).toBe(toggleBtn);
  });

  it('places toggle button before panel in DOM order and restores focus after selecting a basemap (WCAG 2.4.3)', async () => {
    let selectedBasemap: string | null = null;

    const result = await render(OlBasemapSwitcherComponent, {
      inputs: {
        basemaps: sampleBasemaps,
        activeBasemap: 'osm',
      },
      outputs: {
        basemapChange: (id) => (selectedBasemap = id),
      },
    });

    const toggleBtn = result.query('.ol-basemap-switcher__toggle') as HTMLButtonElement;
    result.click('.ol-basemap-switcher__toggle');

    const panel = result.query('.ol-basemap-switcher__panel') as HTMLElement;
    expect(panel).toBeTruthy();

    // Toggle button must precede the panel in DOM order so Tab moves naturally into the panel
    expect(
      toggleBtn.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const items = Array.from(
      result.fixture.nativeElement.querySelectorAll(
        '.ol-basemap-switcher__item',
      ) as NodeListOf<HTMLButtonElement>,
    );
    items[1].focus();
    items[1].click();
    result.fixture.detectChanges();

    expect(selectedBasemap).toBe('satellite');
    expect(result.query('.ol-basemap-switcher__panel')).toBeNull();
    expect(document.activeElement).toBe(toggleBtn);
  });

  it('uses shared --ol-control-* CSS custom properties with WCAG AA fallbacks', () => {
    const styles = ((OlBasemapSwitcherComponent as any).ɵcmp?.styles ?? [])
      .join('\n')
      .replaceAll('--%NS%', '--');

    expect(styles).toContain('var(--ol-control-bg, rgba(255, 255, 255, 0.95))');
    expect(styles).toContain('var(--ol-control-color, #333333)');
    expect(styles).toContain('var(--ol-control-active-color, #1d4ed8)');
    expect(styles).toContain('var(--ol-control-focus-ring, #0b57d0)');
    expect(styles).toContain('var(--ol-control-shadow, 0 1px 4px rgba(0, 0, 0, 0.3))');
  });
});
