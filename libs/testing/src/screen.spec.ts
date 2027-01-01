import {
  Component,
  OnDestroy,
  provideZonelessChangeDetection,
  signal,
  effect,
} from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configure, getConfig, render, screen } from './public-api';

@Component({
  selector: 'ah-portaled-overlay-host',
  template: `
    <div data-testid="host-root">
      <button type="button" (click)="openOverlay()">Open Overlay</button>
    </div>
  `,
})
class PortaledOverlayHostComponent implements OnDestroy {
  readonly open = signal(false);
  readonly items = signal<string[]>(['First Item']);
  private portalEl: HTMLDivElement | null = null;

  constructor() {
    effect(() => {
      const isOpen = this.open();
      const currentItems = this.items();
      if (isOpen) {
        if (!this.portalEl) {
          this.portalEl = document.createElement('div');
          this.portalEl.className = 'cdk-overlay-container';
          document.body.appendChild(this.portalEl);
        }
        this.portalEl.innerHTML = `
          <div role="dialog" aria-label="Confirm Action" data-testid="portal-dialog">
            <h2>Confirm Action</h2>
            <p>Are you sure?</p>
            <label for="portal-reason">Reason</label>
            <input id="portal-reason" type="text" placeholder="Enter reason" value="Urgent" title="Reason field" />
            <img src="warn.png" alt="Warning icon" />
            <ul>
              ${currentItems.map((item) => `<li data-testid="portal-item">${item}</li>`).join('')}
            </ul>
            <button type="button">Confirm</button>
          </div>
        `;
      } else if (this.portalEl) {
        this.portalEl.remove();
        this.portalEl = null;
      }
    });
  }

  openOverlay(): void {
    this.open.set(true);
  }

  ngOnDestroy(): void {
    this.portalEl?.remove();
    this.portalEl = null;
  }
}

