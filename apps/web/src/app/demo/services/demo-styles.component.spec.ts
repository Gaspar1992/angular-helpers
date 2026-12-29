import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { DemoLayoutComponent } from '../demo-layout/demo-layout.component';
import { DemoStylesComponent } from './demo-styles.component';

const DEMO_ROOT = resolve(import.meta.dirname, '..');
const STYLES_CSS_PATH = join(import.meta.dirname, 'demo.styles.css');

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(fullPath);
    }
  }
  return out;
}

describe('DemoStylesComponent & shared demo stylesheet scoping', () => {
  it('ensures only DemoStylesComponent under apps/web/src/app/demo/ references demo.styles.css', () => {
    const referencingFiles = collectTsFiles(DEMO_ROOT)
      .filter((filePath) => readFileSync(filePath, 'utf8').includes('demo.styles.css'))
      .map((filePath) => relative(DEMO_ROOT, filePath).replaceAll('\\', '/'));

    expect(referencingFiles).toEqual(['services/demo-styles.component.ts']);
  });

  it('scopes demo.styles.css under .demo-surface instead of :host', () => {
    const css = readFileSync(STYLES_CSS_PATH, 'utf8');
    expect(css).toContain('.demo-surface {');
    expect(css).not.toContain(':host');
  });

  it('layers .demo-surface rules and defines semantic .btn-outline styles', () => {
    const css = readFileSync(STYLES_CSS_PATH, 'utf8');

    expect(css).toMatch(/@layer\s+utilities\s*\{[\s\S]*@layer\s+daisyui,\s*demo-surface;/);
    expect(css).toMatch(/@layer\s+demo-surface\s*\{[\s\S]*\.demo-surface\s*\{/);
    expect(css).not.toContain('!important');

    const outlineBlock = css.match(/\.btn-outline\s*\{[^}]*\}/);
    expect(outlineBlock).not.toBeNull();
    expect(outlineBlock?.[0]).toContain('background-color: transparent;');
    expect(outlineBlock?.[0]).toContain('color: var(--ah-text-main);');
    expect(outlineBlock?.[0]).toContain('border: 1px solid var(--ah-border-control);');

    const outlineHoverBlock = css.match(/\.btn-outline:hover:not\(:disabled\)\s*\{[^}]*\}/);
    expect(outlineHoverBlock).not.toBeNull();
    expect(outlineHoverBlock?.[0]).toContain('background-color: var(--ah-surface-control);');
    expect(outlineHoverBlock?.[0]).toContain('border-color: var(--ah-primary);');

    const forcedColorsBlock = css.match(
      /@media\s*\(forced-colors:\s*active\)\s*\{[\s\S]*?\n\s*\}\s*\n/,
    );
    expect(forcedColorsBlock).not.toBeNull();
    expect(forcedColorsBlock?.[0]).toContain('.btn-outline');
    expect(forcedColorsBlock?.[0]).toContain('border: 1px solid CanvasText;');
  });

  it('renders DemoStylesComponent once inside DemoLayoutComponent', () => {
    TestBed.configureTestingModule({
      imports: [DemoLayoutComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const styleHosts = (fixture.nativeElement as HTMLElement).querySelectorAll('app-demo-styles');
    expect(styleHosts.length).toBe(1);
    expect(styleHosts[0].getAttribute('aria-hidden')).toBe('true');

    fixture.destroy();
  });

  it('mounts DemoStylesComponent cleanly in isolation', () => {
    TestBed.configureTestingModule({
      imports: [DemoStylesComponent],
    });
    const fixture = TestBed.createComponent(DemoStylesComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.textContent?.trim()).toBe('');

    fixture.destroy();
  });

  it('uses semantic theme tokens instead of hardcoded white chrome in demo.styles.css', () => {
    const css = readFileSync(STYLES_CSS_PATH, 'utf8');
    const themeCss = readFileSync(resolve(DEMO_ROOT, '../../styles/theme.css'), 'utf8');

    for (const selector of [
      /\.svc-card-head\s*\{[^}]*\}/,
      /\.control-group\s*\{[^}]*\}/,
      /\.btn-secondary\s*\{[^}]*\}/,
      /\.btn-secondary:hover:not\(:disabled\)\s*\{[^}]*\}/,
      /\.btn-outline\s*\{[^}]*\}/,
      /\.btn-outline:hover:not\(:disabled\)\s*\{[^}]*\}/,
      /\.kv-row\s*\{[^}]*\}/,
      /\.segmented\s*\{[^}]*\}/,
      /\.segmented \.btn:hover\s*\{[^}]*\}/,
    ]) {
      const match = css.match(selector);
      expect(match, `Expected selector ${selector} to exist`).not.toBeNull();
      expect(match?.[0]).not.toContain('color-mix(in oklab, white');
    }

    const selectBlock = css.match(/\.demo-select\s*\{[^}]*\}/);
    expect(selectBlock).not.toBeNull();
    expect(selectBlock?.[0]).toContain('var(--ah-select-chevron)');
    expect(selectBlock?.[0]).not.toContain("stroke='white'");

    const lightThemeStart = themeCss.indexOf("[data-theme='angular-helpers-light']");
    expect(lightThemeStart).toBeGreaterThan(-1);
    const darkThemeSection = themeCss.slice(0, lightThemeStart);
    const lightThemeSection = themeCss.slice(lightThemeStart);

    for (const token of [
      '--ah-surface-control:',
      '--ah-surface-control-hover:',
      '--ah-border-control-subtle:',
      '--ah-border-control-hover:',
      '--ah-btn-disabled-bg:',
      '--ah-btn-disabled-text:',
      '--ah-btn-disabled-border:',
      '--ah-select-chevron:',
    ]) {
      expect(darkThemeSection).toContain(token);
      expect(lightThemeSection).toContain(token);
    }

    expect(css).toContain('var(--ah-btn-disabled-bg)');
    expect(css).toContain('var(--ah-btn-disabled-text)');
    expect(css).toContain('var(--ah-btn-disabled-border)');
    expect(css).not.toContain('opacity: 0.35');
  });

  it('uses semantic divider and hover utilities in Worker HTTP cards', () => {
    for (const relPath of [
      'worker-http/cards/serializer-comparison-card.component.ts',
      'worker-http/cards/worker-vs-httpclient-card.component.ts',
      'worker-http/cards/backend-card.component.ts',
    ]) {
      const src = readFileSync(join(DEMO_ROOT, relPath), 'utf8');
      expect(src, relPath).not.toContain('divide-white/5');
      expect(src, relPath).not.toContain('hover:bg-white/5');
    }
  });
});
