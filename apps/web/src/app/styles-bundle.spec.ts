import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WORKSPACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const STYLES_CSS_PATH = path.join(WORKSPACE_ROOT, 'apps/web/src/styles.css');
const PROJECT_JSON_PATH = path.join(WORKSPACE_ROOT, 'apps/web/project.json');

// Built-bundle CSS budgets and forbidden selector guardrails are enforced
// unconditionally against dist/angular-helpers/browser by scripts/verify-css-bundle.mjs
// (`pnpm run verify:css`) in CI and deploy workflows.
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
});
