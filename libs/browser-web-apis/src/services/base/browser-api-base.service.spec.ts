import '@angular/compiler';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Injectable, PLATFORM_ID } from '@angular/core';
import { BrowserApiBaseService } from './browser-api-base.service';
import { BROWSER_API_LOGGER, type BrowserApiLogger } from '../../tokens/logger.token';
import { BrowserCapabilityService, type BrowserCapabilityId } from '../browser-capability.service';
import { BrowserApiError, type BrowserApiErrorCode } from '../../interfaces/common.types';

@Injectable()
class TestBrowserApiService extends BrowserApiBaseService {
  capability: BrowserCapabilityId | null = null;

  protected getApiName(): string {
    return 'TestApi';
  }

  override getCapabilityId(): BrowserCapabilityId | null {
    return this.capability;
  }

  public testEnsureSupported(): void {
    this.ensureSupported();
  }

  public testCreateError(
    message: string,
    cause?: unknown,
    code?: BrowserApiErrorCode,
  ): BrowserApiError {
    return this.createError(message, cause, code);
  }

  public testLogError(message: string, error?: unknown): void {
    this.logError(message, error);
  }

  public testLogWarn(message: string): void {
    this.logWarn(message);
  }

  public testLogInfo(message: string): void {
    this.logInfo(message);
  }

  public testLogDebug(message: string): void {
    this.logDebug(message);
  }
}

