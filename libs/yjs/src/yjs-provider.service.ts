import {
  DestroyRef,
  Injectable,
  InjectionToken,
  Optional,
  type OnDestroy,
  type Provider,
} from '@angular/core';
import * as Y from 'yjs';

export const YJS_DOC = new InjectionToken<Y.Doc>('YJS_DOC');

export interface ProvideYjsDocOptions {
  /**
   * Whether to automatically release and destroy the named `Y.Doc` when the last
   * providing injector is destroyed (default: true).
   */
  autoDestroy?: boolean;
}

/**
 * Provides a `YJS_DOC` instance backed by {@link YjsDocService}.
 * When `name` is omitted, provides the default shared `Y.Doc`.
 * When `name` is provided, reference-counts active injectors and destroys the named
 * `Y.Doc` when the last consumer injector destroys, unless `options.autoDestroy` is `false`.
 */
export function provideYjsDoc(name?: string, options?: ProvideYjsDocOptions): Provider {
  const autoDestroy = options?.autoDestroy !== false;
  return {
    provide: YJS_DOC,
    useFactory: (service: YjsDocService, destroyRef: DestroyRef | null) => {
      if (!name) {
        return service.doc;
      }
      if (!autoDestroy) {
        return service.getDoc(name);
      }
      const doc = service.acquireDoc(name);
      destroyRef?.onDestroy(() => {
        service.releaseDoc(name, doc);
      });
      return doc;
    },
    deps: [YjsDocService, [new Optional(), DestroyRef]],
  };
}

/**
 * Service providing managed `Y.Doc` instances bound to the Angular DI lifecycle.
 * Supports both the default `doc` and named multi-document rooms via `getDoc(name)`.
 */
@Injectable({ providedIn: 'root' })
export class YjsDocService implements OnDestroy {
  readonly doc = new Y.Doc();
  private readonly namedDocs = new Map<string, Y.Doc>();
  private readonly docRefCounts = new Map<string, number>();

  getDoc(name: string): Y.Doc {
    let named = this.namedDocs.get(name);
    if (!named) {
      named = new Y.Doc();
      this.namedDocs.set(name, named);
    }
    return named;
  }

  /**
   * Acquires a named `Y.Doc` and increments its active consumer reference count.
   */
  acquireDoc(name: string): Y.Doc {
    const named = this.getDoc(name);
    this.docRefCounts.set(name, (this.docRefCounts.get(name) ?? 0) + 1);
    return named;
  }

  /**
   * Releases a consumer reference to a named `Y.Doc`.
   * Destroys and evicts the document when its reference count reaches zero.
   */
  releaseDoc(name: string, doc?: Y.Doc): void {
    const current = this.namedDocs.get(name);
    if (!current || (doc !== undefined && current !== doc)) {
      return;
    }
    const currentCount = this.docRefCounts.get(name);
    if (currentCount === undefined) {
      return;
    }
    if (currentCount <= 1) {
      this.destroyDoc(name);
    } else {
      this.docRefCounts.set(name, currentCount - 1);
    }
  }

  hasDoc(name: string): boolean {
    return this.namedDocs.has(name);
  }

  destroyDoc(name: string): void {
    const named = this.namedDocs.get(name);
    if (named) {
      named.destroy();
      this.namedDocs.delete(name);
    }
    this.docRefCounts.delete(name);
  }

  getMap<T = unknown>(name: string): Y.Map<T> {
    return this.doc.getMap(name);
  }

  getArray<T = unknown>(name: string): Y.Array<T> {
    return this.doc.getArray(name);
  }

  getText(name: string): Y.Text {
    return this.doc.getText(name);
  }

  ngOnDestroy(): void {
    this.doc.destroy();
    for (const named of this.namedDocs.values()) {
      named.destroy();
    }
    this.namedDocs.clear();
    this.docRefCounts.clear();
  }
}
