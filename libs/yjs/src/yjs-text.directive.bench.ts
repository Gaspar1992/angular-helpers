import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { bench, describe } from 'vitest';
import * as Y from 'yjs';
import { YjsTextDirective } from './yjs-text.directive';

@Component({
  template: `<textarea [yjsText]="text()"></textarea>`,
  imports: [YjsTextDirective],
})
class BenchHostComponent {
  readonly text = signal<Y.Text>(new Y.Doc().getText('content'));
}

function buildContiguousDoc(length: number): { doc: Y.Doc; yText: Y.Text } {
  const doc = new Y.Doc();
  const yText = doc.getText('content');
  yText.insert(0, 'a'.repeat(length));
  return { doc, yText };
}

function buildFragmentedDoc(length: number): { doc: Y.Doc; yText: Y.Text } {
  const doc = new Y.Doc();
  const yText = doc.getText('content');
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  doc.transact(() => {
    for (let i = 0; i < length; i++) {
      // Inserting at index 0 prevents Yjs from coalescing adjacent items into one struct
      yText.insert(0, chars[i % chars.length]);
    }
  });
  return { doc, yText };
}

function mountDirective(yText: Y.Text): {
  textarea: HTMLTextAreaElement;
  destroy: () => void;
} {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [BenchHostComponent],
  });
  const fixture = TestBed.createComponent(BenchHostComponent);
  fixture.componentInstance.text.set(yText);
  fixture.detectChanges();
  const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
  return {
    textarea,
    destroy: () => fixture.destroy(),
  };
}

function baselineSyncInput(yText: Y.Text, nextVal: string, origin: string): void {
  const currentVal = yText.toString();
  if (nextVal === currentVal) return;

  const doc = yText.doc;
  const applyDiff = () => {
    let start = 0;
    while (
      start < currentVal.length &&
      start < nextVal.length &&
      currentVal.charCodeAt(start) === nextVal.charCodeAt(start)
    ) {
      start++;
    }

    let oldEnd = currentVal.length;
    let newEnd = nextVal.length;
    while (
      oldEnd > start &&
      newEnd > start &&
      currentVal.charCodeAt(oldEnd - 1) === nextVal.charCodeAt(newEnd - 1)
    ) {
      oldEnd--;
      newEnd--;
    }

    const deleteCount = oldEnd - start;
    const insertStr = nextVal.slice(start, newEnd);
    if (deleteCount > 0) {
      yText.delete(start, deleteCount);
    }
    if (insertStr.length > 0) {
      yText.insert(start, insertStr);
    }
  };

  if (doc) {
    doc.transact(applyDiff, origin);
  } else {
    applyDiff();
  }
}

function transformIndexByDeltaBaseline(
  index: number,
  delta: Array<{ retain?: number; insert?: unknown; delete?: number }>,
): number {
  let cursor = 0;
  let shifted = index;

  for (const op of delta) {
    if (typeof op.retain === 'number') {
      cursor += op.retain;
    } else if (op.insert !== undefined) {
      const insertLen = typeof op.insert === 'string' ? op.insert.length : 1;
      if (cursor <= shifted) {
        shifted += insertLen;
      }
      cursor += insertLen;
    } else if (typeof op.delete === 'number') {
      if (cursor < shifted) {
        const removedBefore = Math.min(op.delete, shifted - cursor);
        shifted -= removedBefore;
      }
    }
  }

  return Math.max(0, shifted);
}

function mountBaseline(yText: Y.Text): HTMLTextAreaElement {
  const el = document.createElement('textarea');
  el.value = yText.toString();

  yText.observe((event, transaction) => {
    if (transaction.origin === 'yjs-text-directive') {
      return;
    }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    transformIndexByDeltaBaseline(start, event.delta);
    transformIndexByDeltaBaseline(end, event.delta);
    el.value = yText.toString();
  });

  el.addEventListener('input', () => {
    baselineSyncInput(yText, el.value, 'yjs-text-directive');
  });

  return el;
}

