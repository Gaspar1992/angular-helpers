import { TestBed, ComponentFixture } from '@angular/core/testing';
import { PLATFORM_ID, signal, WritableSignal } from '@angular/core';
import { VitalsPanelComponent } from './vitals-panel.component';

import type {
  PerformanceObserverOptions,
  PerformanceObserverRef,
} from '@angular-helpers/browser-web-apis';

vi.mock('@angular-helpers/browser-web-apis', () => ({
  injectPerformanceObserver: vi.fn(),
}));

import { injectPerformanceObserver } from '@angular-helpers/browser-web-apis';

const mockInject = vi.mocked(injectPerformanceObserver);

function createMockRef(
  entries: PerformanceEntryList = [],
): PerformanceObserverRef & { _entries: WritableSignal<PerformanceEntryList> } {
  const entriesSignal = signal<PerformanceEntryList>(entries);
  return {
    _entries: entriesSignal,
    entries: entriesSignal.asReadonly(),
    entryCount: signal(entries.length).asReadonly(),
    latestEntry: signal(entries[entries.length - 1] as PerformanceEntry | undefined).asReadonly(),
  };
}

function mockObserverWithEntries(entries: PerformanceEntryList = []) {
  return (config: PerformanceObserverOptions): PerformanceObserverRef => {
    if (entries.length > 0) {
      config.onEntries?.(entries);
    }
    return createMockRef(config.maxEntries === 0 ? [] : entries);
  };
}

