import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PackageManagerSwitcherComponent } from './package-manager-switcher.component';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { PackageManagerService } from '../../../core/services/package-manager.service';

describe('PackageManagerSwitcherComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    announceMock = vi.fn();
    TestBed.configureTestingModule({
      imports: [PackageManagerSwitcherComponent],
      providers: [
        PackageManagerService,
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  it('wires roving tabindex, arrow navigation, and tabpanel ARIA attributes', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/storage');
    fixture.detectChanges();

    const tabs = Array.from(
      fixture.nativeElement.querySelectorAll('button[role="tab"]'),
    ) as HTMLButtonElement[];
    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;

    expect(tabs[0].getAttribute('tabindex')).toBe('0');
    expect(tabs[1].getAttribute('tabindex')).toBe('-1');
    expect(tabs[0].getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0].id);

    tabs[0].focus();
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('tabindex')).toBe('0');
    expect(panel.getAttribute('aria-labelledby')).toBe(tabs[1].id);
  });

  it('announces copy confirmation via LiveAnnouncerService', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/storage');
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Copy install command"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalled();
    expect(copyBtn.getAttribute('aria-label')).toBe('Copied install command');
    expect(announceMock).toHaveBeenCalledWith('pnpm install command copied to clipboard');
  });

  it('renders install command with whitespace-nowrap inside a flexible tabpanel', () => {
    const fixture = TestBed.createComponent(PackageManagerSwitcherComponent);
    fixture.componentRef.setInput('pkg', '@angular-helpers/browser-web-apis');
    fixture.detectChanges();

    const panel = fixture.nativeElement.querySelector('[role="tabpanel"]') as HTMLElement;
    const code = panel.querySelector('code') as HTMLElement;
    expect(panel.className).toContain('flex-1');
    expect(code.className).toContain('whitespace-nowrap');
    expect(code.textContent?.trim()).toBe('pnpm add @angular-helpers/browser-web-apis');
  });
});
