import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, vi } from 'vitest';
import { App } from './app';
import { SearchService } from './core/services/search.service';

describe('App', () => {
  it('imports LiveAnnouncerService from /a11y and injectKeyStroke from @angular-helpers/browser-web-apis', () => {
    const appSource = readFileSync(resolve(process.cwd(), 'apps/web/src/app/app.ts'), 'utf-8');

    expect(appSource).toMatch(
      /LiveAnnouncerService[\s\S]*from\s+['"]@angular-helpers\/browser-web-apis\/a11y['"]/,
    );
    expect(appSource).toMatch(
      /injectKeyStroke[\s\S]*from\s+['"]@angular-helpers\/browser-web-apis['"]/,
    );
  });

  it('creates the root shell and toggles search on Cmd/Ctrl+K', () => {
    const toggle = vi.fn();

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: () => false,
            toggle,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('[data-app-shell]') as HTMLElement;
    const nav = shell.querySelector('app-nav');
    expect(nav?.nextElementSibling?.tagName.toLowerCase()).toBe('app-release-announcement-banner');

    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(toggle).toHaveBeenCalledTimes(1);

    // Repeat events are deduplicated
    const repeatEvent = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      repeat: true,
      cancelable: true,
    });
    window.dispatchEvent(repeatEvent);
    expect(toggle).toHaveBeenCalledTimes(1);
  });
});
