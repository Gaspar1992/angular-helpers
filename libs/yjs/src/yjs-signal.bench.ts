import { bench, describe } from 'vitest';
import * as Y from 'yjs';
import { getSnapshot, yjsSignal } from './yjs-signal';

interface BenchRecord {
  id: string;
  title: string;
  count: number;
  active: boolean;
}

const keys50 = Array.from({ length: 50 }, (_, idx) => [`key-${idx}`, `value-${idx}`] as const);

function build500ItemDoc(): { doc: Y.Doc; yArray: Y.Array<Y.Map<any>> } {
  const doc = new Y.Doc();
  const yArray = doc.getArray<Y.Map<any>>('records');
  doc.transact(() => {
    const items: Y.Map<any>[] = [];
    for (let i = 0; i < 500; i++) {
      const m = new Y.Map<any>();
      m.set('id', `item-${i}`);
      m.set('title', `Record #${i}`);
      m.set('count', i);
      m.set('active', i % 2 === 0);
      items.push(m);
    }
    yArray.insert(0, items);
  });
  return { doc, yArray };
}

describe('yjs CRDT sync & text splice benchmarks', () => {
  bench('Y.Doc Y.Map: write 50 keys + encode/apply update to peer', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const mapA = docA.getMap<string>('state');

    docA.transact(() => {
      for (const [k, v] of keys50) {
        mapA.set(k, v);
      }
    });

    const update = Y.encodeStateAsUpdate(docA);
    Y.applyUpdate(docB, update);
  });

  bench('Y.Text: 20 incremental insert/delete splices', () => {
    const doc = new Y.Doc();
    const text = doc.getText('editor');
    text.insert(0, 'Initial collaborative document content');

    for (let i = 0; i < 20; i++) {
      text.insert(7, '+');
      text.delete(7, 1);
    }
  });
});

describe('yjsSignal 500-item Y.Array<Y.Map> reconciliation & delta patching', () => {
  bench('local single-field updates x50 (recursive reconcileArray, preserves Y.Map)', () => {
    const { doc, yArray } = build500ItemDoc();
    const sig = yjsSignal<BenchRecord[]>(yArray);
    let emittedBytes = 0;
    doc.on('update', (u: Uint8Array) => {
      emittedBytes += u.byteLength;
    });

    for (let i = 0; i < 50; i++) {
      sig.update((items) =>
        items.map((item, idx) => (idx === i ? { ...item, count: item.count + 1 } : item)),
      );
    }

    if (emittedBytes >= 2000) {
      throw new Error(`Expected < 2000 emitted bytes, got ${emittedBytes}`);
    }
  });

  bench('baseline local updates x50 (destructive delete+insert replace)', () => {
    const { doc, yArray } = build500ItemDoc();
    let emittedBytes = 0;
    doc.on('update', (u: Uint8Array) => {
      emittedBytes += u.byteLength;
    });
    let snapshot = getSnapshot<BenchRecord[]>(yArray);

    for (let i = 0; i < 50; i++) {
      snapshot = snapshot.map((item, idx) =>
        idx === i ? { ...item, count: item.count + 1 } : item,
      );
      doc.transact(() => {
        yArray.delete(0, yArray.length);
        yArray.insert(0, snapshot as unknown as Y.Map<any>[]);
      }, 'baseline');
    }

    if (emittedBytes <= 0) {
      throw new Error('Expected non-zero baseline bytes');
    }
  });

  const remoteInc = build500ItemDoc();
  const remoteIncSig = yjsSignal<BenchRecord[]>(remoteInc.yArray);
  let remoteIncStep = 0;

  bench('remote single-field transactions x100 (incremental Y.YEvent delta patch)', () => {
    for (let i = 0; i < 100; i++) {
      remoteIncStep++;
      remoteInc.doc.transact(() => {
        remoteInc.yArray.get(i % 500).set('count', remoteIncStep);
      }, 'remote-peer');
    }

    if (remoteIncSig()[99].count !== remoteIncStep) {
      throw new Error('Unexpected patched value');
    }
  });

  const remoteBase = build500ItemDoc();
  let remoteBaseLatest: BenchRecord[] = getSnapshot<BenchRecord[]>(remoteBase.yArray);
  let remoteBaseStep = 0;
  remoteBase.yArray.observeDeep(() => {
    remoteBaseLatest = getSnapshot<BenchRecord[]>(remoteBase.yArray);
  });

  bench('baseline remote transactions x100 (full-tree getSnapshot / toJSON)', () => {
    for (let i = 0; i < 100; i++) {
      remoteBaseStep++;
      remoteBase.doc.transact(() => {
        remoteBase.yArray.get(i % 500).set('count', remoteBaseStep);
      }, 'remote-peer');
    }

    if (remoteBaseLatest[99].count !== remoteBaseStep) {
      throw new Error('Unexpected baseline value');
    }
  });
});
