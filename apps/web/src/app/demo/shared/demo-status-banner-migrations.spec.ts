import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JwtService,
  provideSecurity,
  RegexSecurityService,
  withRegexSecurity,
  withSecureStorage,
} from '@angular-helpers/security';
import {
  WorkerHttpAbortError,
  WorkerHttpTimeoutError,
} from '@angular-helpers/worker-http/transport';
import { CancellationCardComponent } from '../worker-http/cards/cancellation-card.component';
import { HmacCardComponent } from '../worker-http/cards/hmac-card.component';
import { WorkerHttpDemoLogService } from '../worker-http/shared/log.service';
import { MediaRecorderDemoComponent } from '../services/media-recorder/media-recorder-demo.component';
import { SecureStorageCardComponent } from '../security/cards/secure-storage-card.component';
import { JwtCardComponent } from '../security-utilities/cards/jwt-card.component';
import { RegexSecurityCardComponent } from '../security/cards/regex-security-card.component';

describe('Migrated demo cards — DemoStatusBannerComponent live regions (WCAG 2.2 SC 4.1.3)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('CancellationCardComponent exposes role="status" for success/abort and role="alert" for timeout/error', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), WorkerHttpDemoLogService],
    });
    const fixture = TestBed.createComponent(CancellationCardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector('app-demo-status-banner') as HTMLElement;
    const liveRegion = host.querySelector('[aria-live]') as HTMLElement;
    expect(host.classList.contains('sr-only')).toBe(true);
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');

    const mockExecute = vi.fn();
    (
      component as unknown as { transport: { execute: typeof mockExecute; terminate: () => void } }
    ).transport = {
      execute: mockExecute,
      terminate: vi.fn(),
    };

    // 1. Completion -> success (role="status", aria-live="polite")
    mockExecute.mockReturnValueOnce(of({ ok: true }));
    component.startSlowRequest();
    fixture.detectChanges();
    expect(host.classList.contains('sr-only')).toBe(false);
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('Status');
    expect(liveRegion.textContent).toContain('Completed in');

    // 2. Abort -> warning (role="status", aria-live="polite")
    mockExecute.mockReturnValueOnce(throwError(() => new WorkerHttpAbortError('preempted')));
    component.failFastAlreadyAborted();
    fixture.detectChanges();
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('WorkerHttpAbortError');

    // 3. Timeout -> error (role="alert", aria-live="assertive")
    mockExecute.mockReturnValueOnce(throwError(() => new WorkerHttpTimeoutError(500)));
    component.startWithTimeout(500);
    fixture.detectChanges();
    expect(liveRegion.getAttribute('role')).toBe('alert');
    expect(liveRegion.getAttribute('aria-live')).toBe('assertive');
    expect(liveRegion.textContent).toContain('WorkerHttpTimeoutError');

    // 4. Unexpected error -> error (role="alert", aria-live="assertive")
    mockExecute.mockReturnValueOnce(
      new Observable((subscriber) => subscriber.error(new Error('Worker crashed'))),
    );
    component.startSlowRequest();
    fixture.detectChanges();
    expect(liveRegion.getAttribute('role')).toBe('alert');
    expect(liveRegion.getAttribute('aria-live')).toBe('assertive');
    expect(liveRegion.textContent).toContain('Worker crashed');

    fixture.destroy();
  });

  it('HmacCardComponent renders role="status" for valid signatures and role="alert" for invalid signatures without inline emojis', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), WorkerHttpDemoLogService],
    });
    const fixture = TestBed.createComponent(HmacCardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector('app-demo-status-banner') as HTMLElement;
    const liveRegion = host.querySelector('[aria-live]') as HTMLElement;
    expect(host.classList.contains('sr-only')).toBe(true);
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');

    const mockSigner = {
      sign: vi.fn().mockResolvedValue(new ArrayBuffer(32)),
      signHex: vi.fn().mockResolvedValue('deadbeef'),
      verify: vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
    };
    (component as unknown as { signer: typeof mockSigner }).signer = mockSigner;
    (component as unknown as { signature: { set: (v: string) => void } }).signature.set('deadbeef');

    await component.verify();
    fixture.detectChanges();
    expect(host.classList.contains('sr-only')).toBe(false);
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('Valid Signature');
    expect(liveRegion.textContent).not.toContain('✅');
    expect(liveRegion.querySelector('[aria-hidden="true"]')).toBeTruthy();

    await component.verify();
    fixture.detectChanges();
    expect(liveRegion.getAttribute('role')).toBe('alert');
    expect(liveRegion.getAttribute('aria-live')).toBe('assertive');
    expect(liveRegion.textContent).toContain('Invalid Signature');
    expect(liveRegion.textContent).not.toContain('❌');

    fixture.destroy();
  });

  it('MediaRecorderDemoComponent renders a polite status banner while recording without nested live regions', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(MediaRecorderDemoComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector('app-demo-status-banner') as HTMLElement;
    const liveRegion = host.querySelector('[aria-live]') as HTMLElement;
    expect(host.classList.contains('sr-only')).toBe(true);
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');

    // Ensure the live region is not nested inside another live region
    expect(host.parentElement?.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();

    component.recording.set(true);
    fixture.detectChanges();
    expect(host.classList.contains('sr-only')).toBe(false);
    expect(liveRegion.getAttribute('data-testid')).toBe('media-recorder-status-banner');
    expect(liveRegion.textContent).toContain('Recording in progress... chunks are being buffered.');

    component.recording.set(false);
    fixture.detectChanges();
    expect(host.classList.contains('sr-only')).toBe(true);

    fixture.destroy();
  });

  it('SecureStorageCardComponent renders structured tones without emoji prefixes', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withSecureStorage())],
    });
    const fixture = TestBed.createComponent(SecureStorageCardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector('app-demo-status-banner') as HTMLElement;
    const liveRegion = host.querySelector('[aria-live]') as HTMLElement;
    expect(host.classList.contains('sr-only')).toBe(true);

    await component.storeData();
    fixture.detectChanges();
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('Stored encrypted value');
    expect(liveRegion.textContent).not.toContain('✅');

    component.storageValue.set('not-json');
    await component.storeData();
    fixture.detectChanges();
    expect(liveRegion.getAttribute('role')).toBe('alert');
    expect(liveRegion.getAttribute('aria-live')).toBe('assertive');
    expect(liveRegion.textContent).toContain('Invalid JSON value');
    expect(liveRegion.textContent).not.toContain('❌');

    fixture.destroy();
  });

  it('JwtCardComponent renders error banner with data-testid="jwt-error", role="alert", aria-live="assertive", and aria-hidden icon', () => {
    const jwtMock = {
      decode: vi.fn(() => {
        throw new Error('Invalid JWT format');
      }),
      isExpired: vi.fn(),
      expiresIn: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: JwtService, useValue: jwtMock }],
    });
    const fixture = TestBed.createComponent(JwtCardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector('app-demo-status-banner') as HTMLElement;
    const liveRegion = host.querySelector('[aria-live]') as HTMLElement;
    expect(host.classList.contains('sr-only')).toBe(true);
    expect(liveRegion.getAttribute('role')).toBe('alert');
    expect(liveRegion.getAttribute('aria-live')).toBe('assertive');
    expect(el.querySelector('[data-testid="jwt-error"]')).toBeNull();

    component.jwtInput.set('malformed-token');
    component.inspectJwt();
    fixture.detectChanges();

    const errorBanner = el.querySelector('[data-testid="jwt-error"]') as HTMLElement;
    expect(errorBanner).toBeTruthy();
    expect(errorBanner.getAttribute('role')).toBe('alert');
    expect(errorBanner.getAttribute('aria-live')).toBe('assertive');
    expect(errorBanner.textContent).toContain('Invalid JWT format');
    expect(errorBanner.textContent).not.toContain('⚠️');
    expect(errorBanner.querySelector('[aria-hidden="true"]')).toBeTruthy();

    fixture.destroy();
  });

  it('RegexSecurityCardComponent renders live-region tones for match, non-match, error, and complexity analysis with ms metadata', async () => {
    const regexMock = {
      testRegex: vi
        .fn()
        .mockResolvedValueOnce({ match: true, executionTime: 1.25 })
        .mockResolvedValueOnce({ match: false, executionTime: 0.75 })
        .mockResolvedValueOnce({ match: false, executionTime: 50, error: 'Regex timeout' }),
      analyzePatternSecurity: vi
        .fn()
        .mockResolvedValueOnce({ safe: true, complexity: 'O(n)', risk: 'low', warnings: [] })
        .mockResolvedValueOnce({
          safe: false,
          complexity: 'exponential',
          risk: 'high',
          warnings: ['Nested quantifier'],
        }),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideSecurity(withRegexSecurity()),
        { provide: RegexSecurityService, useValue: regexMock },
      ],
    });
    const fixture = TestBed.createComponent(RegexSecurityCardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector('app-demo-status-banner') as HTMLElement;
    const liveRegion = host.querySelector('[aria-live]') as HTMLElement;
    expect(host.classList.contains('sr-only')).toBe(true);

    // 1. Match -> success (status/polite) + ms metadata
    await component.testRegex();
    fixture.detectChanges();
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('Match found');
    expect(liveRegion.textContent).not.toContain('✅');
    expect(
      liveRegion.querySelector('[data-testid="demo-status-banner-meta"]')?.textContent?.trim(),
    ).toBe('1.25ms');

    // 2. Non-match -> info (status/polite) + ms metadata
    await component.testRegex();
    fixture.detectChanges();
    expect(component.regexTone()).toBe('info');
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('No match');
    expect(liveRegion.textContent).not.toContain('❌');
    expect(
      liveRegion.querySelector('[data-testid="demo-status-banner-meta"]')?.textContent?.trim(),
    ).toBe('0.75ms');

    // 3. Error -> error (alert/assertive) + ms metadata
    await component.testRegex();
    fixture.detectChanges();
    expect(component.regexTone()).toBe('error');
    expect(liveRegion.getAttribute('role')).toBe('alert');
    expect(liveRegion.getAttribute('aria-live')).toBe('assertive');
    expect(liveRegion.textContent).toContain('Error: Regex timeout');
    expect(
      liveRegion.querySelector('[data-testid="demo-status-banner-meta"]')?.textContent?.trim(),
    ).toBe('50ms');

    // 4. Complexity analysis (low risk -> info, high risk -> warning), clears stale ms metadata
    await component.analyzePattern();
    fixture.detectChanges();
    expect(component.regexTone()).toBe('info');
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('Complexity: O(n) | Risk: LOW');
    expect(liveRegion.querySelector('[data-testid="demo-status-banner-meta"]')).toBeNull();

    await component.analyzePattern();
    fixture.detectChanges();
    expect(component.regexTone()).toBe('warning');
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(liveRegion.textContent).toContain('Complexity: exponential | Risk: HIGH');

    fixture.destroy();
  });
});
