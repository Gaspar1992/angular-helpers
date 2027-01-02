import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AesEncryptor, ContentHasher, HmacSigner } from '@angular-helpers/worker-http/crypto';
import { WorkerHttpAbortError, type WorkerTransport } from '@angular-helpers/worker-http/transport';

const cryptoMocks = vi.hoisted(() => ({
  createHmacSigner: vi.fn(),
  createAesEncryptor: vi.fn(),
  createContentHasher: vi.fn(),
}));

const transportMocks = vi.hoisted(() => ({
  createWorkerTransport: vi.fn(),
}));

const utilsMocks = vi.hoisted(() => ({
  startCpuBurn: vi.fn(),
  startDroppedFrameMonitor: vi.fn(),
}));

vi.mock('@angular-helpers/worker-http/crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/worker-http/crypto')>();
  return {
    ...actual,
    createHmacSigner: (...args: Parameters<typeof actual.createHmacSigner>) =>
      cryptoMocks.createHmacSigner.getMockImplementation()
        ? cryptoMocks.createHmacSigner(...args)
        : actual.createHmacSigner(...args),
    createAesEncryptor: (...args: Parameters<typeof actual.createAesEncryptor>) =>
      cryptoMocks.createAesEncryptor.getMockImplementation()
        ? cryptoMocks.createAesEncryptor(...args)
        : actual.createAesEncryptor(...args),
    createContentHasher: (...args: Parameters<typeof actual.createContentHasher>) =>
      cryptoMocks.createContentHasher.getMockImplementation()
        ? cryptoMocks.createContentHasher(...args)
        : actual.createContentHasher(...args),
  };
});

vi.mock('@angular-helpers/worker-http/transport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/worker-http/transport')>();
  return {
    ...actual,
    createWorkerTransport: (...args: Parameters<typeof actual.createWorkerTransport>) =>
      transportMocks.createWorkerTransport(...args),
  };
});

vi.mock('../shared/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shared/utils')>();
  return {
    ...actual,
    startCpuBurn: (...args: Parameters<typeof actual.startCpuBurn>) =>
      utilsMocks.startCpuBurn.getMockImplementation()
        ? utilsMocks.startCpuBurn(...args)
        : actual.startCpuBurn(...args),
    startDroppedFrameMonitor: (...args: Parameters<typeof actual.startDroppedFrameMonitor>) =>
      utilsMocks.startDroppedFrameMonitor.getMockImplementation()
        ? utilsMocks.startDroppedFrameMonitor(...args)
        : actual.startDroppedFrameMonitor(...args),
  };
});

import { AesCardComponent } from './aes-card.component';
import { BackendCardComponent } from './backend-card.component';
import { CancellationCardComponent } from './cancellation-card.component';
import { HashCardComponent } from './hash-card.component';
import { HmacCardComponent } from './hmac-card.component';
import { SerializerComparisonCardComponent } from './serializer-comparison-card.component';
import { TransportCardComponent } from './transport-card.component';
import { WorkerVsHttpClientCardComponent } from './worker-vs-httpclient-card.component';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { SERIALIZER_SAMPLES } from '../shared/samples';