describe('BrowserApiBaseService', () => {
  let service: TestBrowserApiService;
  let mockLogger: BrowserApiLogger;
  let mockCapabilities: {
    isSupported: ReturnType<typeof vi.fn>;
    requiresSecureContext: ReturnType<typeof vi.fn>;
    isSecureContext: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockLogger = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    };

    mockCapabilities = {
      isSupported: vi.fn().mockReturnValue(true),
      requiresSecureContext: vi.fn().mockReturnValue(false),
      isSecureContext: vi.fn().mockReturnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        TestBrowserApiService,
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: BROWSER_API_LOGGER, useValue: mockLogger },
        { provide: BrowserCapabilityService, useValue: mockCapabilities },
      ],
    });

    service = TestBed.inject(TestBrowserApiService);
  });

  describe('isSupported', () => {
    it('returns true in browser when capability id is null', () => {
      service.capability = null;
      expect(service.isSupported()).toBe(true);
    });

    it('delegates to BrowserCapabilityService when capability id is provided', () => {
      service.capability = 'camera';
      mockCapabilities.isSupported.mockReturnValue(false);
      expect(service.isSupported()).toBe(false);
      expect(mockCapabilities.isSupported).toHaveBeenCalledWith('camera');

      mockCapabilities.isSupported.mockReturnValue(true);
      expect(service.isSupported()).toBe(true);
    });

    it('returns false when capability requires a secure context and context is insecure', () => {
      service.capability = 'webSerial';
      mockCapabilities.isSupported.mockReturnValue(true);
      mockCapabilities.requiresSecureContext.mockReturnValue(true);
      mockCapabilities.isSecureContext.mockReturnValue(false);

      expect(service.isSupported()).toBe(false);
      expect(mockCapabilities.requiresSecureContext).toHaveBeenCalledWith('webSerial');
      expect(mockCapabilities.isSecureContext).toHaveBeenCalled();
    });

    it('returns true when capability does not require a secure context even if context is insecure', () => {
      service.capability = 'webSocket';
      mockCapabilities.isSupported.mockReturnValue(true);
      mockCapabilities.requiresSecureContext.mockReturnValue(false);
      mockCapabilities.isSecureContext.mockReturnValue(false);

      expect(service.isSupported()).toBe(true);
      expect(mockCapabilities.isSecureContext).not.toHaveBeenCalled();
    });

    it('returns false when in server environment', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          TestBrowserApiService,
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: BROWSER_API_LOGGER, useValue: mockLogger },
          { provide: BrowserCapabilityService, useValue: mockCapabilities },
        ],
      });
      const serverService = TestBed.inject(TestBrowserApiService);
      expect(serverService.isSupported()).toBe(false);
    });
  });

  describe('ensureSupported', () => {
    it('succeeds without throwing when browser and capabilities match', () => {
      service.capability = 'camera';
      mockCapabilities.isSupported.mockReturnValue(true);
      expect(() => service.testEnsureSupported()).not.toThrow();
    });

    it('throws BrowserApiError with SSR_UNAVAILABLE when in server environment', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          TestBrowserApiService,
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: BROWSER_API_LOGGER, useValue: mockLogger },
          { provide: BrowserCapabilityService, useValue: mockCapabilities },
        ],
      });
      const serverService = TestBed.inject(TestBrowserApiService);
      let caught: unknown;
      try {
        serverService.testEnsureSupported();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).toBeInstanceOf(BrowserApiError);
      expect((caught as BrowserApiError).code).toBe('SSR_UNAVAILABLE');
      expect((caught as BrowserApiError).apiName).toBe('TestApi');
      expect((caught as BrowserApiError).message).toBe(
        'TestApi API not available in server environment',
      );
    });

    it('throws BrowserApiError with NOT_SUPPORTED when capability is not supported in browser', () => {
      service.capability = 'camera';
      mockCapabilities.isSupported.mockReturnValue(false);
      mockCapabilities.requiresSecureContext.mockReturnValue(true);
      mockCapabilities.isSecureContext.mockReturnValue(false);
      let caught: unknown;
      try {
        service.testEnsureSupported();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).toBeInstanceOf(BrowserApiError);
      expect((caught as BrowserApiError).code).toBe('NOT_SUPPORTED');
      expect((caught as BrowserApiError).apiName).toBe('TestApi');
      expect((caught as BrowserApiError).message).toBe('TestApi API not supported in this browser');
    });

    it('throws BrowserApiError with INSECURE_CONTEXT after feature check when capability requires HTTPS', () => {
      service.capability = 'webSerial';
      mockCapabilities.isSupported.mockReturnValue(true);
      mockCapabilities.requiresSecureContext.mockReturnValue(true);
      mockCapabilities.isSecureContext.mockReturnValue(false);

      let caught: unknown;
      try {
        service.testEnsureSupported();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect(caught).toBeInstanceOf(BrowserApiError);
      expect((caught as BrowserApiError).code).toBe('INSECURE_CONTEXT');
      expect((caught as BrowserApiError).apiName).toBe('TestApi');
      expect((caught as BrowserApiError).message).toBe(
        'TestApi API requires a secure context (HTTPS)',
      );
    });

    it('does not throw when capability does not require a secure context in an insecure context', () => {
      service.capability = 'webSocket';
      mockCapabilities.isSupported.mockReturnValue(true);
      mockCapabilities.requiresSecureContext.mockReturnValue(false);
      mockCapabilities.isSecureContext.mockReturnValue(false);

      expect(() => service.testEnsureSupported()).not.toThrow();
    });
  });

  describe('createError and logging', () => {
    it('creates BrowserApiError with cause, apiName, and default or custom code', () => {
      const cause = new Error('root cause');
      const err = service.testCreateError('failed operation', cause);
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(BrowserApiError);
      expect(err.name).toBe('BrowserApiError');
      expect(err.code).toBe('OPERATION_FAILED');
      expect(err.apiName).toBe('TestApi');
      expect(err.message).toBe('failed operation');
      expect(err.cause).toBe(cause);

      const customErr = service.testCreateError('needs https', undefined, 'INSECURE_CONTEXT');
      expect(customErr.code).toBe('INSECURE_CONTEXT');
      expect(customErr.apiName).toBe('TestApi');
    });

    it('delegates log messages with API prefix to logger', () => {
      service.testLogError('something broke', { code: 500 });
      expect(mockLogger.error).toHaveBeenCalledWith('[TestApi] something broke', { code: 500 });

      service.testLogWarn('deprecated call');
      expect(mockLogger.warn).toHaveBeenCalledWith('[TestApi] deprecated call');

      service.testLogInfo('connected');
      expect(mockLogger.info).toHaveBeenCalledWith('[TestApi] connected');

      service.testLogDebug('state tick');
      expect(mockLogger.debug).toHaveBeenCalledWith('[TestApi] state tick');
    });
  });
});
