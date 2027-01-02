// OlPopupService unit tests
import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  DOCUMENT,
  EnvironmentInjector,
  createEnvironmentInjector,
  input,
  inputBinding,
  runInInjectionContext,
  signal,
  type ComponentRef,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import type OLMap from 'ol/Map';
import type Overlay from 'ol/Overlay';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlPopupService } from './popup.service';

@Component({
  selector: 'ol-test-card',
  template: `<span data-testid="title">{{ title() }}</span>`,
})
class TestCardComponent {
  title = input('default');
}

@Component({
  selector: 'ol-test-interactive-card',
  template: `
    <h3 id="city-heading">{{ title() }}</h3>
    @if (showClose()) {
      <button type="button" data-testid="close-btn">Close</button>
    }
  `,
})
class TestInteractiveCardComponent {
  title = input('Madrid');
  showClose = input(true);
}

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

const createMapStub = (mountToDom = false) => {
  let stored: OLMap | null = null;
  let onReadyCb: ((m: OLMap) => void) | null = null;
  const map = {
    overlays: [] as Overlay[],
    addOverlay: vi.fn((o: Overlay) => {
      map.overlays.push(o);
      if (mountToDom) {
        const el = o.getElement();
        const container = el?.parentElement ?? el;
        if (container && !container.isConnected) {
          document.body.appendChild(container);
        }
      }
    }),
    removeOverlay: vi.fn((o: Overlay) => {
      const idx = map.overlays.indexOf(o);
      if (idx >= 0) map.overlays.splice(idx, 1);
      if (mountToDom) {
        const el = o.getElement();
        const container = el?.parentElement ?? el;
        if (container?.isConnected) {
          container.remove();
        }
      }
    }),
  } as unknown as OLMap & { overlays: Overlay[] };
  const mapService = {
    getMap: () => stored,
    onReady: (cb: (m: OLMap) => void) => {
      if (stored) cb(stored);
      else onReadyCb = cb;
    },
    setReady: (m: OLMap) => {
      stored = m;
      onReadyCb?.(m);
    },
  };
  return { map, mapService };
};

