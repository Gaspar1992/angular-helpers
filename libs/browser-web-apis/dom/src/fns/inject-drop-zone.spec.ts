import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { injectDropZone } from './inject-drop-zone';

interface MockDataTransfer {
  files: File[];
  items?: Array<{ kind: string; type: string }>;
  dropEffect: DataTransfer['dropEffect'];
}

function createDragEvent(
  type: 'dragenter' | 'dragover' | 'dragleave' | 'drop',
  dataTransfer?: Partial<MockDataTransfer> | null,
): DragEvent {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  if (dataTransfer !== null) {
    const dt: MockDataTransfer = {
      files: dataTransfer?.files ?? [],
      items: dataTransfer?.items,
      dropEffect: dataTransfer?.dropEffect ?? 'none',
    };
    Object.defineProperty(event, 'dataTransfer', {
      value: dt,
      configurable: true,
    });
  }
  return event;
}

function createFile(name: string, type: string, content = 'test'): File {
  return new File([content], name, { type });
}

describe('injectDropZone', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context without an explicit injector', () => {
    const el = document.createElement('div');
    expect(() => injectDropZone(el)).toThrow(/injectDropZone/);
  });

  it('should work outside an injection context when an explicit injector is provided', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const target = document.createElement('div');
    container.appendChild(target);
    const file = createFile('hello.txt', 'text/plain');

    const { files, isOverDropZone, stop } = injectDropZone(target, { injector });

    target.dispatchEvent(
      createDragEvent('dragenter', {
        files: [file],
        items: [{ kind: 'file', type: 'text/plain' }],
      }),
    );
    expect(isOverDropZone()).toBe(true);

    target.dispatchEvent(
      createDragEvent('drop', {
        files: [file],
        items: [{ kind: 'file', type: 'text/plain' }],
      }),
    );
    expect(isOverDropZone()).toBe(false);
    expect(files()).toEqual([file]);

    stop();
  });

  it('should attach to ElementRef and reactive Signal targets and rebind cleanly', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el1 = document.createElement('div');
    const el2 = document.createElement('div');
    container.append(el1, el2);

    const targetSignal = signal<Element | ElementRef<Element> | null>(null);
    const file1 = createFile('a.png', 'image/png');
    const file2 = createFile('b.png', 'image/png');

    TestBed.runInInjectionContext(() => {
      const { files, isOverDropZone, stop } = injectDropZone(targetSignal);
      TestBed.tick();

      // Null target -> no-op
      el1.dispatchEvent(createDragEvent('drop', { files: [file1] }));
      expect(files()).toBeNull();

      // Bind to ElementRef(el1)
      targetSignal.set(new ElementRef(el1));
      TestBed.tick();

      el1.dispatchEvent(createDragEvent('dragenter', { files: [file1] }));
      expect(isOverDropZone()).toBe(true);
      el1.dispatchEvent(createDragEvent('drop', { files: [file1] }));
      expect(files()).toEqual([file1]);
      expect(isOverDropZone()).toBe(false);

      // Switch to el2: el1 should no longer respond
      targetSignal.set(el2);
      TestBed.tick();

      el1.dispatchEvent(createDragEvent('drop', { files: [file2] }));
      expect(files()).toEqual([file1]);

      el2.dispatchEvent(createDragEvent('drop', { files: [file2] }));
      expect(files()).toEqual([file2]);

      stop();
    });
  });

  it('should track isOverDropZone with an enter/leave counter across nested children without flicker', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    const child = document.createElement('span');
    target.appendChild(child);
    container.appendChild(target);

    const onEnter = vi.fn();
    const onOver = vi.fn();
    const onLeave = vi.fn();
    const onDrop = vi.fn();
    const file = createFile('photo.png', 'image/png');

    TestBed.runInInjectionContext(() => {
      const { isOverDropZone, files } = injectDropZone(target, {
        onEnter,
        onOver,
        onLeave,
        onDrop,
      });

      expect(isOverDropZone()).toBe(false);

      // Enter outer container (counter = 1)
      target.dispatchEvent(createDragEvent('dragenter', { files: [file] }));
      expect(isOverDropZone()).toBe(true);
      expect(onEnter).toHaveBeenCalledTimes(1);

      // Move into nested child (counter = 2)
      child.dispatchEvent(createDragEvent('dragenter', { files: [file] }));
      expect(isOverDropZone()).toBe(true);

      // Leave outer container while still inside child (counter = 1) -> must NOT flicker to false
      target.dispatchEvent(createDragEvent('dragleave', { files: [file] }));
      expect(isOverDropZone()).toBe(true);

      // Dragover over child
      const overEvent = createDragEvent('dragover', { files: [file] });
      child.dispatchEvent(overEvent);
      expect(overEvent.defaultPrevented).toBe(true);
      expect(overEvent.dataTransfer?.dropEffect).toBe('copy');
      expect(onOver).toHaveBeenCalledTimes(1);

      // Leave child (counter = 0) -> now false
      child.dispatchEvent(createDragEvent('dragleave', { files: [file] }));
      expect(isOverDropZone()).toBe(false);
      expect(onLeave).toHaveBeenCalledTimes(2);

      // Re-enter and drop
      target.dispatchEvent(createDragEvent('dragenter', { files: [file] }));
      expect(isOverDropZone()).toBe(true);
      target.dispatchEvent(createDragEvent('drop', { files: [file] }));
      expect(isOverDropZone()).toBe(false);
      expect(files()).toEqual([file]);
      expect(onDrop).toHaveBeenCalledWith([file], expect.any(Event));
    });
  });

  it('should support shorthand onDrop callback as second argument', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    container.appendChild(target);
    const onDrop = vi.fn();
    const file = createFile('doc.pdf', 'application/pdf');

    TestBed.runInInjectionContext(() => {
      const { files } = injectDropZone(target, onDrop);
      target.dispatchEvent(createDragEvent('drop', { files: [file] }));
      expect(files()).toEqual([file]);
      expect(onDrop).toHaveBeenCalledWith([file], expect.any(Event));
    });
  });

  it('should filter files by dataTypes array (exact, prefix, wildcard) and reject invalid types', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    container.appendChild(target);
    const onDrop = vi.fn();

    const png = createFile('a.png', 'image/png');
    const jpeg = createFile('b.jpg', 'image/jpeg');
    const pdf = createFile('c.pdf', 'application/pdf');

    TestBed.runInInjectionContext(() => {
      const { files, isOverDropZone } = injectDropZone(target, {
        dataTypes: ['image/*'],
        onDrop,
      });

      // Invalid type rejected on dragenter/dragover/drop
      const badEnter = createDragEvent('dragenter', {
        files: [pdf],
        items: [{ kind: 'file', type: 'application/pdf' }],
      });
      target.dispatchEvent(badEnter);
      expect(isOverDropZone()).toBe(false);
      expect(badEnter.defaultPrevented).toBe(false);

      const badOver = createDragEvent('dragover', {
        files: [pdf],
        items: [{ kind: 'file', type: 'application/pdf' }],
      });
      target.dispatchEvent(badOver);
      expect(badOver.defaultPrevented).toBe(false);
      expect(badOver.dataTransfer?.dropEffect).toBe('none');

      target.dispatchEvent(
        createDragEvent('drop', {
          files: [pdf],
          items: [{ kind: 'file', type: 'application/pdf' }],
        }),
      );
      expect(files()).toBeNull();
      expect(onDrop).not.toHaveBeenCalled();

      // Mixed valid + invalid rejected
      target.dispatchEvent(
        createDragEvent('drop', {
          files: [png, pdf],
          items: [
            { kind: 'file', type: 'image/png' },
            { kind: 'file', type: 'application/pdf' },
          ],
        }),
      );
      expect(files()).toBeNull();
      expect(onDrop).not.toHaveBeenCalled();

      // Valid images accepted
      target.dispatchEvent(
        createDragEvent('drop', {
          files: [png, jpeg],
          items: [
            { kind: 'file', type: 'image/png' },
            { kind: 'file', type: 'image/jpeg' },
          ],
        }),
      );
      expect(files()).toEqual([png, jpeg]);
      expect(onDrop).toHaveBeenCalledTimes(1);
    });
  });

  it('should support dataTypes predicate function and custom checkValidity', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target1 = document.createElement('div');
    const target2 = document.createElement('div');
    container.append(target1, target2);

    const json = createFile('data.json', 'application/json');
    const txt = createFile('note.txt', 'text/plain');

    TestBed.runInInjectionContext(() => {
      const zone1 = injectDropZone(target1, {
        dataTypes: (types) => types.includes('application/json'),
      });
      target1.dispatchEvent(
        createDragEvent('drop', {
          files: [txt],
          items: [{ kind: 'file', type: 'text/plain' }],
        }),
      );
      expect(zone1.files()).toBeNull();

      target1.dispatchEvent(
        createDragEvent('drop', {
          files: [json],
          items: [{ kind: 'file', type: 'application/json' }],
        }),
      );
      expect(zone1.files()).toEqual([json]);

      const checkValidity = vi.fn((items: DataTransferItemList) => items.length === 1);
      const zone2 = injectDropZone(target2, { checkValidity });

      target2.dispatchEvent(
        createDragEvent('drop', {
          files: [json, txt],
          items: [
            { kind: 'file', type: 'application/json' },
            { kind: 'file', type: 'text/plain' },
          ],
        }),
      );
      expect(checkValidity).toHaveBeenCalledTimes(1);
      expect(zone2.files()).toBeNull();

      target2.dispatchEvent(
        createDragEvent('drop', {
          files: [json],
          items: [{ kind: 'file', type: 'application/json' }],
        }),
      );
      expect(zone2.files()).toEqual([json]);
    });
  });

  it('should enforce multiple: false by rejecting multi-file drags and accepting single files', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    container.appendChild(target);
    const onDrop = vi.fn();

    const f1 = createFile('1.png', 'image/png');
    const f2 = createFile('2.png', 'image/png');

    TestBed.runInInjectionContext(() => {
      const { files, isOverDropZone } = injectDropZone(target, {
        multiple: false,
        onDrop,
      });

      // Multi-file drag rejected
      target.dispatchEvent(
        createDragEvent('dragenter', {
          files: [f1, f2],
          items: [
            { kind: 'file', type: 'image/png' },
            { kind: 'file', type: 'image/png' },
          ],
        }),
      );
      expect(isOverDropZone()).toBe(false);

      target.dispatchEvent(createDragEvent('drop', { files: [f1, f2] }));
      expect(files()).toBeNull();
      expect(onDrop).not.toHaveBeenCalled();

      // Single-file drag accepted
      target.dispatchEvent(createDragEvent('dragenter', { files: [f1] }));
      expect(isOverDropZone()).toBe(true);

      target.dispatchEvent(createDragEvent('drop', { files: [f1] }));
      expect(files()).toEqual([f1]);
      expect(onDrop).toHaveBeenCalledWith([f1], expect.any(Event));
    });
  });

  it('should handle Safari dragover quirks where dataTransfer.files is empty by checking dataTransfer.items safely', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    container.appendChild(target);
    const onOver = vi.fn();

    TestBed.runInInjectionContext(() => {
      const { isOverDropZone } = injectDropZone(target, {
        dataTypes: ['image/png'],
        onOver,
      });

      // Safari dragenter with empty files[] but populated items[]
      const enterEvent = createDragEvent('dragenter', {
        files: [],
        items: [{ kind: 'file', type: 'image/png' }],
      });
      target.dispatchEvent(enterEvent);
      expect(enterEvent.defaultPrevented).toBe(true);
      expect(isOverDropZone()).toBe(true);

      // Safari dragover with empty files[] and populated items[] (valid)
      const validOver = createDragEvent('dragover', {
        files: [],
        items: [{ kind: 'file', type: 'image/png' }],
      });
      target.dispatchEvent(validOver);
      expect(validOver.defaultPrevented).toBe(true);
      expect(validOver.dataTransfer?.dropEffect).toBe('copy');
      expect(onOver).toHaveBeenCalledTimes(1);

      // Safari dragover where both files[] and items[] are cleared while hovering
      const emptyOver = createDragEvent('dragover', {
        files: [],
        items: [],
      });
      target.dispatchEvent(emptyOver);
      expect(emptyOver.defaultPrevented).toBe(true);
      expect(emptyOver.dataTransfer?.dropEffect).toBe('copy');
      expect(onOver).toHaveBeenCalledTimes(2);

      // Safari dragover with empty files[] and invalid items[]
      const invalidOver = createDragEvent('dragover', {
        files: [],
        items: [{ kind: 'file', type: 'text/plain' }],
      });
      target.dispatchEvent(invalidOver);
      expect(invalidOver.defaultPrevented).toBe(false);
      expect(invalidOver.dataTransfer?.dropEffect).toBe('none');
      expect(onOver).toHaveBeenCalledTimes(2);
    });
  });

  it('should call preventDefault for unhandled events when preventDefaultForUnhandled is true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    container.appendChild(target);
    const pdf = createFile('doc.pdf', 'application/pdf');

    TestBed.runInInjectionContext(() => {
      const { files } = injectDropZone(target, {
        dataTypes: ['image/png'],
        preventDefaultForUnhandled: true,
      });

      const enterEvent = createDragEvent('dragenter', { files: [pdf] });
      const overEvent = createDragEvent('dragover', { files: [pdf] });
      const leaveEvent = createDragEvent('dragleave', { files: [pdf] });
      const dropEvent = createDragEvent('drop', { files: [pdf] });

      target.dispatchEvent(enterEvent);
      target.dispatchEvent(overEvent);
      target.dispatchEvent(leaveEvent);
      target.dispatchEvent(dropEvent);

      expect(enterEvent.defaultPrevented).toBe(true);
      expect(overEvent.defaultPrevented).toBe(true);
      expect(leaveEvent.defaultPrevented).toBe(true);
      expect(dropEvent.defaultPrevented).toBe(true);
      expect(files()).toBeNull();
    });
  });

  it('should clean up listeners on manual stop() and DestroyRef destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const target = document.createElement('div');
    container.appendChild(target);
    const file = createFile('a.txt', 'text/plain');
    const onDrop = vi.fn();

    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    let isOver!: () => boolean;
    let stopFn!: () => void;

    runInInjectionContext(childInjector, () => {
      const zone = injectDropZone(target, { onDrop });
      isOver = zone.isOverDropZone;
      stopFn = zone.stop;
    });

    target.dispatchEvent(createDragEvent('dragenter', { files: [file] }));
    expect(isOver()).toBe(true);

    childInjector.destroy();
    expect(isOver()).toBe(false);

    target.dispatchEvent(createDragEvent('drop', { files: [file] }));
    expect(onDrop).not.toHaveBeenCalled();

    // Idempotent stop
    expect(() => stopFn()).not.toThrow();
  });

  it('should be a safe no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const target = document.createElement('div');
    const addSpy = vi.spyOn(target, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const { files, isOverDropZone, stop } = injectDropZone(target);
      expect(addSpy).not.toHaveBeenCalled();
      expect(files()).toBeNull();
      expect(isOverDropZone()).toBe(false);
      expect(() => stop()).not.toThrow();
    });
  });
});