describe('screen', () => {
  const originalConfig = getConfig();

  afterEach(() => {
    configure(originalConfig);
    vi.useRealTimers();
    for (const el of Array.from(
      document.body.querySelectorAll('.cdk-overlay-container, .test-portal'),
    )) {
      el.remove();
    }
  });

  it('queries portaled overlays in document.body across all BoundQueries families', async () => {
    const result = await render(PortaledOverlayHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    await result.user.click(result.getByRole('button', { name: 'Open Overlay' }));

    // RenderResult stays scoped to fixture.nativeElement
    expect(result.queryByRole('dialog', { name: 'Confirm Action' })).toBeNull();

    // Text
    expect(screen.getByText('Are you sure?').tagName).toBe('P');
    expect(screen.queryByText('Are you sure?')).not.toBeNull();
    expect(screen.queryByText('Nonexistent')).toBeNull();
    expect(screen.getAllByText(/Confirm/)).toHaveLength(2);
    expect(screen.queryAllByText('Nonexistent')).toEqual([]);
    expect((await screen.findByText('Are you sure?')).tagName).toBe('P');
    expect(await screen.findAllByText(/Confirm/)).toHaveLength(2);

    // Role
    expect(screen.getByRole('dialog', { name: 'Confirm Action' }).getAttribute('data-testid')).toBe(
      'portal-dialog',
    );
    expect(screen.queryByRole('dialog', { name: 'Confirm Action' })).not.toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryAllByRole('dialog')).toHaveLength(1);
    expect((await screen.findByRole('button', { name: 'Confirm' })).tagName).toBe('BUTTON');
    expect(await screen.findAllByRole('button')).toHaveLength(2);

    // LabelText
    expect(screen.getByLabelText('Reason').id).toBe('portal-reason');
    expect(screen.queryByLabelText('Reason')).not.toBeNull();
    expect(screen.getAllByLabelText('Reason')).toHaveLength(1);
    expect(screen.queryAllByLabelText('Reason')).toHaveLength(1);
    expect((await screen.findByLabelText('Reason')).id).toBe('portal-reason');
    expect(await screen.findAllByLabelText('Reason')).toHaveLength(1);

    // TestId
    expect(screen.getByTestId('portal-dialog').getAttribute('role')).toBe('dialog');
    expect(screen.queryByTestId('portal-dialog')).not.toBeNull();
    expect(screen.getAllByTestId('portal-item')).toHaveLength(1);
    expect(screen.queryAllByTestId('portal-item')).toHaveLength(1);
    expect((await screen.findByTestId('portal-dialog')).getAttribute('role')).toBe('dialog');
    expect(await screen.findAllByTestId('portal-item')).toHaveLength(1);

    // PlaceholderText
    expect(screen.getByPlaceholderText('Enter reason').id).toBe('portal-reason');
    expect(screen.queryByPlaceholderText('Enter reason')).not.toBeNull();
    expect(screen.getAllByPlaceholderText('Enter reason')).toHaveLength(1);
    expect(screen.queryAllByPlaceholderText('Enter reason')).toHaveLength(1);
    expect((await screen.findByPlaceholderText('Enter reason')).id).toBe('portal-reason');
    expect(await screen.findAllByPlaceholderText('Enter reason')).toHaveLength(1);

    // DisplayValue
    expect(screen.getByDisplayValue('Urgent').id).toBe('portal-reason');
    expect(screen.queryByDisplayValue('Urgent')).not.toBeNull();
    expect(screen.getAllByDisplayValue('Urgent')).toHaveLength(1);
    expect(screen.queryAllByDisplayValue('Urgent')).toHaveLength(1);
    expect((await screen.findByDisplayValue('Urgent')).id).toBe('portal-reason');
    expect(await screen.findAllByDisplayValue('Urgent')).toHaveLength(1);

    // AltText
    expect(screen.getByAltText('Warning icon').tagName).toBe('IMG');
    expect(screen.queryByAltText('Warning icon')).not.toBeNull();
    expect(screen.getAllByAltText('Warning icon')).toHaveLength(1);
    expect(screen.queryAllByAltText('Warning icon')).toHaveLength(1);
    expect((await screen.findByAltText('Warning icon')).tagName).toBe('IMG');
    expect(await screen.findAllByAltText('Warning icon')).toHaveLength(1);

    // Title
    expect(screen.getByTitle('Reason field').id).toBe('portal-reason');
    expect(screen.queryByTitle('Reason field')).not.toBeNull();
    expect(screen.getAllByTitle('Reason field')).toHaveLength(1);
    expect(screen.queryAllByTitle('Reason field')).toHaveLength(1);
    expect((await screen.findByTitle('Reason field')).id).toBe('portal-reason');
    expect(await screen.findAllByTitle('Reason field')).toHaveLength(1);
  });

  it('supports destructured screen methods and screen.debug() formatting', () => {
    const portal = document.createElement('div');
    portal.className = 'test-portal';
    portal.innerHTML =
      '<span data-testid="dbg-a">Alpha</span><span data-testid="dbg-b">Beta</span>';
    document.body.appendChild(portal);

    const { getByTestId, debug } = screen;
    const alpha = getByTestId('dbg-a');
    const beta = getByTestId('dbg-b');

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      debug();
      expect(logSpy).toHaveBeenCalledTimes(1);
      expect(logSpy.mock.calls[0][0]).toContain('Alpha');

      debug(alpha);
      expect(logSpy).toHaveBeenCalledTimes(2);
      expect(logSpy.mock.calls[1][0]).toContain('Alpha');
      expect(logSpy.mock.calls[1][0]).not.toContain('Beta');

      debug([alpha, beta], 120);
      expect(logSpy).toHaveBeenCalledTimes(3);
      expect(logSpy.mock.calls[2][0]).toContain('Alpha');
      expect(logSpy.mock.calls[2][0]).toContain('Beta');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('resolves async portaled overlays in zoneless tests under real timers', async () => {
    const { component } = await render(PortaledOverlayHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    setTimeout(() => {
      component.open.set(true);
      component.items.set(['Async One', 'Async Two']);
    }, 20);

    const dialog = await screen.findByRole('dialog', { name: 'Confirm Action' }, { timeout: 500 });
    expect(dialog.getAttribute('data-testid')).toBe('portal-dialog');

    const items = await screen.findAllByTestId('portal-item', { timeout: 500 });
    expect(items.map((el) => el.textContent)).toEqual(['Async One', 'Async Two']);
  });

  it('resolves async portaled overlays in zoneless tests under fake timers', async () => {
    vi.useFakeTimers();

    const { component } = await render(PortaledOverlayHostComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    setTimeout(() => {
      component.open.set(true);
    }, 100);

    const confirmBtn = await screen.findByRole(
      'button',
      { name: 'Confirm' },
      { timeout: 500, interval: 25 },
    );
    expect(confirmBtn.textContent).toBe('Confirm');
  });

  it('resolves async portaled overlays in default (Zone.js-compatible) TestBed mode', async () => {
    const { component } = await render(PortaledOverlayHostComponent);

    setTimeout(() => {
      component.open.set(true);
    }, 15);

    const confirmText = await screen.findByText('Are you sure?', { timeout: 500 });
    expect(confirmText.tagName).toBe('P');
  });

  it('remains stateless across tests and throws clearly when document.body is unavailable', () => {
    const portal = document.createElement('div');
    portal.className = 'test-portal';
    portal.textContent = 'Transient Overlay';
    document.body.appendChild(portal);

    expect(screen.getByText('Transient Overlay')).toBe(portal);

    portal.remove();
    expect(screen.queryByText('Transient Overlay')).toBeNull();

    const bodyDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'body');
    Object.defineProperty(document, 'body', {
      configurable: true,
      get: () => null,
    });
    try {
      expect(() => screen.queryByText('Transient Overlay')).toThrow(
        /require a DOM environment with a document\.body/,
      );
    } finally {
      if (bodyDescriptor) {
        Object.defineProperty(document, 'body', bodyDescriptor);
      } else {
        delete (document as unknown as { body?: unknown }).body;
      }
    }
  });

  it('forwards MatcherFunction, matcher/selector options, configure({ testIdAttribute }), and strict multi-match errors', async () => {
    const portal = document.createElement('div');
    portal.className = 'test-portal';
    portal.innerHTML = `
      <div data-test="portal-split"><span>Portal</span> <em>Ready</em></div>
      <span class="portal-tag">Action</span>
      <button type="button" class="portal-btn">Action</button>
      <p>Dup Item</p>
      <p>Dup Item</p>
    `;
    document.body.appendChild(portal);

    // MatcherFunction split-node matching via screen
    expect(
      screen.getByText(
        (_content, el) =>
          el?.tagName === 'DIV' &&
          (el.textContent ?? '').replace(/\s+/g, ' ').trim() === 'Portal Ready',
      ),
    ).toBe(portal.querySelector('[data-test="portal-split"]'));

    // exact: false and selector options via screen
    expect(screen.getByText('action', { exact: false, selector: 'button' }).tagName).toBe('BUTTON');
    expect(
      (await screen.findByText('action', { exact: false, selector: 'span' }, { timeout: 200 }))
        .tagName,
    ).toBe('SPAN');

    // configure({ testIdAttribute }) via screen
    configure({ testIdAttribute: 'data-test' });
    expect(screen.getByTestId('portal-split').tagName).toBe('DIV');

    // Strict multi-match errors via screen
    expect(() => screen.queryByText('Dup Item')).toThrow(
      /Found multiple elements with text: Dup Item/,
    );
    expect(() => screen.getByText('Dup Item')).toThrow(
      /Found multiple elements with text: Dup Item/,
    );
    await expect(screen.findByText('Dup Item', { timeout: 30, interval: 10 })).rejects.toThrow(
      /Found multiple elements with text: Dup Item/,
    );
  });

  it('reuses cached BoundQueries per document.body and isolates queries when document.body is replaced', () => {
    const firstBodyItem = document.createElement('div');
    firstBodyItem.className = 'test-portal';
    firstBodyItem.textContent = 'Body One Item';
    document.body.appendChild(firstBodyItem);

    expect(screen.getByText('Body One Item')).toBe(firstBodyItem);

    const alternateBody = document.createElement('body');
    alternateBody.innerHTML = '<div data-testid="alt-body-item">Body Two Item</div>';

    const bodyDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'body');
    Object.defineProperty(document, 'body', {
      configurable: true,
      get: () => alternateBody,
    });

    try {
      expect(screen.queryByText('Body One Item')).toBeNull();
      expect(screen.getByText('Body Two Item').getAttribute('data-testid')).toBe('alt-body-item');

      // Mutations and config updates on the cached body are observed immediately
      const added = document.createElement('span');
      added.setAttribute('data-custom-id', 'dynamic-alt');
      added.textContent = 'Dynamic Alt';
      alternateBody.appendChild(added);
      configure({ testIdAttribute: 'data-custom-id' });
      expect(screen.getByTestId('dynamic-alt')).toBe(added);
    } finally {
      if (bodyDescriptor) {
        Object.defineProperty(document, 'body', bodyDescriptor);
      } else {
        delete (document as unknown as { body?: unknown }).body;
      }
    }

    // Original document.body queries remain intact
    expect(screen.getByText('Body One Item')).toBe(firstBodyItem);
    expect(screen.queryByText('Body Two Item')).toBeNull();
  });
});
