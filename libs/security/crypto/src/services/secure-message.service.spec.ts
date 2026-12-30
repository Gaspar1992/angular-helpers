import '@angular/compiler';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT, NgZone, PLATFORM_ID } from '@angular/core';
import { SecureMessageService, SecureMessageConfig, SecureMessage } from './secure-message.service';
import { WebCryptoService } from './web-crypto.service';

// Mock window with addEventListener/removeEventListener/postMessage + crypto.randomUUID
function makeMockDocument() {
  const mockWin = {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    postMessage: vi.fn(),
    crypto: { randomUUID: vi.fn().mockReturnValue('test-nonce-uuid') },
  };
  return {
    defaultView: mockWin,
    _win: mockWin,
  };
}

import { webcrypto } from 'node:crypto';

describe('SecureMessageService', () => {
  beforeAll(() => {
    vi.stubGlobal('crypto', webcrypto);
  });
  let service: SecureMessageService;
  let cryptoSpy: {
    generateHmacKey: ReturnType<typeof vi.fn>;
    sign: ReturnType<typeof vi.fn>;
    verify: ReturnType<typeof vi.fn>;
  };
  let mockDoc: ReturnType<typeof makeMockDocument>;
  let fakeKey: CryptoKey;

  beforeEach(async () => {
    fakeKey = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, true, [
      'sign',
      'verify',
    ]);

    cryptoSpy = {
      generateHmacKey: vi.fn().mockResolvedValue(fakeKey),
      sign: vi.fn().mockResolvedValue('mock-signature'),
      verify: vi.fn().mockResolvedValue(true),
    };

    mockDoc = makeMockDocument();

    TestBed.configureTestingModule({
      providers: [
        SecureMessageService,
        { provide: WebCryptoService, useValue: cryptoSpy },
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    service = TestBed.inject(SecureMessageService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  // ─── 4.1 configure ────────────────────────────────────────────────────────
  it('should register window listener after configure()', () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);
    expect(mockDoc._win.addEventListener).toHaveBeenCalledWith('message', expect.any(Function));
  });

  // ─── 4.2 generateChannelKey ───────────────────────────────────────────────
  it('should return a CryptoKey from generateChannelKey()', async () => {
    const key = await service.generateChannelKey();
    expect(key).toBe(fakeKey);
    expect(cryptoSpy.generateHmacKey).toHaveBeenCalledWith('HMAC-SHA-256');
  });

  // ─── 4.3 send — builds signed envelope ───────────────────────────────────
  it('should call postMessage with a signed envelope on send()', async () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const targetWindow = { postMessage: vi.fn() } as unknown as Window;
    await service.send(targetWindow, { msg: 'hello' }, 'https://trusted.com');

    expect(cryptoSpy.sign).toHaveBeenCalled();
    expect(targetWindow.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        __signed: true,
        payload: { msg: 'hello' },
        signature: 'mock-signature',
      }),
      'https://trusted.com',
    );
  });

  // ─── 4.4 send with '*' origin rejects ────────────────────────────────────
  it('should throw and NOT call postMessage when targetOrigin is "*"', async () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const targetWindow = { postMessage: vi.fn() } as unknown as Window;
    await expect(service.send(targetWindow, {}, '*')).rejects.toThrow();
    expect(targetWindow.postMessage).not.toHaveBeenCalled();
  });

  // ─── 4.5 valid message emits + updates lastMessage ────────────────────────
  it('should emit on messages$() and update lastMessage() for a valid message', async () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as any
    )?.[1];
    expect(handler).toBeTruthy();

    let received: SecureMessage | undefined;
    service.messages$<{ text: string }>().subscribe((m) => (received = m));

    await handler({
      origin: 'https://trusted.com',
      data: {
        __signed: true,
        payload: { text: 'ok' },
        timestamp: Date.now(),
        nonce: 'abc',
        signature: 'mock-signature',
      },
    } as MessageEvent);

    expect(received).toMatchObject({ data: { text: 'ok' }, origin: 'https://trusted.com' });
    expect(service.lastMessage()()).toMatchObject({ data: { text: 'ok' } });
  });

  // ─── 4.6 non-whitelisted origin discarded ────────────────────────────────
  it('should discard messages from non-whitelisted origins', async () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as any
    )?.[1];
    await handler({ origin: 'https://evil.com', data: { __signed: true } } as MessageEvent);

    expect(service.lastMessage()()).toBeNull();
    expect(cryptoSpy.verify).not.toHaveBeenCalled();
  });

  // ─── 4.7 invalid signature discarded ─────────────────────────────────────
  it('should discard messages with invalid signature', async () => {
    cryptoSpy.verify.mockResolvedValue(false);
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as any
    )?.[1];
    await handler({
      origin: 'https://trusted.com',
      data: { __signed: true, payload: {}, timestamp: Date.now(), nonce: 'x', signature: 'bad' },
    } as MessageEvent);

    expect(service.lastMessage()()).toBeNull();
  });

  // ─── 4.8 replay attack (timestamp > 30s) discarded ───────────────────────
  it('should discard messages with timestamp older than 30 seconds', async () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as any
    )?.[1];
    const staleTimestamp = Date.now() - 31_000;
    await handler({
      origin: 'https://trusted.com',
      data: {
        __signed: true,
        payload: {},
        timestamp: staleTimestamp,
        nonce: 'x',
        signature: 'mock-signature',
      },
    } as MessageEvent);

    expect(service.lastMessage()()).toBeNull();
    expect(cryptoSpy.verify).not.toHaveBeenCalled();
  });

  // ─── 4.8b future timestamp & nonce replay discarded + falsy payloads allowed ──
  it('should accept valid falsy payloads (0, false, "")', async () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as any
    )?.[1];

    for (const [idx, falsyPayload] of [0, false, ''].entries()) {
      await handler({
        origin: 'https://trusted.com',
        data: {
          __signed: true,
          payload: falsyPayload,
          timestamp: Date.now(),
          nonce: `falsy-nonce-${idx}`,
          signature: 'mock-signature',
        },
      } as MessageEvent);

      expect(service.lastMessage()()?.data).toBe(falsyPayload);
    }
  });

  it('should discard messages with future timestamps beyond allowed skew or duplicate nonces', async () => {
    const config: SecureMessageConfig = {
      allowedOrigins: ['https://trusted.com'],
      signingKey: fakeKey,
    };
    service.configure(config);

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as any
    )?.[1];

    // Future timestamp (> 5s ahead)
    await handler({
      origin: 'https://trusted.com',
      data: {
        __signed: true,
        payload: { future: true },
        timestamp: Date.now() + 60_000,
        nonce: 'future-nonce',
        signature: 'mock-signature',
      },
    } as MessageEvent);

    expect(service.lastMessage()()).toBeNull();

    // First message with nonce-1 succeeds
    const validEnvelope = {
      __signed: true,
      payload: { seq: 1 },
      timestamp: Date.now(),
      nonce: 'nonce-1',
      signature: 'mock-signature',
    };
    await handler({
      origin: 'https://trusted.com',
      data: validEnvelope,
    } as MessageEvent);
    expect(service.lastMessage()()?.data).toEqual({ seq: 1 });

    // Replayed message with same nonce-1 is rejected
    await handler({
      origin: 'https://trusted.com',
      data: { ...validEnvelope, payload: { seq: 2 } },
    } as MessageEvent);
    expect(service.lastMessage()()?.data).toEqual({ seq: 1 });
  });

  // ─── 4.8c future-skewed envelope replay & expiry boundary pruning ─────────
  it('should reject replay of a future-skewed signed envelope after receipt + 30s while within timestamp + 30s', async () => {
    TestBed.resetTestingModule();
    const realDoc = makeMockDocument();

    TestBed.configureTestingModule({
      providers: [
        SecureMessageService,
        WebCryptoService,
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: realDoc },
      ],
    });

    const originalSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    const realCrypto = TestBed.inject(WebCryptoService);
    const verifySpy = vi.spyOn(realCrypto, 'verify');
    const realService = TestBed.inject(SecureMessageService);
    const allowedOrigin = 'https://trusted.com';

    const received: SecureMessage[] = [];
    realService.messages$().subscribe((m) => received.push(m));

    let capturedEnvelope: unknown;
    const targetWindow = {
      postMessage: vi.fn((envelope: unknown) => {
        capturedEnvelope = envelope;
      }),
    } as unknown as Window;

    const baseTime = 1_700_000_000_000;
    let currentTime = baseTime + 4_500;
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

    try {
      const channelKey = await realService.generateChannelKey();
      realService.configure({ allowedOrigins: [allowedOrigin], signingKey: channelKey });

      const registeredHandler = (
        realDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
          | [string, (event: MessageEvent) => void]
          | undefined
      )?.[1];
      expect(registeredHandler).toBeTruthy();

      await realService.send(targetWindow, { marker: 'replay-check-1' }, allowedOrigin);
      expect(capturedEnvelope).toBeDefined();

      // Initial delivery at t = baseTime (envelope timestamp is +4,500 ms ahead, within MAX_FUTURE_SKEW_MS)
      currentTime = baseTime;
      registeredHandler!({ origin: allowedOrigin, data: capturedEnvelope } as MessageEvent);
      await vi.waitFor(() => {
        expect(received).toHaveLength(1);
      });

      // Replay at t = baseTime + 31,000 ms (past receipt + 30s, still within envelope.timestamp + 30s)
      currentTime = baseTime + 31_000;
      registeredHandler!({ origin: allowedOrigin, data: capturedEnvelope } as MessageEvent);
      await Promise.all(verifySpy.mock.results.map((r) => r.value));
      await Promise.resolve();
      expect(received).toHaveLength(1);
      expect(verifySpy).toHaveBeenCalledTimes(1);

      // Replay at exact expiry boundary t = baseTime + 34,500 ms (timestamp + REPLAY_WINDOW_MS)
      currentTime = baseTime + 34_500;
      registeredHandler!({ origin: allowedOrigin, data: capturedEnvelope } as MessageEvent);
      await Promise.all(verifySpy.mock.results.map((r) => r.value));
      await Promise.resolve();
      expect(received).toHaveLength(1);
      expect(verifySpy).toHaveBeenCalledTimes(1);
    } finally {
      dateNowSpy.mockRestore();
      verifySpy.mockRestore();
      if (originalSecureContext) {
        Object.defineProperty(window, 'isSecureContext', originalSecureContext);
      } else {
        delete (window as Partial<Window>).isSecureContext;
      }
    }
  });

  it('should prune future-skewed nonces once now exceeds timestamp + REPLAY_WINDOW_MS', async () => {
    const allowedOrigin = 'https://trusted.com';
    service.configure({
      allowedOrigins: [allowedOrigin],
      signingKey: fakeKey,
    });

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
        | [string, (event: MessageEvent) => Promise<void> | void]
        | undefined
    )?.[1];
    expect(handler).toBeTruthy();

    const baseTime = 1_700_000_000_000;
    let currentTime = baseTime;
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

    try {
      // Deliver message with timestamp = baseTime + 4,500 at t = baseTime
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { seq: 1 },
          timestamp: baseTime + 4_500,
          nonce: 'future-skewed-nonce',
          signature: 'mock-signature',
        },
      } as MessageEvent);

      const seenNonces = (service as unknown as { seenNonces: Map<string, number> }).seenNonces;
      expect(seenNonces.has('future-skewed-nonce')).toBe(true);

      // At exact boundary t = baseTime + 34,500 (now === timestamp + REPLAY_WINDOW_MS), nonce must still be retained
      currentTime = baseTime + 34_500;
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { seq: 2 },
          timestamp: currentTime,
          nonce: 'trigger-at-boundary',
          signature: 'mock-signature',
        },
      } as MessageEvent);
      expect(seenNonces.has('future-skewed-nonce')).toBe(true);

      // At t = baseTime + 34,501 (now > timestamp + REPLAY_WINDOW_MS), nonce must be pruned
      currentTime = baseTime + 34_501;
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { seq: 3 },
          timestamp: currentTime,
          nonce: 'trigger-after-expiry',
          signature: 'mock-signature',
        },
      } as MessageEvent);
      expect(seenNonces.has('future-skewed-nonce')).toBe(false);
      expect(seenNonces.has('trigger-after-expiry')).toBe(true);
    } finally {
      dateNowSpy.mockRestore();
    }
  });

  // ─── 4.8d min-heap out-of-order expiry, reused nonce, & post-HMAC pruning ─
  it('should prune out-of-order clock-skewed nonces in exact expiry order via min-heap', async () => {
    const allowedOrigin = 'https://trusted.com';
    service.configure({
      allowedOrigins: [allowedOrigin],
      signingKey: fakeKey,
    });

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
        | [string, (event: MessageEvent) => Promise<void> | void]
        | undefined
    )?.[1];
    expect(handler).toBeTruthy();

    const baseTime = 1_700_000_000_000;
    let currentTime = baseTime;
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

    try {
      // Deliver messages with non-monotonic expiresAt values:
      // 1. future-skewed (+4,500 ms) -> expiresAt = baseTime + 34,500
      // 2. past-timestamp (-5,000 ms) -> expiresAt = baseTime + 25,000
      // 3. zero-skew (0 ms) -> expiresAt = baseTime + 30,000
      // 4. slightly-future (+1,000 ms) -> expiresAt = baseTime + 31,000
      const envelopes = [
        { nonce: 'n-future-4500', timestamp: baseTime + 4_500 },
        { nonce: 'n-past-5000', timestamp: baseTime - 5_000 },
        { nonce: 'n-zero-skew', timestamp: baseTime },
        { nonce: 'n-future-1000', timestamp: baseTime + 1_000 },
      ];

      for (const [idx, env] of envelopes.entries()) {
        await handler!({
          origin: allowedOrigin,
          data: {
            __signed: true,
            payload: { seq: idx },
            timestamp: env.timestamp,
            nonce: env.nonce,
            signature: 'mock-signature',
          },
        } as MessageEvent);
      }

      const seenNonces = (service as unknown as { seenNonces: Map<string, number> }).seenNonces;
      expect(seenNonces.size).toBe(4);

      // At baseTime + 25,001: only n-past-5000 is expired
      currentTime = baseTime + 25_001;
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { seq: 10 },
          timestamp: currentTime,
          nonce: 'trigger-1',
          signature: 'mock-signature',
        },
      } as MessageEvent);
      expect(seenNonces.has('n-past-5000')).toBe(false);
      expect(seenNonces.has('n-zero-skew')).toBe(true);
      expect(seenNonces.has('n-future-1000')).toBe(true);
      expect(seenNonces.has('n-future-4500')).toBe(true);

      // At baseTime + 31,001: n-zero-skew and n-future-1000 expire, n-future-4500 remains
      currentTime = baseTime + 31_001;
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { seq: 11 },
          timestamp: currentTime,
          nonce: 'trigger-2',
          signature: 'mock-signature',
        },
      } as MessageEvent);
      expect(seenNonces.has('n-zero-skew')).toBe(false);
      expect(seenNonces.has('n-future-1000')).toBe(false);
      expect(seenNonces.has('n-future-4500')).toBe(true);

      // At baseTime + 34,501: n-future-4500 expires
      currentTime = baseTime + 34_501;
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { seq: 12 },
          timestamp: currentTime,
          nonce: 'trigger-3',
          signature: 'mock-signature',
        },
      } as MessageEvent);
      expect(seenNonces.has('n-future-4500')).toBe(false);
      expect(seenNonces.has('trigger-3')).toBe(true);
    } finally {
      dateNowSpy.mockRestore();
    }
  });

  it('should not delete a newer entry when popping a stale heap entry for a reused nonce', async () => {
    const allowedOrigin = 'https://trusted.com';
    service.configure({
      allowedOrigins: [allowedOrigin],
      signingKey: fakeKey,
    });

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
        | [string, (event: MessageEvent) => Promise<void> | void]
        | undefined
    )?.[1];
    expect(handler).toBeTruthy();

    const baseTime = 1_700_000_000_000;
    let currentTime = baseTime;
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

    try {
      // Accept nonce at t = baseTime (expiresAt = baseTime + 30,000)
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { attempt: 1 },
          timestamp: baseTime,
          nonce: 'reusable-nonce',
          signature: 'mock-signature',
        },
      } as MessageEvent);

      // Advance past expiry and reuse the same nonce
      currentTime = baseTime + 30_001;
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { attempt: 2 },
          timestamp: currentTime,
          nonce: 'reusable-nonce',
          signature: 'mock-signature',
        },
      } as MessageEvent);

      const seenNonces = (service as unknown as { seenNonces: Map<string, number> }).seenNonces;
      expect(seenNonces.get('reusable-nonce')).toBe(currentTime + 30_000);
      expect(service.lastMessage()()?.data).toEqual({ attempt: 2 });

      // Simulate a stale heap entry for the same nonce with an older expiresAt and trigger pruning
      const internal = service as unknown as {
        nonceExpiryHeap: Array<{ nonce: string; expiresAt: number }>;
        pruneExpiredNonces: (now: number) => void;
      };
      internal.nonceExpiryHeap.unshift({ nonce: 'reusable-nonce', expiresAt: baseTime + 30_000 });
      internal.pruneExpiredNonces(currentTime);

      expect(seenNonces.get('reusable-nonce')).toBe(currentTime + 30_000);
    } finally {
      dateNowSpy.mockRestore();
    }
  });

  it('should not prune expired nonces when signature verification fails', async () => {
    const allowedOrigin = 'https://trusted.com';
    service.configure({
      allowedOrigins: [allowedOrigin],
      signingKey: fakeKey,
    });

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
        | [string, (event: MessageEvent) => Promise<void> | void]
        | undefined
    )?.[1];
    expect(handler).toBeTruthy();

    const baseTime = 1_700_000_000_000;
    let currentTime = baseTime;
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => currentTime);

    try {
      // Seed a valid nonce at t = baseTime
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { seq: 1 },
          timestamp: baseTime,
          nonce: 'seeded-nonce',
          signature: 'mock-signature',
        },
      } as MessageEvent);

      const seenNonces = (service as unknown as { seenNonces: Map<string, number> }).seenNonces;
      expect(seenNonces.has('seeded-nonce')).toBe(true);

      const pruneSpy = vi.spyOn(
        service as unknown as { pruneExpiredNonces: (now: number) => void },
        'pruneExpiredNonces',
      );

      // Advance past expiry and send an unverified envelope (invalid HMAC)
      currentTime = baseTime + 35_000;
      cryptoSpy.verify.mockResolvedValueOnce(false);
      await handler!({
        origin: allowedOrigin,
        data: {
          __signed: true,
          payload: { forged: true },
          timestamp: currentTime,
          nonce: 'forged-nonce',
          signature: 'invalid-signature',
        },
      } as MessageEvent);

      expect(pruneSpy).not.toHaveBeenCalled();
      expect(seenNonces.has('seeded-nonce')).toBe(true);
      expect(seenNonces.has('forged-nonce')).toBe(false);
    } finally {
      dateNowSpy.mockRestore();
    }
  });

  it('should clear both seenNonces and nonceExpiryHeap on destroy()', async () => {
    const allowedOrigin = 'https://trusted.com';
    service.configure({
      allowedOrigins: [allowedOrigin],
      signingKey: fakeKey,
    });

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
        | [string, (event: MessageEvent) => Promise<void> | void]
        | undefined
    )?.[1];
    expect(handler).toBeTruthy();

    await handler!({
      origin: allowedOrigin,
      data: {
        __signed: true,
        payload: { ok: true },
        timestamp: Date.now(),
        nonce: 'clear-me',
        signature: 'mock-signature',
      },
    } as MessageEvent);

    const internal = service as unknown as {
      seenNonces: Map<string, number>;
      nonceExpiryHeap: Array<{ nonce: string; expiresAt: number }>;
    };
    expect(internal.seenNonces.size).toBe(1);
    expect(internal.nonceExpiryHeap.length).toBe(1);

    service.destroy();
    expect(internal.seenNonces.size).toBe(0);
    expect(internal.nonceExpiryHeap.length).toBe(0);
  });

  // ─── 4.8e NgZone isolation & zoneless compatibility ──────────────────────
  it('should register window listener inside runOutsideAngular and emit verified messages inside ngZone.run', async () => {
    const ngZone = TestBed.inject(NgZone);
    const runOutsideSpy = vi.spyOn(ngZone, 'runOutsideAngular');
    const runSpy = vi.spyOn(ngZone, 'run');

    let listenerRegisteredOutside = false;
    runOutsideSpy.mockImplementation((fn) => {
      listenerRegisteredOutside = true;
      return fn();
    });

    const allowedOrigin = 'https://trusted.com';
    service.configure({
      allowedOrigins: [allowedOrigin],
      signingKey: fakeKey,
    });

    expect(runOutsideSpy).toHaveBeenCalledTimes(1);
    expect(listenerRegisteredOutside).toBe(true);
    expect(mockDoc._win.addEventListener).toHaveBeenCalledWith('message', expect.any(Function));

    const handler = (
      mockDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
        | [string, (event: MessageEvent) => Promise<void> | void]
        | undefined
    )?.[1];
    expect(handler).toBeTruthy();

    // Unrelated origin & invalid signature should NOT enter NgZone
    await handler!({ origin: 'https://untrusted.com', data: { foo: 'bar' } } as MessageEvent);
    cryptoSpy.verify.mockResolvedValueOnce(false);
    await handler!({
      origin: allowedOrigin,
      data: {
        __signed: true,
        payload: { bad: true },
        timestamp: Date.now(),
        nonce: 'bad-sig-nonce',
        signature: 'bad',
      },
    } as MessageEvent);
    expect(runSpy).not.toHaveBeenCalled();

    // Verified message enters NgZone once and updates both signal and observable
    let received: SecureMessage | undefined;
    service.messages$().subscribe((m) => (received = m));

    await handler!({
      origin: allowedOrigin,
      data: {
        __signed: true,
        payload: { zone: 'ok' },
        timestamp: Date.now(),
        nonce: 'valid-zone-nonce',
        signature: 'mock-signature',
      },
    } as MessageEvent);

    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(received).toMatchObject({ data: { zone: 'ok' }, origin: allowedOrigin });
    expect(service.lastMessage()()).toMatchObject({ data: { zone: 'ok' }, origin: allowedOrigin });
  });

  it('should work without NgZone in zoneless applications', async () => {
    TestBed.resetTestingModule();
    const zonelessDoc = makeMockDocument();
    TestBed.configureTestingModule({
      providers: [
        SecureMessageService,
        { provide: WebCryptoService, useValue: cryptoSpy },
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: zonelessDoc },
        { provide: NgZone, useValue: null },
      ],
    });

    const zonelessService = TestBed.inject(SecureMessageService);
    const allowedOrigin = 'https://trusted.com';
    zonelessService.configure({ allowedOrigins: [allowedOrigin], signingKey: fakeKey });

    const handler = (
      zonelessDoc._win.addEventListener.mock.calls.find((c: string[]) => c[0] === 'message') as
        | [string, (event: MessageEvent) => Promise<void> | void]
        | undefined
    )?.[1];
    expect(handler).toBeTruthy();

    let received: SecureMessage | undefined;
    zonelessService.messages$().subscribe((m) => (received = m));

    await handler!({
      origin: allowedOrigin,
      data: {
        __signed: true,
        payload: { zoneless: true },
        timestamp: Date.now(),
        nonce: 'zoneless-nonce',
        signature: 'mock-signature',
      },
    } as MessageEvent);

    expect(received).toMatchObject({ data: { zoneless: true }, origin: allowedOrigin });
    expect(zonelessService.lastMessage()()).toMatchObject({ data: { zoneless: true } });
  });

  // ─── 4.9 SSR safety ───────────────────────────────────────────────────────
  it('should not register any listener when running in SSR (server platform)', () => {
    TestBed.resetTestingModule();
    const ssrDoc = makeMockDocument();
    TestBed.configureTestingModule({
      providers: [
        SecureMessageService,
        { provide: WebCryptoService, useValue: cryptoSpy },
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: DOCUMENT, useValue: ssrDoc },
      ],
    });
    const ssrService = TestBed.inject(SecureMessageService);
    ssrService.configure({ allowedOrigins: ['https://trusted.com'], signingKey: fakeKey });

    expect(ssrDoc._win.addEventListener).not.toHaveBeenCalled();
  });
});
