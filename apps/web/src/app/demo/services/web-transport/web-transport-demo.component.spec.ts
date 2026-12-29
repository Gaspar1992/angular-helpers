import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebTransportDemoComponent } from './web-transport-demo.component';

describe('WebTransportDemoComponent', () => {
  const originalWebTransport = (globalThis as { WebTransport?: unknown }).WebTransport;

  afterEach(() => {
    if (originalWebTransport) {
      (globalThis as { WebTransport?: unknown }).WebTransport = originalWebTransport;
    } else {
      delete (globalThis as { WebTransport?: unknown }).WebTransport;
    }
  });

  it('loads in closed state without error and recovers on disconnect, reset, and retry', async () => {
    let attempt = 0;
    const ctorSpy = vi.fn();
    const closeSpy = vi.fn();

    class MockWebTransport {
      ready: Promise<void>;
      closed = new Promise<void>(() => {});
      close = closeSpy;

      constructor(url: string) {
        ctorSpy(url);
        attempt += 1;
        this.ready =
          attempt === 1 ? Promise.reject(new Error('QUIC handshake failed')) : Promise.resolve();
      }
    }

    (globalThis as { WebTransport?: unknown }).WebTransport = MockWebTransport;

    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(WebTransportDemoComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    // Initial idle state: closed, no error banner, Disconnect disabled
    expect(component.wt.status()).toBe('closed');
    expect(component.effectiveError()).toBeNull();
    expect(ctorSpy).not.toHaveBeenCalled();

    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
    );
    const disconnectBtn = buttons.find((b) => b.textContent?.trim() === 'Disconnect');
    expect(disconnectBtn?.disabled).toBe(true);

    // Connect triggers first attempt which fails
    component.inputUrl.set('  https://echo.webtransport.day  ');
    component.connect();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(ctorSpy).toHaveBeenCalledTimes(1);
    expect(ctorSpy).toHaveBeenLastCalledWith('https://echo.webtransport.day');
    expect(component.wt.status()).toBe('error');
    expect(component.effectiveError()?.title).toBe('WebTransport connection error');

    // Retry reattempts the same URL via resource.reload() and succeeds
    component.retry();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(ctorSpy).toHaveBeenCalledTimes(2);
    expect(component.wt.status()).toBe('connected');
    expect(component.effectiveError()).toBeNull();

    // Disconnect closes transport immediately and returns to closed
    component.disconnect();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(closeSpy).toHaveBeenCalled();
    expect(component.activeUrl()).toBe('');
    expect(component.wt.status()).toBe('closed');
  });

  it('clears activeUrl and returns to closed on resetError()', async () => {
    class FailingWebTransport {
      ready = Promise.reject(new Error('QUIC handshake failed'));
      closed = new Promise<void>(() => {});
      close = vi.fn();
    }

    (globalThis as { WebTransport?: unknown }).WebTransport = FailingWebTransport;

    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(WebTransportDemoComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    component.connect();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(component.wt.status()).toBe('error');

    component.resetError();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    expect(component.activeUrl()).toBe('');
    expect(component.wt.status()).toBe('closed');
    expect(component.effectiveError()).toBeNull();
  });
});
