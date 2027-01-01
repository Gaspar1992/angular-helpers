import { describe, it, expect, vi } from 'vitest';
import { buildVectorLayer, buildTileLayer, buildImageLayer } from './layer-builders.util';
import { buildHeatmapLayerImpl as buildHeatmapLayer } from './heatmap-builder.impl';
import VectorSource from 'ol/source/Vector';
import OSM from 'ol/source/OSM';
import ImageStatic from 'ol/source/ImageStatic';
import OLFeature from 'ol/Feature';
import Point from 'ol/geom/Point';
import { Style, Fill } from 'ol/style';

describe('layer-builders.util', () => {
  it('builds VectorLayer with custom abstract style and user style function', () => {
    const source = new VectorSource();
    const layer = buildVectorLayer(
      {
        id: 'v-1',
        visible: true,
        opacity: 0.8,
        zIndex: 5,
        coordinateProjection: 'EPSG:4326',
        style: () => new Style({ fill: new Fill({ color: 'green' }) }),
      },
      source,
    );

    expect(layer.get('id')).toBe('v-1');
    expect(layer.getOpacity()).toBe(0.8);
    expect(layer.getZIndex()).toBe(5);

    const styleFn = layer.get('style-fn');
    expect(styleFn).toBeDefined();

    // Test with abstract style on feature
    const featWithAbstractStyle = new OLFeature(new Point([0, 0]));
    featWithAbstractStyle.set('__angular_helpers_style__', {
      icon: { src: 'https://example.com/marker.png' },
      fill: { color: 'blue' },
      stroke: { color: 'red', width: 2 },
    });

    const evaluatedStyle = styleFn(featWithAbstractStyle, 1);
    expect(evaluatedStyle).toBeInstanceOf(Style);

    // Test with regular feature using userStyle function
    const regularFeat = new OLFeature(new Point([10, 10]));
    regularFeat.setId('reg-1');
    const userEvaluatedStyle = styleFn(regularFeat, 1);
    expect(userEvaluatedStyle).toBeInstanceOf(Style);
  });

  it('builds VectorLayer with static Style and default fallback style', () => {
    const source = new VectorSource();
    const staticStyle = new Style({ fill: new Fill({ color: 'yellow' }) });
    const layerWithStatic = buildVectorLayer({ id: 'v-static', style: staticStyle }, source);
    const styleFn = layerWithStatic.get('style-fn');

    const feat = new OLFeature(new Point([0, 0]));
    expect(styleFn(feat, 1)).toBe(staticStyle);

    // Layer without custom style falls back to defaultStyle
    const layerDefault = buildVectorLayer({ id: 'v-default' }, source);
    const defaultFn = layerDefault.get('style-fn');
    expect(defaultFn(feat, 1)).toBeDefined();
  });

  it('builds HeatmapLayer with features, blur, radius, and weight', () => {
    const layer = buildHeatmapLayer({
      id: 'heat-1',
      type: 'heatmap',
      features: [
        {
          id: 'h1',
          geometry: { type: 'Point', coordinates: [0, 0] },
          properties: { weight: 0.5 },
        },
      ],
      blur: 20,
      radius: 10,
      weight: 'weight',
      zIndex: 2,
    });

    expect(layer.get('id')).toBe('heat-1');
    expect(layer.getBlur()).toBe(20);
    expect(layer.getRadius()).toBe(10);
  });

  it('projects initial heatmap features using targetProjection and delegates mutable weight updates', () => {
    const layer = buildHeatmapLayer(
      {
        id: 'heat-proj',
        type: 'heatmap',
        features: [
          {
            id: 'pt-1',
            geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
            properties: { intensity: 0.8, weight: 0.25, stringWeight: '0.6' },
          },
        ],
        weight: 'intensity',
      },
      'EPSG:4326',
    );

    const source = layer.getSource()!;
    const olFeature = source.getFeatureById('pt-1')!;
    expect(olFeature).toBeTruthy();
    const geom = olFeature.getGeometry() as Point;
    expect(geom.getCoordinates()).toEqual([-3.7038, 40.4168]);

    const weightDelegate = (layer as unknown as { weight_: (f: OLFeature) => number }).weight_;
    expect(typeof weightDelegate).toBe('function');
    expect(weightDelegate(olFeature)).toBeCloseTo(0.8);

    const setHeatmapWeight = layer.get('set-heatmap-weight') as (
      next:
        | string
        | ((f: {
            id: string;
            geometry: { coordinates: number[] };
            properties?: Record<string, unknown>;
          }) => number)
        | undefined,
    ) => boolean;
    expect(typeof setHeatmapWeight).toBe('function');

    // No-op when same weight is passed
    expect(setHeatmapWeight('intensity')).toBe(false);

    // Numeric string property
    expect(setHeatmapWeight('stringWeight')).toBe(true);
    expect(weightDelegate(olFeature)).toBeCloseTo(0.6);

    // Missing property falls back to 1
    expect(setHeatmapWeight('missingProp')).toBe(true);
    expect(weightDelegate(olFeature)).toBe(1);

    // Typed callback receives wrapper Feature with properties and EPSG:4326 coordinates
    const seen: Array<{ id: string; coords: number[]; intensity: unknown }> = [];
    expect(
      setHeatmapWeight((feature) => {
        seen.push({
          id: feature.id,
          coords: feature.geometry.coordinates as number[],
          intensity: feature.properties?.['intensity'],
        });
        return Number(feature.properties?.['intensity'] ?? 0) * 0.5;
      }),
    ).toBe(true);
    expect(weightDelegate(olFeature)).toBeCloseTo(0.4);
    expect(seen).toEqual([{ id: 'pt-1', coords: [-3.7038, 40.4168], intensity: 0.8 }]);

    // Resetting to undefined falls back to feature's 'weight' property
    expect(setHeatmapWeight(undefined)).toBe(true);
    expect(weightDelegate(olFeature)).toBeCloseTo(0.25);
  });

  it('builds TileLayer', () => {
    const source = new OSM();
    const layer = buildTileLayer({ id: 'tile-1', visible: false, opacity: 0.5, zIndex: 1 }, source);

    expect(layer.get('id')).toBe('tile-1');
    expect(layer.getVisible()).toBe(false);
    expect(layer.getOpacity()).toBe(0.5);
  });

  it('builds ImageLayer', () => {
    const source = new ImageStatic({
      url: 'https://example.com/img.png',
      imageExtent: [0, 0, 10, 10],
    });
    const layer = buildImageLayer({ id: 'img-1', visible: true, opacity: 1, zIndex: 3 }, source);

    expect(layer.get('id')).toBe('img-1');
    expect(layer.getZIndex()).toBe(3);
  });

  it('caches __angular_helpers_style__ conversions and invalidates when style changes', () => {
    const source = new VectorSource();
    const layer = buildVectorLayer({ id: 'v-cache-style', type: 'vector' }, source);
    const styleFn = layer.get('style-fn');

    const feat = new OLFeature(new Point([0, 0]));
    feat.set('__angular_helpers_style__', {
      icon: { src: 'https://example.com/marker.png', size: [24, 24], anchor: [0.5, 1] },
      fill: { color: 'blue' },
      stroke: { color: 'red', width: 2 },
    });

    const first = styleFn(feat, 1);
    const second = styleFn(feat, 1);
    expect(second).toBe(first);

    // Updating __angular_helpers_style__ produces a fresh Style reflecting the change
    feat.set('__angular_helpers_style__', {
      fill: { color: 'green' },
      stroke: { color: 'black', width: 4 },
    });
    const updated = styleFn(feat, 1);
    expect(updated).not.toBe(first);
    expect(updated.getFill()?.getColor()).toBe('green');
    expect(updated.getStroke()?.getWidth()).toBe(4);

    // Empty abstract style falls through to default style
    feat.set('__angular_helpers_style__', {});
    const fallback = styleFn(feat, 1);
    expect(fallback).not.toBe(updated);
    expect(fallback).toBeInstanceOf(Style);
  });

  it('bounds the __angular_helpers_style__ cache when distinct styles exceed capacity', () => {
    const source = new VectorSource();
    const layer = buildVectorLayer({ id: 'v-bounded-style', type: 'vector' }, source);
    const styleFn = layer.get('style-fn');

    const feat = new OLFeature(new Point([0, 0]));
    feat.set('__angular_helpers_style__', { fill: { color: '#000000' } });
    const initialStyle = styleFn(feat, 1);

    for (let i = 1; i <= 260; i++) {
      feat.set('__angular_helpers_style__', {
        fill: { color: `#${i.toString(16).padStart(6, '0')}` },
      });
      styleFn(feat, 1);
    }

    feat.set('__angular_helpers_style__', { fill: { color: '#000000' } });
    const recreatedStyle = styleFn(feat, 1);
    expect(recreatedStyle).not.toBe(initialStyle);
  });

  it('caches the feature wrapper for function userStyle and refreshes only when revision changes', () => {
    const source = new VectorSource();
    const seenFeatures: any[] = [];
    const returnedStyle = new Style({ fill: new Fill({ color: 'teal' }) });

    const layer = buildVectorLayer(
      {
        id: 'v-fn-cache',
        type: 'vector',
        style: (feat) => {
          seenFeatures.push(feat);
          return returnedStyle as any;
        },
      },
      source,
    );
    const styleFn = layer.get('style-fn');

    const olFeature = new OLFeature(new Point([10, 20]));
    olFeature.setId('feat-rev');
    olFeature.set('label', 'initial');

    const getPropsSpy = vi.spyOn(olFeature, 'getProperties');

    styleFn(olFeature, 1);
    styleFn(olFeature, 1);

    expect(getPropsSpy).toHaveBeenCalledTimes(1);
    expect(seenFeatures).toHaveLength(2);
    expect(seenFeatures[1]).toBe(seenFeatures[0]);
    expect(seenFeatures[0].properties.label).toBe('initial');

    // Mutating properties and notifying OpenLayers (changed()) increments revision and refreshes the wrapper
    olFeature.set('label', 'updated');
    olFeature.changed();
    styleFn(olFeature, 1);

    expect(getPropsSpy).toHaveBeenCalledTimes(2);
    expect(seenFeatures).toHaveLength(3);
    expect(seenFeatures[2]).not.toBe(seenFeatures[0]);
    expect(seenFeatures[2].properties.label).toBe('updated');

    // Updating geometry also increments revision and refreshes the wrapper
    olFeature.setGeometry(new Point([30, 40]));
    styleFn(olFeature, 1);
    expect(getPropsSpy).toHaveBeenCalledTimes(3);
    expect(seenFeatures).toHaveLength(4);
    expect(seenFeatures[3]).not.toBe(seenFeatures[2]);
  });

  it('builds Style with text label and image circle from __angular_helpers_style__', () => {
    const source = new VectorSource();
    const layer = buildVectorLayer({ id: 'v-text-image', type: 'vector' }, source);
    const styleFn = layer.get('style-fn');

    const textOnlyFeat = new OLFeature(new Point([0, 0]));
    textOnlyFeat.set('__angular_helpers_style__', {
      text: { text: 'Madrid', font: '14px sans-serif', fill: { color: '#111' } },
    });

    const textStyle = styleFn(textOnlyFeat, 1);
    expect(textStyle).toBeInstanceOf(Style);
    expect(textStyle.getText()?.getText()).toBe('Madrid');
    expect(textStyle.getImage()).not.toBeNull();

    const imageFeat = new OLFeature(new Point([1, 1]));
    imageFeat.set('__angular_helpers_style__', {
      image: { radius: 9, fill: { color: '#ff0000' }, stroke: { color: '#fff', width: 2 } },
      text: { text: 'Pin' },
    });

    const imageStyle = styleFn(imageFeat, 1);
    expect(imageStyle).toBeInstanceOf(Style);
    expect(imageStyle.getText()?.getText()).toBe('Pin');
    expect(imageStyle.getImage()).not.toBeNull();
  });

  it('updates userStyle via set-user-style while preserving per-feature style precedence and default fallback', () => {
    const source = new VectorSource();
    const initialStyle = new Style({ fill: new Fill({ color: 'red' }) });
    const nextStaticStyle = new Style({ fill: new Fill({ color: 'blue' }) });
    const dynamicStyle = new Style({ fill: new Fill({ color: 'purple' }) });

    const layer = buildVectorLayer(
      { id: 'v-mutable-style', type: 'vector', style: initialStyle as any },
      source,
    );
    const styleFn = layer.get('style-fn');
    const setUserStyle = layer.get('set-user-style');
    expect(typeof setUserStyle).toBe('function');

    const regularFeature = new OLFeature(new Point([0, 0]));
    regularFeature.setId('f-1');
    const overrideFeature = new OLFeature(new Point([1, 1]));
    overrideFeature.set('__angular_helpers_style__', { fill: { color: 'orange' } });

    expect(styleFn(regularFeature, 1)).toBe(initialStyle);

    // Update to a new static style
    setUserStyle(nextStaticStyle);
    expect(styleFn(regularFeature, 1)).toBe(nextStaticStyle);
    expect(styleFn(overrideFeature, 1).getFill()?.getColor()).toBe('orange');

    // Update to a style function
    const fnSpy = vi.fn(() => dynamicStyle);
    setUserStyle(fnSpy);
    expect(styleFn(regularFeature, 2)).toBe(dynamicStyle);
    expect(fnSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'f-1' }), 2);

    // Reset to undefined falls back to defaultStyle
    setUserStyle(undefined);
    const fallbackStyle = styleFn(regularFeature, 1);
    expect(fallbackStyle).toBeInstanceOf(Style);
    expect(fallbackStyle).not.toBe(initialStyle);
    expect(fallbackStyle).not.toBe(nextStaticStyle);
    expect(fallbackStyle).not.toBe(dynamicStyle);
    expect(styleFn(overrideFeature, 1).getFill()?.getColor()).toBe('orange');
  });

  it('propagates set-user-style updates to clustered single-feature rendering', () => {
    const source = new VectorSource();
    const initialStyle = new Style({ fill: new Fill({ color: 'cyan' }) });
    const updatedStyle = new Style({ fill: new Fill({ color: 'magenta' }) });

    const layer = buildVectorLayer(
      {
        id: 'v-cluster-mutable',
        type: 'vector',
        style: initialStyle as any,
        cluster: { enabled: true },
      },
      source,
    );

    const clusterStyleFn = layer.getStyle() as (feature: OLFeature, resolution: number) => Style;
    const setUserStyle = layer.get('set-user-style') as (style: any) => void;

    const originalFeature = new OLFeature(new Point([5, 5]));
    const clusterFeature = new OLFeature(new Point([5, 5]));
    clusterFeature.set('features', [originalFeature]);

    expect(clusterStyleFn(clusterFeature, 1).getFill()?.getColor()).toBe('cyan');

    setUserStyle(updatedStyle);
    expect(clusterStyleFn(clusterFeature, 1).getFill()?.getColor()).toBe('magenta');
  });
});
