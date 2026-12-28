import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { createMockSignal, withFlushedEffects } from '@angular-helpers/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestingDemoComponent } from './testing-demo.component';
import {
  buildSignalAssertionsSnippetBody,
  TestingSignalAssertionsWidgetComponent,
} from './widgets/testing-signal-assertions-widget.component';

describe('TestingDemoComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestingDemoComponent],
      providers: [provideRouter([])],
    });
  });

  it('toggles navigator.onLine mock and manages in-memory storage entries', () => {
    const fixture = TestBed.createComponent(TestingDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const summary = host.querySelector('[data-testid="testing-mock-summary"]') as HTMLElement;
    expect(summary.textContent).toContain('online=true');

    const toggleBtn = host.querySelector(
      '[data-testid="testing-toggle-online"]',
    ) as HTMLButtonElement;
    toggleBtn.click();
    fixture.detectChanges();
    expect(summary.textContent).toContain('online=false');

    const addBtn = host.querySelector('[data-testid="testing-add-storage"]') as HTMLButtonElement;
    addBtn.click();
    fixture.detectChanges();
    expect(host.textContent).toContain('locale');
    expect(host.textContent).toContain('en-US');
  });

  it('records signal stream emissions and updates assertion statuses', () => {
    const fixture = TestBed.createComponent(TestingDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const incBtn = host.querySelector(
      '[data-testid="testing-emit-increment"]',
    ) as HTMLButtonElement;
    incBtn.click();
    fixture.detectChanges();

    const batchBtn = host.querySelector('[data-testid="testing-emit-batch"]') as HTMLButtonElement;
    batchBtn.click();
    fixture.detectChanges();

    const emissions = host.querySelector('[data-testid="testing-emissions-list"]') as HTMLElement;
    expect(emissions.textContent).toContain('15');

    const assertions = host.querySelector('[data-testid="testing-assertions-list"]') as HTMLElement;
    expect(assertions.textContent).toContain('PASS');
    expect(assertions.textContent).not.toContain('FAIL');

    // Emit -1 triggers non-monotonic FAIL assertion
    const buttons = Array.from(host.querySelectorAll('button'));
    const decBtn = buttons.find((btn) => btn.textContent?.trim() === 'Emit -1');
    decBtn?.click();
    fixture.detectChanges();
    expect(assertions.textContent).toContain('FAIL');
    expect(assertions.textContent).toContain('Detected a decrement in the emission stream');

    // Reset restores initial state
    const resetBtn = buttons.find((btn) => btn.textContent?.trim() === 'Reset');
    resetBtn?.click();
    fixture.detectChanges();
    expect(emissions.textContent?.trim()).toBe('0');
  });

  it('updates pathname, ignores empty storage keys, removes individual keys, and clears storage', () => {
    const fixture = TestBed.createComponent(TestingDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const select = host.querySelector('#testing-pathname-select') as HTMLSelectElement;
    select.value = '/checkout';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const summary = host.querySelector('[data-testid="testing-mock-summary"]') as HTMLElement;
    expect(summary.textContent).toContain('path="/checkout"');

    // Blank key should be ignored
    const keyInput = host.querySelector('input[aria-label="Mock storage key"]') as HTMLInputElement;
    const valInput = host.querySelector(
      'input[aria-label="Mock storage value"]',
    ) as HTMLInputElement;
    keyInput.value = '   ';
    keyInput.dispatchEvent(new Event('input'));
    valInput.value = 'ignored';
    valInput.dispatchEvent(new Event('input'));
    (host.querySelector('[data-testid="testing-add-storage"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host.textContent).not.toContain('ignored');

    // Remove theme key -> summary falls back to unset
    const removeThemeBtn = host.querySelector(
      'button[aria-label="Remove theme"]',
    ) as HTMLButtonElement;
    removeThemeBtn.click();
    fixture.detectChanges();
    expect(summary.textContent).toContain('storage.theme="unset"');

    // Clear all storage entries
    const clearBtn = Array.from(host.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Clear all',
    ) as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();
    expect(host.textContent).toContain('Mock storage is empty.');
  });

  it('renders all demo cards inside app-demo-card and emits a passing Vitest snippet for initial and multi-step signal sequences', () => {
    const fixture = TestBed.createComponent(TestingDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelectorAll('app-demo-card').length).toBe(3);
    expect(host.querySelectorAll('section.demo-card').length).toBe(0);

    const component = fixture.componentInstance as unknown as {
      generatedTestSnippet: () => string;
    };

    // Initial state [0]
    const initialSnippet = component.generatedTestSnippet();
    expect(initialSnippet).toContain("import { effect } from '@angular/core';");
    expect(initialSnippet).toContain('TestBed.runInInjectionContext(() => {');
    expect(initialSnippet).toContain('effect(() => emissions.push(count()));');
    expect(initialSnippet).toContain('TestBed.tick();');
    expect(initialSnippet).not.toContain('TestBed.flushEffects();');
    expect(initialSnippet).toContain('expect(emissions).toEqual([0]);');

    // Click Emit +1 then Emit [5, 10, 15]
    (host.querySelector('[data-testid="testing-emit-increment"]') as HTMLButtonElement).click();
    (host.querySelector('[data-testid="testing-emit-batch"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const multiStepSnippet = component.generatedTestSnippet();
    expect(multiStepSnippet).toContain('withFlushedEffects(() => count.set(1));');
    expect(multiStepSnippet).toContain('withFlushedEffects(() => count.set(5));');
    expect(multiStepSnippet).toContain('withFlushedEffects(() => count.set(10));');
    expect(multiStepSnippet).toContain('withFlushedEffects(() => count.set(15));');
    expect(multiStepSnippet).toContain('expect(emissions).toEqual([0,1,5,10,15]);');

    // Execute the exact generated pattern in TestBed to confirm it passes synchronously
    const count = createMockSignal(0);
    const recordedEmissions: number[] = [];
    TestBed.runInInjectionContext(() => {
      effect(() => recordedEmissions.push(count()));
    });
    TestBed.tick();
    withFlushedEffects(() => count.set(1));
    withFlushedEffects(() => count.set(5));
    withFlushedEffects(() => count.set(10));
    withFlushedEffects(() => count.set(15));
    expect(recordedEmissions).toEqual([0, 1, 5, 10, 15]);
  });
});

describe('TestingSignalAssertionsWidgetComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestingSignalAssertionsWidgetComponent],
      providers: [provideRouter([])],
    });
  });

  it('shows the snippet by default, emits TestBed.tick(), and updates on Emit +1 and Emit [5, 10, 15]', () => {
    const fixture = TestBed.createComponent(TestingSignalAssertionsWidgetComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.showSnippet()).toBe(true);
    expect(host.querySelector('[data-testid="testing-signals-snippet"]')).not.toBeNull();

    const component = fixture.componentInstance as unknown as {
      scopedSnippet: () => string;
    };

    const initialSnippet = component.scopedSnippet();
    expect(initialSnippet).toContain("import { effect } from '@angular/core';");
    expect(initialSnippet).toContain('TestBed.tick();');
    expect(initialSnippet).not.toContain('TestBed.flushEffects();');
    expect(initialSnippet).not.toContain('withFlushedEffects(() => count.set(');
    expect(initialSnippet).toContain('expect(emissions).toEqual([0]);');

    (host.querySelector('[data-testid="testing-emit-increment"]') as HTMLButtonElement).click();
    (host.querySelector('[data-testid="testing-emit-batch"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const updatedSnippet = component.scopedSnippet();
    expect(updatedSnippet).toContain('TestBed.tick();');
    expect(updatedSnippet).not.toContain('TestBed.flushEffects();');
    expect(updatedSnippet).toContain('withFlushedEffects(() => count.set(1));');
    expect(updatedSnippet).toContain('withFlushedEffects(() => count.set(5));');
    expect(updatedSnippet).toContain('withFlushedEffects(() => count.set(10));');
    expect(updatedSnippet).toContain('withFlushedEffects(() => count.set(15));');
    expect(updatedSnippet).toContain('expect(emissions).toEqual([0,1,5,10,15]);');
  });

  it('falls back to [0] and omits transition lines when emissions is empty', () => {
    const snippet = buildSignalAssertionsSnippetBody([]);
    expect(snippet).toContain('const count = createMockSignal(0);');
    expect(snippet).toContain('TestBed.tick();');
    expect(snippet).not.toContain('TestBed.flushEffects();');
    expect(snippet).not.toContain('withFlushedEffects(() => count.set(');
    expect(snippet).toContain('expect(emissions).toEqual([0]);');
  });
});
