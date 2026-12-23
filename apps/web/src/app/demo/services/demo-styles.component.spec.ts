import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { DemoLayoutComponent } from '../demo-layout/demo-layout.component';
import { DemoStylesComponent } from './demo-styles.component';

const SERVICES_DIR = dirname(fileURLToPath(import.meta.url));
const DEMO_ROOT = resolve(SERVICES_DIR, '..');
const STYLES_CSS_PATH = join(SERVICES_DIR, 'demo.styles.css');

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
});
