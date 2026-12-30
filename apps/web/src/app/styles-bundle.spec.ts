import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '../../../..');
const STYLES_CSS_PATH = path.join(WORKSPACE_ROOT, 'apps/web/src/styles.css');
const PROJECT_JSON_PATH = path.join(WORKSPACE_ROOT, 'apps/web/project.json');
const BROWSER_DIST_DIR = path.join(WORKSPACE_ROOT, 'dist/angular-helpers/browser');

const FORBIDDEN_DAISYUI_SELECTORS = [
  '.tooltip',
  '.toast',
  '.tabs-border',
  '.collapse-title',
  '.steps',
  '.carousel',
  '.drawer',
  '.modal-box',
  '.timeline',
];

describe('Web CSS bundle optimization guardrails', () => {
  it('configures DaisyUI with an explicit include allowlist and preserves angular-helpers theme', () => {
    const stylesCss = fs.readFileSync(STYLES_CSS_PATH, 'utf8');

    expect(stylesCss).toMatch(
      /@plugin\s+["']daisyui["']\s*\{[\s\S]*?themes:\s*angular-helpers\s+--default,\s*angular-helpers-light;/,
    );
    expect(stylesCss).toMatch(/@plugin\s+["']daisyui["']\s*\{[\s\S]*?include:/);
    expect(stylesCss).toContain("@import './styles/theme.css';");
  });

  it('excludes spec, data, and snippets files from Tailwind v4 content scanning', () => {
    const stylesCss = fs.readFileSync(STYLES_CSS_PATH, 'utf8');

    expect(stylesCss).toContain('@source not "../src/**/*.spec.ts";');
    expect(stylesCss).toContain('@source not "../src/**/*.data.ts";');
    expect(stylesCss).toContain('@source not "../src/**/*.snippets.ts";');
  });

  it('does not include node_modules/ol/ol.css in global styles in apps/web/project.json', () => {
    const projectJson = JSON.parse(fs.readFileSync(PROJECT_JSON_PATH, 'utf8')) as {
      targets: { build: { options: { styles: unknown[] } } };
    };
    const globalStyles = projectJson.targets.build.options.styles;

    expect(globalStyles).toEqual(['apps/web/src/styles.css']);
  });

  it('overrides DaisyUI checkbox border-radius to var(--ah-radius-sm) inside @layer daisyui.l1.l2', () => {
    const stylesCss = fs.readFileSync(STYLES_CSS_PATH, 'utf8');
    const daisyL2Match = /@layer\s+daisyui\.l1\.l2\s*\{([\s\S]*?)\n  \}/.exec(stylesCss);

    expect(daisyL2Match).not.toBeNull();
    expect(daisyL2Match?.[1]).toMatch(
      /\.checkbox\s*\{\s*border-radius:\s*var\(--ah-radius-sm\);\s*\}/,
    );
  });

  it('verifies built global stylesheet omits unused DaisyUI layers and .ol-* rules when dist exists', () => {
    if (!fs.existsSync(BROWSER_DIST_DIR)) {
      return;
    }

    const files = fs.readdirSync(BROWSER_DIST_DIR);
    const styleFile = files.find((f) => /^styles-.*\.css$/.test(f));
    const mainFile = files.find((f) => /^main-.*\.js$/.test(f));

    expect(styleFile).toBeDefined();
    expect(mainFile).toBeDefined();
    if (!styleFile || !mainFile) return;

    const css = fs.readFileSync(path.join(BROWSER_DIST_DIR, styleFile), 'utf8');
    const styleBytes = Buffer.byteLength(css, 'utf8');
    const mainBytes = fs.statSync(path.join(BROWSER_DIST_DIR, mainFile)).size;

    expect(css.match(/\.ol-[a-zA-Z0-9_-]+/g) ?? []).toHaveLength(0);
    for (const selector of FORBIDDEN_DAISYUI_SELECTORS) {
      expect(css).not.toContain(selector);
    }
    expect(styleBytes + mainBytes).toBeLessThan(675_000);
  });
});
