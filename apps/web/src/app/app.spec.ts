import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, vi } from 'vitest';
import { App } from './app';
import { SearchService } from './core/services/search.service';

describe('App', () => {
  it('does not import from the root @angular-helpers/browser-web-apis barrel', () => {
    const appSource = readFileSync(resolve(process.cwd(), 'apps/web/src/app/app.ts'), 'utf-8');

    expect(appSource).not.toMatch(/from\s+['"]@angular-helpers\/browser-web-apis['"]/);
    expect(appSource).toMatch(/from\s+['"]@angular-helpers\/browser-web-apis\/a11y['"]/);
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
    fixture.componentInstance.onWindowKeydown(event);

    expect(event.defaultPrevented).toBe(true);
    expect(toggle).toHaveBeenCalledTimes(1);
  });
});
