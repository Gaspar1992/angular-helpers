import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { within } from './queries';
import { render } from './render';
import { waitFor, waitForElementToBeRemoved } from './wait-for';

@Component({
  selector: 'ah-test-async-status',
  template: `
    @if (loading()) {
      <p data-testid="loading">Loading...</p>
    } @else {
      <p data-testid="ready">{{ message() }}</p>
    }
  `,
})
class AsyncStatusComponent {
  readonly loading = signal(true);
  readonly message = signal('Initial');

  finishLater(text = 'Loaded', delayMs = 20): void {
    setTimeout(() => {
      this.message.set(text);
      this.loading.set(false);
    }, delayMs);
  }
}

@Component({
  selector: 'ah-test-async-queries',
  template: `
    <div data-testid="scope">
      @if (ready()) {
        <p data-testid="item-1">Async Item 1</p>
        <p data-testid="item-2">Async Item 2</p>
        <button type="button">Save Item 1</button>
        <button type="button">Save Item 2</button>
        <label for="email-1">Email 1</label>
        <input id="email-1" type="email" placeholder="Enter email 1" />
        <label for="email-2">Email 2</label>
        <input id="email-2" type="email" placeholder="Enter email 2" />
      }
    </div>
  `,
})
class AsyncQueriesComponent {
  readonly ready = signal(false);

  revealAfter(delayMs: number): void {
    setTimeout(() => {
      this.ready.set(true);
    }, delayMs);
  }
}