// Bootstrap a tiny throwaway application once so we have a real `EnvironmentInjector`
// with every framework provider that `createComponent` requires (StandaloneService, etc.).
// TestBed.configureTestingModule fails in the current Vitest+Analog combo with
// "Cannot read properties of null (reading 'ngModule')", so we side-step it.
@Component({ selector: 'ol-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-test-root');
  document.body.appendChild(host);
  const appRef = await bootstrapApplication(RootComponent);
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

const buildService = async (
  ready = true,
  options?: { mountToDom?: boolean; documentOverride?: Document | null },
) => {
  const stub = createMapStub(options?.mountToDom ?? false);
  const appRefSpy = {
    attachView: vi.fn(),
    detachView: vi.fn(),
  };

  const parent = await ensureRootInjector();
  const providers = [
    { provide: OlMapService, useValue: stub.mapService },
    { provide: OlZoneHelper, useValue: passthroughZone },
    { provide: ApplicationRef, useValue: appRefSpy },
    ...(options && 'documentOverride' in options
      ? [{ provide: DOCUMENT, useValue: options.documentOverride }]
      : []),
  ];
  const env = createEnvironmentInjector(providers, parent);

  if (ready) stub.mapService.setReady(stub.map);

  const svc = runInInjectionContext(env, () => new OlPopupService());
  return { svc, ...stub, appRefSpy, env };
};

describe('OlPopupService.open (string / HTMLElement)', () => {
  let ctx: Awaited<ReturnType<typeof buildService>>;

  beforeEach(async () => {
    ctx = await buildService();
  });

  afterEach(() => {
    ctx.env.destroy();
  });

  it('creates an overlay and registers it on the map', () => {
    const handle = ctx.svc.open({ id: 'p1', position: [0, 0], content: 'hello' });

    expect(handle.id).toBe('p1');
    expect(ctx.map.addOverlay).toHaveBeenCalledOnce();
    expect((ctx.map as unknown as { overlays: Overlay[] }).overlays).toHaveLength(1);
  });

  it('renders a string content as plain text (no innerHTML)', () => {
    ctx.svc.open({ id: 'p1', position: [0, 0], content: '<b>boom</b>' });

    const overlay = (ctx.map as unknown as { overlays: Overlay[] }).overlays[0];
    const element = overlay.getElement() as HTMLElement;
    expect(element.textContent).toBe('<b>boom</b>');
    expect(element.querySelector('b')).toBeNull();
  });

  it('renders an HTMLElement content as-is', () => {
    const node = document.createElement('section');
    node.id = 'rich';
    ctx.svc.open({ id: 'p1', position: [0, 0], content: node });

    const overlay = (ctx.map as unknown as { overlays: Overlay[] }).overlays[0];
    const element = overlay.getElement() as HTMLElement;
    expect(element.querySelector('#rich')).toBe(node);
  });

  it('is idempotent by id: a second open updates content and position in place', () => {
    ctx.svc.open({ id: 'p1', position: [0, 0], content: 'first' });
    ctx.svc.open({ id: 'p1', position: [10, 10], content: 'second' });

    expect(ctx.map.addOverlay).toHaveBeenCalledOnce();
    const overlay = (ctx.map as unknown as { overlays: Overlay[] }).overlays[0];
    expect(overlay.getPosition()).toEqual([10, 10]);
    expect((overlay.getElement() as HTMLElement).textContent).toBe('second');
  });

  it('generates a stable id when none is provided', () => {
    const h1 = ctx.svc.open({ position: [0, 0], content: 'a' });
    const h2 = ctx.svc.open({ position: [0, 0], content: 'b' });
    expect(h1.id).not.toEqual(h2.id);
    expect(h1.id).toMatch(/^popup-/);
  });

  it('queues calls when the map is not ready and flushes them on ready', async () => {
    const lateCtx = await buildService(false);
    lateCtx.svc.open({ id: 'q1', position: [0, 0], content: 'queued' });

    expect(lateCtx.map.addOverlay).not.toHaveBeenCalled();

    lateCtx.mapService.setReady(lateCtx.map);
    expect(lateCtx.map.addOverlay).toHaveBeenCalledOnce();
    lateCtx.env.destroy();
  });

  it('close removes the overlay and is a no-op for unknown ids', () => {
    const handle = ctx.svc.open({ id: 'p1', position: [0, 0], content: 'hi' });
    handle.close();

    expect(ctx.map.removeOverlay).toHaveBeenCalledOnce();
    expect(() => ctx.svc.close('missing')).not.toThrow();
  });

  it('closeAll disposes every popup and clears pending queue', () => {
    ctx.svc.open({ id: 'a', position: [0, 0], content: 'a' });
    ctx.svc.open({ id: 'b', position: [0, 0], content: 'b' });

    ctx.svc.closeAll();
    expect(ctx.map.removeOverlay).toHaveBeenCalledTimes(2);
  });
});

describe('OlPopupService.openComponent (Angular component)', () => {
  let ctx: Awaited<ReturnType<typeof buildService>>;

  beforeEach(async () => {
    ctx = await buildService();
  });

  afterEach(() => {
    ctx.env.destroy();
  });

  it('creates a ComponentRef, attaches the view and uses the host element as overlay', () => {
    ctx.svc.openComponent({
      id: 'c1',
      position: [0, 0],
      component: TestCardComponent,
    });

    expect(ctx.map.addOverlay).toHaveBeenCalledOnce();
    expect(ctx.appRefSpy.attachView).toHaveBeenCalledOnce();
    const overlay = (ctx.map as unknown as { overlays: Overlay[] }).overlays[0];
    const element = overlay.getElement() as HTMLElement;
    // The provided hostElement IS used as the component host (no wrapper),
    // so we look for the rendered template content instead of the selector tag.
    expect(element.querySelector('[data-testid="title"]')).toBeTruthy();
  });

  it('renders bound inputs reactively via inputBinding', () => {
    const title = signal('Madrid');
    ctx.svc.openComponent({
      id: 'c1',
      position: [0, 0],
      component: TestCardComponent,
      bindings: [inputBinding('title', title)],
    });

    const element = (
      ctx.map as unknown as { overlays: Overlay[] }
    ).overlays[0].getElement() as HTMLElement;
    // Note: signal-driven bindings update on CD ticks; we trigger detection on the host view manually.
    const overlayWithRef = (
      ctx.svc as unknown as { popups: Map<string, { componentRef?: ComponentRef<unknown> }> }
    ).popups.get('c1')!;
    overlayWithRef.componentRef!.changeDetectorRef.detectChanges();
    expect(element.textContent).toContain('Madrid');

    title.set('Barcelona');
    overlayWithRef.componentRef!.changeDetectorRef.detectChanges();
    expect(element.textContent).toContain('Barcelona');
  });

  it('close destroys the ComponentRef and detaches the view', () => {
    const destroySpy = vi.fn();
    ctx.svc.openComponent({
      id: 'c1',
      position: [0, 0],
      component: TestCardComponent,
    });
    const managed = (
      ctx.svc as unknown as { popups: Map<string, { componentRef?: ComponentRef<unknown> }> }
    ).popups.get('c1')!;
    managed.componentRef!.onDestroy(destroySpy);

    ctx.svc.close('c1');

    expect(ctx.appRefSpy.detachView).toHaveBeenCalledOnce();
    expect(destroySpy).toHaveBeenCalledOnce();
    expect(ctx.map.removeOverlay).toHaveBeenCalledOnce();
  });

  it('a second call with the same id destroys the previous ComponentRef before creating a new one', () => {
    ctx.svc.openComponent({ id: 'c1', position: [0, 0], component: TestCardComponent });
    ctx.svc.openComponent({ id: 'c1', position: [10, 10], component: TestCardComponent });

    expect(ctx.map.addOverlay).toHaveBeenCalledTimes(2);
    expect(ctx.map.removeOverlay).toHaveBeenCalledTimes(1);
    expect(ctx.appRefSpy.attachView).toHaveBeenCalledTimes(2);
    expect(ctx.appRefSpy.detachView).toHaveBeenCalledTimes(1);
  });
});

describe('OlPopupService accessibility, Escape dismissal, and focus lifecycle', () => {
  let ctx: Awaited<ReturnType<typeof buildService>>;
  const createdNodes: HTMLElement[] = [];

  const createTrigger = (label = 'Trigger'): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    document.body.appendChild(btn);
    createdNodes.push(btn);
    btn.focus();
    return btn;
  };

  beforeEach(async () => {
    ctx = await buildService(true, { mountToDom: true });
  });

  afterEach(() => {
    ctx.env.destroy();
    for (const node of createdNodes.splice(0)) {
      node.remove();
    }
  });

  it('applies default role="dialog", tabindex="-1", and aria-label="Map popup" on open() and openComponent()', () => {
    ctx.svc.open({ id: 'p1', position: [0, 0], content: 'hello' });
    ctx.svc.openComponent({ id: 'c1', position: [1, 1], component: TestCardComponent });

    const overlays = (ctx.map as unknown as { overlays: Overlay[] }).overlays;
    const textEl = overlays[0].getElement() as HTMLElement;
    const compEl = overlays[1].getElement() as HTMLElement;

    for (const el of [textEl, compEl]) {
      expect(el.getAttribute('role')).toBe('dialog');
      expect(el.getAttribute('tabindex')).toBe('-1');
      expect(el.getAttribute('aria-label')).toBe('Map popup');
      expect(el.getAttribute('aria-labelledby')).toBeNull();
    }
  });

  it('supports custom ariaLabel and ariaLabelledBy on creation and in-place open() updates', () => {
    ctx.svc.open({ id: 'p1', position: [0, 0], content: 'hello', ariaLabel: 'City details' });
    const el = (
      ctx.map as unknown as { overlays: Overlay[] }
    ).overlays[0].getElement() as HTMLElement;
    expect(el.getAttribute('aria-label')).toBe('City details');
    expect(el.getAttribute('aria-labelledby')).toBeNull();

    // Update in place to use ariaLabelledBy
    ctx.svc.open({
      id: 'p1',
      position: [1, 1],
      content: 'updated',
      ariaLabelledBy: 'popup-heading',
    });
    expect(el.getAttribute('aria-labelledby')).toBe('popup-heading');
    expect(el.getAttribute('aria-label')).toBeNull();

    // Update in place back to custom ariaLabel
    ctx.svc.open({
      id: 'p1',
      position: [2, 2],
      content: 'again',
      ariaLabel: 'Station details',
    });
    expect(el.getAttribute('aria-label')).toBe('Station details');
    expect(el.getAttribute('aria-labelledby')).toBeNull();

    // Component popup with ariaLabelledBy
    ctx.svc.openComponent({
      id: 'c1',
      position: [0, 0],
      component: TestInteractiveCardComponent,
      ariaLabelledBy: 'city-heading',
    });
    const compEl = (
      ctx.map as unknown as { overlays: Overlay[] }
    ).overlays[1].getElement() as HTMLElement;
    expect(compEl.getAttribute('aria-labelledby')).toBe('city-heading');
    expect(compEl.getAttribute('aria-label')).toBeNull();
  });

  it('moves focus into first focusable descendant or falls back to the popup container', () => {
    const trigger = createTrigger();
    expect(document.activeElement).toBe(trigger);

    // String popup -> no focusable child -> focuses container itself
    ctx.svc.open({ id: 'p-text', position: [0, 0], content: 'Plain text' });
    const textEl = (
      ctx.map as unknown as { overlays: Overlay[] }
    ).overlays[0].getElement() as HTMLElement;
    expect(document.activeElement).toBe(textEl);

    // HTMLElement popup with a button -> focuses the button
    const content = document.createElement('div');
    const actionBtn = document.createElement('button');
    actionBtn.textContent = 'Inspect';
    content.appendChild(actionBtn);
    ctx.svc.open({ id: 'p-el', position: [0, 0], content });
    expect(document.activeElement).toBe(actionBtn);

    // Component popup with dynamic @if button -> runs CD and focuses the button
    ctx.svc.openComponent({
      id: 'c-interactive',
      position: [0, 0],
      component: TestInteractiveCardComponent,
    });
    const compEl = (
      ctx.map as unknown as { overlays: Overlay[] }
    ).overlays[2].getElement() as HTMLElement;
    const closeBtn = compEl.querySelector('[data-testid="close-btn"]') as HTMLButtonElement;
    expect(closeBtn).toBeTruthy();
    expect(document.activeElement).toBe(closeBtn);
  });

  it('restores focus to previousActiveElement on close and skips when detached or focus moved elsewhere', () => {
    const trigger = createTrigger('Open popup');
    ctx.svc.open({ id: 'p1', position: [0, 0], content: 'hello' });
    expect(document.activeElement).not.toBe(trigger);

    ctx.svc.close('p1');
    expect(document.activeElement).toBe(trigger);

    // Focus moved elsewhere before background close -> must not yank focus
    const otherBtn = createTrigger('Other control');
    trigger.focus();
    ctx.svc.open({ id: 'p2', position: [0, 0], content: 'background' });
    otherBtn.focus();
    expect(document.activeElement).toBe(otherBtn);
    ctx.svc.close('p2');
    expect(document.activeElement).toBe(otherBtn);

    // Detached trigger -> does not throw and does not focus detached element
    const transient = document.createElement('button');
    document.body.appendChild(transient);
    transient.focus();
    ctx.svc.open({ id: 'p3', position: [0, 0], content: 'transient' });
    transient.remove();
    expect(() => ctx.svc.close('p3')).not.toThrow();
    expect(document.activeElement).not.toBe(transient);
  });

  it('dismisses a single popup on Escape, stops propagation, and restores focus', () => {
    const trigger = createTrigger();
    ctx.svc.open({ id: 'p1', position: [0, 0], content: 'hello' });
    expect((ctx.map as unknown as { overlays: Overlay[] }).overlays).toHaveLength(1);

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    const stopPropagationSpy = vi.spyOn(event, 'stopPropagation');
    document.dispatchEvent(event);

    expect(stopPropagationSpy).toHaveBeenCalledOnce();
    expect((ctx.map as unknown as { overlays: Overlay[] }).overlays).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
  });

  it('dismisses only the focused or most recently opened dismissible popup on Escape when stacked', () => {
    const trigger = createTrigger();

    const firstContent = document.createElement('div');
    const firstBtn = document.createElement('button');
    firstBtn.textContent = 'First';
    firstContent.appendChild(firstBtn);
    ctx.svc.open({ id: 'p1', position: [0, 0], content: firstContent });

    const secondContent = document.createElement('div');
    const secondBtn = document.createElement('button');
    secondBtn.textContent = 'Second';
    secondContent.appendChild(secondBtn);
    ctx.svc.open({ id: 'p2', position: [1, 1], content: secondContent });

    // Move focus back into p1 -> Escape should close p1, leaving p2 open
    firstBtn.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect((ctx.map as unknown as { overlays: Overlay[] }).overlays).toHaveLength(1);
    expect(
      (
        (ctx.map as unknown as { overlays: Overlay[] }).overlays[0].getElement() as HTMLElement
      ).contains(secondBtn),
    ).toBe(true);

    // Move focus outside p2 -> Escape should close remaining topmost dismissible popup p2
    trigger.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect((ctx.map as unknown as { overlays: Overlay[] }).overlays).toHaveLength(0);
  });

  it('respects autoFocus: false, closeOnEscape: false, and restoreFocus: false opt-outs', () => {
    const trigger = createTrigger();

    ctx.svc.open({
      id: 'p1',
      position: [0, 0],
      content: 'passive',
      autoFocus: false,
      closeOnEscape: false,
      restoreFocus: false,
    });
    expect(document.activeElement).toBe(trigger);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect((ctx.map as unknown as { overlays: Overlay[] }).overlays).toHaveLength(1);

    // Focus manually inside popup, then close with restoreFocus: false
    const el = (
      ctx.map as unknown as { overlays: Overlay[] }
    ).overlays[0].getElement() as HTMLElement;
    el.focus();
    expect(document.activeElement).toBe(el);

    ctx.svc.close('p1');
    expect(document.activeElement).not.toBe(trigger);
  });

  it('preserves previousActiveElement across idempotent open() and openComponent() updates', () => {
    const trigger = createTrigger('Trigger');
    const external = createTrigger('External');
    trigger.focus();

    // Idempotent open(): updates in place without stealing focus or resetting previousActiveElement
    ctx.svc.open({ id: 'p1', position: [0, 0], content: 'first' });
    const el = (
      ctx.map as unknown as { overlays: Overlay[] }
    ).overlays[0].getElement() as HTMLElement;
    expect(document.activeElement).toBe(el);

    external.focus();
    ctx.svc.open({ id: 'p1', position: [5, 5], content: 'second' });
    expect(document.activeElement).toBe(external);

    // Move focus back into popup and close -> restores original trigger, not external
    el.focus();
    ctx.svc.close('p1');
    expect(document.activeElement).toBe(trigger);

    // Idempotent openComponent(): preserves initial trigger across recreation
    trigger.focus();
    ctx.svc.openComponent({ id: 'c1', position: [0, 0], component: TestInteractiveCardComponent });
    ctx.svc.openComponent({
      id: 'c1',
      position: [10, 10],
      component: TestInteractiveCardComponent,
    });
    ctx.svc.close('c1');
    expect(document.activeElement).toBe(trigger);
  });

  it('applies dialog attributes, focus, and Escape dismissal to queued onReady popups', async () => {
    const lateCtx = await buildService(false, { mountToDom: true });
    const trigger = createTrigger('Queued trigger');

    lateCtx.svc.open({
      id: 'q1',
      position: [0, 0],
      content: 'queued',
      ariaLabel: 'Queued dialog',
    });
    expect(lateCtx.map.addOverlay).not.toHaveBeenCalled();

    lateCtx.mapService.setReady(lateCtx.map);
    const el = (
      lateCtx.map as unknown as { overlays: Overlay[] }
    ).overlays[0].getElement() as HTMLElement;
    expect(el.getAttribute('role')).toBe('dialog');
    expect(el.getAttribute('tabindex')).toBe('-1');
    expect(el.getAttribute('aria-label')).toBe('Queued dialog');
    expect(document.activeElement).toBe(el);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect((lateCtx.map as unknown as { overlays: Overlay[] }).overlays).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
    lateCtx.env.destroy();
  });

  it('registers a single Escape keydown listener and cleans it up on closeAll() and destroy', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener');
    const removeSpy = vi.spyOn(document, 'removeEventListener');

    ctx.svc.open({ id: 'a', position: [0, 0], content: 'a' });
    ctx.svc.open({ id: 'b', position: [1, 1], content: 'b' });

    const keydownAdds = addSpy.mock.calls.filter(([type]) => type === 'keydown');
    expect(keydownAdds).toHaveLength(1);

    ctx.svc.closeAll();
    const keydownRemoves = removeSpy.mock.calls.filter(([type]) => type === 'keydown');
    expect(keydownRemoves).toHaveLength(1);

    // Also verify cleanup on DestroyRef / injector destroy
    addSpy.mockClear();
    removeSpy.mockClear();
    const disposableCtx = await buildService(true, { mountToDom: true });
    disposableCtx.svc.open({ id: 'd1', position: [0, 0], content: 'd1' });
    expect(addSpy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);

    disposableCtx.env.destroy();
    expect(removeSpy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it('safely no-ops when DOCUMENT is unavailable (SSR)', async () => {
    const ssrCtx = await buildService(true, { documentOverride: null });
    expect(() => ssrCtx.svc.open({ id: 'ssr1', position: [0, 0], content: 'hi' })).not.toThrow();
    expect(() =>
      ssrCtx.svc.openComponent({ id: 'ssr2', position: [0, 0], component: TestCardComponent }),
    ).not.toThrow();
    expect(ssrCtx.map.addOverlay).not.toHaveBeenCalled();
    expect(() => ssrCtx.svc.closeAll()).not.toThrow();
    ssrCtx.env.destroy();
  });
});