describe('Worker HTTP demo cards', () => {
  beforeEach(() => {
    cryptoMocks.createHmacSigner.mockReset();
    cryptoMocks.createAesEncryptor.mockReset();
    cryptoMocks.createContentHasher.mockReset();
    transportMocks.createWorkerTransport.mockReset();
    utilsMocks.startCpuBurn.mockReset();
    utilsMocks.startDroppedFrameMonitor.mockReset();

    TestBed.configureTestingModule({
      providers: [provideRouter([]), WorkerHttpDemoLogService],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('HmacCardComponent', () => {
    it('verifies the stored payload and signature without calling signer.sign() again', async () => {
      const signatureBuffer = new Uint8Array([0xde, 0xad, 0xbe, 0xef]).buffer;
      const sign = vi.fn(async () => signatureBuffer);
      const signHex = vi.fn(async () => 'deadbeef');
      const verify = vi.fn(async () => true);
      const mockSigner: HmacSigner = { sign, signHex, verify };
      cryptoMocks.createHmacSigner.mockResolvedValue(mockSigner);

      const fixture = TestBed.createComponent(HmacCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();

      await fixture.componentInstance.initAndSign();
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const payloadInput = el.querySelector(
        '[data-testid="hmac-payload-input"]',
      ) as HTMLInputElement;
      const signatureInput = el.querySelector(
        '[data-testid="hmac-signature-input"]',
      ) as HTMLTextAreaElement;

      expect(sign).toHaveBeenCalledTimes(1);
      expect(payloadInput.value).toMatch(/^GET:\/api\/users:\d+$/);
      expect(signatureInput.value).toBe('deadbeef');

      const signedPayload = payloadInput.value;

      await fixture.componentInstance.verify();
      fixture.detectChanges();

      expect(sign).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledTimes(1);
      expect(verify).toHaveBeenCalledWith(signedPayload, signatureBuffer);
      expect(el.querySelector('[data-testid="hmac-verify-feedback"]')?.textContent).toContain(
        'Valid Signature',
      );
      expect(logService.logs()[0].message).toBe('Verification: VALID');
      expect(logService.logs()[0].type).toBe('success');
      fixture.destroy();
    });

    it('detects tampered payloads and tampered hex signatures with real Web Crypto HMAC', async () => {
      const fixture = TestBed.createComponent(HmacCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();

      await fixture.componentInstance.initAndSign();
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      await fixture.componentInstance.verify();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="hmac-verify-feedback"]')?.textContent).toContain(
        'Valid Signature',
      );

      // Tamper with payload via the quick-tamper action
      fixture.componentInstance.tamperPayload();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="hmac-verify-feedback"]')).toBeNull();

      await fixture.componentInstance.verify();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="hmac-verify-feedback"]')?.textContent).toContain(
        'Invalid Signature',
      );
      expect(logService.logs()[0].type).toBe('error');

      // Re-sign, then tamper with signature hex (valid hex but flipped byte)
      await fixture.componentInstance.initAndSign();
      fixture.detectChanges();
      const sigTextarea = el.querySelector(
        '[data-testid="hmac-signature-input"]',
      ) as HTMLTextAreaElement;
      const originalHex = sigTextarea.value;
      const flippedChar = originalHex.endsWith('0') ? '1' : '0';
      sigTextarea.value = originalHex.slice(0, -1) + flippedChar;
      sigTextarea.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      await fixture.componentInstance.verify();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="hmac-verify-feedback"]')?.textContent).toContain(
        'Invalid Signature',
      );

      // Tamper with malformed non-hex signature
      sigTextarea.value = 'not-valid-hex!';
      sigTextarea.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      await fixture.componentInstance.verify();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="hmac-verify-feedback"]')?.textContent).toContain(
        'Invalid Signature',
      );
      expect(el.querySelector('[data-testid="hmac-error-banner"]')).toBeNull();

      // Editing payload input directly also resets feedback
      const payloadInput = el.querySelector(
        '[data-testid="hmac-payload-input"]',
      ) as HTMLInputElement;
      payloadInput.value = 'POST:/api/admin';
      payloadInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="hmac-verify-feedback"]')).toBeNull();

      fixture.destroy();
    });

    it('renders inline error banner and logs on sign, verify, and uninitialized verify failures', async () => {
      const fixture = TestBed.createComponent(HmacCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      // Verify before signing
      await fixture.componentInstance.verify();
      fixture.detectChanges();
      const preSignAlert = el.querySelector('[data-testid="hmac-error-banner"]');
      expect(preSignAlert?.getAttribute('role')).toBe('alert');
      expect(preSignAlert?.textContent).toContain('Sign a payload first before verifying.');
      expect(logService.logs()[0].type).toBe('error');

      // Dismiss banner
      fixture.componentInstance.dismissError();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="hmac-error-banner"]')).toBeNull();

      // Sign failure
      cryptoMocks.createHmacSigner.mockRejectedValueOnce(new Error('SubtleCrypto unavailable'));
      await fixture.componentInstance.initAndSign();
      fixture.detectChanges();
      const signAlert = el.querySelector('[data-testid="hmac-error-banner"]');
      expect(signAlert?.getAttribute('role')).toBe('alert');
      expect(signAlert?.textContent).toContain('SubtleCrypto unavailable');
      expect(logService.logs()[0].message).toContain('SubtleCrypto unavailable');

      // Verify failure
      const mockSigner: HmacSigner = {
        sign: vi.fn(async () => new Uint8Array([0xaa, 0xbb]).buffer),
        signHex: vi.fn(async () => 'aabb'),
        verify: vi.fn(async () => {
          throw new Error('Verify crypto failure');
        }),
      };
      cryptoMocks.createHmacSigner.mockResolvedValueOnce(mockSigner);
      await fixture.componentInstance.initAndSign();
      await fixture.componentInstance.verify();
      fixture.detectChanges();

      const verifyAlert = el.querySelector('[data-testid="hmac-error-banner"]');
      expect(verifyAlert?.getAttribute('role')).toBe('alert');
      expect(verifyAlert?.textContent).toContain('Verify crypto failure');
      expect(logService.logs()[0].message).toContain('Verify crypto failure');
      fixture.destroy();
    });
  });

  describe('BackendCardComponent', () => {
    it('renders green RESPONSE on success and replaces it with an error banner with Retry on failure', () => {
      const execute = vi
        .fn()
        .mockReturnValueOnce(of({ status: 200, body: { id: 1, title: 'delectus' } }))
        .mockReturnValueOnce(throwError(() => new Error('Network offline')))
        .mockReturnValueOnce(of({ status: 200, body: { id: 1, title: 'recovered' } }));
      const terminate = vi.fn();
      transportMocks.createWorkerTransport.mockReturnValue({
        execute,
        terminate,
      } as unknown as WorkerTransport<unknown, unknown>);

      const fixture = TestBed.createComponent(BackendCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      // Success renders green RESPONSE block
      fixture.componentInstance.fetch('https://jsonplaceholder.typicode.com/todos/1');
      fixture.detectChanges();
      expect(el.textContent).toContain('RESPONSE');
      expect(el.textContent).toContain('delectus');
      expect(el.querySelector('[data-testid="backend-error-banner"]')).toBeNull();
      expect(logService.logs()[0].type).toBe('success');

      // Failure clears green RESPONSE block and shows accessible error banner with Retry
      fixture.componentInstance.fetch('https://jsonplaceholder.typicode.com/todos/1');
      fixture.detectChanges();
      expect(el.textContent).not.toContain('RESPONSE');
      expect(el.querySelector('.text-success pre')).toBeNull();

      const alert = el.querySelector('[data-testid="backend-error-banner"]');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toContain('Network offline');
      expect(alert?.textContent).toContain('Retry');
      expect(logService.logs()[0].type).toBe('error');
      expect(logService.logs()[0].message).toContain('Network offline');

      // Clicking Retry re-fetches the same URL and recovers
      const retryBtn = Array.from(alert?.querySelectorAll('button') ?? []).find((btn) =>
        btn.textContent?.includes('Retry'),
      );
      expect(retryBtn).toBeDefined();
      retryBtn?.click();
      fixture.detectChanges();

      expect(execute).toHaveBeenCalledTimes(3);
      expect(el.querySelector('[data-testid="backend-error-banner"]')).toBeNull();
      expect(el.textContent).toContain('recovered');

      fixture.destroy();
      expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('handles synchronous worker transport creation errors and dismissError()', () => {
      transportMocks.createWorkerTransport.mockImplementationOnce(() => {
        throw new Error('Workers unsupported');
      });

      const fixture = TestBed.createComponent(BackendCardComponent);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      fixture.componentInstance.fetch('https://jsonplaceholder.typicode.com/users/1');
      fixture.detectChanges();

      const alert = el.querySelector('[data-testid="backend-error-banner"]');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toContain('Workers unsupported');

      fixture.componentInstance.dismissError();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="backend-error-banner"]')).toBeNull();
      fixture.destroy();
    });
  });

  describe('TransportCardComponent', () => {
    it('shows inline error banner without 0ms on sendEcho failure and supports Retry', () => {
      const execute = vi
        .fn()
        .mockReturnValueOnce(of({ echo: 'ok' }))
        .mockReturnValueOnce(throwError(() => new Error('Echo worker crashed')))
        .mockReturnValueOnce(of({ echo: 'retried' }));
      const terminate = vi.fn();
      transportMocks.createWorkerTransport.mockReturnValue({
        execute,
        terminate,
      } as unknown as WorkerTransport<unknown, unknown>);

      const fixture = TestBed.createComponent(TransportCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      // Success shows result
      fixture.componentInstance.sendEcho();
      fixture.detectChanges();
      expect(el.textContent).toContain('"echo": "ok"');
      expect(el.querySelector('[data-testid="transport-error-banner"]')).toBeNull();

      // Failure clears stale result, omits 0ms, shows error banner
      fixture.componentInstance.sendEcho();
      fixture.detectChanges();
      expect(el.textContent).not.toContain('"echo": "ok"');
      expect(el.textContent).not.toContain('0ms');

      const alert = el.querySelector('[data-testid="transport-error-banner"]');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toContain('Echo worker crashed');
      expect(alert?.textContent).toContain('Retry');
      expect(logService.logs()[0].type).toBe('error');

      // Retry recovers
      fixture.componentInstance.retry();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="transport-error-banner"]')).toBeNull();
      expect(el.textContent).toContain('"echo": "retried"');

      fixture.destroy();
      expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('reports sendPoolBurst failures inline, clears stale results, and handles success + dismiss', () => {
      const terminate = vi.fn();
      let poolCallCount = 0;
      const failingExecute = vi.fn(() => {
        poolCallCount++;
        if (poolCallCount === 3) {
          return throwError(() => new Error('Pool worker timeout'));
        }
        return new Observable((subscriber) => {
          subscriber.next({ ok: true });
          subscriber.complete();
        });
      });

      const succeedingExecute = vi.fn(() => of({ ok: true }));

      transportMocks.createWorkerTransport
        .mockReturnValueOnce({
          execute: succeedingExecute,
          terminate,
        } as unknown as WorkerTransport<unknown, unknown>)
        .mockReturnValueOnce({
          execute: failingExecute,
          terminate,
        } as unknown as WorkerTransport<unknown, unknown>)
        .mockReturnValueOnce({
          execute: succeedingExecute,
          terminate,
        } as unknown as WorkerTransport<unknown, unknown>);

      const fixture = TestBed.createComponent(TransportCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      // Pool burst success
      fixture.componentInstance.sendPoolBurst();
      fixture.detectChanges();
      expect(el.textContent).toContain('8 requests completed via 4-worker pool');

      // Pool burst failure clears stale result and renders error banner without 0ms
      fixture.componentInstance.sendPoolBurst();
      fixture.detectChanges();
      expect(el.textContent).not.toContain('8 requests completed via 4-worker pool');
      expect(el.textContent).not.toContain('0ms');

      const alert = el.querySelector('[data-testid="transport-error-banner"]');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toContain('Pool worker timeout');
      expect(logService.logs()[0].message).toContain('Pool worker timeout');

      // Retry pool burst succeeds
      fixture.componentInstance.retry();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="transport-error-banner"]')).toBeNull();
      expect(el.textContent).toContain('8 requests completed via 4-worker pool');

      // Synchronous creation error + dismiss
      transportMocks.createWorkerTransport.mockImplementationOnce(() => {
        throw new Error('Cannot spawn pool');
      });
      fixture.componentInstance.sendPoolBurst();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="transport-error-banner"]')?.textContent).toContain(
        'Cannot spawn pool',
      );
      fixture.componentInstance.dismissError();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="transport-error-banner"]')).toBeNull();

      fixture.destroy();
    });
  });

  describe('AesCardComponent', () => {
    it('encrypts and decrypts successfully, and shows dismissible error banners on failure', async () => {
      const fixture = TestBed.createComponent(AesCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      // Decrypt before encrypt shows inline error banner
      await fixture.componentInstance.decrypt();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="aes-error-banner"]')?.getAttribute('role')).toBe(
        'alert',
      );
      expect(logService.logs()[0].type).toBe('error');

      // Encrypt + decrypt with real Web Crypto
      await fixture.componentInstance.encrypt();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="aes-error-banner"]')).toBeNull();
      expect(el.textContent).toContain('Encrypted Payload');

      await fixture.componentInstance.decrypt();
      fixture.detectChanges();
      expect(el.textContent).toContain('Sensitive payload: user_id=42&token=abc123');
      fixture.destroy();

      // Encrypt failure on fresh component
      cryptoMocks.createAesEncryptor.mockRejectedValueOnce(new Error('AES key import failed'));
      const failFixture = TestBed.createComponent(AesCardComponent);
      failFixture.detectChanges();
      const failEl = failFixture.nativeElement as HTMLElement;

      await failFixture.componentInstance.encrypt();
      failFixture.detectChanges();
      const encryptAlert = failEl.querySelector('[data-testid="aes-error-banner"]');
      expect(encryptAlert?.getAttribute('role')).toBe('alert');
      expect(encryptAlert?.textContent).toContain('AES key import failed');
      expect(logService.logs()[0].message).toContain('AES key import failed');

      failFixture.componentInstance.dismissError();
      failFixture.detectChanges();
      expect(failEl.querySelector('[data-testid="aes-error-banner"]')).toBeNull();

      // Decrypt failure
      const mockAes: AesEncryptor = {
        encrypt: vi.fn(async () => ({
          ciphertext: new Uint8Array([0x01, 0x02]).buffer,
          iv: new Uint8Array(12),
        })),
        decrypt: vi.fn(async () => {
          throw new Error('Authentication tag mismatch');
        }),
      };
      cryptoMocks.createAesEncryptor.mockResolvedValueOnce(mockAes);
      await failFixture.componentInstance.encrypt();
      await failFixture.componentInstance.decrypt();
      failFixture.detectChanges();

      const decryptAlert = failEl.querySelector('[data-testid="aes-error-banner"]');
      expect(decryptAlert?.getAttribute('role')).toBe('alert');
      expect(decryptAlert?.textContent).toContain('Authentication tag mismatch');
      expect(logService.logs()[0].message).toContain('Authentication tag mismatch');
      failFixture.destroy();
    });
  });

  describe('HashCardComponent', () => {
    it('hashes content and displays a dismissible error banner on failure', async () => {
      const fixture = TestBed.createComponent(HashCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      await fixture.componentInstance.hash();
      fixture.detectChanges();
      expect(el.textContent).toContain('SHA-256 Hash');
      expect(el.querySelector('[data-testid="hash-error-banner"]')).toBeNull();
      expect(logService.logs()[0].type).toBe('success');
      fixture.destroy();

      // Hash failure
      const failingHasher: ContentHasher = {
        hash: vi.fn(async () => {
          throw new Error('Digest failed');
        }),
        hashHex: vi.fn(async () => {
          throw new Error('Digest failed');
        }),
        verify: vi.fn(async () => false),
      };
      cryptoMocks.createContentHasher.mockReturnValueOnce(failingHasher);

      const failFixture = TestBed.createComponent(HashCardComponent);
      failFixture.detectChanges();
      const failEl = failFixture.nativeElement as HTMLElement;

      await failFixture.componentInstance.hash();
      failFixture.detectChanges();

      const alert = failEl.querySelector('[data-testid="hash-error-banner"]');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toContain('Digest failed');
      expect(failEl.textContent).not.toContain('SHA-256 Hash');
      expect(logService.logs()[0].message).toContain('Digest failed');

      failFixture.componentInstance.dismissError();
      failFixture.detectChanges();
      expect(failEl.querySelector('[data-testid="hash-error-banner"]')).toBeNull();
      failFixture.destroy();
    });
  });

  describe('SerializerComparisonCardComponent', () => {
    it('renders an sr-only caption, scoped column headers, and scoped row headers', async () => {
      const fixture = TestBed.createComponent(SerializerComparisonCardComponent);
      fixture.detectChanges();

      await fixture.componentInstance.run(SERIALIZER_SAMPLES[0]);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const table = el.querySelector('table');
      expect(table).toBeTruthy();

      const caption = table?.firstElementChild;
      expect(caption?.tagName).toBe('CAPTION');
      expect(caption?.classList.contains('sr-only')).toBe(true);
      expect(caption?.textContent?.trim()).toBe('Serializer comparison results');

      const colHeaders = Array.from(table?.querySelectorAll('thead th[scope="col"]') ?? []);
      expect(colHeaders.map((th) => th.textContent?.trim())).toEqual([
        'Serializer',
        'Format',
        'Bytes',
        'vs JSON',
        'Time (ms)',
        'Note',
      ]);

      const rows = Array.from(table?.querySelectorAll('tbody tr') ?? []);
      expect(rows.length).toBeGreaterThan(0);

      const rowHeaders = Array.from(table?.querySelectorAll('tbody th[scope="row"]') ?? []);
      expect(rowHeaders.length).toBe(rows.length);
      expect(rowHeaders.map((th) => th.textContent?.trim())).toEqual([
        'JSON.stringify',
        'structuredClone',
        'seroval',
        'TOON',
        'auto',
      ]);
      for (const rowHeader of rowHeaders) {
        expect(rowHeader.classList.contains('text-left')).toBe(true);
      }

      fixture.destroy();
    });
  });

  describe('WorkerVsHttpClientCardComponent', () => {
    it('renders an sr-only caption, scoped column headers, and scoped row headers', async () => {
      const get = vi.fn(() => of([{ id: 1 }, { id: 2 }]));
      const execute = vi.fn(() => of({ status: 200, body: [{ id: 1 }, { id: 2 }, { id: 3 }] }));
      const terminate = vi.fn();
      transportMocks.createWorkerTransport.mockReturnValue({
        execute,
        terminate,
      } as unknown as WorkerTransport<unknown, unknown>);

      TestBed.overrideProvider(HttpClient, { useValue: { get } });

      const fixture = TestBed.createComponent(WorkerVsHttpClientCardComponent);
      fixture.detectChanges();

      await fixture.componentInstance.fetch('http-client');
      await fixture.componentInstance.fetch('worker-http');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const table = el.querySelector('table');
      expect(table).toBeTruthy();

      const caption = table?.firstElementChild;
      expect(caption?.tagName).toBe('CAPTION');
      expect(caption?.classList.contains('sr-only')).toBe(true);
      expect(caption?.textContent?.trim()).toBe('Worker vs HttpClient timing results');

      const colHeaders = Array.from(table?.querySelectorAll('thead th[scope="col"]') ?? []);
      expect(colHeaders.map((th) => th.textContent?.trim())).toEqual([
        'Transport',
        'Status',
        'Items',
        'Wall time (ms)',
        'Dropped frames',
      ]);

      const rows = Array.from(table?.querySelectorAll('tbody tr') ?? []);
      expect(rows.length).toBe(2);

      const rowHeaders = Array.from(table?.querySelectorAll('tbody th[scope="row"]') ?? []);
      expect(rowHeaders.length).toBe(2);
      expect(rowHeaders.map((th) => th.textContent?.trim())).toEqual([
        'worker-http',
        'http-client',
      ]);
      for (const rowHeader of rowHeaders) {
        expect(rowHeader.classList.contains('text-left')).toBe(true);
      }

      fixture.destroy();
      expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('stops CPU burn, frame monitor, and active subscription on destroy and resolves pending fetch', async () => {
      const burnStop = vi.fn();
      const monitorStop = vi.fn(() => 0);
      utilsMocks.startCpuBurn.mockReturnValue({ stop: burnStop });
      utilsMocks.startDroppedFrameMonitor.mockReturnValue({ stop: monitorStop });

      const unsubscribed = vi.fn();
      const pendingRequest$ = new Observable<unknown[]>(() => {
        return () => {
          unsubscribed();
        };
      });
      const get = vi.fn(() => pendingRequest$);
      TestBed.overrideProvider(HttpClient, { useValue: { get } });

      const fixture = TestBed.createComponent(WorkerVsHttpClientCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();

      const pendingFetch = fixture.componentInstance.fetch('http-client');
      expect(burnStop).not.toHaveBeenCalled();
      expect(monitorStop).not.toHaveBeenCalled();
      expect(unsubscribed).not.toHaveBeenCalled();

      fixture.destroy();
      await pendingFetch;

      expect(burnStop).toHaveBeenCalledTimes(1);
      expect(monitorStop).toHaveBeenCalledTimes(1);
      expect(unsubscribed).toHaveBeenCalledTimes(1);
      expect(logService.logs().length).toBe(0);
    });

    it('tears down prior handles and subscription on overlapping fetch calls', async () => {
      const firstBurnStop = vi.fn();
      const secondBurnStop = vi.fn();
      const firstMonitorStop = vi.fn(() => 0);
      const secondMonitorStop = vi.fn(() => 2);
      utilsMocks.startCpuBurn
        .mockReturnValueOnce({ stop: firstBurnStop })
        .mockReturnValueOnce({ stop: secondBurnStop });
      utilsMocks.startDroppedFrameMonitor
        .mockReturnValueOnce({ stop: firstMonitorStop })
        .mockReturnValueOnce({ stop: secondMonitorStop });

      const firstUnsubscribed = vi.fn();
      const firstRequest$ = new Observable<unknown[]>(() => () => firstUnsubscribed());
      const secondSubject = new Subject<unknown[]>();
      const get = vi.fn().mockReturnValueOnce(firstRequest$).mockReturnValueOnce(secondSubject);
      TestBed.overrideProvider(HttpClient, { useValue: { get } });

      const fixture = TestBed.createComponent(WorkerVsHttpClientCardComponent);
      fixture.detectChanges();

      const firstFetch = fixture.componentInstance.fetch('http-client');
      const secondFetch = fixture.componentInstance.fetch('http-client');

      await firstFetch;
      expect(firstBurnStop).toHaveBeenCalledTimes(1);
      expect(firstMonitorStop).toHaveBeenCalledTimes(1);
      expect(firstUnsubscribed).toHaveBeenCalledTimes(1);

      secondSubject.next([{ id: 1 }]);
      secondSubject.complete();
      await secondFetch;
      fixture.detectChanges();

      expect(secondBurnStop).toHaveBeenCalledTimes(1);
      expect(secondMonitorStop).toHaveBeenCalledTimes(1);
      const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr');
      expect(rows.length).toBe(1);
      fixture.destroy();
    });

    it('renders inline error banner with retry and dismiss, and catches synchronous transport errors', async () => {
      const get = vi
        .fn()
        .mockReturnValueOnce(throwError(() => new Error('HttpClient failed')))
        .mockReturnValueOnce(of([{ id: 1 }, { id: 2 }]));
      TestBed.overrideProvider(HttpClient, { useValue: { get } });

      const fixture = TestBed.createComponent(WorkerVsHttpClientCardComponent);
      const logService = TestBed.inject(WorkerHttpDemoLogService);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      // Failure renders accessible banner, records 'error' row, and logs error
      await fixture.componentInstance.fetch('http-client');
      fixture.detectChanges();

      const alert = el.querySelector('[data-testid="worker-vs-httpclient-error-banner"]');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toContain('HttpClient failed');
      expect(alert?.textContent).toContain('Retry');
      expect(el.querySelector('tbody tr td')?.textContent?.trim()).toBe('error');
      expect(logService.logs().some((entry) => entry.message.includes('HttpClient failed'))).toBe(
        true,
      );

      // Clicking Retry re-runs the failed transport and clears the error banner
      const retryBtn = Array.from(alert?.querySelectorAll('button') ?? []).find((btn) =>
        btn.textContent?.includes('Retry'),
      );
      expect(retryBtn).toBeDefined();
      retryBtn?.click();
      await Promise.resolve();
      fixture.detectChanges();

      expect(get).toHaveBeenCalledTimes(2);
      expect(el.querySelector('[data-testid="worker-vs-httpclient-error-banner"]')).toBeNull();
      expect(el.querySelectorAll('tbody tr').length).toBe(2);

      // Synchronous createWorkerTransport error renders banner and supports dismissError()
      transportMocks.createWorkerTransport.mockImplementationOnce(() => {
        throw new Error('Workers disabled');
      });
      await fixture.componentInstance.fetch('worker-http');
      fixture.detectChanges();

      const workerAlert = el.querySelector('[data-testid="worker-vs-httpclient-error-banner"]');
      expect(workerAlert?.getAttribute('role')).toBe('alert');
      expect(workerAlert?.textContent).toContain('Workers disabled');
      expect(el.querySelector('tbody tr td')?.textContent?.trim()).toBe('error');

      const dismissBtn = workerAlert?.querySelector(
        'button[aria-label="Dismiss message"]',
      ) as HTMLButtonElement | null;
      expect(dismissBtn).toBeTruthy();
      dismissBtn?.click();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="worker-vs-httpclient-error-banner"]')).toBeNull();

      fixture.destroy();
    });
  });

  describe('CancellationCardComponent', () => {
    it('unsubscribes active stream, aborts AbortController, and terminates transport on destroy', () => {
      const unsubscribed = vi.fn();
      let capturedSignal: AbortSignal | undefined;
      const execute = vi.fn((_payload: unknown, options?: { signal?: AbortSignal }) => {
        capturedSignal = options?.signal;
        return new Observable(() => () => unsubscribed());
      });
      const terminate = vi.fn();
      transportMocks.createWorkerTransport.mockReturnValue({
        execute,
        terminate,
      } as unknown as WorkerTransport<unknown, unknown>);

      const fixture = TestBed.createComponent(CancellationCardComponent);
      fixture.detectChanges();

      fixture.componentInstance.startSlowRequest();
      expect(capturedSignal?.aborted).toBe(false);
      expect(unsubscribed).not.toHaveBeenCalled();

      fixture.destroy();

      expect(unsubscribed).toHaveBeenCalledTimes(1);
      expect(capturedSignal?.aborted).toBe(true);
      expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('cancels and aborts prior active runs across overlapping triggers', () => {
      const unsub1 = vi.fn();
      const unsub2 = vi.fn();
      const unsub3 = vi.fn();
      const signals: Array<AbortSignal | undefined> = [];

      const execute = vi
        .fn()
        .mockImplementationOnce((_payload: unknown, options?: { signal?: AbortSignal }) => {
          signals.push(options?.signal);
          return new Observable(() => () => unsub1());
        })
        .mockImplementationOnce((_payload: unknown, options?: { signal?: AbortSignal }) => {
          signals.push(options?.signal);
          return new Observable(() => () => unsub2());
        })
        .mockImplementationOnce((_payload: unknown, options?: { signal?: AbortSignal }) => {
          signals.push(options?.signal);
          return new Observable(() => () => unsub3());
        });
      const terminate = vi.fn();
      transportMocks.createWorkerTransport.mockReturnValue({
        execute,
        terminate,
      } as unknown as WorkerTransport<unknown, unknown>);

      const fixture = TestBed.createComponent(CancellationCardComponent);
      fixture.detectChanges();

      fixture.componentInstance.startSlowRequest();
      expect(signals[0]?.aborted).toBe(false);
      expect(unsub1).not.toHaveBeenCalled();

      // Overlapping startWithTimeout cancels and aborts prior slow request
      fixture.componentInstance.startWithTimeout(500);
      expect(unsub1).toHaveBeenCalledTimes(1);
      expect(signals[0]?.aborted).toBe(true);
      expect(unsub2).not.toHaveBeenCalled();

      // Overlapping failFastAlreadyAborted cancels prior timeout request
      fixture.componentInstance.failFastAlreadyAborted();
      expect(unsub2).toHaveBeenCalledTimes(1);
      expect(signals[2]?.aborted).toBe(true);

      // Destroy cancels the active failFast subscription
      fixture.destroy();
      expect(unsub3).toHaveBeenCalledTimes(1);
      expect(terminate).toHaveBeenCalledTimes(1);
    });

    it('reports WorkerHttpAbortError when the user clicks abortCurrent()', () => {
      const execute = vi.fn((_payload: unknown, options?: { signal?: AbortSignal }) => {
        return new Observable((subscriber) => {
          options?.signal?.addEventListener('abort', () => {
            subscriber.error(new WorkerHttpAbortError(options.signal?.reason));
          });
        });
      });
      const terminate = vi.fn();
      transportMocks.createWorkerTransport.mockReturnValue({
        execute,
        terminate,
      } as unknown as WorkerTransport<unknown, unknown>);

      const fixture = TestBed.createComponent(CancellationCardComponent);
      fixture.detectChanges();

      fixture.componentInstance.startSlowRequest();
      fixture.componentInstance.abortCurrent();
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).toContain('WorkerHttpAbortError');
      expect(el.textContent).toContain('user clicked abort');

      fixture.destroy();
      expect(terminate).toHaveBeenCalledTimes(1);
    });
  });
});
