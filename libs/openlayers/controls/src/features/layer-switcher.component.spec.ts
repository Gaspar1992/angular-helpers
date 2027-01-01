import { describe, it, expect } from 'vitest';
import { render } from '@angular-helpers/testing';
import { OlLayerSwitcherComponent } from './layer-switcher.component';
import type { LayerSwitcherItem } from '../models/layer-switcher.types';

describe('OlLayerSwitcherComponent', () => {
  const sampleLayers: LayerSwitcherItem[] = [
    { id: 'osm', visible: true, opacity: 1, type: 'tile' },
    { id: 'buildings', visible: false, opacity: 0.8, type: 'vector' },
    { id: 'radar', visible: true, opacity: 0.5, type: 'image' },
  ];

  it('renders collapsed state by default and toggles expand when clicked', async () => {
    const result = await render(OlLayerSwitcherComponent, {
      inputs: {
        layers: sampleLayers,
        startCollapsed: true,
        collapsible: true,
      },
    });

    const switcherEl = result.query('.ol-layer-switcher');
    expect(switcherEl?.classList.contains('collapsed')).toBe(true);

    // Click toggle button to expand
    result.click('.ol-layer-switcher__toggle');
    expect(switcherEl?.classList.contains('collapsed')).toBe(false);

    // Click again to collapse
    result.click('.ol-layer-switcher__toggle');
    expect(switcherEl?.classList.contains('collapsed')).toBe(true);
  });

  it('does not toggle when collapsible is false', async () => {
    const result = await render(OlLayerSwitcherComponent, {
      inputs: {
        layers: sampleLayers,
        startCollapsed: false,
        collapsible: false,
      },
    });

    const switcherEl = result.query('.ol-layer-switcher');
    expect(switcherEl?.classList.contains('collapsed')).toBe(false);

    result.click('.ol-layer-switcher__toggle');
    expect(switcherEl?.classList.contains('collapsed')).toBe(false);
  });

  it('emits visibilityChange when layer checkbox is clicked', async () => {
    let emittedEvent: { id: string; visible: boolean } | null = null;

    const result = await render(OlLayerSwitcherComponent, {
      inputs: {
        layers: sampleLayers,
        startCollapsed: false,
      },
      outputs: {
        visibilityChange: (e) => (emittedEvent = e),
      },
    });

    // Check osm layer (visible: true -> should emit visible: false)
    result.component.toggleLayer('osm');
    expect(emittedEvent).toEqual({ id: 'osm', visible: false });

    // Check buildings layer (visible: false -> should emit visible: true)
    result.component.toggleLayer('buildings');
    expect(emittedEvent).toEqual({ id: 'buildings', visible: true });
  });

  it('emits opacityChange when opacity slider input changes', async () => {
    let emittedOpacity: { id: string; opacity: number } | null = null;

    const result = await render(OlLayerSwitcherComponent, {
      inputs: {
        layers: sampleLayers,
        startCollapsed: false,
        showOpacity: true,
      },
      outputs: {
        opacityChange: (e) => (emittedOpacity = e),
      },
    });

    const mockEvent = {
      target: { valueAsNumber: 0.3 },
    } as unknown as Event;

    result.component.setOpacity('osm', mockEvent);
    expect(emittedOpacity).toEqual({ id: 'osm', opacity: 0.3 });
  });

  it('displays empty state when layers array is empty', async () => {
    const result = await render(OlLayerSwitcherComponent, {
      inputs: {
        layers: [],
        startCollapsed: false,
      },
    });

    expect(result.query('.ol-layer-switcher__empty')).toBeTruthy();
  });

  it('applies position classes properly', async () => {
    const result = await render(OlLayerSwitcherComponent, {
      inputs: {
        position: 'bottom-left',
        layers: sampleLayers,
      },
    });

    expect(result.query('.ol-layer-switcher--bottom-left')).toBeTruthy();
  });

  it('satisfies WCAG 2.5.3 Label in Name, unique slider labels, decorative SVG hiding, and Escape dismissal', async () => {
    const result = await render(OlLayerSwitcherComponent, {
      inputs: {
        layers: sampleLayers,
        startCollapsed: false,
        showOpacity: true,
        collapsible: true,
      },
    });

    const toggleBtn = result.query('.ol-layer-switcher__toggle') as HTMLButtonElement;
    expect(toggleBtn.getAttribute('aria-label')).toBe('Layers');

    const toggleSvg = toggleBtn.querySelector('svg');
    expect(toggleSvg?.getAttribute('aria-hidden')).toBe('true');

    const sliders = Array.from(
      result.fixture.nativeElement.querySelectorAll(
        '.ol-layer-switcher__opacity',
      ) as NodeListOf<HTMLInputElement>,
    );
    expect(sliders.map((s) => s.getAttribute('aria-label'))).toEqual([
      'osm opacity',
      'buildings opacity',
      'radar opacity',
    ]);

    // Escape closes the expanded panel and restores focus to toggle button
    const checkbox = result.query('.ol-layer-switcher__checkbox') as HTMLInputElement;
    checkbox.focus();
    checkbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    result.fixture.detectChanges();

    expect(result.query('.ol-layer-switcher')?.classList.contains('collapsed')).toBe(true);
    expect(document.activeElement).toBe(toggleBtn);
  });

  it('uses shared --ol-control-* tokens and meets WCAG 2.2 AA (>= 4.5:1) badge contrast over light and dark tiles', () => {
    const styles = ((OlLayerSwitcherComponent as any).ɵcmp?.styles ?? [])
      .join('\n')
      .replaceAll('--%NS%', '--');

    expect(styles).toContain('var(--ol-control-bg, rgba(255, 255, 255, 0.95))');
    expect(styles).toContain('var(--ol-control-color, #333333)');
    expect(styles).toContain('var(--ol-control-active-color, #1d4ed8)');
    expect(styles).toContain('var(--ol-control-focus-ring, #0b57d0)');
    expect(styles).toContain('var(--ol-control-shadow, 0 1px 4px rgba(0, 0, 0, 0.3))');
    expect(styles).toContain('var(--ol-control-badge-tile-color, #166534)');
    expect(styles).toContain('var(--ol-control-badge-image-color, #92400e)');
    expect(styles).toContain('var(--ol-control-badge-vector-color, #1d4ed8)');

    const toLinear = (c: number): number => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([r, g, b]: [number, number, number]): number =>
      0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    const blend = (
      fg: [number, number, number],
      alpha: number,
      bg: [number, number, number],
    ): [number, number, number] => [
      fg[0] * alpha + bg[0] * (1 - alpha),
      fg[1] * alpha + bg[1] * (1 - alpha),
      fg[2] * alpha + bg[2] * (1 - alpha),
    ];
    const contrast = (a: [number, number, number], b: [number, number, number]): number => {
      const l1 = luminance(a);
      const l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const badges: Array<{
      name: string;
      fg: [number, number, number];
      tint: [number, number, number];
    }> = [
      { name: 'tile', fg: [0x16, 0x65, 0x34], tint: [34, 197, 94] },
      { name: 'image', fg: [0x92, 0x40, 0x0e], tint: [245, 158, 11] },
      { name: 'vector', fg: [0x1d, 0x4e, 0xd8], tint: [59, 130, 246] },
    ];
    const mapBackgrounds: Array<[number, number, number]> = [
      [0xff, 0xff, 0xff],
      [0x11, 0x11, 0x11],
    ];

    for (const mapBg of mapBackgrounds) {
      const panelSurface = blend([255, 255, 255], 0.95, mapBg);
      for (const badge of badges) {
        const badgeSurface = blend(badge.tint, 0.12, panelSurface);
        expect(contrast(badge.fg, badgeSurface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('meets WCAG 2.2 SC 2.5.8 24px minimum target height for layer labels and opacity sliders with cross-browser track, thumb, and forced-colors styles', () => {
    const styles = (
      (OlLayerSwitcherComponent as unknown as { ɵcmp?: { styles?: string[] } }).ɵcmp?.styles ?? []
    )
      .join('\n')
      .replaceAll('--%NS%', '--');

    expect(styles).toMatch(/\.ol-layer-switcher__label(?:\[[^\]]+\])?\s*\{[^}]*min-height:\s*24px/);
    expect(styles).toMatch(
      /\.ol-layer-switcher__opacity(?:\[[^\]]+\])?\s*\{[^}]*appearance:\s*none[^}]*display:\s*block[^}]*min-height:\s*24px[^}]*height:\s*24px[^}]*background:\s*transparent/,
    );

    expect(styles).toContain('::-webkit-slider-runnable-track');
    expect(styles).toContain('::-moz-range-track');
    expect(styles).toContain('var(--ol-control-slider-track, #767676)');

    expect(styles).toContain('::-webkit-slider-thumb');
    expect(styles).toContain('::-moz-range-thumb');
    expect(styles).toMatch(
      /\.ol-layer-switcher__opacity(?:\[[^\]]+\])?::-webkit-slider-thumb\s*\{[^}]*width:\s*16px[^}]*height:\s*16px[^}]*margin-top:\s*-6px/,
    );
    expect(styles).toMatch(
      /\.ol-layer-switcher__opacity(?:\[[^\]]+\])?::-moz-range-thumb\s*\{[^}]*width:\s*16px[^}]*height:\s*16px/,
    );
    expect(styles).toContain('var(--ol-control-focus-halo, #ffffff)');

    expect(styles).toContain('@media (forced-colors: active)');
    expect(styles).toContain('CanvasText');
    expect(styles).toContain('Highlight');
    expect(styles).toContain('ButtonBorder');
  });
});
