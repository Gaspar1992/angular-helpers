import {
  Component,
  Injectable,
  computed,
  inject,
  input,
  provideZonelessChangeDetection,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  RouterLink,
  RouterOutlet,
  withComponentInputBinding,
  type Routes,
} from '@angular/router';
import { describe, expect, it } from 'vitest';
import { MockComponent, RenderResult } from '@angular-helpers/testing';
import { renderWithRouter, RoutedRenderResult } from './render-with-router';

@Component({
  selector: 'app-home-page',
  template: '<h1 data-testid="page-title">Home Page</h1>',
})
class HomePageComponent {}

@Component({
  selector: 'app-about-page',
  template: '<h1 data-testid="page-title">About Page</h1>',
})
class AboutPageComponent {}

@Component({
  selector: 'app-user-detail-page',
  template: `
    <h1 data-testid="page-title">User {{ userId() }}</h1>
    <p data-testid="query-tab">Tab: {{ tab() }}</p>
  `,
})
class UserDetailPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly paramMap = toSignal(this.route.paramMap);
  private readonly queryParamMap = toSignal(this.route.queryParamMap);
  readonly userId = computed(() => this.paramMap()?.get('id') ?? 'unknown');
  readonly tab = computed(() => this.queryParamMap()?.get('tab') ?? 'default');
}

@Component({
  selector: 'app-bound-user-page',
  template: '<h1 data-testid="bound-id">Bound ID: {{ id() }}</h1>',
})
class BoundUserPageComponent {
  readonly id = input<string>('');
}

@Injectable()
class ShellBannerService {
  getBanner(): string {
    return 'Real Banner';
  }
}

@Component({
  selector: 'app-heavy-footer',
  template: '<footer data-testid="heavy-footer">Heavy Footer</footer>',
})
class HeavyFooterComponent {}

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, HeavyFooterComponent],
  providers: [ShellBannerService],
  template: `
    <header data-testid="shell-header">{{ title() }} - {{ banner.getBanner() }}</header>
    <nav>
      <a data-testid="home-link" routerLink="/home">Home</a>
      <a data-testid="about-link" href="/about"><span>About Label</span></a>
      <button type="button" data-testid="no-href-btn">No Href</button>
    </nav>
    <main>
      <router-outlet />
    </main>
    <app-heavy-footer />
    <ng-content />
  `,
})
class ShellComponent {
  readonly title = input('App Shell');
  readonly banner = inject(ShellBannerService);
}

const TEST_ROUTES: Routes = [
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: 'home', component: HomePageComponent },
  { path: 'about', component: AboutPageComponent },
  { path: 'users/:id', component: UserDetailPageComponent },
  { path: 'bound/:id', component: BoundUserPageComponent },
];

describe('renderWithRouter', () => {
  it('registers routes, navigates to initialRoute before resolving, and renders the active view', async () => {
    const result = await renderWithRouter(ShellComponent, {
      routes: TEST_ROUTES,
      initialRoute: '/about',
    });

    expect(result).toBeInstanceOf(RenderResult);
    expect(result).toBeInstanceOf(RoutedRenderResult);
    expect(result.router.url).toBe('/about');
    expect(result.location.path()).toBe('/about');
    expect(result.getByTestId('page-title').textContent).toBe('About Page');
  });

  it('supports navigating by URL string, command array, and anchor element (including child elements)', async () => {
    const { navigate, router, location, getByTestId } = await renderWithRouter(ShellComponent, {
      routes: TEST_ROUTES,
      initialRoute: '/home',
    });

    expect(getByTestId('page-title').textContent).toBe('Home Page');
    expect(location.path()).toBe('/home');

    // Navigate by URL string with query params
    const navigatedByString = await navigate('/users/42?tab=activity');
    expect(navigatedByString).toBe(true);
    expect(router.url).toBe('/users/42?tab=activity');
    expect(location.path()).toBe('/users/42?tab=activity');
    expect(getByTestId('page-title').textContent).toBe('User 42');
    expect(getByTestId('query-tab').textContent).toBe('Tab: activity');

    // Navigate by command array with NavigationExtras
    const navigatedByCommands = await navigate(['/users', '99'], {
      queryParams: { tab: 'settings' },
    });
    expect(navigatedByCommands).toBe(true);
    expect(router.url).toBe('/users/99?tab=settings');
    expect(getByTestId('page-title').textContent).toBe('User 99');
    expect(getByTestId('query-tab').textContent).toBe('Tab: settings');

    // Navigate by clickable anchor element with routerLink
    const homeLink = getByTestId('home-link');
    const navigatedByRouterLink = await navigate(homeLink);
    expect(navigatedByRouterLink).toBe(true);
    expect(router.url).toBe('/home');
    expect(getByTestId('page-title').textContent).toBe('Home Page');

    // Navigate by child element nested inside <a href="/about">
    const aboutSpan = getByTestId('about-link').querySelector('span') as HTMLElement;
    const navigatedByChildEl = await navigate(aboutSpan);
    expect(navigatedByChildEl).toBe(true);
    expect(router.url).toBe('/about');
    expect(getByTestId('page-title').textContent).toBe('About Page');
  });

  it('throws a clear error when navigate() is called with an element that has no href', async () => {
    const { navigate, getByTestId } = await renderWithRouter(ShellComponent, {
      routes: TEST_ROUTES,
      initialRoute: '/home',
    });

    await expect(navigate(getByTestId('no-href-btn'))).rejects.toThrow(/no href attribute found/i);
  });

  it('works without initialRoute and navigates on demand', async () => {
    const { navigate, queryByTestId, getByTestId, location } = await renderWithRouter(
      ShellComponent,
      {
        routes: TEST_ROUTES,
      },
    );

    expect(queryByTestId('page-title')).toBeNull();

    await navigate('/about');
    expect(location.path()).toBe('/about');
    expect(getByTestId('page-title').textContent).toBe('About Page');
  });

  it('forwards RenderOptions (inputs, template, rerender, componentProviders, importOverrides) and routerFeatures in zoneless mode', async () => {
    const MockFooter = MockComponent({ selector: 'app-heavy-footer' });

    const { getByTestId, queryByTestId, getByText, rerender, navigate } = await renderWithRouter(
      ShellComponent,
      {
        routes: TEST_ROUTES,
        initialRoute: '/bound/77',
        routerFeatures: [withComponentInputBinding()],
        providers: [provideZonelessChangeDetection()],
        template: '<app-shell>Projected Shell Footer</app-shell>',
        inputs: { title: 'Initial Title' },
        componentProviders: [
          {
            provide: ShellBannerService,
            useValue: { getBanner: () => 'Mocked Banner' },
          },
        ],
        importOverrides: {
          remove: [HeavyFooterComponent],
          add: [MockFooter],
        },
      },
    );

    expect(getByTestId('shell-header').textContent).toContain('Initial Title - Mocked Banner');
    expect(queryByTestId('heavy-footer')).toBeNull();
    expect(getByText('Projected Shell Footer')).toBeTruthy();
    expect(getByTestId('bound-id').textContent).toBe('Bound ID: 77');

    await rerender({ title: 'Updated Title' });
    expect(getByTestId('shell-header').textContent).toContain('Updated Title - Mocked Banner');

    await navigate('/bound/123');
    expect(getByTestId('bound-id').textContent).toBe('Bound ID: 123');
  });
});