describe('VitalsPanelComponent', () => {
  let fixture: ComponentFixture<VitalsPanelComponent>;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setup(): ComponentFixture<VitalsPanelComponent> {
    TestBed.configureTestingModule({
      imports: [VitalsPanelComponent],
    });
    fixture = TestBed.createComponent(VitalsPanelComponent);
    fixture.detectChanges();
    return fixture;
  }

  function expandPanel(): void {
    const toggleBtn = fixture.nativeElement.querySelector(
      'button.vitals-toggle',
    ) as HTMLButtonElement;
    toggleBtn.click();
    fixture.detectChanges();
  }

  // ---------- Scenario 1: LCP ----------

  describe('LCP (Scenario 1)', () => {
    it('should display LCP value when a largest-contentful-paint entry is observed with startTime 1200', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries([{ startTime: 1200 } as PerformanceEntry]))
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(mockObserverWithEntries());

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('1.20');
    });

    it('should display updated LCP when entry has startTime 2500', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries([{ startTime: 2500 } as PerformanceEntry]))
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(mockObserverWithEntries());

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('2.50');
    });
  });

  // ---------- Scenario 2: CLS Session Window ----------

  describe('CLS Session Window (Scenario 2)', () => {
    it('should compute CLS of 0.10 from two valid shifts excluding hadRecentInput entry', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(
          mockObserverWithEntries([
            { startTime: 1000, value: 0.05, hadRecentInput: false } as unknown as PerformanceEntry,
            { startTime: 1500, value: 0.05, hadRecentInput: false } as unknown as PerformanceEntry,
            { startTime: 3000, value: 0.1, hadRecentInput: true } as unknown as PerformanceEntry,
          ]),
        )
        .mockImplementationOnce(mockObserverWithEntries());

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('0.10');
    });

    it('should compute CLS of 0.00 when all shifts have hadRecentInput', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(
          mockObserverWithEntries([
            { startTime: 1000, value: 0.1, hadRecentInput: true } as unknown as PerformanceEntry,
          ]),
        )
        .mockImplementationOnce(mockObserverWithEntries());

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('0.00');
    });
  });

  // ---------- Scenario 3: INP ----------

  describe('INP (Scenario 3)', () => {
    it('should display INP of 150ms from event entries with interactionId > 0', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(
          mockObserverWithEntries([
            { duration: 80, interactionId: 100 } as unknown as PerformanceEntry,
            { duration: 150, interactionId: 101 } as unknown as PerformanceEntry,
          ]),
        );

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('150');
    });

    it('should not count entries with interactionId 0 for INP', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(
          mockObserverWithEntries([
            { duration: 200, interactionId: 0 } as unknown as PerformanceEntry,
            { duration: 50, interactionId: 42 } as unknown as PerformanceEntry,
          ]),
        );

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('50');
      // Should NOT contain 200 as that entry has interactionId 0
    });
  });

  // ---------- Scenario 4: N/A Fallback ----------

  describe('N/A Fallback (Scenario 4)', () => {
    it('should display N/A for all metrics when observers return empty entries (unsupported)', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(mockObserverWithEntries())
        .mockImplementationOnce(mockObserverWithEntries());

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      const naMatches = el.textContent!.match(/N\/A/g);
      expect(naMatches).toBeTruthy();
      expect(naMatches!.length).toBe(3);
    });

    it('should display N/A only for INP when LCP and CLS have data but INP does not', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries([{ startTime: 800 } as PerformanceEntry]))
        .mockImplementationOnce(
          mockObserverWithEntries([
            { startTime: 100, value: 0.01, hadRecentInput: false } as unknown as PerformanceEntry,
          ]),
        )
        .mockImplementationOnce(mockObserverWithEntries());

      setup();
      expandPanel();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('0.80');
      expect(el.textContent).toContain('0.01');
      const naMatches = el.textContent!.match(/N\/A/g);
      expect(naMatches).toBeTruthy();
      expect(naMatches!.length).toBe(1);
    });
  });

  // ---------- Scenario 5: Toggle Accessibility ----------

  describe('Toggle Accessibility (Scenario 5)', () => {
    it('should have aria-expanded false and omit panel content from DOM when collapsed', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();

      const toggleBtn = fixture.nativeElement.querySelector('button.vitals-toggle');
      expect(toggleBtn).toBeTruthy();
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(toggleBtn.getAttribute('aria-controls')).toBeNull();
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeNull();
    });

    it('should flip aria-expanded to true and render panel content when toggle button is clicked', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();

      const toggleBtn = fixture.nativeElement.querySelector('button.vitals-toggle');
      toggleBtn.click();
      fixture.detectChanges();

      expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
      expect(toggleBtn.getAttribute('aria-controls')).toBe('vitals-panel-content');
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();
    });

    it('should flip aria-expanded back to false and remove panel content on a second click', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();

      const toggleBtn = fixture.nativeElement.querySelector('button.vitals-toggle');
      toggleBtn.click();
      fixture.detectChanges();
      toggleBtn.click();
      fixture.detectChanges();

      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(toggleBtn.getAttribute('aria-controls')).toBeNull();
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeNull();
    });

    it('should close on Escape and restore focus to the toggle button', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();

      const toggleBtn = fixture.nativeElement.querySelector(
        'button.vitals-toggle',
      ) as HTMLButtonElement;
      const focusSpy = vi.spyOn(toggleBtn, 'focus');

      // Escape while collapsed is a no-op
      const collapsedEsc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(collapsedEsc);
      expect(collapsedEsc.defaultPrevented).toBe(false);

      // Expand then press Escape
      toggleBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();

      const expandedEsc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(expandedEsc);
      fixture.detectChanges();

      expect(expandedEsc.defaultPrevented).toBe(true);
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeNull();
      expect(focusSpy).toHaveBeenCalledOnce();
    });

    it('should close on click outside the component', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();

      const toggleBtn = fixture.nativeElement.querySelector(
        'button.vitals-toggle',
      ) as HTMLButtonElement;
      toggleBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();

      document.body.click();
      fixture.detectChanges();

      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeNull();
    });

    it('should close on Tab without restoring focus or preventing default', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();

      const toggleBtn = fixture.nativeElement.querySelector(
        'button.vitals-toggle',
      ) as HTMLButtonElement;
      toggleBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();

      const focusSpy = vi.spyOn(toggleBtn, 'focus');
      const tabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      toggleBtn.dispatchEvent(tabEvent);
      fixture.detectChanges();

      expect(tabEvent.defaultPrevented).toBe(false);
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeNull();
      expect(focusSpy).not.toHaveBeenCalled();
    });

    it('should close on focusout to an outside element without restoring focus', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();

      const toggleBtn = fixture.nativeElement.querySelector(
        'button.vitals-toggle',
      ) as HTMLButtonElement;
      toggleBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();

      const focusSpy = vi.spyOn(toggleBtn, 'focus');
      const outsideEl = document.createElement('button');
      document.body.appendChild(outsideEl);

      try {
        toggleBtn.dispatchEvent(
          new FocusEvent('focusout', {
            relatedTarget: outsideEl,
            bubbles: true,
          }),
        );
        fixture.detectChanges();

        expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
        expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeNull();
        expect(focusSpy).not.toHaveBeenCalled();
      } finally {
        outsideEl.remove();
      }
    });

    it('should apply inline host and panel classes when variant is inline', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();
      fixture.componentRef.setInput('variant', 'inline');
      fixture.detectChanges();

      expect((fixture.nativeElement as HTMLElement).classList.contains('vitals-inline')).toBe(true);

      expandPanel();
      const content = fixture.nativeElement.querySelector('#vitals-panel-content') as HTMLElement;
      expect(content.classList.contains('vitals-content-inline')).toBe(true);
    });

    it('should stay open on Tab, focusout, and outside click when variant is inline', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();
      fixture.componentRef.setInput('variant', 'inline');
      fixture.detectChanges();

      const toggleBtn = fixture.nativeElement.querySelector(
        'button.vitals-toggle',
      ) as HTMLButtonElement;
      toggleBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();

      // Tab keeps inline panel open
      toggleBtn.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
      );
      fixture.detectChanges();
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
      expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();

      // focusout keeps inline panel open
      const outsideEl = document.createElement('button');
      document.body.appendChild(outsideEl);
      try {
        toggleBtn.dispatchEvent(
          new FocusEvent('focusout', { relatedTarget: outsideEl, bubbles: true }),
        );
        fixture.detectChanges();
        expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
        expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();

        // Outside click keeps inline panel open
        outsideEl.click();
        fixture.detectChanges();
        expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
        expect(fixture.nativeElement.querySelector('#vitals-panel-content')).toBeTruthy();
      } finally {
        outsideEl.remove();
      }
    });
  });

  // ---------- Scenario 6: Text Rating Labels (WCAG 1.4.1 Use of Color) ----------

  describe('Text Rating Labels (Scenario 6)', () => {
    it('should render Good rating labels for metrics within good thresholds', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries([{ startTime: 1800 } as PerformanceEntry]))
        .mockImplementationOnce(
          mockObserverWithEntries([
            { startTime: 100, value: 0.05, hadRecentInput: false } as unknown as PerformanceEntry,
          ]),
        )
        .mockImplementationOnce(
          mockObserverWithEntries([
            { duration: 120, interactionId: 1 } as unknown as PerformanceEntry,
          ]),
        );

      setup();
      expandPanel();

      const ratings = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.vitals-rating'),
      ).map((node) => node.textContent?.trim());
      expect(ratings).toEqual(['(Good)', '(Good)', '(Good)']);
    });

    it('should render Needs improvement rating labels for metrics in warning thresholds', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries([{ startTime: 3200 } as PerformanceEntry]))
        .mockImplementationOnce(
          mockObserverWithEntries([
            { startTime: 100, value: 0.18, hadRecentInput: false } as unknown as PerformanceEntry,
          ]),
        )
        .mockImplementationOnce(
          mockObserverWithEntries([
            { duration: 350, interactionId: 1 } as unknown as PerformanceEntry,
          ]),
        );

      setup();
      expandPanel();

      const ratings = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.vitals-rating'),
      ).map((node) => node.textContent?.trim());
      expect(ratings).toEqual([
        '(Needs improvement)',
        '(Needs improvement)',
        '(Needs improvement)',
      ]);
    });

    it('should render Poor rating labels for metrics exceeding poor thresholds', () => {
      mockInject
        .mockImplementationOnce(mockObserverWithEntries([{ startTime: 4800 } as PerformanceEntry]))
        .mockImplementationOnce(
          mockObserverWithEntries([
            { startTime: 100, value: 0.4, hadRecentInput: false } as unknown as PerformanceEntry,
          ]),
        )
        .mockImplementationOnce(
          mockObserverWithEntries([
            { duration: 650, interactionId: 1 } as unknown as PerformanceEntry,
          ]),
        );

      setup();
      expandPanel();

      const ratings = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.vitals-rating'),
      ).map((node) => node.textContent?.trim());
      expect(ratings).toEqual(['(Poor)', '(Poor)', '(Poor)']);
    });

    it('should not render rating labels when metrics are N/A', () => {
      mockInject.mockReturnValue(createMockRef());
      setup();
      expandPanel();

      const ratings = (fixture.nativeElement as HTMLElement).querySelectorAll('.vitals-rating');
      expect(ratings.length).toBe(0);
    });
  });

  // ---------- Scenario 7: High-Volume Regression & Constant Memory ----------

  describe('Incremental Accumulators & Constant-Memory Regression', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('should process 10,000+ event entries and multi-window layout shifts with constant memory and no RangeError', async () => {
      const actual = await vi.importActual<typeof import('@angular-helpers/browser-web-apis')>(
        '@angular-helpers/browser-web-apis',
      );
      const callbacks = new Map<
        string,
        (list: { getEntries: () => PerformanceEntryList }) => void
      >();
      const refs = new Map<string, PerformanceObserverRef>();

      class MockPerformanceObserver {
        private readonly cb: (list: { getEntries: () => PerformanceEntryList }) => void;

        constructor(cb: (list: { getEntries: () => PerformanceEntryList }) => void) {
          this.cb = cb;
        }

        observe(options: PerformanceObserverInit) {
          if (options.type) {
            callbacks.set(options.type, this.cb);
          }
        }

        disconnect = vi.fn();
      }

      vi.stubGlobal('PerformanceObserver', MockPerformanceObserver);

      mockInject.mockImplementation((config: PerformanceObserverOptions) => {
        expect(config.maxEntries).toBe(0);
        const ref = actual.injectPerformanceObserver(config);
        if (config.type) {
          refs.set(config.type, ref);
        }
        return ref;
      });

      TestBed.configureTestingModule({
        imports: [VitalsPanelComponent],
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });
      fixture = TestBed.createComponent(VitalsPanelComponent);
      fixture.detectChanges();

      const lcpCb = callbacks.get('largest-contentful-paint')!;
      const clsCb = callbacks.get('layout-shift')!;
      const inpCb = callbacks.get('event')!;

      // Empty batches should keep metrics at N/A
      lcpCb({ getEntries: () => [] });
      clsCb({ getEntries: () => [] });
      inpCb({ getEntries: () => [] });
      expect(fixture.componentInstance.lcpMs()).toBeNull();
      expect(fixture.componentInstance.clsScore()).toBeNull();
      expect(fixture.componentInstance.inpMs()).toBeNull();

      // Emit LCP updates
      lcpCb({ getEntries: () => [{ startTime: 1100 } as PerformanceEntry] });
      lcpCb({ getEntries: () => [{ startTime: 2200 } as PerformanceEntry] });

      // Emit multi-window CLS shifts across separate batches:
      // Window 1: 0.04 + 0.04 = 0.08
      clsCb({
        getEntries: () => [
          { startTime: 0, value: 0.04, hadRecentInput: false } as unknown as PerformanceEntry,
          { startTime: 500, value: 0.04, hadRecentInput: false } as unknown as PerformanceEntry,
        ],
      });
      // Gap >= 1000ms starts Window 2: 6 shifts * 0.06 = 0.36 (duration 4500ms <= 5000ms)
      clsCb({
        getEntries: () => [
          { startTime: 1600, value: 0.06, hadRecentInput: false } as unknown as PerformanceEntry,
          { startTime: 2500, value: 0.06, hadRecentInput: false } as unknown as PerformanceEntry,
          { startTime: 3400, value: 0.06, hadRecentInput: false } as unknown as PerformanceEntry,
        ],
      });
      clsCb({
        getEntries: () => [
          { startTime: 4300, value: 0.06, hadRecentInput: false } as unknown as PerformanceEntry,
          { startTime: 5200, value: 0.06, hadRecentInput: false } as unknown as PerformanceEntry,
          { startTime: 6100, value: 0.06, hadRecentInput: false } as unknown as PerformanceEntry,
        ],
      });
      // Duration > 5000ms (6700 - 1600 = 5100) starts Window 3 (0.05), plus ignored recent input
      clsCb({
        getEntries: () => [
          { startTime: 6700, value: 0.05, hadRecentInput: false } as unknown as PerformanceEntry,
          { startTime: 7000, value: 0.5, hadRecentInput: true } as unknown as PerformanceEntry,
        ],
      });
      // Empty batch after entries preserves accumulated CLS score
      clsCb({ getEntries: () => [] });

      // Emit 10,500 synthetic event entries without throwing RangeError
      const batchSize = 500;
      const totalEntries = 10_500;
      expect(() => {
        for (let offset = 0; offset < totalEntries; offset += batchSize) {
          const batch: PerformanceEntry[] = [];
          for (let i = 0; i < batchSize; i++) {
            const index = offset + i;
            const isPeak = index === 8_765;
            const isNonInteraction = index % 10 === 0;
            batch.push({
              duration: isPeak ? 240 : isNonInteraction ? 999 : (index % 120) + 16,
              interactionId: isNonInteraction ? 0 : index + 1,
            } as unknown as PerformanceEntry);
          }
          inpCb({ getEntries: () => batch });
        }
      }).not.toThrow();

      fixture.detectChanges();
      expandPanel();

      expect(fixture.componentInstance.lcpMs()).toBe(2200);
      expect(fixture.componentInstance.clsScore()).toBeCloseTo(0.36, 5);
      expect(fixture.componentInstance.inpMs()).toBe(240);

      // Verify constant-memory retention (entries signal stays empty for all observers)
      expect(refs.get('largest-contentful-paint')?.entries()).toEqual([]);
      expect(refs.get('largest-contentful-paint')?.entryCount()).toBe(0);
      expect(refs.get('layout-shift')?.entries()).toEqual([]);
      expect(refs.get('layout-shift')?.entryCount()).toBe(0);
      expect(refs.get('event')?.entries()).toEqual([]);
      expect(refs.get('event')?.entryCount()).toBe(0);

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('2.20');
      expect(el.textContent).toContain('0.36');
      expect(el.textContent).toContain('240ms');
    });
  });
});
