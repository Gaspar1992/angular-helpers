import { TestBed } from '@angular/core/testing';
import {
  DOCUMENT,
  PLATFORM_ID,
  EnvironmentInjector,
  createEnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { injectDocumentTitle } from './inject-document-title';
import { describe, it, expect, beforeEach } from 'vitest';

describe('injectDocumentTitle', () => {
  let mockDocument: any;

  beforeEach(() => {
    mockDocument = {
      title: 'Original Title',
    };
  });

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectDocumentTitle()).toThrow(/injectDocumentTitle/);
  });

  it('should be SSR safe and not modify document title', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectDocumentTitle('New Title');
      expect(ref.title()).toBe('New Title');
      expect(mockDocument.title).toBe('Original Title');
    });
  });

  it('should sync title signal with document title in browser', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectDocumentTitle('Initial Title');
      // Initially, title signal is set
      expect(ref.title()).toBe('Initial Title');

      // Wait for effect to propagate
      TestBed.flushEffects();
      expect(mockDocument.title).toBe('Initial Title');

      // Update the title signal
      ref.title.set('Updated Title');
      TestBed.flushEffects();
      expect(mockDocument.title).toBe('Updated Title');
    });
  });

  it('should restore original title on destroy if restoreOnDestroy is true', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    runInInjectionContext(childInjector, () => {
      injectDocumentTitle('Temporary Title', { restoreOnDestroy: true });
    });

    TestBed.flushEffects();
    expect(mockDocument.title).toBe('Temporary Title');

    childInjector.destroy();
    expect(mockDocument.title).toBe('Original Title');
  });

  it('should NOT restore original title on destroy if restoreOnDestroy is false/omitted', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    runInInjectionContext(childInjector, () => {
      injectDocumentTitle('Temporary Title');
    });

    TestBed.flushEffects();
    expect(mockDocument.title).toBe('Temporary Title');

    childInjector.destroy();
    expect(mockDocument.title).toBe('Temporary Title');
  });

  it('should react to Signal<string> input and support immediate: false, pause, resume, and stop', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const titleSource = signal('Dynamic 1');
      const ref = injectDocumentTitle(titleSource, { immediate: false });

      expect(ref.title()).toBe('Dynamic 1');
      expect(ref.isActive()).toBe(false);
      TestBed.flushEffects();
      expect(mockDocument.title).toBe('Original Title');

      ref.resume();
      expect(ref.isActive()).toBe(true);
      TestBed.flushEffects();
      expect(mockDocument.title).toBe('Dynamic 1');

      titleSource.set('Dynamic 2');
      TestBed.flushEffects();
      expect(ref.title()).toBe('Dynamic 2');
      expect(mockDocument.title).toBe('Dynamic 2');

      ref.pause();
      expect(ref.isActive()).toBe(false);
      titleSource.set('Paused Title');
      TestBed.flushEffects();
      expect(mockDocument.title).toBe('Dynamic 2');

      ref.resume();
      expect(ref.isActive()).toBe(true);
      TestBed.flushEffects();
      expect(mockDocument.title).toBe('Paused Title');

      ref.stop();
      expect(ref.isActive()).toBe(false);
      ref.resume();
      expect(ref.isActive()).toBe(false);

      ref.title.set('After Stop');
      TestBed.flushEffects();
      expect(mockDocument.title).toBe('Paused Title');
    });
  });

  it('should keep isActive false during SSR', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectDocumentTitle(signal('SSR Title'));
      expect(ref.title()).toBe('SSR Title');
      expect(ref.isActive()).toBe(false);
      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(mockDocument.title).toBe('Original Title');
    });
  });
});
