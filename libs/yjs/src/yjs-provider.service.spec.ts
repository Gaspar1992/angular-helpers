import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as Y from 'yjs';
import { provideYjsDoc, YJS_DOC, YjsDocService } from './yjs-provider.service';

describe('YjsDocService', () => {
  let service: YjsDocService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [YjsDocService],
    });
    service = TestBed.inject(YjsDocService);
  });

  it('should be created with an initialized Y.Doc instance', () => {
    expect(service).toBeTruthy();
    expect(service.doc).toBeInstanceOf(Y.Doc);
  });

  it('should retrieve a Y.Map by name', () => {
    const map = service.getMap<string>('test-map');
    expect(map).toBeInstanceOf(Y.Map);
    map.set('key', 'value');
    expect(service.doc.getMap('test-map').get('key')).toBe('value');
  });

  it('should retrieve a Y.Array by name', () => {
    const array = service.getArray<number>('test-array');
    expect(array).toBeInstanceOf(Y.Array);
    array.push([1, 2, 3]);
    expect(service.doc.getArray('test-array').toArray()).toEqual([1, 2, 3]);
  });

  it('should retrieve a Y.Text by name', () => {
    const text = service.getText('test-text');
    expect(text).toBeInstanceOf(Y.Text);
    text.insert(0, 'Hello Yjs');
    expect(service.doc.getText('test-text').toString()).toBe('Hello Yjs');
  });

  it('should destroy the Y.Doc when ngOnDestroy is called', () => {
    const destroySpy = vi.spyOn(service.doc, 'destroy');
    service.ngOnDestroy();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  describe('provideYjsDoc reference-counted lifecycle', () => {
    it('should share a named Y.Doc across active child injectors and destroy it when the last one destroys', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child1 = createEnvironmentInjector([provideYjsDoc('room-a')], parent);
      const child2 = createEnvironmentInjector([provideYjsDoc('room-a')], parent);

      const doc1 = child1.get(YJS_DOC);
      const doc2 = child2.get(YJS_DOC);

      expect(doc1).toBe(doc2);
      expect(service.hasDoc('room-a')).toBe(true);

      const destroySpy = vi.spyOn(doc1, 'destroy');

      child1.destroy();
      expect(destroySpy).not.toHaveBeenCalled();
      expect(service.hasDoc('room-a')).toBe(true);

      child2.destroy();
      expect(destroySpy).toHaveBeenCalledTimes(1);
      expect(service.hasDoc('room-a')).toBe(false);
    });

    it('should retain a named Y.Doc when autoDestroy is false', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector(
        [provideYjsDoc('room-b', { autoDestroy: false })],
        parent,
      );

      const doc = child.get(YJS_DOC);
      const destroySpy = vi.spyOn(doc, 'destroy');

      child.destroy();

      expect(destroySpy).not.toHaveBeenCalled();
      expect(service.hasDoc('room-b')).toBe(true);
    });

    it('should return the default root Y.Doc without destroying it when name is omitted', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([provideYjsDoc()], parent);

      const doc = child.get(YJS_DOC);
      expect(doc).toBe(service.doc);

      const destroySpy = vi.spyOn(service.doc, 'destroy');
      child.destroy();

      expect(destroySpy).not.toHaveBeenCalled();
    });

    it('should clear ref counts on manual destroyDoc and ignore stale injector teardowns', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child1 = createEnvironmentInjector([provideYjsDoc('room-c')], parent);
      const originalDoc = child1.get(YJS_DOC);
      const originalDestroySpy = vi.spyOn(originalDoc, 'destroy');

      service.destroyDoc('room-c');
      expect(originalDestroySpy).toHaveBeenCalledTimes(1);
      expect(service.hasDoc('room-c')).toBe(false);

      const child2 = createEnvironmentInjector([provideYjsDoc('room-c')], parent);
      const replacementDoc = child2.get(YJS_DOC);
      const replacementDestroySpy = vi.spyOn(replacementDoc, 'destroy');

      expect(replacementDoc).not.toBe(originalDoc);

      // Destroying the stale first injector must not touch the replacement doc
      child1.destroy();
      expect(replacementDestroySpy).not.toHaveBeenCalled();
      expect(service.hasDoc('room-c')).toBe(true);

      // Destroying the second injector cleans up the replacement doc
      child2.destroy();
      expect(replacementDestroySpy).toHaveBeenCalledTimes(1);
      expect(service.hasDoc('room-c')).toBe(false);
    });
  });
});
