import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'path';
import ts from 'typescript';

function stripDocCodeExamplesPlugin(): Plugin {
  return {
    name: 'strip-doc-code-examples',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').includes('/apps/web/src/app/docs/data/')) {
        return null;
      }
      const sourceFile = ts.createSourceFile(
        id,
        code,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
      );
      const result = ts.transform(sourceFile, [
        (context) => {
          const visit: ts.Visitor = (node) => {
            if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
              if (node.name.text === 'example') {
                return context.factory.updatePropertyAssignment(
                  node,
                  node.name,
                  context.factory.createStringLiteral(''),
                );
              }
              if (node.name.text === 'guides') {
                return context.factory.updatePropertyAssignment(
                  node,
                  node.name,
                  context.factory.createArrayLiteralExpression([]),
                );
              }
            }
            return ts.visitEachChild(node, visit, context);
          };
          return (rootNode) => ts.visitNode(rootNode, visit) as ts.SourceFile;
        },
      ]);
      const printer = ts.createPrinter();
      const transformed = printer.printFile(result.transformed[0]);
      result.dispose();
      return { code: transformed, map: null };
    },
  };
}

function findUncompiledDecorator(
  code: string,
  fileName: string,
): { line: number; text: string } | null {
  const sourceFile = ts.createSourceFile(
    fileName,
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  let found: { line: number; text: string } | null = null;

  const visit = (node: ts.Node): void => {
    if (found) {
      return;
    }
    if (ts.isDecorator(node)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      found = {
        line: line + 1,
        text: node.getText(sourceFile).slice(0, 80),
      };
      return;
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return found;
}

function guardWorkerBundlePlugin(): Plugin {
  return {
    name: 'guard-worker-bundle',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === '@angular' || source.startsWith('@angular/')) {
        const from = importer ? ` (imported by ${importer})` : '';
        this.error(
          `Worker bundles must not depend on Angular package "${source}"${from}. Move shared logic into a framework-free module.`,
        );
      }
      return null;
    },
    load(id) {
      const normalized = id.replace(/\\/g, '/');
      if (normalized.includes('/node_modules/@angular/')) {
        this.error(
          `Worker bundles must not load Angular module "${id}". Move shared logic into a framework-free module.`,
        );
      }
      return null;
    },
    generateBundle(_options, bundle) {
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type !== 'chunk') {
          continue;
        }

        const angularModule = item.moduleIds.find((moduleId) =>
          moduleId.replace(/\\/g, '/').includes('/node_modules/@angular/'),
        );
        if (angularModule) {
          this.error(
            `Worker chunk "${fileName}" bundled Angular module "${angularModule}". Worker bundles must remain framework-free.`,
          );
        }

        const decorator = findUncompiledDecorator(item.code, fileName);
        if (decorator) {
          this.error(
            `Worker chunk "${fileName}" contains uncompiled decorator syntax at line ${decorator.line}: ${decorator.text}`,
          );
        }

        try {
          this.parse(item.code);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.error(`Worker chunk "${fileName}" emitted invalid ESM JavaScript: ${message}`);
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [guardWorkerBundlePlugin(), stripDocCodeExamplesPlugin()],
  resolve: {
    tsconfigPaths: true,
    alias: [
      {
        find: '@angular-helpers/core/utils',
        replacement: resolve(import.meta.dirname, 'libs/core/utils/src/index.ts'),
      },
      {
        find: '@angular-helpers/storage/worker',
        replacement: resolve(import.meta.dirname, 'libs/storage/worker/src/index.ts'),
      },
    ],
  },

  build: {
    lib: {
      entry: {
        'echo.worker': resolve(import.meta.dirname, 'apps/web/src/workers/echo.worker.ts'),
        'http-api.worker': resolve(import.meta.dirname, 'apps/web/src/workers/http-api.worker.ts'),
        'benchmark.worker': resolve(
          import.meta.dirname,
          'apps/web/src/workers/benchmark.worker.ts',
        ),
        'prime-count.worker': resolve(
          import.meta.dirname,
          'apps/web/src/workers/prime-count.worker.ts',
        ),
        'regex.worker': resolve(
          import.meta.dirname,
          'libs/security/regex/src/workers/regex.worker.ts',
        ),
        'search.worker': resolve(import.meta.dirname, 'apps/web/src/workers/search.worker.ts'),
        'storage.worker': resolve(
          import.meta.dirname,
          'apps/web/src/workers/app-storage.worker.ts',
        ),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    outDir: 'apps/web/public/assets/workers',
    emptyOutDir: true,
    copyPublicDir: false,
  },
});
