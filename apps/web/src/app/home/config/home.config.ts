import { PACKAGES, SERVICE_COUNT, INJECT_FN_COUNT } from '../../core/config/packages.data';
import type { CodeTab } from '../../shared/components/code-window/code-window.component';
import type { Feature } from '../models/feature.model';
import type { Stat } from '../models/stat.model';

export const HOME_FEATURES: readonly Feature[] = [
  {
    icon: '⚡',
    title: 'Signal-first & Zoneless',
    desc: 'Reactive APIs built on Angular signals and OnPush across every library. No zone.js, no surprises.',
  },
  {
    icon: '🎯',
    title: 'Strongly Typed',
    desc: 'Strict TypeScript throughout. Typed signals, schemas, workers, and test harnesses.',
  },
  {
    icon: '🛡️',
    title: 'Off-Main-Thread Workers',
    desc: 'HTTP, ReDoS-safe regex, and AES-GCM storage run in isolated Web Workers without blocking the UI.',
  },
  {
    icon: '🌳',
    title: 'Modular & Tree-Shakable',
    desc: 'Granular secondary entry points across 9 packages. Include only what you use.',
  },
  {
    icon: '🗺️',
    title: 'Maps & Real-Time CRDTs',
    desc: 'Signal-driven OpenLayers maps, WebGL layers, and Yjs multi-user collaboration out of the box.',
  },
  {
    icon: '♻️',
    title: 'SSR & Lifecycle-Safe',
    desc: 'Platform-safe guards and DestroyRef cleanup on every service, worker, stream, and subscription.',
  },
];

export const HOME_STATS: readonly Stat[] = [
  { value: String(SERVICE_COUNT), label: 'Browser API services' },
  { value: String(PACKAGES.length), label: 'Focused packages' },
  { value: String(INJECT_FN_COUNT), label: 'Signal primitives' },
  { value: 'MIT', label: 'Open source' },
];

export { PACKAGES as HOME_PACKAGES };

