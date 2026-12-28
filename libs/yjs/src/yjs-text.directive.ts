import { Directive, ElementRef, DestroyRef, inject, input, effect } from '@angular/core';
import * as Y from 'yjs';

/**
 * Directive that binds a Y.Text instance to an HTMLInputElement or HTMLTextAreaElement.
 * Automatically synchronizes content bidirectionally and preserves cursor selection during remote concurrent edits.
 *
 * @example
 * ```html
 * <textarea [yjsText]="yTextDoc" class="textarea"></textarea>
 * ```
 */
@Directive({
  selector: 'input[yjsText], textarea[yjsText]',
  host: {
    '(input)': 'onInput($event)',
    '(compositionstart)': 'onCompositionStart()',
    '(compositionend)': 'onCompositionEnd($event)',
  },
})
export class YjsTextDirective {
  private readonly elRef = inject<ElementRef<HTMLInputElement | HTMLTextAreaElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * The Y.Text CRDT shared type to bind.
   */
  readonly yjsText = input.required<Y.Text>();

  /**
   * Transaction origin label for local changes (default: 'yjs-text-directive').
   */
  readonly origin = input<string | symbol>('yjs-text-directive');

  private currentYText: Y.Text | null = null;
  private observer: ((event: Y.YTextEvent, transaction: Y.Transaction) => void) | null = null;
  private isComposing = false;
  private mirroredValue = '';
  private isApplyingLocalEdit = false;

  constructor() {
    effect(() => {
      const yText = this.yjsText();
      this.attachYText(yText);
    });

    this.destroyRef.onDestroy(() => {
      this.detachYText();
    });
  }

  private detachYText(): void {
    if (this.currentYText && this.observer) {
      this.currentYText.unobserve(this.observer);
      this.currentYText = null;
      this.observer = null;
    }
    this.mirroredValue = '';
  }

  private attachYText(yText: Y.Text): void {
    this.detachYText();
    this.currentYText = yText;

    const el = this.elRef.nativeElement;
    this.mirroredValue = yText.toString();
    el.value = this.mirroredValue;

    this.observer = (event: Y.YTextEvent, transaction: Y.Transaction) => {
      if (this.isApplyingLocalEdit) {
        return;
      }

      const applied = applyDeltaToString(this.mirroredValue, event.delta);
      const nextVal =
        applied !== null && applied.length === yText.length ? applied : yText.toString();
      this.mirroredValue = nextVal;

      if (transaction.origin === this.origin()) {
        return;
      }

      const isFocused = el.ownerDocument?.activeElement === el;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;

      const nextStart = transformIndexByDelta(start, event.delta);
      const nextEnd = transformIndexByDelta(end, event.delta);

      el.value = nextVal;

      if (isFocused) {
        try {
          el.setSelectionRange(nextStart, nextEnd);
        } catch {
          // Non-text input types (e.g. email, number) do not support setSelectionRange
        }
      }
    };

    yText.observe(this.observer);
  }

  protected onCompositionStart(): void {
    this.isComposing = true;
  }

  protected onCompositionEnd(event: Event): void {
    this.isComposing = false;
    this.syncInputToYText(event);
  }

  protected onInput(event: Event): void {
    if (this.isComposing || (event as InputEvent).isComposing) {
      return;
    }
    this.syncInputToYText(event);
  }

