import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT, PLATFORM_ID } from '@angular/core';
import { ClipboardService } from './clipboard.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';
import { NAVIGATOR, provideUniversalBrowserMocks } from '@angular-helpers/core';

describe('ClipboardService', () => {
  let service: ClipboardService;
  let mockClipboard: any;

  beforeEach(() => {
    mockClipboard = {
      writeText: vi.fn().mockResolvedValue(undefined),
      readText: vi.fn().mockResolvedValue('test clipboard content'),
    };

    vi.stubGlobal('navigator', {
      clipboard: mockClipboard,
    });
    vi.stubGlobal('isSecureContext', true);

    TestBed.configureTestingModule({
      providers: [ClipboardService, BrowserCapabilityService],
    });
    service = TestBed.inject(ClipboardService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should be created and verify support', () => {
    expect(service).toBeTruthy();
    expect(service.isSupported()).toBe(true);
  });

  it('should write text to clipboard', async () => {
    await service.writeText('hello world');
    expect(mockClipboard.writeText).toHaveBeenCalledWith('hello world');
  });

  it('should throw and log when writeText fails', async () => {
    mockClipboard.writeText.mockRejectedValue(new Error('Write error'));
    await expect(service.writeText('hello')).rejects.toThrow('Write error');
  });

  it('should read text from clipboard', async () => {
    const text = await service.readText();
    expect(text).toBe('test clipboard content');
    expect(mockClipboard.readText).toHaveBeenCalled();
  });

  it('should throw and log when readText fails', async () => {
    mockClipboard.readText.mockRejectedValue(new Error('Read error'));
    await expect(service.readText()).rejects.toThrow('Read error');
  });

  it('should throw when navigator.clipboard is not available in ensureSupported', async () => {
    vi.stubGlobal('navigator', {});
    await expect(service.writeText('test')).rejects.toThrow(/clipboard API not supported/i);
    await expect(service.readText()).rejects.toThrow(/clipboard API not supported/i);
  });

  it('should throw when on server platform', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ClipboardService,
        BrowserCapabilityService,
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });
    const serverService = TestBed.inject(ClipboardService);
    expect(serverService.isSupported()).toBe(false);
    await expect(serverService.writeText('test')).rejects.toThrow(/server environment/);
  });

  it('should handle SSR safely under server platform with provideUniversalBrowserMocks() without uncaught TypeError', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ClipboardService,
        BrowserCapabilityService,
        { provide: PLATFORM_ID, useValue: 'server' },
        provideUniversalBrowserMocks(),
      ],
    });
    const serverService = TestBed.inject(ClipboardService);
    expect(serverService.isSupported()).toBe(false);
    await expect(serverService.writeText('test')).rejects.toThrow(/server environment/);
    await expect(serverService.readText()).rejects.toThrow(/server environment/);
  });

  it('should respect DI-overridden NAVIGATOR token without touching globalThis', async () => {
    const diClipboard = {
      writeText: vi.fn().mockResolvedValue(undefined),
      readText: vi.fn().mockResolvedValue('from DI'),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ClipboardService,
        BrowserCapabilityService,
        { provide: NAVIGATOR, useValue: { clipboard: diClipboard } },
      ],
    });
    const diService = TestBed.inject(ClipboardService);
    expect(diService.isSupported()).toBe(true);
    await diService.writeText('hello');
    expect(diClipboard.writeText).toHaveBeenCalledWith('hello');
    await expect(diService.readText()).resolves.toBe('from DI');
  });

  it('should use legacy execCommand fallback when legacy is true and navigator.clipboard is missing in HTTP browser', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('isSecureContext', false);

    const doc = TestBed.inject(DOCUMENT);
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(doc, 'execCommand', {
      value: execCommand,
      configurable: true,
      writable: true,
    });

    await expect(service.writeText('legacy text', { legacy: true })).resolves.toBeUndefined();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(doc.querySelector('textarea')).toBeNull();
  });

  it('should clean up temporary textarea and throw when legacy execCommand fails or throws', async () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('isSecureContext', false);

    const doc = TestBed.inject(DOCUMENT);
    Object.defineProperty(doc, 'execCommand', {
      value: vi.fn().mockReturnValue(false),
      configurable: true,
      writable: true,
    });

    await expect(service.writeText('fail text', { legacy: true })).rejects.toThrow(
      /Legacy clipboard copy failed/i,
    );
    expect(doc.querySelector('textarea')).toBeNull();

    Object.defineProperty(doc, 'execCommand', {
      value: vi.fn().mockImplementation(() => {
        throw new Error('execCommand error');
      }),
      configurable: true,
      writable: true,
    });

    await expect(service.writeText('throw text', { legacy: true })).rejects.toThrow(
      'execCommand error',
    );
    expect(doc.querySelector('textarea')).toBeNull();
  });

  it('should still throw on server platform even when legacy is true', async () => {
    vi.stubGlobal('navigator', {});
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ClipboardService,
        BrowserCapabilityService,
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });
    const serverService = TestBed.inject(ClipboardService);
    expect(serverService.isSupported()).toBe(false);
    await expect(serverService.writeText('test', { legacy: true })).rejects.toThrow(
      /server environment/,
    );
  });
});
