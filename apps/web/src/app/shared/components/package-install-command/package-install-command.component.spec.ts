import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { PackageManagerService } from '../../../core/services/package-manager.service';
import { PackageInstallCommandComponent } from './package-install-command.component';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

describe('PackageInstallCommandComponent', () => {
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as never);

    TestBed.configureTestingModule({
      imports: [PackageInstallCommandComponent],
      providers: [
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    TestBed.resetTestingModule();
    window.localStorage.clear();
  });

  it('renders wrapped command without truncate in card variant with Spanish labels and announces copy', async () => {
    const fixture = TestBed.createComponent(PackageInstallCommandComponent);
    fixture.componentRef.setInput('npmPackage', '@angular-helpers/browser-web-apis');
    fixture.componentRef.setInput('variant', 'card');
    fixture.componentRef.setInput('locale', 'es');
    fixture.componentRef.setInput('commandTestId', 'es-package-install-cmd');
    fixture.componentRef.setInput('buttonTestId', 'es-package-copy-btn');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const code = host.querySelector<HTMLElement>('[data-testid="es-package-install-cmd"]');
    const button = host.querySelector<HTMLButtonElement>('[data-testid="es-package-copy-btn"]');

    expect(code?.textContent?.trim()).toBe('pnpm add @angular-helpers/browser-web-apis');
    expect(code?.classList.contains('truncate')).toBe(false);
    expect(code?.classList.contains('whitespace-normal')).toBe(true);
    expect(code?.classList.contains('break-words')).toBe(true);
    expect(code?.classList.contains('leading-snug')).toBe(true);

    expect(button?.textContent?.trim()).toBe('Copiar');
    expect(button?.classList.contains('min-h-11')).toBe(true);
    expect(button?.getAttribute('aria-label')).toBe(
      'Copiar comando de instalación para @angular-helpers/browser-web-apis',
    );

    const pmService = TestBed.inject(PackageManagerService);
    pmService.setPackageManager('npm');
    fixture.detectChanges();

    expect(code?.textContent?.trim()).toBe('npm install @angular-helpers/browser-web-apis');

    button!.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('npm install @angular-helpers/browser-web-apis');
    expect(button?.textContent?.trim()).toBe('Copiado');
    expect(button?.getAttribute('aria-label')).toBe(
      'Comando de instalación copiado para @angular-helpers/browser-web-apis',
    );
    expect(announceMock).toHaveBeenCalledWith(
      'Comando de instalación de npm copiado al portapapeles',
    );

    vi.advanceTimersByTime(1800);
    fixture.detectChanges();
    expect(button?.textContent?.trim()).toBe('Copiar');
  });

  it('renders rounded-xl wrapped button variant with English labels and resets on package manager change', async () => {
    const fixture = TestBed.createComponent(PackageInstallCommandComponent);
    fixture.componentRef.setInput('npmPackage', '@angular-helpers/worker-http');
    fixture.componentRef.setInput('packageLabel', 'Worker HTTP');
    fixture.componentRef.setInput('variant', 'button');
    fixture.componentRef.setInput('locale', 'en');
    fixture.componentRef.setInput('commandTestId', 'package-npm-badge');
    fixture.componentRef.setInput('buttonTestId', 'package-copy-install');
    fixture.componentRef.setInput('resetMs', 2000);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const button = host.querySelector<HTMLButtonElement>('[data-testid="package-copy-install"]');
    const code = button?.querySelector<HTMLElement>('[data-testid="package-npm-badge"]');

    expect(button).not.toBeNull();
    expect(button?.classList.contains('rounded-xl')).toBe(true);
    expect(button?.classList.contains('rounded-full')).toBe(false);
    expect(button?.classList.contains('min-h-11')).toBe(true);
    expect(button?.getAttribute('title')).toBe('pnpm add @angular-helpers/worker-http');
    expect(button?.hasAttribute('aria-label')).toBe(false);
    expect(code?.textContent?.trim()).toBe('pnpm add @angular-helpers/worker-http');
    expect(code?.classList.contains('truncate')).toBe(false);
    expect(code?.classList.contains('whitespace-normal')).toBe(true);
    expect(code?.classList.contains('break-words')).toBe(true);
    expect(code?.classList.contains('leading-snug')).toBe(true);

    button!.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/worker-http');
    expect(button?.textContent).toContain('Copied!');
    expect(announceMock).toHaveBeenCalledWith(
      'Install command for Worker HTTP copied to clipboard',
    );

    const pmService = TestBed.inject(PackageManagerService);
    pmService.setPackageManager('yarn');
    fixture.detectChanges();

    expect(button?.textContent).not.toContain('Copied!');
    expect(code?.textContent?.trim()).toBe('yarn add @angular-helpers/worker-http');
  });

  it('enables legacy clipboard fallback and displays localized failure feedback when copy fails or throws', async () => {
    writeTextMock.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('Denied'));

    const cardFixture = TestBed.createComponent(PackageInstallCommandComponent);
    cardFixture.componentRef.setInput('npmPackage', '@angular-helpers/browser-web-apis');
    cardFixture.componentRef.setInput('variant', 'card');
    cardFixture.componentRef.setInput('locale', 'es');
    cardFixture.detectChanges();

    expect(injectClipboard).toHaveBeenCalledWith({ legacy: true });

    const cardBtn = cardFixture.nativeElement.querySelector(
      '[data-testid="package-copy-btn"]',
    ) as HTMLButtonElement;
    cardBtn.click();
    await Promise.resolve();
    cardFixture.detectChanges();

    expect(cardBtn.textContent?.trim()).toBe('Error al copiar');
    expect(cardBtn.classList.contains('text-error')).toBe(true);
    expect(cardBtn.getAttribute('aria-label')).toBe(
      'No se pudo copiar el comando de instalación para @angular-helpers/browser-web-apis',
    );
    expect(announceMock).toHaveBeenCalledWith(
      'No se pudo copiar el comando de instalación de pnpm al portapapeles',
    );

    vi.advanceTimersByTime(1800);
    cardFixture.detectChanges();
    expect(cardBtn.textContent?.trim()).toBe('Copiar');
    expect(cardBtn.classList.contains('text-error')).toBe(false);

    const buttonFixture = TestBed.createComponent(PackageInstallCommandComponent);
    buttonFixture.componentRef.setInput('npmPackage', '@angular-helpers/worker-http');
    buttonFixture.componentRef.setInput('packageLabel', 'Worker HTTP');
    buttonFixture.componentRef.setInput('variant', 'button');
    buttonFixture.componentRef.setInput('locale', 'en');
    buttonFixture.detectChanges();

    const buttonEl = buttonFixture.nativeElement.querySelector(
      '[data-testid="package-copy-btn"]',
    ) as HTMLButtonElement;
    buttonEl.click();
    await Promise.resolve();
    buttonFixture.detectChanges();

    expect(buttonEl.textContent).toContain('Copy failed');
    expect(buttonEl.classList.contains('text-error')).toBe(true);
    expect(announceMock).toHaveBeenCalledWith(
      'Failed to copy install command for Worker HTTP to clipboard',
    );

    // Switching package manager clears failure state immediately
    TestBed.inject(PackageManagerService).setPackageManager('npm');
    buttonFixture.detectChanges();
    expect(buttonEl.textContent).not.toContain('Copy failed');
    expect(buttonEl.classList.contains('text-error')).toBe(false);
  });
});