  private syncInputToYText(event: Event): void {
    const yText = this.currentYText;
    if (!yText) return;

    const el = this.elRef.nativeElement;
    const nextVal = el.value;

    if (yText.doc !== null && this.mirroredValue.length !== yText.length) {
      this.mirroredValue = yText.toString();
    }

    const prevVal = this.mirroredValue;
    if (nextVal === prevVal) return;

    const doc = yText.doc;
    const origin = this.origin();

    const applyMutation = (mutate: () => void) => {
      try {
        this.isApplyingLocalEdit = true;
        if (doc) {
          doc.transact(mutate, origin);
        } else {
          mutate();
        }
        this.mirroredValue = nextVal;
      } finally {
        this.isApplyingLocalEdit = false;
      }
    };

    const fastPathMutation = this.tryBuildFastPathMutation(event, el, yText, prevVal, nextVal);
    if (fastPathMutation) {
      applyMutation(fastPathMutation);
      return;
    }

    applyMutation(() => {
      let start = 0;
      while (
        start < prevVal.length &&
        start < nextVal.length &&
        prevVal.charCodeAt(start) === nextVal.charCodeAt(start)
      ) {
        start++;
      }

      let oldEnd = prevVal.length;
      let newEnd = nextVal.length;
      while (
        oldEnd > start &&
        newEnd > start &&
        prevVal.charCodeAt(oldEnd - 1) === nextVal.charCodeAt(newEnd - 1)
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
    });
  }

  private tryBuildFastPathMutation(
    event: Event,
    el: HTMLInputElement | HTMLTextAreaElement,
    yText: Y.Text,
    prevVal: string,
    nextVal: string,
  ): (() => void) | null {
    if (typeof InputEvent === 'undefined' || !(event instanceof InputEvent)) {
      return null;
    }

    const selectionStart = el.selectionStart;
    if (selectionStart === null || selectionStart !== el.selectionEnd) {
      return null;
    }

    const { inputType } = event;

    if (inputType === 'insertText' || inputType === 'insertLineBreak') {
      const inserted = inputType === 'insertLineBreak' ? '\n' : event.data;
      if (typeof inserted !== 'string' || inserted.length === 0) {
        return null;
      }

      if (nextVal.length !== prevVal.length + inserted.length) {
        return null;
      }

      const insertPos = selectionStart - inserted.length;
      if (insertPos < 0 || nextVal.slice(insertPos, selectionStart) !== inserted) {
        return null;
      }

      if (
        insertPos > 0 &&
        nextVal.charCodeAt(insertPos - 1) !== prevVal.charCodeAt(insertPos - 1)
      ) {
        return null;
      }

      if (
        selectionStart < nextVal.length &&
        nextVal.charCodeAt(selectionStart) !== prevVal.charCodeAt(insertPos)
      ) {
        return null;
      }

      return () => yText.insert(insertPos, inserted);
    }

    if (inputType === 'deleteContentBackward' || inputType === 'deleteContentForward') {
      if (nextVal.length >= prevVal.length) {
        return null;
      }

      const deletePos = selectionStart;
      const deleteCount = prevVal.length - nextVal.length;
      if (deletePos + deleteCount > prevVal.length) {
        return null;
      }

      if (
        deletePos > 0 &&
        nextVal.charCodeAt(deletePos - 1) !== prevVal.charCodeAt(deletePos - 1)
      ) {
        return null;
      }

      if (
        deletePos < nextVal.length &&
        nextVal.charCodeAt(deletePos) !== prevVal.charCodeAt(deletePos + deleteCount)
      ) {
        return null;
      }

      return () => yText.delete(deletePos, deleteCount);
    }

    return null;
  }
}

function applyDeltaToString(
  base: string,
  delta: Array<{ retain?: number; insert?: unknown; delete?: number }>,
): string | null {
  let cursor = 0;
  let result = '';

  for (const op of delta) {
    if (typeof op.retain === 'number') {
      if (op.retain < 0 || cursor + op.retain > base.length) {
        return null;
      }
      result += base.slice(cursor, cursor + op.retain);
      cursor += op.retain;
    } else if (op.insert !== undefined) {
      if (typeof op.insert !== 'string') {
        return null;
      }
      result += op.insert;
    } else if (typeof op.delete === 'number') {
      if (op.delete < 0 || cursor + op.delete > base.length) {
        return null;
      }
      cursor += op.delete;
    }
  }

  if (cursor < base.length) {
    result += base.slice(cursor);
  }

  return result;
}

function transformIndexByDelta(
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