describe('YjsTextDirective local keystrokes (100k contiguous document)', () => {
  const opt = buildContiguousDoc(100_000);
  const optMounted = mountDirective(opt.yText);

  bench(
    'optimized: 500 local keystrokes (mirrored cursor-hint fast path)',
    () => {
      const pos = 50_000;
      const el = optMounted.textarea;
      for (let i = 0; i < 250; i++) {
        const val = el.value;
        el.value = `${val.slice(0, pos + i)}x${val.slice(pos + i)}`;
        el.setSelectionRange(pos + i + 1, pos + i + 1);
        el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'x' }));
      }
      for (let i = 249; i >= 0; i--) {
        const val = el.value;
        el.value = `${val.slice(0, pos + i)}${val.slice(pos + i + 1)}`;
        el.setSelectionRange(pos + i, pos + i);
        el.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
      }
      if (el.value !== opt.yText.toString()) {
        throw new Error('Optimized 100k contiguous mismatch');
      }
    },
    { iterations: 5 },
  );

  const base = buildContiguousDoc(100_000);
  const baseEl = mountBaseline(base.yText);

  bench(
    'baseline: 500 local keystrokes (yText.toString() + full charCodeAt scan)',
    () => {
      const pos = 50_000;
      for (let i = 0; i < 250; i++) {
        const val = baseEl.value;
        baseEl.value = `${val.slice(0, pos + i)}x${val.slice(pos + i)}`;
        baseEl.setSelectionRange(pos + i + 1, pos + i + 1);
        baseEl.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'x' }));
      }
      for (let i = 249; i >= 0; i--) {
        const val = baseEl.value;
        baseEl.value = `${val.slice(0, pos + i)}${val.slice(pos + i + 1)}`;
        baseEl.setSelectionRange(pos + i, pos + i);
        baseEl.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
      }
      if (baseEl.value !== base.yText.toString()) {
        throw new Error('Baseline 100k contiguous mismatch');
      }
    },
    { iterations: 3 },
  );
});

describe('YjsTextDirective local keystrokes (50k fragmented document)', () => {
  const opt = buildFragmentedDoc(50_000);
  const optMounted = mountDirective(opt.yText);

  bench(
    'optimized: 500 local keystrokes (mirrored cursor-hint fast path)',
    () => {
      const pos = 25_000;
      const el = optMounted.textarea;
      for (let i = 0; i < 250; i++) {
        const val = el.value;
        el.value = `${val.slice(0, pos + i)}x${val.slice(pos + i)}`;
        el.setSelectionRange(pos + i + 1, pos + i + 1);
        el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'x' }));
      }
      for (let i = 249; i >= 0; i--) {
        const val = el.value;
        el.value = `${val.slice(0, pos + i)}${val.slice(pos + i + 1)}`;
        el.setSelectionRange(pos + i, pos + i);
        el.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
      }
      if (el.value !== opt.yText.toString()) {
        throw new Error('Optimized 50k fragmented mismatch');
      }
    },
    { iterations: 5 },
  );

  const base = buildFragmentedDoc(50_000);
  const baseEl = mountBaseline(base.yText);

  bench(
    'baseline: 500 local keystrokes (yText.toString() + full charCodeAt scan)',
    () => {
      const pos = 25_000;
      for (let i = 0; i < 250; i++) {
        const val = baseEl.value;
        baseEl.value = `${val.slice(0, pos + i)}x${val.slice(pos + i)}`;
        baseEl.setSelectionRange(pos + i + 1, pos + i + 1);
        baseEl.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'x' }));
      }
      for (let i = 249; i >= 0; i--) {
        const val = baseEl.value;
        baseEl.value = `${val.slice(0, pos + i)}${val.slice(pos + i + 1)}`;
        baseEl.setSelectionRange(pos + i, pos + i);
        baseEl.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
      }
      if (baseEl.value !== base.yText.toString()) {
        throw new Error('Baseline 50k fragmented mismatch');
      }
    },
    { iterations: 1 },
  );
});

describe('YjsTextDirective remote edits (50k fragmented document)', () => {
  const opt = buildFragmentedDoc(50_000);
  const optMounted = mountDirective(opt.yText);

  bench(
    'optimized: 500 remote single-character edits (incremental event.delta sync)',
    () => {
      const pos = 25_000;
      for (let i = 0; i < 250; i++) {
        opt.doc.transact(() => {
          opt.yText.insert(pos + i, 'z');
        }, 'remote');
      }
      for (let i = 249; i >= 0; i--) {
        opt.doc.transact(() => {
          opt.yText.delete(pos + i, 1);
        }, 'remote');
      }
      if (optMounted.textarea.value !== opt.yText.toString()) {
        throw new Error('Optimized remote 50k fragmented mismatch');
      }
    },
    { iterations: 1 },
  );

  const base = buildFragmentedDoc(50_000);
  const baseEl = mountBaseline(base.yText);

  bench(
    'baseline: 500 remote single-character edits (yText.toString() on every update)',
    () => {
      const pos = 25_000;
      for (let i = 0; i < 250; i++) {
        base.doc.transact(() => {
          base.yText.insert(pos + i, 'z');
        }, 'remote');
      }
      for (let i = 249; i >= 0; i--) {
        base.doc.transact(() => {
          base.yText.delete(pos + i, 1);
        }, 'remote');
      }
      if (baseEl.value !== base.yText.toString()) {
        throw new Error('Baseline remote 50k fragmented mismatch');
      }
    },
    { iterations: 1 },
  );
});
