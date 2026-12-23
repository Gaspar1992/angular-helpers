import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { SchematicsDemoComponent } from './schematics-demo.component';

describe('SchematicsDemoComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    announceMock = vi.fn();
    TestBed.configureTestingModule({
      imports: [SchematicsDemoComponent],
      providers: [
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  it('switches between ng-add, api-service, and signal-store schematics and updates CLI command', () => {
    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const cmd = host.querySelector('[data-testid="schematics-cli-command"]') as HTMLElement;
    expect(cmd.textContent?.trim()).toBe('ng add @angular-helpers/schematics');

    const apiTab = host.querySelector(
      '[data-testid="schematics-tab-api-service"]',
    ) as HTMLButtonElement;
    apiTab.click();
    fixture.detectChanges();
    expect(cmd.textContent?.trim()).toContain(
      'ng generate @angular-helpers/schematics:api-service location-tracker',
    );
    expect(host.textContent).toContain('location-tracker.service.ts');

    const storeTab = host.querySelector(
      '[data-testid="schematics-tab-signal-store"]',
    ) as HTMLButtonElement;
    storeTab.click();
    fixture.detectChanges();
    expect(cmd.textContent?.trim()).toContain(
      'ng generate @angular-helpers/schematics:signal-store tasks',
    );
    expect(host.textContent).toContain('tasks.store.ts');
  });

  it('copies the generated Angular CLI command to clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(SchematicsDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const copyBtn = host.querySelector(
      '[data-testid="schematics-copy-command"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('ng add @angular-helpers/schematics');
    expect(announceMock).toHaveBeenCalledWith('Angular CLI schematic command copied to clipboard');
  });
});
