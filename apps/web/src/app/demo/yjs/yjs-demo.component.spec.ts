import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { YjsIndexeddbRef } from '@angular-helpers/yjs/indexeddb';
import { YjsAwarenessWidgetComponent } from './widgets/yjs-awareness-widget.component';
import { YJS_HYDRATION_TIMEOUT_MS, YjsDemoComponent } from './yjs-demo.component';

const mockDbRefFactory = vi.hoisted(() => ({
  create: null as null | ((doc: Y.Doc) => YjsIndexeddbRef),
}));

vi.mock('@angular-helpers/yjs/indexeddb', () => ({
  injectYjsIndexeddb: (_name: string, doc: Y.Doc) => {
    if (!mockDbRefFactory.create) {
      throw new Error('mockDbRefFactory.create was not configured');
    }
    return mockDbRefFactory.create(doc);
  },
}));

describe('YjsDemoComponent', () => {
  const originalBroadcastChannel = globalThis.BroadcastChannel;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    mockDbRefFactory.create = null;
    if (originalBroadcastChannel === undefined) {
      delete (globalThis as Record<string, unknown>)['BroadcastChannel'];
    } else {
      globalThis.BroadcastChannel = originalBroadcastChannel;
    }
  });

  function createMockDbRef(options: {
    isSupported: boolean;
    initialHydrated: boolean;
    clearData?: () => Promise<void>;
  }) {
    const hydrated = signal(options.initialHydrated);
    const hydrating = signal(!options.initialHydrated);
    const clearData = vi.fn(
      options.clearData ??
        (async () => {
          hydrated.set(false);
          hydrating.set(true);
        }),
    );

    const ref: YjsIndexeddbRef = {
      synced: hydrated.asReadonly(),
      isHydrated: hydrated.asReadonly(),
      isHydrating: hydrating.asReadonly(),
      error: signal<Error | null>(null).asReadonly(),
      isSupported: options.isSupported,
      providerSignal: signal(null).asReadonly(),
      provider: null,
      whenSynced: () => Promise.resolve(),
      clearData,
    };

    return {
      ref,
      setHydrated: (value: boolean) => {
        hydrated.set(value);
        hydrating.set(!value);
      },
      clearData,
    };
  }

  it('defers seeding until hydration settles and preserves persisted text without duplicating default content', () => {
    let dbControl!: ReturnType<typeof createMockDbRef>;
    let capturedDoc!: Y.Doc;

    mockDbRefFactory.create = (doc: Y.Doc) => {
      capturedDoc = doc;
      dbControl = createMockDbRef({ isSupported: true, initialHydrated: false });
      return dbControl.ref;
    };

    const fixture = TestBed.createComponent(YjsDemoComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const yText = capturedDoc.getText('doc_content');

    expect(yText.toString()).toBe('');
    expect(el.querySelector('[data-testid="yjs-hydration-badge"]')?.textContent?.trim()).toBe(
      'Hydrating...',
    );

    yText.insert(0, 'Persisted user draft');
    dbControl.setHydrated(true);
    fixture.detectChanges();

    expect(yText.toString()).toBe('Persisted user draft');
    expect(el.querySelector('[data-testid="yjs-hydration-badge"]')?.textContent?.trim()).toBe(
      'Hydrated from IDB',
    );

    fixture.destroy();
  });

  it('seeds default text once after hydration finishes when document is empty and supports simulated peers + BroadcastChannel sync', () => {
    const instances: Array<{
      onmessage: ((e: MessageEvent) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];

    class FakeBroadcastChannel {
      onmessage: ((e: MessageEvent) => void) | null = null;
      postMessage = vi.fn();
      close = vi.fn();
      constructor() {
        instances.push(this);
      }
    }

    globalThis.BroadcastChannel = FakeBroadcastChannel as unknown as typeof BroadcastChannel;

    let dbControl!: ReturnType<typeof createMockDbRef>;
    let capturedDoc!: Y.Doc;

    mockDbRefFactory.create = (doc: Y.Doc) => {
      capturedDoc = doc;
      dbControl = createMockDbRef({ isSupported: true, initialHydrated: false });
      return dbControl.ref;
    };

    const fixture = TestBed.createComponent(YjsDemoComponent);
    fixture.detectChanges();

    const yText = capturedDoc.getText('doc_content');
    expect(yText.length).toBe(0);

    dbControl.setHydrated(true);
    fixture.detectChanges();

    expect(yText.toString()).toContain('Architect reactive Angular applications');

    // Simulate remote peer join & removal and verify temporary interval cleanup
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const awarenessWidget = fixture.debugElement.query(By.directive(YjsAwarenessWidgetComponent))
      .componentInstance as YjsAwarenessWidgetComponent;
    awarenessWidget.simulateRemoteUserJoin();
    awarenessWidget.presence.flush();
    fixture.detectChanges();
    const remoteUsers = awarenessWidget.presence.remoteUsers();
    expect(remoteUsers.length).toBe(1);
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    const simulatedIntervalId = setIntervalSpy.mock.results[0]?.value;
    expect(clearIntervalSpy).toHaveBeenCalledWith(simulatedIntervalId);

    awarenessWidget.removeSimulatedUser(remoteUsers[0].clientID);
    awarenessWidget.presence.flush();
    fixture.detectChanges();

    // Exercise BroadcastChannel message handlers and verify reactive textLength snapshot
    const channel = instances[0];
    expect(channel).toBeTruthy();
    channel.onmessage?.({ data: undefined } as MessageEvent);
    channel.onmessage?.({ data: { type: 'sync-request' } } as MessageEvent);

    const el = fixture.nativeElement as HTMLElement;
    const snapshotPre = el.querySelector('#yjs-collaborative-doc pre') as HTMLElement;
    expect(snapshotPre).toBeTruthy();
    const lengthBeforeRemoteEdit = yText.length;
    expect(snapshotPre.textContent).toContain(`"textLength": ${lengthBeforeRemoteEdit}`);

    const clearCallsBeforeDestroy = clearIntervalSpy.mock.calls.length;
    const otherDoc = new Y.Doc();
    otherDoc.getText('doc_content').insert(0, 'Remote edit');
    channel.onmessage?.({
      data: { type: 'doc-update', update: Array.from(Y.encodeStateAsUpdate(otherDoc)) },
    } as MessageEvent);
    TestBed.tick();
    expect(yText.length).toBeGreaterThan(lengthBeforeRemoteEdit);
    expect(snapshotPre.textContent).toContain(`"textLength": ${yText.length}`);
    otherDoc.destroy();

    window.dispatchEvent(new Event('beforeunload'));
    fixture.destroy();
    expect(channel.close).toHaveBeenCalled();
    expect(clearIntervalSpy.mock.calls.length).toBeGreaterThan(clearCallsBeforeDestroy);
  });

  it('transitions out of Hydrating... when IndexedDB is unsupported', () => {
    mockDbRefFactory.create = () =>
      createMockDbRef({ isSupported: false, initialHydrated: true }).ref;

    const fixture = TestBed.createComponent(YjsDemoComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="yjs-hydration-badge"]')?.textContent?.trim()).toBe(
      'IndexedDB Unavailable',
    );
    expect(el.querySelector('[data-testid="yjs-hydration-banner"]')?.textContent).toContain(
      'IndexedDB is not supported',
    );
    const clearBtn = el.querySelector('[data-testid="yjs-clear-cache-btn"]') as HTMLButtonElement;
    expect(clearBtn.disabled).toBe(true);

    fixture.destroy();
  });

  it('transitions out of Hydrating... after bounded timeout when IndexedDB is blocked', () => {
    vi.useFakeTimers();

    mockDbRefFactory.create = () =>
      createMockDbRef({ isSupported: true, initialHydrated: false }).ref;

    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: YJS_HYDRATION_TIMEOUT_MS, useValue: 200 }],
    });

    const fixture = TestBed.createComponent(YjsDemoComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="yjs-hydration-badge"]')?.textContent?.trim()).toBe(
      'Hydrating...',
    );

    vi.advanceTimersByTime(200);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="yjs-hydration-badge"]')?.textContent?.trim()).toBe(
      'Hydration Timed Out',
    );
    expect(el.querySelector('[data-testid="yjs-hydration-banner"]')?.textContent).toContain(
      'IndexedDB did not respond in time',
    );

    fixture.destroy();
  });

  it('shows pending, error with retry, and completion feedback when clearing IndexedDB cache', async () => {
    let resolveClear!: () => void;
    let attempt = 0;

    let dbControl!: ReturnType<typeof createMockDbRef>;
    mockDbRefFactory.create = () => {
      dbControl = createMockDbRef({
        isSupported: true,
        initialHydrated: true,
        clearData: () => {
          attempt += 1;
          if (attempt === 1) {
            return new Promise<void>((_, reject) => {
              resolveClear = () => reject(new Error('Storage delete denied'));
            });
          }
          return Promise.resolve().then(() => {
            dbControl.setHydrated(false);
          });
        },
      });
      return dbControl.ref;
    };

    const fixture = TestBed.createComponent(YjsDemoComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const clearBtn = el.querySelector('[data-testid="yjs-clear-cache-btn"]') as HTMLButtonElement;

    clearBtn.click();
    fixture.detectChanges();

    expect(clearBtn.disabled).toBe(true);
    expect(clearBtn.textContent).toContain('Clearing Cache...');

    resolveClear();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const errBanner = el.querySelector('[data-testid="yjs-clear-error-banner"]');
    expect(errBanner?.getAttribute('role')).toBe('alert');
    expect(errBanner?.textContent).toContain('Storage delete denied');

    const retryBtn = Array.from(errBanner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retryBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="yjs-clear-success-banner"]')?.textContent).toContain(
      'IndexedDB cache cleared.',
    );
    expect(el.querySelector('[data-testid="yjs-hydration-badge"]')?.textContent?.trim()).toBe(
      'Cache Cleared',
    );

    fixture.destroy();
  });

  it('omits stale v22.0.0 badge, avoids duplicate headings and online badges, and uses readable disabled toolbar buttons', () => {
    mockDbRefFactory.create = () =>
      createMockDbRef({ isSupported: true, initialHydrated: true }).ref;

    const fixture = TestBed.createComponent(YjsDemoComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).not.toContain('v22.0.0');

    const collabCard = el.querySelector('#yjs-collaborative-doc') as HTMLElement;
    expect(collabCard).toBeTruthy();
    expect(collabCard.querySelectorAll('h2').length).toBe(1);
    expect(collabCard.querySelector('.demo-card')).toBeNull();

    const awarenessCard = el.querySelector('#yjs-awareness') as HTMLElement;
    expect(awarenessCard).toBeTruthy();
    const onlineMatches = awarenessCard.textContent?.match(/\bonline\b/g) ?? [];
    expect(onlineMatches.length).toBe(1);

    const redoBtn = Array.from(collabCard.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Redo'),
    ) as HTMLButtonElement;
    expect(redoBtn).toBeTruthy();
    expect(redoBtn.classList.contains('btn-ghost')).toBe(false);
    expect(redoBtn.classList.contains('border')).toBe(true);

    fixture.destroy();
  });
});
