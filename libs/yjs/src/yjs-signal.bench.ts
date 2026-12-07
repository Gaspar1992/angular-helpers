import { bench, describe } from 'vitest';
import * as Y from 'yjs';

const keys50 = Array.from({ length: 50 }, (_, idx) => [`key-${idx}`, `value-${idx}`] as const);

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
