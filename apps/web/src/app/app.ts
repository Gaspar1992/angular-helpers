import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  afterNextRender,
  inject,
  viewChild,
} from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppNavComponent } from './shared/nav/app-nav.component';
import { ReleaseAnnouncementBannerComponent } from './shared/components/release-announcement-banner/release-announcement-banner.component';
import { SpanishOrientationBannerComponent } from './shared/components/spanish-orientation-banner/spanish-orientation-banner.component';
import { SearchModalComponent } from './shared/components/search-modal/search-modal.component';
import { SearchService } from './core/services/search.service';
import { LocaleService } from './core/services/locale.service';
import { injectKeyStroke } from '@angular-helpers/browser-web-apis';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    AppNavComponent,
    ReleaseAnnouncementBannerComponent,
    SpanishOrientationBannerComponent,
    SearchModalComponent,
  ],
  templateUrl: './app.html',
})
export class App {
  protected readonly search = inject(SearchService);
  protected readonly locale = inject(LocaleService);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);

  private readonly appNavRef = viewChild('appNav', { read: ElementRef });
  private readonly releaseBannerRef = viewChild('releaseBanner', { read: ElementRef });
  private readonly spanishBannerRef = viewChild('spanishBanner', { read: ElementRef });

  protected skipToMain(event: Event): void {
    const main = this.document.getElementById('main-content');
    if (!main) return;
    event.preventDefault();
    if (!main.hasAttribute('tabindex')) {
      main.setAttribute('tabindex', '-1');
    }
    main.scrollIntoView({ block: 'start' });
    main.focus({ preventScroll: true });
  }

  constructor() {
    inject(LiveAnnouncerService);
    injectKeyStroke(
      (event) => (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k',
      (event) => {
        event.preventDefault();
        this.search.toggle();
      },
      { dedupe: true },
    );

    if (isPlatformBrowser(this.platformId)) {
      afterNextRender(() => {
        this.observeHeaderOffset();
      });
    }
  }

  private observeHeaderOffset(): void {
    const navEl = this.appNavRef()?.nativeElement;
    const bannerEl = this.releaseBannerRef()?.nativeElement;
    const spanishBannerEl = this.spanishBannerRef()?.nativeElement;
    if (!navEl && !bannerEl && !spanishBannerEl) return;

    const rootStyle = this.document.documentElement.style;
    const updateHeaderOffset = (): void => {
      const navHeight = navEl?.getBoundingClientRect().height ?? 0;
      const bannerHeight = bannerEl?.getBoundingClientRect().height ?? 0;
      const spanishBannerHeight = spanishBannerEl?.getBoundingClientRect().height ?? 0;
      const totalHeight = Math.ceil(navHeight + bannerHeight + spanishBannerHeight);
      if (totalHeight > 0) {
        rootStyle.setProperty('--app-header-offset', `${totalHeight}px`);
      } else {
        rootStyle.removeProperty('--app-header-offset');
      }
    };

    updateHeaderOffset();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      updateHeaderOffset();
    });

    if (navEl) observer.observe(navEl);
    if (bannerEl) observer.observe(bannerEl);
    if (spanishBannerEl) observer.observe(spanishBannerEl);

    this.destroyRef.onDestroy(() => {
      observer.disconnect();
      rootStyle.removeProperty('--app-header-offset');
    });
  }
}
