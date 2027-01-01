import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OlMapService, OlTimeService, provideOpenLayers } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import { ROTATE_CONTROL_MAP_SERVICE } from '@angular-helpers/openlayers/controls';
import {
  InteractionStateService,
  OlInteractionService,
  SelectInteractionService,
} from '@angular-helpers/openlayers/interactions';
import { OlPopupService } from '@angular-helpers/openlayers/overlays';
import { afterEach, describe, expect, it } from 'vitest';
import {
  OpenLayersMapWidgetComponent,
  type DrawGeometryType,
  type OpenLayersMapController,
} from './openlayers-map-widget.component';

function createMockMapController() {
  const selectActive = signal(false);
  const drawActive = signal(false);
  const modifyActive = signal(false);
  const measureActive = signal(false);
  const drawType = signal<DrawGeometryType>('Polygon');
  const measureType = signal<'Polygon' | 'LineString'>('LineString');
  const hasSelection = signal(false);
  const selectionCount = signal(0);
  const drawnCount = signal(0);

  const mock = {
    isBrowser: signal(false),
    webglPointRadius: signal(6),
    selectActive,
    drawActive,
    modifyActive,
    measureActive,
    drawType,
    measureType,
    drawnCount,
    activeToolHint: signal('Click map to draw'),
    interactionService: {
      hasSelection,
      selectionCount,
    },
    toggleSelect: () => selectActive.update((v) => !v),
    toggleDraw: () => drawActive.update((v) => !v),
    toggleModify: () => modifyActive.update((v) => !v),
    toggleMeasure: () => measureActive.update((v) => !v),
    onDrawTypeClick: (type: DrawGeometryType) => drawType.set(type),
    onMeasureTypeClick: (type: 'Polygon' | 'LineString') => measureType.set(type),
    cancelActiveTool: () => {
      selectActive.set(false);
      drawActive.set(false);
      modifyActive.set(false);
      measureActive.set(false);
    },
    clearSelection: () => {
      hasSelection.set(false);
      selectionCount.set(0);
    },
    clearDrawnFeatures: () => {
      drawnCount.set(0);
    },
  };

  return {
    controller: mock as unknown as OpenLayersMapController,
    signals: {
      selectActive,
      drawActive,
      modifyActive,
      measureActive,
      hasSelection,
      selectionCount,
      drawnCount,
    },
  };
}

describe('OpenLayersMapWidgetComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('hands focus to a primary map toolbar button when cancel or clear buttons unmount', () => {
    TestBed.configureTestingModule({
      imports: [OpenLayersMapWidgetComponent],
      providers: [
        provideRouter([]),
        provideOpenLayers(),
        OlMapService,
        OlLayerService,
        OlInteractionService,
        InteractionStateService,
        SelectInteractionService,
        OlPopupService,
        { provide: ROTATE_CONTROL_MAP_SERVICE, useExisting: OlMapService },
        OlTimeService,
      ],
    });

    const { controller, signals } = createMockMapController();
    const fixture = TestBed.createComponent(OpenLayersMapWidgetComponent);
    fixture.componentRef.setInput('controller', controller);

    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const primaryToolbar = host.querySelector<HTMLElement>('.ol-demo-toolbar--primary')!;
      const drawToolBtn = primaryToolbar.querySelector<HTMLButtonElement>(
        'button[aria-label="Draw tool"]',
      )!;
      const measureToolBtn = primaryToolbar.querySelector<HTMLButtonElement>(
        'button[aria-label="Measure tool"]',
      )!;
      const selectToolBtn = primaryToolbar.querySelector<HTMLButtonElement>(
        'button[aria-label="Select tool"]',
      )!;

      // 1. Cancel drawing -> Draw tool button
      signals.drawActive.set(true);
      fixture.detectChanges();

      const cancelDrawBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Cancel drawing"]',
      )!;
      expect(cancelDrawBtn).toBeTruthy();
      cancelDrawBtn.focus();
      expect(document.activeElement).toBe(cancelDrawBtn);

      cancelDrawBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('button[aria-label="Cancel drawing"]')).toBeNull();
      expect(document.activeElement).toBe(drawToolBtn);

      // 2. Cancel measurement -> Measure tool button
      signals.measureActive.set(true);
      fixture.detectChanges();

      const cancelMeasureBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Cancel measurement"]',
      )!;
      expect(cancelMeasureBtn).toBeTruthy();
      cancelMeasureBtn.focus();
      expect(document.activeElement).toBe(cancelMeasureBtn);

      cancelMeasureBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('button[aria-label="Cancel measurement"]')).toBeNull();
      expect(document.activeElement).toBe(measureToolBtn);

      // 3. Clear selection -> active Select tool button in primary toolbar
      signals.selectActive.set(true);
      signals.hasSelection.set(true);
      signals.selectionCount.set(2);
      fixture.detectChanges();

      const clearSelectionBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Clear selection"]',
      )!;
      expect(clearSelectionBtn).toBeTruthy();
      clearSelectionBtn.focus();
      expect(document.activeElement).toBe(clearSelectionBtn);

      clearSelectionBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('button[aria-label="Clear selection"]')).toBeNull();
      expect(document.activeElement).toBe(selectToolBtn);

      // 4. Clear drawings -> active primary toolbar button (or first primary toolbar button when none active)
      signals.selectActive.set(false);
      signals.drawnCount.set(3);
      fixture.detectChanges();

      const clearDrawingsBtn = host.querySelector<HTMLButtonElement>(
        'button[aria-label="Clear drawings"]',
      )!;
      expect(clearDrawingsBtn).toBeTruthy();
      clearDrawingsBtn.focus();
      expect(document.activeElement).toBe(clearDrawingsBtn);

      clearDrawingsBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('button[aria-label="Clear drawings"]')).toBeNull();
      expect(primaryToolbar.contains(document.activeElement)).toBe(true);
      expect(document.activeElement?.tagName).toBe('BUTTON');
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
