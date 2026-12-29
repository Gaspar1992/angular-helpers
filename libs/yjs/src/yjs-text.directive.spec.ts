import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as Y from 'yjs';
import { YjsTextDirective } from './yjs-text.directive';

@Component({
  template: `
    <textarea [yjsText]="text()" [origin]="customOrigin()" class="textarea-test"></textarea>
  `,
  imports: [YjsTextDirective],
})
class TestHostComponent {
  readonly text = signal<Y.Text>(new Y.Doc().getText('content'));
  readonly customOrigin = signal<string>('yjs-text-directive');
}

describe('YjsTextDirective', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let component: TestHostComponent;
  let textarea: HTMLTextAreaElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent, YjsTextDirective],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    textarea = fixture.nativeElement.querySelector('textarea');
  });

  it('should initialize textarea with Y.Text content', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    yText.insert(0, 'Hello Collaborative World');

    component.text.set(yText);
    fixture.detectChanges();

    expect(textarea.value).toBe('Hello Collaborative World');
  });

  it('should sync local textarea input events to Y.Text with minimal diff', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    yText.insert(0, 'Hello');

    component.text.set(yText);
    fixture.detectChanges();

    textarea.value = 'Hello Angular';
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(yText.toString()).toBe('Hello Angular');

    // Delete characters from end/middle
    textarea.value = 'Hello';
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(yText.toString()).toBe('Hello');
  });

  it('should ignore input event when value did not change', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    yText.insert(0, 'Unchanged');

    component.text.set(yText);
    fixture.detectChanges();

    const insertSpy = vi.spyOn(yText, 'insert');
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(insertSpy).not.toHaveBeenCalled();
  });

  it('should update textarea and adjust selection when remote edits occur', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    docA.on('update', (u) => Y.applyUpdate(docB, u));
    docB.on('update', (u) => Y.applyUpdate(docA, u));

    const yTextA = docA.getText('content');
    const yTextB = docB.getText('content');
    yTextA.insert(0, 'Prefix Suffix');

    component.text.set(yTextA);
    fixture.detectChanges();

    textarea.focus();
    const setSelectionRangeSpy = vi.spyOn(textarea, 'setSelectionRange');

    // Remote user inserts text
    yTextB.insert(0, 'Start ');

    // Local textarea value should update
    expect(textarea.value).toBe('Start Prefix Suffix');
    expect(setSelectionRangeSpy).toHaveBeenCalled();
  });

  it('should ignore changes originated by the directive itself', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    component.text.set(yText);
    fixture.detectChanges();

    textarea.focus();
    const setSelectionRangeSpy = vi.spyOn(textarea, 'setSelectionRange');

    // Transact with matching origin
    doc.transact(() => {
      yText.insert(0, 'Local edit');
    }, 'yjs-text-directive');

    expect(setSelectionRangeSpy).not.toHaveBeenCalled();
  });

  it('should switch binding and unobserve previous Y.Text when input changes', () => {
    const doc1 = new Y.Doc();
    const text1 = doc1.getText('first');
    text1.insert(0, 'Doc 1');

    const doc2 = new Y.Doc();
    const text2 = doc2.getText('second');
    text2.insert(0, 'Doc 2');

    component.text.set(text1);
    fixture.detectChanges();
    expect(textarea.value).toBe('Doc 1');

    component.text.set(text2);
    fixture.detectChanges();
    expect(textarea.value).toBe('Doc 2');

    // Updating old doc should not change textarea
    text1.insert(5, ' Modified');
    expect(textarea.value).toBe('Doc 2');

    // Updating new doc should change textarea
    text2.insert(5, ' Updated');
    expect(textarea.value).toBe('Doc 2 Updated');
  });

  it('should clean up observers on directive destruction', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    yText.insert(0, 'Active');

    component.text.set(yText);
    fixture.detectChanges();

    fixture.destroy();

    // Updating yText after destroy should not throw
    yText.insert(6, ' more');
    expect(yText.toString()).toBe('Active more');
  });

  it('should not call yText.toString() during local InputEvent inserts, deletes, and remote string-only edits', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    docA.on('update', (u) => Y.applyUpdate(docB, u));
    docB.on('update', (u) => Y.applyUpdate(docA, u));

    const yTextA = docA.getText('content');
    const yTextB = docB.getText('content');
    yTextA.insert(0, 'Hello World');

    component.text.set(yTextA);
    fixture.detectChanges();

    const toStringSpy = vi.spyOn(yTextA, 'toString');

    // Insert in the middle via InputEvent fast path
    textarea.value = 'Hello, World';
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: ',' }));

    // Insert at the start via InputEvent fast path
    textarea.value = '>Hello, World';
    textarea.setSelectionRange(1, 1);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '>' }));

    // Insert at the end via InputEvent fast path
    textarea.value = '>Hello, World!';
    textarea.setSelectionRange(14, 14);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '!' }));

    // Insert line break via InputEvent fast path
    textarea.value = '>Hello,\n World!';
    textarea.setSelectionRange(8, 8);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertLineBreak', data: null }));

    // Backspace via InputEvent fast path
    textarea.value = '>Hello, World!';
    textarea.setSelectionRange(7, 7);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));

    // Forward delete via InputEvent fast path
    textarea.value = '>Hello,World!';
    textarea.setSelectionRange(7, 7);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentForward' }));

    // Remote string-only insert and delete
    yTextB.insert(0, 'Remote: ');
    yTextB.delete(0, 2);

    expect(toStringSpy).not.toHaveBeenCalled();
    expect(textarea.value).toBe('mote: >Hello,World!');

    toStringSpy.mockRestore();
    expect(yTextA.toString()).toBe('mote: >Hello,World!');
    expect(yTextB.toString()).toBe('mote: >Hello,World!');
  });

  it('should produce identical Y.Text content for fast-path and fallback edits (selection replace, paste, IME, synthetic Event)', () => {
    const docFast = new Y.Doc();
    const yTextFast = docFast.getText('content');
    yTextFast.insert(0, 'alpha beta gamma');

    const docFallback = new Y.Doc();
    const yTextFallback = docFallback.getText('content');
    yTextFallback.insert(0, 'alpha beta gamma');

    // Run fast-path and fallback edits on the directive
    component.text.set(yTextFast);
    fixture.detectChanges();

    const toStringSpy = vi.spyOn(yTextFast, 'toString');

    // Selection replacement (inputType insertText with length delta mismatch -> fallback diff)
    textarea.value = 'alpha BETA gamma';
    textarea.setSelectionRange(10, 10);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'BETA' }));

    // Paste (insertFromPaste -> fallback diff)
    textarea.value = 'alpha PASTED gamma';
    textarea.setSelectionRange(12, 12);
    textarea.dispatchEvent(
      new InputEvent('input', { inputType: 'insertFromPaste', data: 'PASTED' }),
    );

    // IME compositionstart suppresses intermediate input; compositionend commits via fallback diff
    textarea.dispatchEvent(new CompositionEvent('compositionstart'));
    textarea.value = 'alpha 変換中 gamma';
    textarea.dispatchEvent(
      new InputEvent('input', { inputType: 'insertCompositionText', data: '変換中' }),
    );
    expect(yTextFast.length).toBe('alpha PASTED gamma'.length);

    textarea.value = 'alpha 変換 gamma';
    textarea.dispatchEvent(new CompositionEvent('compositionend', { data: '変換' }));

    // Synthetic Event('input') -> fallback diff
    textarea.value = 'alpha 変換 delta';
    textarea.dispatchEvent(new Event('input'));

    expect(toStringSpy).not.toHaveBeenCalled();
    toStringSpy.mockRestore();

    // Apply the exact same final state via synthetic events on docFallback
    component.text.set(yTextFallback);
    fixture.detectChanges();
    textarea.value = 'alpha 変換 delta';
    textarea.dispatchEvent(new Event('input'));

    expect(yTextFast.toString()).toBe('alpha 変換 delta');
    expect(yTextFast.toString()).toBe(yTextFallback.toString());
  });

  it('should fall back safely when InputEvent preconditions fail (boundary mismatch, non-collapsed selection, empty data)', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    yText.insert(0, 'abcdef');

    component.text.set(yText);
    fixture.detectChanges();

    // Non-collapsed selection -> fallback
    textarea.value = 'abXYef';
    textarea.setSelectionRange(2, 4);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'XY' }));
    expect(yText.toString()).toBe('abXYef');

    // Empty data on insertText -> fallback
    textarea.value = 'abXYZef';
    textarea.setSelectionRange(5, 5);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '' }));
    expect(yText.toString()).toBe('abXYZef');

    // Slice mismatch on insertText (data does not match inserted slice) -> fallback
    textarea.value = 'abXYZZef';
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'Q' }));
    expect(yText.toString()).toBe('abXYZZef');

    // Right-boundary mismatch on insertText (changed char at selectionStart) -> fallback
    textarea.value = 'abXYZ!Gef';
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '!' }));
    expect(yText.toString()).toBe('abXYZ!Gef');

    // Non-shrinking deleteContentBackward -> fallback
    textarea.value = 'abXYZ!Gef+';
    textarea.setSelectionRange(10, 10);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
    expect(yText.toString()).toBe('abXYZ!Gef+');

    // Boundary mismatch on deleteContentBackward (changed char at deletePos - 1) -> fallback
    textarea.value = 'abQWZ!Gef';
    textarea.setSelectionRange(4, 4);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
    expect(yText.toString()).toBe('abQWZ!Gef');

    // Right-boundary mismatch on deleteContentForward (changed char at deletePos) -> fallback
    textarea.value = 'abQW?Gef';
    textarea.setSelectionRange(4, 4);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentForward' }));
    expect(yText.toString()).toBe('abQW?Gef');
  });

  it('should support detached Y.Text instances without a Y.Doc across multiple edits', () => {
    const detached = new Y.Text();
    component.text.set(detached);
    fixture.detectChanges();

    textarea.value = 'Hello';
    textarea.setSelectionRange(5, 5);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'Hello' }));

    textarea.value = 'Hello!';
    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '!' }));

    textarea.value = 'ello!';
    textarea.setSelectionRange(0, 0);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));

    const doc = new Y.Doc();
    doc.getMap('holder').set('text', detached);
    expect(detached.toString()).toBe('ello!');
  });

  it('should fall back to yText.toString() on non-string embeds in event.delta without drifting', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    yText.insert(0, 'Before After');

    component.text.set(yText);
    fixture.detectChanges();

    const toStringSpy = vi.spyOn(yText, 'toString');

    // Insert a non-string embed (object) in a remote transaction
    doc.transact(() => {
      yText.insertEmbed(7, { image: 'pic.png' });
    }, 'remote');

    expect(toStringSpy).toHaveBeenCalledTimes(1);
    expect(textarea.value).toBe('Before After');

    // Subsequent local edit before the embed resyncs cleanly without drifting
    textarea.value = '!Before After';
    textarea.setSelectionRange(1, 1);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '!' }));

    toStringSpy.mockRestore();
    expect(yText.toString()).toBe('!Before After');
  });

  it('should silently update mirroredValue on external same-origin transactions without touching el.value or selection', () => {
    const doc = new Y.Doc();
    const yText = doc.getText('content');
    yText.insert(0, 'Hello');

    component.text.set(yText);
    fixture.detectChanges();

    textarea.focus();
    const setSelectionRangeSpy = vi.spyOn(textarea, 'setSelectionRange');
    const toStringSpy = vi.spyOn(yText, 'toString');

    // External transaction using the same origin as the directive
    doc.transact(() => {
      yText.insert(5, ' World');
    }, 'yjs-text-directive');

    expect(setSelectionRangeSpy).not.toHaveBeenCalled();
    expect(textarea.value).toBe('Hello');
    expect(toStringSpy).not.toHaveBeenCalled();

    // Subsequent local edit sees the updated mirroredValue ('Hello World') and diffs cleanly
    textarea.value = 'Hello World!';
    textarea.setSelectionRange(12, 12);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '!' }));

    expect(toStringSpy).not.toHaveBeenCalled();
    toStringSpy.mockRestore();
    expect(yText.toString()).toBe('Hello World!');
  });

  it('should reset mirroredValue when switching [yjsText] to a new Y.Text instance', () => {
    const doc1 = new Y.Doc();
    const text1 = doc1.getText('first');
    text1.insert(0, 'First Document');

    const doc2 = new Y.Doc();
    const text2 = doc2.getText('second');
    text2.insert(0, 'Second');

    component.text.set(text1);
    fixture.detectChanges();

    component.text.set(text2);
    fixture.detectChanges();

    const toStringSpy2 = vi.spyOn(text2, 'toString');
    textarea.value = 'Second!';
    textarea.setSelectionRange(7, 7);
    textarea.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '!' }));

    // Old Y.Text mutations must not affect new binding or textarea
    text1.insert(0, 'Ignored ');
    expect(textarea.value).toBe('Second!');
    expect(toStringSpy2).not.toHaveBeenCalled();

    toStringSpy2.mockRestore();
    expect(text2.toString()).toBe('Second!');
  });

  it('should fall back cleanly on non-text input elements where selectionStart is null', async () => {
    @Component({
      template: `<input type="email" [yjsText]="text()" />`,
      imports: [YjsTextDirective],
    })
    class EmailInputHostComponent {
      readonly text = signal<Y.Text>(new Y.Doc().getText('email'));
    }

    const emailFixture = TestBed.createComponent(EmailInputHostComponent);
    const doc = new Y.Doc();
    const yText = doc.getText('email');
    yText.insert(0, 'user@example.com');
    emailFixture.componentInstance.text.set(yText);
    emailFixture.detectChanges();

    const inputEl = emailFixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(inputEl.selectionStart).toBeNull();

    const toStringSpy = vi.spyOn(yText, 'toString');
    inputEl.value = 'user@example.org';
    inputEl.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'org' }));

    expect(toStringSpy).not.toHaveBeenCalled();
    toStringSpy.mockRestore();
    expect(yText.toString()).toBe('user@example.org');

    emailFixture.destroy();
  });
});