// prettier-ignore
export const HOME_CODE_TABS: readonly CodeTab[] = [
  {
    title: 'geolocation.ts',
    npmPackage: '@angular-helpers/browser-web-apis',
    installCmd: 'pnpm add @angular-helpers/browser-web-apis',
    docsLink: '/docs/browser-web-apis',
    demoLink: '/demo/browser-apis',
    raw: `import { Component, inject } from '@angular/core';
import { GeolocationService } from '@angular-helpers/browser-web-apis';

@Component({
  template: \`
    @if (geo.loading()) {
      <p>Locating...</p>
    } @else if (geo.coords()) {
      <p>You are at: {{ geo.coords().lat }}, {{ geo.coords().lon }}</p>
    }
  \`
})
export class MapComponent {
  // Pure magic: Inject and you get reactive state.
  geo = inject(GeolocationService);

  constructor() {
    this.geo.requestPermissionAndWatch();
  }
}`,
    html: `<span class="c-kw">import</span> <span class="c-brace">{</span> Component, inject <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular/core'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> GeolocationService <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/browser-web-apis'</span><span class="c-punc">;</span>

<span class="c-kw">@Component</span><span class="c-punc">({</span>
  template<span class="c-punc">:</span> <span class="c-str">\`
    @if (geo.loading()) {
      &lt;p&gt;Locating...&lt;/p&gt;
    } @else if (geo.coords()) {
      &lt;p&gt;You are at: {{ geo.coords().lat }}, {{ geo.coords().lon }}&lt;/p&gt;
    }
  \`</span>
<span class="c-punc">})</span>
<span class="c-kw">export class</span> <span class="c-type">MapComponent</span> <span class="c-brace">{</span>
  <span class="c-com">// Pure magic: Inject and you get reactive state.</span>
  <span class="c-var bg-base-content/5 px-1 rounded">geo <span class="c-punc">=</span> inject<span class="c-punc">(</span>GeolocationService<span class="c-punc">);</span></span>

  <span class="c-fn">constructor</span><span class="c-punc">() {</span>
    <span class="c-kw">this</span><span class="c-punc">.</span>geo<span class="c-punc">.</span>requestPermissionAndWatch<span class="c-punc">();</span>
  <span class="c-punc">}</span>
<span class="c-brace">}</span>`,
  },
  {
    title: 'security.ts',
    npmPackage: '@angular-helpers/security',
    installCmd: 'pnpm add @angular-helpers/security',
    docsLink: '/docs/security',
    demoLink: '/demo/security',
    raw: `import { Component, signal } from '@angular/core';
import { form, required } from '@angular/forms/signals';
import { strongPassword, hibpPassword, safeHtml } from '@angular-helpers/security/signal-forms';

@Component({ /* ... */ })
export class SecurityDemoComponent {
  readonly model = signal({ password: '', bio: '' });

  readonly login = form(this.model, (p) => {
    required(p.password);
    strongPassword(p.password);
    hibpPassword(p.password);
    safeHtml(p.bio);
  });
}`,
    html: `<span class="c-kw">import</span> <span class="c-brace">{</span> Component, signal <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular/core'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> form, required <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular/forms/signals'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> strongPassword, hibpPassword, safeHtml <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/security/signal-forms'</span><span class="c-punc">;</span>

<span class="c-kw">@Component</span><span class="c-punc">({</span> <span class="c-com">/* ... */</span> <span class="c-punc">})</span>
<span class="c-kw">export class</span> <span class="c-type">SecurityDemoComponent</span> <span class="c-brace">{</span>
  <span class="c-kw">readonly</span> model <span class="c-punc">=</span> signal<span class="c-punc">({</span> password<span class="c-punc">:</span> <span class="c-str">''</span><span class="c-punc">,</span> bio<span class="c-punc">:</span> <span class="c-str">''</span> <span class="c-brace">}</span><span class="c-punc">);</span>

  <span class="c-var bg-base-content/5 px-1 rounded"><span class="c-kw">readonly</span> login <span class="c-punc">=</span> form<span class="c-punc">(</span><span class="c-kw">this</span><span class="c-punc">.</span>model<span class="c-punc">, (</span>p<span class="c-punc">) =&gt; {</span>
    required<span class="c-punc">(</span>p<span class="c-punc">.</span>password<span class="c-punc">);</span>
    strongPassword<span class="c-punc">(</span>p<span class="c-punc">.</span>password<span class="c-punc">);</span>
    hibpPassword<span class="c-punc">(</span>p<span class="c-punc">.</span>password<span class="c-punc">);</span>
    safeHtml<span class="c-punc">(</span>p<span class="c-punc">.</span>bio<span class="c-punc">);</span>
  <span class="c-punc">});</span></span>
<span class="c-brace">}</span>`,
  },
  {
    title: 'storage.ts',
    npmPackage: '@angular-helpers/storage',
    installCmd: 'pnpm add @angular-helpers/storage',
    docsLink: '/docs/storage',
    demoLink: '/demo/storage',
    raw: `import { injectStorageSignal } from '@angular-helpers/storage';

@Component({
  template: \`
    @if (prefs.loading()) {
      <p>Loading...</p>
    } @else {
      <div [class.dark]="prefs().theme === 'dark'">
        <button (click)="toggle()">Toggle Theme</button>
      </div>
    }
  \`
})
export class PrefsComponent {
  // Persisted in async L2 storage & synced across tabs!
  prefs = injectStorageSignal('user_prefs', { theme: 'light' }, { crossTabSync: true });

  toggle() {
    this.prefs.update(state => ({
      theme: state.theme === 'light' ? 'dark' : 'light'
    }));
  }
}`,
    html: `<span class="c-kw">import</span> <span class="c-brace">{</span> injectStorageSignal <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/storage'</span><span class="c-punc">;</span>

<span class="c-kw">@Component</span><span class="c-punc">({</span>
  template<span class="c-punc">:</span> <span class="c-str">\`
    @if (prefs.loading()) {
      &lt;p&gt;Loading...&lt;/p&gt;
    } @else {
      &lt;div [class.dark]="prefs().theme === 'dark'"&gt;
        &lt;button (click)="toggle()"&gt;Toggle Theme&lt;/button&gt;
      &lt;/div&gt;
    }
  \`</span>
<span class="c-punc">})</span>
<span class="c-kw">export class</span> <span class="c-type">PrefsComponent</span> <span class="c-brace">{</span>
  <span class="c-com">// Persisted in async L2 storage & synced across tabs!</span>
  <span class="c-var bg-base-content/5 px-1 rounded">prefs <span class="c-punc">=</span> injectStorageSignal<span class="c-punc">(</span><span class="c-str">'user_prefs'</span><span class="c-punc">,</span> <span class="c-brace">{</span> theme<span class="c-punc">:</span> <span class="c-str">'light'</span> <span class="c-brace">}</span><span class="c-punc">,</span> <span class="c-brace">{</span> crossTabSync<span class="c-punc">:</span> <span class="c-kw">true</span> <span class="c-brace">}</span><span class="c-punc">);</span></span>

  <span class="c-fn">toggle</span><span class="c-punc">() {</span>
    <span class="c-kw">this</span><span class="c-punc">.</span>prefs<span class="c-punc">.</span>update<span class="c-punc">(</span>state <span class="c-punc">=&gt;</span> <span class="c-punc">({</span>
      theme<span class="c-punc">:</span> state<span class="c-punc">.</span>theme <span class="c-punc">===</span> <span class="c-str">'light'</span> <span class="c-punc">?</span> <span class="c-str">'dark'</span> <span class="c-punc">:</span> <span class="c-str">'light'</span>
    <span class="c-punc">}));</span>
  <span class="c-punc">}</span>
<span class="c-brace">}</span>`,
  },
  {
    title: 'openlayers.ts',
    npmPackage: '@angular-helpers/openlayers',
    installCmd: 'pnpm add @angular-helpers/openlayers',
    docsLink: '/docs/openlayers',
    demoLink: '/demo/openlayers',
    raw: `import { Component, signal } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlVectorLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlZoomControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  imports: [OlMapComponent, OlVectorLayerComponent, OlZoomControlComponent],
  template: \`
    <ol-map [center]="center()" [zoom]="12">
      <ol-zoom-control />
      <ol-vector-layer id="cities" [features]="cities()" />
    </ol-map>
  \`,
})
export class MapDemoComponent {
  readonly center = signal<[number, number]>([2.17, 41.38]);
  readonly cities = signal([]);
}`,
    html: `<span class="c-kw">import</span> <span class="c-brace">{</span> Component, signal <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular/core'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> OlMapComponent <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/openlayers/core'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> OlVectorLayerComponent <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/openlayers/layers'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> OlZoomControlComponent <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/openlayers/controls'</span><span class="c-punc">;</span>

<span class="c-kw">@Component</span><span class="c-punc">({</span>
  imports<span class="c-punc">: [</span>OlMapComponent<span class="c-punc">,</span> OlVectorLayerComponent<span class="c-punc">,</span> OlZoomControlComponent<span class="c-punc">],</span>
  template<span class="c-punc">:</span> <span class="c-str">\`
    &lt;ol-map [center]="center()" [zoom]="12"&gt;
      &lt;ol-zoom-control /&gt;
      &lt;ol-vector-layer id="cities" [features]="cities()" /&gt;
    &lt;/ol-map&gt;
  \`</span><span class="c-punc">,</span>
<span class="c-punc">})</span>
<span class="c-kw">export class</span> <span class="c-type">MapDemoComponent</span> <span class="c-brace">{</span>
  <span class="c-var bg-base-content/5 px-1 rounded"><span class="c-kw">readonly</span> center <span class="c-punc">=</span> signal<span class="c-punc">&lt;[</span>number<span class="c-punc">,</span> number<span class="c-punc">]&gt;([</span>2.17<span class="c-punc">,</span> 41.38<span class="c-punc">]);</span></span>
  <span class="c-kw">readonly</span> cities <span class="c-punc">=</span> signal<span class="c-punc">([]);</span>
<span class="c-brace">}</span>`,
  },
  {
    title: 'yjs.ts',
    npmPackage: '@angular-helpers/yjs',
    installCmd: 'pnpm add @angular-helpers/yjs',
    docsLink: '/docs/yjs',
    demoLink: '/demo/yjs',
    raw: `import { Component, inject } from '@angular/core';
import { YjsDocService, yjsSignal, YjsTextDirective } from '@angular-helpers/yjs';
import { injectYjsIndexeddb } from '@angular-helpers/yjs/indexeddb';

@Component({
  imports: [YjsTextDirective],
  template: \`<textarea [yjsText]="body"></textarea>\`,
})
export class CollabDocComponent {
  private readonly yjs = inject(YjsDocService);
  readonly title = yjsSignal(this.yjs.doc.getMap('meta'), { key: 'title', initialValue: 'Roadmap' });
  readonly body = this.yjs.doc.getText('body');
  readonly db = injectYjsIndexeddb('collab-doc', this.yjs.doc);
}`,
    html: `<span class="c-kw">import</span> <span class="c-brace">{</span> Component, inject <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular/core'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> YjsDocService, yjsSignal, YjsTextDirective <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/yjs'</span><span class="c-punc">;</span>
<span class="c-kw">import</span> <span class="c-brace">{</span> injectYjsIndexeddb <span class="c-brace">}</span> <span class="c-kw">from</span> <span class="c-str">'@angular-helpers/yjs/indexeddb'</span><span class="c-punc">;</span>

<span class="c-kw">@Component</span><span class="c-punc">({</span>
  imports<span class="c-punc">: [</span>YjsTextDirective<span class="c-punc">],</span>
  template<span class="c-punc">:</span> <span class="c-str">\`&lt;textarea [yjsText]="body"&gt;&lt;/textarea&gt;\`</span><span class="c-punc">,</span>
<span class="c-punc">})</span>
<span class="c-kw">export class</span> <span class="c-type">CollabDocComponent</span> <span class="c-brace">{</span>
  <span class="c-kw">private readonly</span> yjs <span class="c-punc">=</span> inject<span class="c-punc">(</span>YjsDocService<span class="c-punc">);</span>
  <span class="c-var bg-base-content/5 px-1 rounded"><span class="c-kw">readonly</span> title <span class="c-punc">=</span> yjsSignal<span class="c-punc">(</span><span class="c-kw">this</span><span class="c-punc">.</span>yjs<span class="c-punc">.</span>doc<span class="c-punc">.</span>getMap<span class="c-punc">(</span><span class="c-str">'meta'</span><span class="c-punc">), {</span> key<span class="c-punc">:</span> <span class="c-str">'title'</span><span class="c-punc">,</span> initialValue<span class="c-punc">:</span> <span class="c-str">'Roadmap'</span> <span class="c-brace">}</span><span class="c-punc">);</span></span>
  <span class="c-kw">readonly</span> body <span class="c-punc">=</span> <span class="c-kw">this</span><span class="c-punc">.</span>yjs<span class="c-punc">.</span>doc<span class="c-punc">.</span>getText<span class="c-punc">(</span><span class="c-str">'body'</span><span class="c-punc">);</span>
  <span class="c-kw">readonly</span> db <span class="c-punc">=</span> injectYjsIndexeddb<span class="c-punc">(</span><span class="c-str">'collab-doc'</span><span class="c-punc">,</span> <span class="c-kw">this</span><span class="c-punc">.</span>yjs<span class="c-punc">.</span>doc<span class="c-punc">);</span>
<span class="c-brace">}</span>`,
  },
];
