import { Component, signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import { CodeBlockComponent } from '../../shared/components/code-block/code-block.component';
import type { DemoApiMode } from './api-mode-toggle.component';
import { DemoApiCodeExampleComponent } from './demo-api-code-example.component';

@Component({
  imports: [DemoApiCodeExampleComponent],
  template: `
    <app-demo-api-code-example
      [mode]="mode()"
      [signalTitle]="signalTitle()"
      [signalCode]="signalCode()"
      [serviceTitle]="serviceTitle()"
      [serviceCode]="serviceCode()"
      [signalBestFor]="signalBestFor()"
      [serviceBestFor]="serviceBestFor()"
      [containerClass]="containerClass()"
    />
  `,
})
class HostComponent {
  readonly mode = signal<DemoApiMode>('Service');
  readonly signalTitle = signal('Composition Utility');
  readonly signalCode = signal("const ref = viewChild<ElementRef>('target');");
  readonly serviceTitle = signal('Service Subscription');
  readonly serviceCode = signal('this.svc.watch().subscribe();');
  readonly signalBestFor = signal<string | undefined>(undefined);
  readonly serviceBestFor = signal<string | undefined>(undefined);
  readonly containerClass = signal('mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500');
}

describe('DemoApiCodeExampleComponent', () => {
  it('renders the placeholder before defer loads and switches heading and code when mode changes', async () => {
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const heading = () => el.querySelector<HTMLParagraphElement>('p');

    expect(heading()?.textContent?.trim()).toBe('Service Subscription');
    expect(el.textContent).toContain('Loading code example…');
    expect(fixture.debugElement.query(By.directive(CodeBlockComponent))).toBeNull();

    const deferBlocks = await fixture.getDeferBlocks();
    expect(deferBlocks.length).toBe(1);

    await deferBlocks[0].render(DeferBlockState.Complete);
    fixture.detectChanges();

    const codeBlock = fixture.debugElement.query(By.directive(CodeBlockComponent));
    expect(codeBlock).not.toBeNull();
    expect((codeBlock.componentInstance as CodeBlockComponent).code()).toBe(
      'this.svc.watch().subscribe();',
    );

    fixture.componentInstance.mode.set('Signal Fn');
    fixture.detectChanges();

    expect(heading()?.textContent?.trim()).toBe('Composition Utility');
    expect((codeBlock.componentInstance as CodeBlockComponent).code()).toBe(
      "const ref = viewChild<ElementRef>('target');",
    );

    fixture.destroy();
  });

  it('omits Best for paragraph when optional notes are unset and updates it on mode switch', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Best for:');

    fixture.componentInstance.serviceBestFor.set('Side effects outside templates.');
    fixture.componentInstance.signalBestFor.set('Declarative UI state.');
    fixture.detectChanges();

    expect(el.textContent).toContain('Best for:');
    expect(el.textContent).toContain('Side effects outside templates.');
    expect(el.textContent).not.toContain('Declarative UI state.');

    fixture.componentInstance.mode.set('Signal Fn');
    fixture.detectChanges();

    expect(el.textContent).toContain('Best for:');
    expect(el.textContent).toContain('Declarative UI state.');
    expect(el.textContent).not.toContain('Side effects outside templates.');

    fixture.destroy();
  });

  it('uses the default containerClass and allows overriding containerClass', () => {
    const fixture = TestBed.createComponent(DemoApiCodeExampleComponent);
    fixture.componentRef.setInput('mode', 'Service');
    fixture.componentRef.setInput('signalTitle', 'Signal');
    fixture.componentRef.setInput('signalCode', 'signal()');
    fixture.componentRef.setInput('serviceTitle', 'Service');
    fixture.componentRef.setInput('serviceCode', 'service()');
    fixture.detectChanges();

    const wrapper = (fixture.nativeElement as HTMLElement).firstElementChild as HTMLElement;
    expect(wrapper.classList.contains('mt-8')).toBe(true);
    expect(wrapper.classList.contains('animate-in')).toBe(true);

    fixture.componentRef.setInput('containerClass', 'svc-result');
    fixture.detectChanges();

    expect(wrapper.className).toBe('svc-result');
    expect(wrapper.classList.contains('mt-8')).toBe(false);
    expect(wrapper.classList.contains('animate-in')).toBe(false);

    fixture.destroy();
  });

  it('renders accessible @loading and @error fallbacks and remounts @defer on Retry', async () => {
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const [initialDefer] = await fixture.getDeferBlocks();
    expect(initialDefer).toBeTruthy();

    await initialDefer.render(DeferBlockState.Loading);
    const status = el.querySelector('[role="status"][aria-live="polite"]');
    expect(status?.textContent).toContain('Loading code example');

    await initialDefer.render(DeferBlockState.Error);
    const alert = el.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert?.textContent).toContain('Unable to load this section');
    expect(alert?.textContent).toContain('Reload Page');

    const retryBtn = alert?.querySelector('button') as HTMLButtonElement;
    retryBtn.click();
    fixture.detectChanges();

    const remountedBlocks = await fixture.getDeferBlocks();
    expect(remountedBlocks).toHaveLength(1);
    await remountedBlocks[0].render(DeferBlockState.Complete);
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(fixture.debugElement.query(By.directive(CodeBlockComponent))).not.toBeNull();

    fixture.destroy();
  });
});
