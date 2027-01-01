import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CodeWindowComponent, type CodeTab } from './code-window.component';
import { HorizontalScrollStripDirective } from '../../directives/horizontal-scroll-strip.directive';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

describe('CodeWindowComponent', () => {
  const tabs: CodeTab[] = [
    { title: 'app.ts', html: '<span>const a = 1;</span>', raw: 'const a = 1;' },
    { title: 'demo.ts', html: '<span>const b = 2;</span>', raw: 'const b = 2;' },
  ];

  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as any);

    TestBed.configureTestingModule({
      imports: [CodeWindowComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('wires roving tabindex, arrow navigation, and tabpanel ARIA attributes', () => {
    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.detectChanges();

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;

    expect(tabButtons[0].getAttribute('tabindex')).toBe('0');
    expect(tabButtons[1].getAttribute('tabindex')).toBe('-1');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabButtons[0].id);
    expect(tabButtons[0].getAttribute('aria-controls')).toBe(panel.id);

    tabButtons[0].focus();
    tabButtons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(tabButtons[1].getAttribute('aria-selected')).toBe('true');
    expect(tabButtons[1].getAttribute('tabindex')).toBe('0');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabButtons[1].id);
  });

  it('announces copy confirmation via LiveAnnouncerService and updates copy aria-label', async () => {
    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy code');

    await fixture.componentInstance.copyCode();
    fixture.detectChanges();

    expect(copyBtn.getAttribute('aria-label')).toBe('Copied! Code copied to clipboard');
    expect(announceMock).toHaveBeenCalledWith('app.ts code copied to clipboard');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy code');
  });

  it('clears pending reset timers on destroy and guards unsupported clipboards and post-destroy writes', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.detectChanges();

    await fixture.componentInstance.copyCode();
    expect(fixture.componentInstance.copied()).toBe(true);

    clearTimeoutSpy.mockClear();
    fixture.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // Unsupported clipboard surfaces copyFailed UI and failure announcement
    expect(injectClipboard).toHaveBeenCalledWith({ legacy: true });
    vi.mocked(injectClipboard).mockReturnValue({
      isSupported: () => false,
      writeText: writeTextMock,
    } as any);
    writeTextMock.mockClear();
    announceMock.mockClear();
    const unsupportedFixture = TestBed.createComponent(CodeWindowComponent);
    unsupportedFixture.componentRef.setInput('tabs', tabs);
    unsupportedFixture.detectChanges();

    await unsupportedFixture.componentInstance.copyCode();
    unsupportedFixture.detectChanges();
    const unsupportedCopyBtn = unsupportedFixture.nativeElement.querySelector(
      '.copy-btn',
    ) as HTMLButtonElement;
    expect(writeTextMock).not.toHaveBeenCalled();
    expect(unsupportedFixture.componentInstance.copied()).toBe(false);
    expect(unsupportedFixture.componentInstance.copyFailed()).toBe(true);
    expect(unsupportedCopyBtn.classList.contains('copy-failed')).toBe(true);
    expect(unsupportedCopyBtn.getAttribute('aria-label')).toBe(
      'Copy failed. Could not copy code to clipboard',
    );
    expect(announceMock).toHaveBeenCalledWith('Failed to copy app.ts code to clipboard');

    vi.advanceTimersByTime(2000);
    unsupportedFixture.detectChanges();
    expect(unsupportedFixture.componentInstance.copyFailed()).toBe(false);
    expect(unsupportedCopyBtn.classList.contains('copy-failed')).toBe(false);
    expect(unsupportedCopyBtn.getAttribute('aria-label')).toBe('Copy code');

    // Destroy during pending async write suppresses state updates and announcements
    let resolveWrite!: (value: boolean) => void;
    writeTextMock.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as any);
    announceMock.mockClear();

    const pendingFixture = TestBed.createComponent(CodeWindowComponent);
    pendingFixture.componentRef.setInput('tabs', tabs);
    pendingFixture.detectChanges();

    const pendingCopy = pendingFixture.componentInstance.copyCode();
    pendingFixture.destroy();
    resolveWrite(true);
    await pendingCopy;

    expect(pendingFixture.componentInstance.copied()).toBe(false);
    expect(announceMock).not.toHaveBeenCalled();
  });

  it('emits activeTab model updates on tab click and arrow-key navigation without requiring optional metadata', () => {
    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', tabs);
    fixture.detectChanges();

    const emitted: number[] = [];
    const sub = fixture.componentInstance.activeTab.subscribe((index) => emitted.push(index));

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];

    tabButtons[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTab()).toBe(1);

    tabButtons[1].focus();
    tabButtons[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTab()).toBe(0);
    expect(emitted).toEqual([1, 0]);

    sub.unsubscribe();
  });

  it('renders contextual footer links when active tab provides docsLink or demoLink and omits footer otherwise', () => {
    const richTabs: CodeTab[] = [
      {
        title: 'geo.ts',
        html: '<span>geo</span>',
        raw: 'geo',
        npmPackage: '@angular-helpers/browser-web-apis',
        docsLink: '/docs/browser-web-apis',
        demoLink: '/demo/browser-apis',
      },
      {
        title: 'plain.ts',
        html: '<span>plain</span>',
        raw: 'plain',
      },
    ];

    const fixture = TestBed.createComponent(CodeWindowComponent);
    fixture.componentRef.setInput('tabs', richTabs);
    fixture.detectChanges();

    const footer = fixture.nativeElement.querySelector(
      '[data-testid="code-window-footer"]',
    ) as HTMLElement;
    expect(footer).toBeTruthy();
    expect(footer.textContent).toContain('@angular-helpers/browser-web-apis');

    const links = Array.from(footer.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(links.find((a) => a.textContent?.includes('View Docs'))?.getAttribute('href')).toBe(
      '/docs/browser-web-apis',
    );
    expect(links.find((a) => a.textContent?.includes('Try Live Demo'))?.getAttribute('href')).toBe(
      '/demo/browser-apis',
    );

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="code-window-footer"]')).toBeNull();
  });

  describe('tab overflow controls and menu', () => {
    const nineTabs: CodeTab[] = [
      { title: 'geolocation.ts', html: '<span>geo</span>', raw: 'geo' },
      { title: 'security.ts', html: '<span>sec</span>', raw: 'sec' },
      { title: 'storage.ts', html: '<span>sto</span>', raw: 'sto' },
      { title: 'openlayers.ts', html: '<span>ol</span>', raw: 'ol' },
      { title: 'yjs.ts', html: '<span>yjs</span>', raw: 'yjs' },
      { title: 'worker-http.ts', html: '<span>wh</span>', raw: 'wh' },
      { title: 'core.ts', html: '<span>core</span>', raw: 'core' },
      { title: 'testing.ts', html: '<span>test</span>', raw: 'test' },
      { title: 'schematics.ts', html: '<span>sch</span>', raw: 'sch' },
    ];

    function mockTabsGeometry(
      tabsEl: HTMLElement,
      dims: { scrollWidth: number; clientWidth: number; scrollLeft?: number },
    ): void {
      let currentScrollLeft = dims.scrollLeft ?? 0;
      Object.defineProperty(tabsEl, 'scrollWidth', {
        value: dims.scrollWidth,
        configurable: true,
      });
      Object.defineProperty(tabsEl, 'clientWidth', {
        value: dims.clientWidth,
        configurable: true,
      });
      Object.defineProperty(tabsEl, 'scrollLeft', {
        get: () => currentScrollLeft,
        set: (value: number) => {
          currentScrollLeft = value;
        },
        configurable: true,
      });
      Object.defineProperty(tabsEl, 'scrollBy', {
        value: vi.fn((options?: ScrollToOptions) => {
          const delta = options?.left ?? 0;
          const maxScroll = Math.max(0, dims.scrollWidth - dims.clientWidth);
          currentScrollLeft = Math.max(0, Math.min(maxScroll, currentScrollLeft + delta));
          tabsEl.dispatchEvent(new Event('scroll'));
        }),
        configurable: true,
      });
    }

    function refreshTabsScroll(fixture: ComponentFixture<CodeWindowComponent>): void {
      fixture.debugElement
        .query(By.directive(HorizontalScrollStripDirective))
        .injector.get(HorizontalScrollStripDirective)
        .refresh();
    }

    it('hides overflow controls and fade classes when tabs fit without overflowing', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', tabs);
      fixture.detectChanges();

      const tabsEl = fixture.nativeElement.querySelector('.code-tabs') as HTMLElement;
      mockTabsGeometry(tabsEl, { scrollWidth: 300, clientWidth: 400, scrollLeft: 0 });
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('[data-testid="tabs-scroll-left"]')).toBeNull();
      expect(fixture.nativeElement.querySelector('[data-testid="tabs-scroll-right"]')).toBeNull();
      expect(
        fixture.nativeElement.querySelector('[data-testid="tabs-overflow-trigger"]'),
      ).toBeNull();
      expect(tabsEl.classList.contains('fade-left')).toBe(false);
      expect(tabsEl.classList.contains('fade-right')).toBe(false);
    });

    it('renders scroll chevrons, +N overflow button, and dynamic edge fades when tabs overflow', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', nineTabs);
      fixture.detectChanges();

      const tabsEl = fixture.nativeElement.querySelector('.code-tabs') as HTMLElement;
      mockTabsGeometry(tabsEl, { scrollWidth: 919, clientWidth: 521, scrollLeft: 0 });
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      const leftBtn = fixture.nativeElement.querySelector(
        '[data-testid="tabs-scroll-left"]',
      ) as HTMLButtonElement;
      const rightBtn = fixture.nativeElement.querySelector(
        '[data-testid="tabs-scroll-right"]',
      ) as HTMLButtonElement;
      const triggerBtn = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-trigger"]',
      ) as HTMLButtonElement;

      expect(leftBtn).toBeTruthy();
      expect(rightBtn).toBeTruthy();
      expect(triggerBtn).toBeTruthy();
      expect(leftBtn.disabled).toBe(false);
      expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
      expect(rightBtn.disabled).toBe(false);
      expect(rightBtn.getAttribute('aria-disabled')).toBeNull();
      expect(triggerBtn.textContent?.trim()).toBe('+4');
      expect(tabsEl.classList.contains('fade-left')).toBe(false);
      expect(tabsEl.classList.contains('fade-right')).toBe(true);

      // Click right chevron to scroll into the middle
      rightBtn.click();
      fixture.detectChanges();

      expect(leftBtn.disabled).toBe(false);
      expect(leftBtn.getAttribute('aria-disabled')).toBeNull();
      expect(rightBtn.disabled).toBe(false);
      expect(rightBtn.getAttribute('aria-disabled')).toBeNull();
      expect(tabsEl.classList.contains('fade-left')).toBe(true);
      expect(tabsEl.classList.contains('fade-right')).toBe(true);

      // Click right chevron again to reach the right edge
      rightBtn.click();
      fixture.detectChanges();

      expect(leftBtn.disabled).toBe(false);
      expect(leftBtn.getAttribute('aria-disabled')).toBeNull();
      expect(rightBtn.disabled).toBe(false);
      expect(rightBtn.getAttribute('aria-disabled')).toBe('true');
      expect(tabsEl.classList.contains('fade-left')).toBe(true);
      expect(tabsEl.classList.contains('fade-right')).toBe(false);

      // Click left chevron to scroll back toward the start
      leftBtn.click();
      fixture.detectChanges();

      expect(rightBtn.disabled).toBe(false);
      expect(rightBtn.getAttribute('aria-disabled')).toBeNull();
      expect(tabsEl.classList.contains('fade-right')).toBe(true);
    });

    it('retains focus on tab scroll buttons at edges and ignores activation while aria-disabled', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      const el = fixture.nativeElement as HTMLElement;
      document.body.appendChild(el);
      try {
        fixture.componentRef.setInput('tabs', nineTabs);
        fixture.detectChanges();

        const tabsEl = el.querySelector('.code-tabs') as HTMLElement;
        mockTabsGeometry(tabsEl, { scrollWidth: 700, clientWidth: 500, scrollLeft: 0 });
        const scrollBySpy = tabsEl.scrollBy as unknown as ReturnType<typeof vi.fn>;
        refreshTabsScroll(fixture);
        fixture.detectChanges();

        const leftBtn = el.querySelector<HTMLButtonElement>('[data-testid="tabs-scroll-left"]')!;
        const rightBtn = el.querySelector<HTMLButtonElement>('[data-testid="tabs-scroll-right"]')!;

        // At left boundary: left button is aria-disabled and ignores clicks
        leftBtn.focus();
        expect(document.activeElement).toBe(leftBtn);
        expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
        expect(leftBtn.hasAttribute('disabled')).toBe(false);

        const disabledLeftEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
        leftBtn.dispatchEvent(disabledLeftEvent);
        fixture.detectChanges();

        expect(disabledLeftEvent.defaultPrevented).toBe(true);
        expect(scrollBySpy).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(leftBtn);

        // Focus right button and scroll to right edge: focus stays on rightBtn
        rightBtn.focus();
        expect(document.activeElement).toBe(rightBtn);

        rightBtn.click();
        fixture.detectChanges();

        expect(tabsEl.scrollLeft).toBe(200);
        expect(rightBtn.getAttribute('aria-disabled')).toBe('true');
        expect(rightBtn.hasAttribute('disabled')).toBe(false);
        expect(document.activeElement).toBe(rightBtn);

        // Activating aria-disabled right button is guarded
        scrollBySpy.mockClear();
        const disabledRightEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
        rightBtn.dispatchEvent(disabledRightEvent);
        fixture.detectChanges();

        expect(disabledRightEvent.defaultPrevented).toBe(true);
        expect(scrollBySpy).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(rightBtn);
      } finally {
        fixture.destroy();
        el.remove();
      }
    });

    it('opens overflow menu with all 9 tabs, marks active tab, and selects hidden tab cleanly', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', nineTabs);
      fixture.detectChanges();

      const tabsEl = fixture.nativeElement.querySelector('.code-tabs') as HTMLElement;
      mockTabsGeometry(tabsEl, { scrollWidth: 919, clientWidth: 521, scrollLeft: 0 });
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      const triggerBtn = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-trigger"]',
      ) as HTMLButtonElement;
      expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
      expect(triggerBtn.getAttribute('aria-haspopup')).toBe('menu');
      expect(triggerBtn.getAttribute('aria-controls')).toBeNull();

      triggerBtn.click();
      fixture.detectChanges();

      expect(triggerBtn.getAttribute('aria-expanded')).toBe('true');
      const controlsId = triggerBtn.getAttribute('aria-controls');
      expect(controlsId).toBeTruthy();
      const menu = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-menu"]',
      ) as HTMLElement;
      expect(menu).toBeTruthy();
      expect(menu.id).toBe(controlsId);

      const menuItems = Array.from(
        menu.querySelectorAll('button[role="menuitem"]'),
      ) as HTMLButtonElement[];
      expect(menuItems).toHaveLength(9);
      expect(menuItems[0].getAttribute('aria-current')).toBe('true');
      expect(menuItems[5].getAttribute('aria-current')).toBeNull();

      const targetTabBtn = fixture.nativeElement.querySelectorAll('button[role="tab"]')[5] as
        | HTMLButtonElement
        | undefined;
      const scrollSpy = vi.fn();
      if (targetTabBtn) {
        targetTabBtn.scrollIntoView = scrollSpy;
      }

      // Select worker-http.ts (index 5)
      menuItems[5].click();
      fixture.detectChanges();

      expect(fixture.componentInstance.activeTab()).toBe(5);
      expect(fixture.nativeElement.querySelector('[data-testid="tabs-overflow-menu"]')).toBeNull();
      expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
      expect(triggerBtn.getAttribute('aria-controls')).toBeNull();
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    });

    it('dismisses overflow menu on Escape key (restoring focus to trigger) and on outside click', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', nineTabs);
      fixture.detectChanges();

      const tabsEl = fixture.nativeElement.querySelector('.code-tabs') as HTMLElement;
      mockTabsGeometry(tabsEl, { scrollWidth: 919, clientWidth: 521, scrollLeft: 0 });
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      const triggerBtn = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-trigger"]',
      ) as HTMLButtonElement;
      const focusSpy = vi.spyOn(triggerBtn, 'focus');

      // Open and close via Escape
      triggerBtn.click();
      fixture.detectChanges();
      expect(
        fixture.nativeElement.querySelector('[data-testid="tabs-overflow-menu"]'),
      ).toBeTruthy();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('[data-testid="tabs-overflow-menu"]')).toBeNull();
      expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
      expect(focusSpy).toHaveBeenCalled();

      // Open and close via outside click
      triggerBtn.click();
      fixture.detectChanges();
      expect(
        fixture.nativeElement.querySelector('[data-testid="tabs-overflow-menu"]'),
      ).toBeTruthy();

      document.body.click();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('[data-testid="tabs-overflow-menu"]')).toBeNull();
      expect(triggerBtn.getAttribute('aria-controls')).toBeNull();
    });

    it('dismisses overflow menu on Tab without preventing default navigation and on focusout to external controls', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', nineTabs);
      fixture.detectChanges();

      const tabsEl = fixture.nativeElement.querySelector('.code-tabs') as HTMLElement;
      mockTabsGeometry(tabsEl, { scrollWidth: 919, clientWidth: 521, scrollLeft: 0 });
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      const triggerBtn = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-trigger"]',
      ) as HTMLButtonElement;
      const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;

      // Open and dismiss via Tab
      triggerBtn.click();
      fixture.detectChanges();

      const firstMenuItem = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-menu"] button[role="menuitem"]',
      ) as HTMLButtonElement;
      expect(firstMenuItem).toBeTruthy();

      const tabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      firstMenuItem.dispatchEvent(tabEvent);
      fixture.detectChanges();

      expect(tabEvent.defaultPrevented).toBe(false);
      expect(fixture.nativeElement.querySelector('[data-testid="tabs-overflow-menu"]')).toBeNull();
      expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
      expect(triggerBtn.getAttribute('aria-controls')).toBeNull();

      // Re-open and dismiss via focusout to adjacent copy button
      triggerBtn.click();
      fixture.detectChanges();

      const reopenedMenuItem = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-menu"] button[role="menuitem"]',
      ) as HTMLButtonElement;
      expect(reopenedMenuItem).toBeTruthy();

      reopenedMenuItem.dispatchEvent(
        new FocusEvent('focusout', {
          bubbles: true,
          relatedTarget: copyBtn,
        }),
      );
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('[data-testid="tabs-overflow-menu"]')).toBeNull();
      expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
      expect(triggerBtn.getAttribute('aria-controls')).toBeNull();
    });

    it('preserves horizontal Arrow, Home, and End keyboard navigation across all 9 tabs when overflowing', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', nineTabs);
      fixture.detectChanges();

      const tabsEl = fixture.nativeElement.querySelector('.code-tabs') as HTMLElement;
      mockTabsGeometry(tabsEl, { scrollWidth: 919, clientWidth: 521, scrollLeft: 0 });
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      const tabButtons = Array.from(
        fixture.nativeElement.querySelectorAll('button[role="tab"]'),
      ) as HTMLButtonElement[];
      expect(tabButtons).toHaveLength(9);

      tabButtons[0].focus();
      tabButtons[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      fixture.detectChanges();
      expect(fixture.componentInstance.activeTab()).toBe(8);

      tabButtons[8].focus();
      tabButtons[8].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      fixture.detectChanges();
      expect(fixture.componentInstance.activeTab()).toBe(0);
    });

    it('does not call scrollIntoView on initial render, but scrolls when activeTab changes', () => {
      const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
      const scrollSpy = vi.fn();
      HTMLElement.prototype.scrollIntoView = scrollSpy;

      try {
        const fixture = TestBed.createComponent(CodeWindowComponent);
        fixture.componentRef.setInput('tabs', nineTabs);
        fixture.detectChanges();

        expect(scrollSpy).not.toHaveBeenCalled();

        fixture.componentInstance.activeTab.set(2);
        fixture.detectChanges();

        expect(scrollSpy).toHaveBeenCalledTimes(1);
        expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
      } finally {
        HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
      }
    });

    it('computes +N hidden count from cached tab offsets without calling getBoundingClientRect during scroll', () => {
      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', nineTabs);
      fixture.detectChanges();

      const tabsEl = fixture.nativeElement.querySelector('.code-tabs') as HTMLElement;
      const tabButtons = Array.from(
        fixture.nativeElement.querySelectorAll('button[role="tab"]'),
      ) as HTMLButtonElement[];

      // Simulate 9 tabs, each 100px wide with 4px gap (total 932px)
      let containerWidth = 520;
      let currentScrollLeft = 0;
      let offsetWidthReads = 0;
      Object.defineProperty(tabsEl, 'scrollWidth', { configurable: true, value: 932 });
      Object.defineProperty(tabsEl, 'clientWidth', {
        configurable: true,
        get: () => containerWidth,
      });
      Object.defineProperty(tabsEl, 'scrollLeft', {
        configurable: true,
        get: () => currentScrollLeft,
        set: (value: number) => {
          currentScrollLeft = value;
        },
      });

      tabButtons.forEach((btn, i) => {
        Object.defineProperty(btn, 'offsetLeft', { configurable: true, value: i * 104 });
        Object.defineProperty(btn, 'offsetWidth', {
          configurable: true,
          get: () => {
            offsetWidthReads++;
            return 100;
          },
        });
      });

      const containerRectSpy = vi.spyOn(tabsEl, 'getBoundingClientRect');
      const buttonRectSpies = tabButtons.map((btn) => vi.spyOn(btn, 'getBoundingClientRect'));

      // Initial measurement at width 520, scrollLeft 0:
      // Visible tabs: indices 0..4 (0..100, 104..204, 208..308, 312..412, 416..516 <= 522)
      // Clipped tabs: indices 5..8 -> +4
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      const triggerBtn = fixture.nativeElement.querySelector(
        '[data-testid="tabs-overflow-trigger"]',
      ) as HTMLButtonElement;
      expect(triggerBtn.textContent?.trim()).toBe('+4');
      expect(offsetWidthReads).toBe(9);

      // Scroll across edges and mid-scroll -> 0 getBoundingClientRect calls and cache reused
      offsetWidthReads = 0;
      currentScrollLeft = 200;
      tabsEl.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(16);
      fixture.detectChanges();

      currentScrollLeft = 412;
      tabsEl.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(16);
      fixture.detectChanges();

      expect(containerRectSpy).not.toHaveBeenCalled();
      for (const spy of buttonRectSpies) {
        expect(spy).not.toHaveBeenCalled();
      }
      expect(offsetWidthReads).toBe(0);

      // Resize container narrower to 310px -> cache refreshes and updates hidden count
      // At scrollLeft = 412, visible range [412, 722]:
      // tab 4 (416..516), tab 5 (520..620), tab 6 (624..724 <= 724) -> 3 visible, 6 clipped
      containerWidth = 310;
      refreshTabsScroll(fixture);
      fixture.detectChanges();

      expect(offsetWidthReads).toBe(9);
      expect(triggerBtn.textContent?.trim()).toBe('+6');
      expect(containerRectSpy).not.toHaveBeenCalled();
    });

    it('invokes tabsScroll.refresh() once rather than twice on mount and tab list updates', () => {
      const refreshSpy = vi.spyOn(HorizontalScrollStripDirective.prototype, 'refresh');

      const fixture = TestBed.createComponent(CodeWindowComponent);
      fixture.componentRef.setInput('tabs', nineTabs);
      fixture.detectChanges();

      // Directive runs afterNextRender scheduleRefresh (1),
      // and CodeWindowComponent consolidated effect runs refresh once (1) -> 2 total.
      expect(refreshSpy).toHaveBeenCalledTimes(2);

      // Updating tabs input triggers a single refresh from the consolidated effect (not 2).
      refreshSpy.mockClear();
      fixture.componentRef.setInput('tabs', nineTabs.slice(0, 5));
      fixture.detectChanges();

      expect(refreshSpy).toHaveBeenCalledTimes(1);
    });
  });
});
