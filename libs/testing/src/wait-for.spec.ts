import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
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

describe('waitFor and waitForElementToBeRemoved', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('resolves async signal updates in zoneless components via waitFor', async () => {
    const result = await render(AsyncStatusComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    expect(result.queryByTestId('ready')).toBeNull();
    result.component.finishLater('Zoneless Loaded', 20);

    const readyEl = await waitFor(() => result.getByTestId('ready'), {
      timeout: 500,
      interval: 10,
    });

    expect(readyEl.textContent).toContain('Zoneless Loaded');
  });

  it('resolves async updates in default (non-zoneless) TestBed configuration', async () => {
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
    const result = await render(AsyncStatusComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    result.component.finishLater('Done', 20);

    await waitForElementToBeRemoved(() => result.queryByTestId('loading'), {
      timeout: 500,
      interval: 10,
    });

    expect(result.queryByTestId('loading')).toBeNull();
    expect(result.getByTestId('ready').textContent).toContain('Done');
  });

  it('waits for an element to be removed when given a throwing getBy* callback', async () => {
    const result = await render(AsyncStatusComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    result.component.finishLater('Done', 20);

    await waitForElementToBeRemoved(() => result.getByText('Loading...'), {
      timeout: 500,
      interval: 10,
    });

    expect(result.queryByText('Loading...')).toBeNull();
  });

  it('waits for a direct HTMLElement reference to be disconnected', async () => {
    const result = await render(AsyncStatusComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    const loadingEl = result.getByTestId('loading');
    result.component.finishLater('Done', 20);

    await waitForElementToBeRemoved(loadingEl, {
      timeout: 500,
      interval: 10,
    });

    expect(loadingEl.isConnected).toBe(false);
  });

  it('throws immediately if the element is already removed', async () => {
    const result = await render(AsyncStatusComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    await expect(
      waitForElementToBeRemoved(() => result.queryByTestId('non-existent')),
    ).rejects.toThrow(/already removed/);

    await expect(
      waitForElementToBeRemoved(() => result.getByTestId('non-existent')),
    ).rejects.toThrow(/already removed/);

    await expect(waitForElementToBeRemoved(null)).rejects.toThrow(/already removed/);
  });

  it('rejects when element is not removed before timeout', async () => {
    const result = await render(AsyncStatusComponent, {
      providers: [provideZonelessChangeDetection()],
    });

    await expect(
      waitForElementToBeRemoved(() => result.queryByTestId('loading'), {
        timeout: 40,
        interval: 10,
      }),
    ).rejects.toThrow(/Timed out waiting for element to be removed/);
  });
});
