import { Component, DOCUMENT, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppNavComponent } from './shared/nav/app-nav.component';
import { ReleaseAnnouncementBannerComponent } from './shared/components/release-announcement-banner/release-announcement-banner.component';
import { SearchModalComponent } from './shared/components/search-modal/search-modal.component';
import { SearchService } from './core/services/search.service';
import { injectKeyStroke } from '@angular-helpers/browser-web-apis';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    AppNavComponent,
    ReleaseAnnouncementBannerComponent,
    SearchModalComponent,
  ],
  templateUrl: './app.html',
})
export class App {
  protected readonly search = inject(SearchService);
  private readonly document = inject(DOCUMENT);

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
  }
}