describe('waitFor and waitForElementToBeRemoved', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('resolves async signal updates in zoneless components via waitFor', async () => {
    const result = await render(AsyncStatusComponent);

    expect(result.queryByTestId('ready')).toBeNull();
    result.component.finishLater('Zoneless Loaded', 20);

    const readyEl = await waitFor(() => result.getByTestId('ready'), {
      timeout: 500,
      interval: 10,
    });

    expect(readyEl.textContent).toContain('Zoneless Loaded');
  });

  it('resolves async updates in default zoneless TestBed configuration', async () => {
    const result = await render(AsyncStatusComponent);
    result.component.finishLater('Standard Loaded', 20);

    await waitFor(
      () => {
        expect(result.getByText('Standard Loaded')).toBeTruthy();
      },
      { timeout: 500, interval: 10 },
    );
  });

  it('rethrows the last error when waitFor times out', async () => {
    await expect(
      waitFor(
        () => {
          throw new Error('Still not ready');
        },
        { timeout: 40, interval: 10 },
      ),
    ).rejects.toThrow('Still not ready');
  });

  it('waits for an element to be removed when given a queryBy* callback', async () => {
    const result = await render(AsyncStatusComponent);

    result.component.finishLater('Done', 20);

    await waitForElementToBeRemoved(() => result.queryByTestId('loading'), {
      timeout: 500,
      interval: 10,
    });

    expect(result.queryByTestId('loading')).toBeNull();
    expect(result.getByTestId('ready').textContent).toContain('Done');
  });

  it('waits for an element to be removed when given a throwing getBy* callback', async () => {
    const result = await render(AsyncStatusComponent);

    result.component.finishLater('Done', 20);

    await waitForElementToBeRemoved(() => result.getByText('Loading...'), {
      timeout: 500,
      interval: 10,
    });

    expect(result.queryByText('Loading...')).toBeNull();
  });

  it('waits for a direct HTMLElement reference to be disconnected', async () => {
    const result = await render(AsyncStatusComponent);

    const loadingEl = result.getByTestId('loading');
    result.component.finishLater('Done', 20);

    await waitForElementToBeRemoved(loadingEl, {
      timeout: 500,
      interval: 10,
    });

    expect(loadingEl.isConnected).toBe(false);
  });

  it('throws immediately if the element is already removed', async () => {
    const result = await render(AsyncStatusComponent);

    await expect(
      waitForElementToBeRemoved(() => result.queryByTestId('non-existent')),
    ).rejects.toThrow(/already removed/);

    await expect(
      waitForElementToBeRemoved(() => result.getByTestId('non-existent')),
    ).rejects.toThrow(/already removed/);

    await expect(waitForElementToBeRemoved(null)).rejects.toThrow(/already removed/);
  });

  it('rejects when element is not removed before timeout', async () => {
    const result = await render(AsyncStatusComponent);

    await expect(
      waitForElementToBeRemoved(() => result.queryByTestId('loading'), {
        timeout: 40,
        interval: 10,
      }),
    ).rejects.toThrow(/Timed out waiting for element to be removed/);
  });

  describe('real-timer MutationObserver and WaitForOptions', () => {
    it('resolves on DOM mutation without waiting for the full polling interval and disconnects observer', async () => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect');
      const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');

      try {
        setTimeout(() => {
          const span = document.createElement('span');
          span.textContent = 'Mutated';
          container.appendChild(span);
        }, 10);

        const start = performance.now();
        const found = await waitFor(
          () => {
            const el = container.querySelector('span');
            if (!el) {
              throw new Error('Not mutated yet');
            }
            return el;
          },
          {
            container,
            interval: 600,
            timeout: 2000,
            mutationObserverOptions: { childList: true, subtree: true },
          },
        );
        const elapsed = performance.now() - start;

        expect(found.textContent).toBe('Mutated');
        expect(elapsed).toBeLessThan(300);
        expect(observeSpy).toHaveBeenCalledWith(container, { childList: true, subtree: true });
        expect(disconnectSpy).toHaveBeenCalled();
      } finally {
        observeSpy.mockRestore();
        disconnectSpy.mockRestore();
        container.remove();
      }
    });

    it('invokes onTimeout and disconnects MutationObserver when real-timer waitFor rejects', async () => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect');

      try {
        await expect(
          waitFor(
            () => {
              throw new Error('Original failure');
            },
            {
              container,
              timeout: 30,
              interval: 15,
              onTimeout: (err) =>
                new Error(`Custom timeout: ${err instanceof Error ? err.message : String(err)}`),
            },
          ),
        ).rejects.toThrow('Custom timeout: Original failure');

        expect(disconnectSpy).toHaveBeenCalled();
      } finally {
        disconnectSpy.mockRestore();
        container.remove();
      }
    });
  });

  describe('fake timers (vi.useFakeTimers)', () => {
    it('resolves waitFor when a component schedules a setTimeout update', async () => {
      vi.useFakeTimers();
      const result = await render(AsyncStatusComponent);

      result.component.finishLater('Fake Timer Loaded', 250);

      const readyEl = await waitFor(() => result.getByTestId('ready'), {
        timeout: 1000,
        interval: 50,
      });

      expect(readyEl.textContent).toContain('Fake Timer Loaded');
    });

    it('rejects with the last error or onTimeout error once simulated time exceeds timeout', async () => {
      vi.useFakeTimers();
      const result = await render(AsyncStatusComponent);

      result.component.finishLater('Too Late', 500);

      await expect(
        waitFor(() => result.getByTestId('ready'), {
          timeout: 200,
          interval: 50,
        }),
      ).rejects.toThrow(/Unable to find element with data-testid: ready/);

      await expect(
        waitFor(
          () => {
            throw new Error('Never ready');
          },
          {
            timeout: 150,
            interval: 50,
            onTimeout: (err) =>
              new Error(`Fake timeout: ${err instanceof Error ? err.message : String(err)}`),
          },
        ),
      ).rejects.toThrow('Fake timeout: Never ready');
    });

    it('advances in bounded interval steps and does not infinite-loop with repeating setInterval', async () => {
      vi.useFakeTimers();
      let ticks = 0;
      const intervalId = setInterval(() => {
        ticks += 1;
      }, 25);

      try {
        await expect(
          waitFor(
            () => {
              throw new Error('Always failing');
            },
            { timeout: 100, interval: 25 },
          ),
        ).rejects.toThrow('Always failing');

        expect(ticks).toBe(4);
      } finally {
        clearInterval(intervalId);
      }
    });

    it('resolves waitForElementToBeRemoved for query callbacks, throwing callbacks, and HTMLElement refs under fake timers', async () => {
      vi.useFakeTimers();

      // 1. queryBy* callback
      const first = await render(AsyncStatusComponent);
      first.component.finishLater('Done 1', 150);
      await waitForElementToBeRemoved(() => first.queryByTestId('loading'), {
        timeout: 500,
        interval: 50,
      });
      expect(first.queryByTestId('loading')).toBeNull();
      TestBed.resetTestingModule();

      // 2. throwing getBy* callback
      const second = await render(AsyncStatusComponent);
      second.component.finishLater('Done 2', 150);
      await waitForElementToBeRemoved(() => second.getByText('Loading...'), {
        timeout: 500,
        interval: 50,
      });
      expect(second.queryByText('Loading...')).toBeNull();
      TestBed.resetTestingModule();

      // 3. direct HTMLElement reference
      const third = await render(AsyncStatusComponent);
      const loadingEl = third.getByTestId('loading');
      third.component.finishLater('Done 3', 150);
      await waitForElementToBeRemoved(loadingEl, {
        timeout: 500,
        interval: 50,
      });
      expect(loadingEl.isConnected).toBe(false);
    });

    it('rejects waitForElementToBeRemoved cleanly after simulated timeout under fake timers', async () => {
      vi.useFakeTimers();
      const result = await render(AsyncStatusComponent);

      await expect(
        waitForElementToBeRemoved(() => result.queryByTestId('loading'), {
          timeout: 150,
          interval: 50,
        }),
      ).rejects.toThrow(/Timed out waiting for element to be removed/);
    });

    it('resolves all 10 findBy* and findAllBy* queries in RenderResult and within() under fake timers', async () => {
      vi.useFakeTimers();
      const result = await render(AsyncQueriesComponent);
      const scoped = within(result.getByTestId('scope'));

      result.component.revealAfter(150);

      // RenderResult findBy* / findAllBy* (all 10)
      expect((await result.findByText('Async Item 1')).textContent).toContain('Async Item 1');
      expect(await result.findAllByText(/^Async Item/)).toHaveLength(2);
      expect(await result.findByRole('button', { name: 'Save Item 1' })).toBeTruthy();
      expect(await result.findAllByRole('button', { name: /^Save Item/ })).toHaveLength(2);
      expect(await result.findByLabelText('Email 1')).toBeTruthy();
      expect(await result.findAllByLabelText(/^Email/)).toHaveLength(2);
      expect(await result.findByTestId('item-1')).toBeTruthy();
      expect(await result.findAllByTestId(/^item-/)).toHaveLength(2);
      expect(await result.findByPlaceholderText('Enter email 1')).toBeTruthy();
      expect(await result.findAllByPlaceholderText(/^Enter email/)).toHaveLength(2);

      // within() findBy* / findAllBy* (all 10) on a fresh delayed component
      TestBed.resetTestingModule();
      const second = await render(AsyncQueriesComponent);
      const secondScoped = within(second.getByTestId('scope'));
      second.component.revealAfter(150);

      expect((await secondScoped.findByText('Async Item 1')).textContent).toContain('Async Item 1');
      expect(await secondScoped.findAllByText(/^Async Item/)).toHaveLength(2);
      expect(await secondScoped.findByRole('button', { name: 'Save Item 1' })).toBeTruthy();
      expect(await secondScoped.findAllByRole('button', { name: /^Save Item/ })).toHaveLength(2);
      expect(await secondScoped.findByLabelText('Email 1')).toBeTruthy();
      expect(await secondScoped.findAllByLabelText(/^Email/)).toHaveLength(2);
      expect(await secondScoped.findByTestId('item-1')).toBeTruthy();
      expect(await secondScoped.findAllByTestId(/^item-/)).toHaveLength(2);
      expect(await secondScoped.findByPlaceholderText('Enter email 1')).toBeTruthy();
      expect(await secondScoped.findAllByPlaceholderText(/^Enter email/)).toHaveLength(2);
      expect(scoped).toBeTruthy();
    });

    it('detects Sinon-style setTimeout.clock and Jest legacy/modern fake timers without global vi', async () => {
      const originalVi = (globalThis as Record<string, unknown>)['vi'];
      const originalJest = (globalThis as Record<string, unknown>)['jest'];
      const originalSetTimeout = globalThis.setTimeout;

      try {
        // 1. Sinon-style setTimeout.clock without global vi/jest
        (globalThis as Record<string, unknown>)['vi'] = undefined;
        (globalThis as Record<string, unknown>)['jest'] = undefined;

        let sinonReady = false;
        const sinonTick = vi.fn(() => {
          sinonReady = true;
        });
        const sinonSetTimeout = Object.assign(
          (...args: Parameters<typeof setTimeout>) => originalSetTimeout(...args),
          {
            clock: { tick: sinonTick },
          },
        );
        (globalThis as Record<string, unknown>)['setTimeout'] = sinonSetTimeout;

        const sinonResult = await waitFor(
          () => {
            if (!sinonReady) throw new Error('waiting for sinon');
            return 'sinon-ok';
          },
          { timeout: 100, interval: 25 },
        );
        expect(sinonResult).toBe('sinon-ok');
        expect(sinonTick).toHaveBeenCalledWith(25);

        // 2. Legacy Jest (_isMockFunction)
        let legacyJestReady = false;
        const legacyAdvance = vi.fn(() => {
          legacyJestReady = true;
        });
        (globalThis as Record<string, unknown>)['jest'] = {
          advanceTimersByTime: legacyAdvance,
        };
        const legacySetTimeout = Object.assign(
          (...args: Parameters<typeof setTimeout>) => originalSetTimeout(...args),
          {
            _isMockFunction: true,
          },
        );
        (globalThis as Record<string, unknown>)['setTimeout'] = legacySetTimeout;

        const legacyResult = await waitFor(
          () => {
            if (!legacyJestReady) throw new Error('waiting for legacy jest');
            return 'legacy-jest-ok';
          },
          { timeout: 100, interval: 20 },
        );
        expect(legacyResult).toBe('legacy-jest-ok');
        expect(legacyAdvance).toHaveBeenCalledWith(20);

        // 3. Modern Jest (hasOwnProperty('clock'))
        let modernJestReady = false;
        const modernAdvanceAsync = vi.fn(async () => {
          modernJestReady = true;
        });
        (globalThis as Record<string, unknown>)['jest'] = {
          advanceTimersByTimeAsync: modernAdvanceAsync,
        };
        const modernSetTimeout = Object.assign(
          (...args: Parameters<typeof setTimeout>) => originalSetTimeout(...args),
          {
            clock: {},
          },
        );
        (globalThis as Record<string, unknown>)['setTimeout'] = modernSetTimeout;

        const modernResult = await waitFor(
          () => {
            if (!modernJestReady) throw new Error('waiting for modern jest');
            return 'modern-jest-ok';
          },
          { timeout: 100, interval: 30 },
        );
        expect(modernResult).toBe('modern-jest-ok');
        expect(modernAdvanceAsync).toHaveBeenCalledWith(30);
      } finally {
        (globalThis as Record<string, unknown>)['setTimeout'] = originalSetTimeout;
        (globalThis as Record<string, unknown>)['vi'] = originalVi;
        (globalThis as Record<string, unknown>)['jest'] = originalJest;
      }
    });
  });
});
