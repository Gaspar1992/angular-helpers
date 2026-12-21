import { describe, it, expect, vi } from 'vitest';
import { Style, Fill, Stroke, Circle as CircleStyle } from 'ol/style';
import OLFeature from 'ol/Feature';
import Point from 'ol/geom/Point';
import { createClusterStyleFn } from './cluster-style.util';

describe('cluster-style.util', () => {
  const defaultStyle = new Style({
    image: new CircleStyle({ radius: 5, fill: new Fill({ color: 'blue' }) }),
  });

  it('renders cluster badge when feature count > 1 with showCount=true', () => {
    const styleFn = createClusterStyleFn({ showCount: true }, undefined, defaultStyle);

    const f1 = new OLFeature(new Point([0, 0]));
    const f2 = new OLFeature(new Point([1, 1]));
    const clusterFeat = new OLFeature(new Point([0.5, 0.5]));
    clusterFeat.set('features', [f1, f2]);

    const style = styleFn(clusterFeat, 1);
    expect(style).toBeInstanceOf(Style);
    expect(style.getText()?.getText()).toBe('2');
    expect(style.getImage()).toBeDefined();
  });

  it('renders cluster badge without text when showCount=false', () => {
    const styleFn = createClusterStyleFn({ showCount: false }, undefined, defaultStyle);

    const f1 = new OLFeature(new Point([0, 0]));
    const f2 = new OLFeature(new Point([1, 1]));
    const clusterFeat = new OLFeature(new Point([0.5, 0.5]));
    clusterFeat.set('features', [f1, f2]);

    const style = styleFn(clusterFeat, 1);
    expect(style).toBeInstanceOf(Style);
    expect(style.getText()).toBeNull();
  });

  it('unwraps single feature and applies featureStyle override', () => {
    const customStyle = new Style({
      fill: new Fill({ color: 'purple' }),
    });

    const styleFn = createClusterStyleFn(
      { featureStyle: customStyle as any },
      undefined,
      defaultStyle,
    );

    const singleFeature = new OLFeature(new Point([10, 20]));
    const clusterFeat = new OLFeature();
    clusterFeat.set('features', [singleFeature]);

    const style = styleFn(clusterFeat, 1);
    expect(style).toBeInstanceOf(Style);
    expect(style.getGeometry()).toEqual(singleFeature.getGeometry());
  });

  it('unwraps single feature and applies styleFn when no featureStyle', () => {
    const layerStyle = new Style({
      stroke: new Stroke({ color: 'orange', width: 4 }),
    });
    const layerStyleFn = () => layerStyle;

    const styleFn = createClusterStyleFn(undefined, layerStyleFn, defaultStyle);

    const singleFeature = new OLFeature(new Point([5, 5]));
    const clusterFeat = new OLFeature();
    clusterFeat.set('features', [singleFeature]);

    const style = styleFn(clusterFeat, 1);
    expect(style).toBeInstanceOf(Style);
    expect(style.getGeometry()).toEqual(singleFeature.getGeometry());
  });

  it('falls back to defaultStyle when no cluster features and no styleFn', () => {
    const styleFn = createClusterStyleFn(undefined, undefined, defaultStyle);

    const emptyClusterFeat = new OLFeature();
    emptyClusterFeat.set('features', []);

    const style = styleFn(emptyClusterFeat, 1);
    expect(style).toBe(defaultStyle);
  });

  it('caches cluster badge Style instances by cluster size and showCount', () => {
    const cfg = { enabled: true, showCount: true };
    const styleFn = createClusterStyleFn(cfg, undefined, defaultStyle);

    const makeCluster = (count: number) => {
      const cluster = new OLFeature(new Point([0, 0]));
      cluster.set(
        'features',
        Array.from({ length: count }, (_, i) => new OLFeature(new Point([i, i]))),
      );
      return cluster;
    };

    const clusterA = makeCluster(4);
    const clusterB = makeCluster(4);
    const clusterC = makeCluster(5);

    const styleA = styleFn(clusterA, 1);
    const styleB = styleFn(clusterB, 1);
    const styleC = styleFn(clusterC, 1);

    expect(styleB).toBe(styleA);
    expect(styleC).not.toBe(styleA);

    cfg.showCount = false;
    const styleHiddenCount = styleFn(clusterA, 1);
    expect(styleHiddenCount).not.toBe(styleA);
    expect(styleHiddenCount.getText()).toBeNull();
    expect(styleFn(clusterB, 1)).toBe(styleHiddenCount);
  });

  it('bounds the cluster badge cache when distinct sizes exceed capacity', () => {
    const styleFn = createClusterStyleFn(
      { enabled: true, showCount: true },
      undefined,
      defaultStyle,
    );
    const clusterFeat = new OLFeature(new Point([0, 0]));
    const baseFeatures = Array.from({ length: 265 }, () => new OLFeature(new Point([0, 0])));

    clusterFeat.set('features', baseFeatures.slice(0, 2));
    const initialSize2Style = styleFn(clusterFeat, 1);

    for (let size = 3; size <= 262; size++) {
      clusterFeat.set('features', baseFeatures.slice(0, size));
      styleFn(clusterFeat, 1);
    }

    clusterFeat.set('features', baseFeatures.slice(0, 2));
    const recreatedSize2Style = styleFn(clusterFeat, 1);
    expect(recreatedSize2Style).not.toBe(initialSize2Style);
  });

  it('caches single-feature cloned Style and avoids repeated style.clone() calls until geometry or base style changes', () => {
    const baseStyleA = new Style({ stroke: new Stroke({ color: 'orange', width: 4 }) });
    const baseStyleB = new Style({ stroke: new Stroke({ color: 'green', width: 2 }) });
    const cloneSpyA = vi.spyOn(baseStyleA, 'clone');
    const cloneSpyB = vi.spyOn(baseStyleB, 'clone');

    let activeStyle = baseStyleA;
    const styleFn = createClusterStyleFn(undefined, () => activeStyle, defaultStyle);

    const geom1 = new Point([5, 5]);
    const singleFeature = new OLFeature(geom1);
    const clusterFeat = new OLFeature();
    clusterFeat.set('features', [singleFeature]);

    const first = styleFn(clusterFeat, 1);
    const second = styleFn(clusterFeat, 1);
    expect(second).toBe(first);
    expect(cloneSpyA).toHaveBeenCalledTimes(1);

    // Changing geometry invalidates cache without mutating the previously cached Style
    const geom2 = new Point([15, 25]);
    singleFeature.setGeometry(geom2);
    const afterGeomChange = styleFn(clusterFeat, 1);
    expect(afterGeomChange).not.toBe(first);
    expect(afterGeomChange.getGeometry()).toBe(geom2);
    expect(first.getGeometry()).toBe(geom1);
    expect(cloneSpyA).toHaveBeenCalledTimes(2);

    // Changing base Style invalidates cache
    activeStyle = baseStyleB;
    const afterStyleChange = styleFn(clusterFeat, 1);
    expect(afterStyleChange).not.toBe(afterGeomChange);
    expect(afterStyleChange.getGeometry()).toBe(geom2);
    expect(cloneSpyB).toHaveBeenCalledTimes(1);
  });

  it('caches single-feature featureStyle override clones without calling clone() again', () => {
    const overrideStyle = new Style({ fill: new Fill({ color: 'purple' }) });
    const cloneSpy = vi.spyOn(overrideStyle, 'clone');

    const styleFn = createClusterStyleFn(
      { enabled: true, featureStyle: overrideStyle as any },
      undefined,
      defaultStyle,
    );

    const singleFeature = new OLFeature(new Point([10, 20]));
    const clusterFeat = new OLFeature();
    clusterFeat.set('features', [singleFeature]);

    const first = styleFn(clusterFeat, 1);
    const second = styleFn(clusterFeat, 1);
    expect(second).toBe(first);
    expect(cloneSpy).toHaveBeenCalledTimes(1);
  });
});
