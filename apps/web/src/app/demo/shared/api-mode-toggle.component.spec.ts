import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ApiModeToggleComponent, type DemoApiMode } from './api-mode-toggle.component';

@Component({
  imports: [ApiModeToggleComponent],
  template: `<app-api-mode-toggle [mode]="apiMode()" (modeChange)="onModeChange($event)" />`,
})
class HostComponent {
  readonly apiMode = signal<DemoApiMode>('Service');
  readonly emitted: DemoApiMode[] = [];

  onModeChange(mode: DemoApiMode): void {
    this.emitted.push(mode);
    this.apiMode.set(mode);
  }
}

describe('ApiModeToggleComponent', () => {
  it('renders accessible group and defaults to Service mode', () => {
    const fixture = TestBed.createComponent(ApiModeToggleComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const group = el.querySelector<HTMLElement>('.segmented[role="group"][aria-label="API mode"]');
    const buttons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('.segmented[aria-label="API mode"] button'),
    );

    expect(group).not.toBeNull();
    expect(buttons.length).toBe(2);

    const [serviceBtn, signalFnBtn] = buttons;
    expect(serviceBtn.textContent?.trim()).toBe('Service');
    expect(signalFnBtn.textContent?.trim()).toBe('Signal Fn');
    expect(serviceBtn.getAttribute('type')).toBe('button');
    expect(signalFnBtn.getAttribute('type')).toBe('button');

    expect(serviceBtn.getAttribute('aria-pressed')).toBe('true');
    expect(serviceBtn.classList.contains('active')).toBe(true);
    expect(signalFnBtn.getAttribute('aria-pressed')).toBe('false');
    expect(signalFnBtn.classList.contains('active')).toBe(false);
    expect(fixture.componentInstance.mode()).toBe('Service');

    fixture.destroy();
  });

  it('emits modeChange and updates aria-pressed and active classes when toggled', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('.segmented[aria-label="API mode"] button'),
    );
    const [serviceBtn, signalFnBtn] = buttons;

    signalFnBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.apiMode()).toBe('Signal Fn');
    expect(fixture.componentInstance.emitted).toEqual(['Signal Fn']);
    expect(serviceBtn.getAttribute('aria-pressed')).toBe('false');
    expect(serviceBtn.classList.contains('active')).toBe(false);
    expect(signalFnBtn.getAttribute('aria-pressed')).toBe('true');
    expect(signalFnBtn.classList.contains('active')).toBe(true);

    serviceBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.apiMode()).toBe('Service');
    expect(fixture.componentInstance.emitted).toEqual(['Signal Fn', 'Service']);
    expect(serviceBtn.getAttribute('aria-pressed')).toBe('true');
    expect(serviceBtn.classList.contains('active')).toBe(true);
    expect(signalFnBtn.getAttribute('aria-pressed')).toBe('false');
    expect(signalFnBtn.classList.contains('active')).toBe(false);

    fixture.destroy();
  });

  it('reflects initial Signal Fn input binding from host', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.apiMode.set('Signal Fn');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const [serviceBtn, signalFnBtn] = Array.from(
      el.querySelectorAll<HTMLButtonElement>('.segmented[aria-label="API mode"] button'),
    );

    expect(serviceBtn.getAttribute('aria-pressed')).toBe('false');
    expect(serviceBtn.classList.contains('active')).toBe(false);
    expect(signalFnBtn.getAttribute('aria-pressed')).toBe('true');
    expect(signalFnBtn.classList.contains('active')).toBe(true);

    fixture.destroy();
  });
});
