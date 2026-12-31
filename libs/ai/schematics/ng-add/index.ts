import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import * as path from 'node:path';
import {
  addRootProviderRule,
  checkAngularPeerDependency,
  getProjectSourceRoot,
  readJson,
  schedulePackageInstall,
  type AdditionalImportRuleSpec,
} from '../../../../scripts/schematics/ng-add-utils';
import type {
  AiFeatureOption,
  AiProviderPresetOption,
  AiRoutingPolicyOption,
  Schema,
} from './schema';

const PACKAGE_NAME = '@angular-helpers/ai';
const PROVIDERS_ENTRY_POINT = '@angular-helpers/ai/providers';
const TASKS_ENTRY_POINT = '@angular-helpers/ai/tasks';
const WEBMCP_ENTRY_POINT = '@angular-helpers/ai/webmcp';
const WEBMCP_MIN_ANGULAR_MAJOR = 22;

const DEFAULT_FEATURES: AiFeatureOption[] = ['built-in-prompt', 'tool-registry'];
const DEFAULT_ROUTING_POLICY: AiRoutingPolicyOption = 'built-in-first';

type ActiveProviderPreset = Exclude<AiProviderPresetOption, 'none'>;

interface ProviderPresetSpec {
  readonly id: ActiveProviderPreset;
  readonly factoryImport: string;
  readonly callExpression: string;
  readonly description: string;
}

const PROVIDER_PRESET_SPECS: Record<ActiveProviderPreset, ProviderPresetSpec> = {
  'http-proxy': {
    id: 'http-proxy',
    factoryImport: 'createHttpProxyProvider',
    callExpression: "createHttpProxyProvider({ url: '/api/ai' })",
    description: 'BFF HTTP proxy endpoint (recommended for production browser apps)',
  },
  openai: {
    id: 'openai',
    factoryImport: 'createOpenAiCompatibleProvider',
    callExpression:
      "createOpenAiCompatibleProvider({ baseUrl: '/api/ai/openai', model: 'gpt-4o-mini' })",
    description: 'OpenAI-compatible wire driver routed through your BFF proxy',
  },
  gemini: {
    id: 'gemini',
    factoryImport: 'createGeminiProvider',
    callExpression:
      "createGeminiProvider({ baseUrl: '/api/ai/gemini', model: 'gemini-2.5-flash' })",
    description: 'Google Gemini wire driver routed through your BFF proxy',
  },
  anthropic: {
    id: 'anthropic',
    factoryImport: 'createAnthropicProvider',
    callExpression:
      "createAnthropicProvider({ baseUrl: '/api/ai/anthropic', model: 'claude-sonnet-4-5' })",
    description: 'Anthropic Messages wire driver routed through your BFF proxy',
  },
  ollama: {
    id: 'ollama',
    factoryImport: 'createOllamaProvider',
    callExpression:
      "createOllamaProvider({ baseUrl: 'http://localhost:11434', model: 'llama3.2' })",
    description: 'Local Ollama NDJSON wire driver',
  },
};

function getAngularCoreMajorVersion(tree: Tree): {
  major: number | null;
  declaredVersion: string | null;
} {
  const pkg = readJson<Record<string, unknown>>(tree, 'package.json');
  if (!pkg) {
    return { major: null, declaredVersion: null };
  }

  const deps = (pkg['dependencies'] as Record<string, string> | undefined) ?? {};
  const devDeps = (pkg['devDependencies'] as Record<string, string> | undefined) ?? {};
  const declaredVersion = deps['@angular/core'] ?? devDeps['@angular/core'] ?? null;
  if (!declaredVersion) {
    return { major: null, declaredVersion: null };
  }

  const majorMatches = [...declaredVersion.trim().matchAll(/(?:^|[\s|^~>=<])(\d+)(?:\.\d+)?/g)]
    .map((match) => Number.parseInt(match[1], 10))
    .filter((num) => !Number.isNaN(num));

  if (majorMatches.length === 0) {
    return { major: null, declaredVersion };
  }

  return { major: Math.min(...majorMatches), declaredVersion };
}

function computeRelativeImportPath(filePath: string, targetFilePath: string): string {
  const normalizedFile = filePath.replace(/^\/+/, '').replace(/\.ts$/, '');
  const normalizedTargetDir = path.posix.dirname(targetFilePath.replace(/^\/+/, ''));
  const rel = path.posix.relative(normalizedTargetDir, normalizedFile);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function createFallbackProviderContent(preset: ActiveProviderPreset): string {
  const spec = PROVIDER_PRESET_SPECS[preset];
  return `import type { AiProvider } from '@angular-helpers/ai';
import { ${spec.factoryImport} } from '@angular-helpers/ai/providers';

/**
 * Fallback \`AiProvider\` backed by \`@angular-helpers/ai/providers\` (${spec.description}).
 *
 * Used automatically when the browser-native Prompt API is unavailable
 * (for example on Firefox, Safari, SSR, or devices without on-device weights).
 * Keep cloud API keys on your BFF/server rather than embedding secrets in browser code.
 */
export function createFallbackAiProvider(): AiProvider {
  return ${spec.callExpression};
}
`;
}

/**
 * ng-add schematic for @angular-helpers/ai.
 *
 * Prompts for tree-shakable with*() feature functions and wires provideAi(...)
 * into the application root using built-in @angular-helpers/ai/providers factories,
 * multi-provider routing, W3C task prompt fallback, and Angular 22+ WebMCP bridging.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext): Rule => {
    checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });

    const selectedFeatures = new Set<AiFeatureOption>(options.features ?? DEFAULT_FEATURES);
    const includeBuiltInPrompt = selectedFeatures.has('built-in-prompt');
    const includeFallbackProvider = selectedFeatures.has('fallback-provider');
    const requestedProviderFeature = selectedFeatures.has('provider');
    const includeRoutingPolicy =
      selectedFeatures.has('routing-policy') || options.routingPolicy !== undefined;
    const includeTaskPromptFallback = selectedFeatures.has('task-prompt-fallback');
    const includeToolRegistry = selectedFeatures.has('tool-registry');
    const requestedWebMcp = selectedFeatures.has('webmcp');

    const requestedPreset = options.providerPreset ?? 'none';
    const hasExplicitPreset = requestedPreset !== 'none';
    const includeNamedProvider =
      requestedProviderFeature || (hasExplicitPreset && !includeFallbackProvider);
    const activePreset: ActiveProviderPreset = hasExplicitPreset ? requestedPreset : 'http-proxy';
    const routingPolicy: AiRoutingPolicyOption = options.routingPolicy ?? DEFAULT_ROUTING_POLICY;

    let includeWebMcp = false;
    if (requestedWebMcp) {
      const { major, declaredVersion } = getAngularCoreMajorVersion(tree);
      if (major !== null && major >= WEBMCP_MIN_ANGULAR_MAJOR) {
        includeWebMcp = true;
      } else {
        const versionLabel = declaredVersion ?? 'unknown';
        context.logger.warn(
          `Skipping withWebMcpBridge() (${WEBMCP_ENTRY_POINT}): Angular ${WEBMCP_MIN_ANGULAR_MAJOR} or newer is required (detected @angular/core "${versionLabel}"). Upgrade to Angular ${WEBMCP_MIN_ANGULAR_MAJOR}+ to enable WebMCP tool bridging.`,
        );
      }
    }

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const fallbackProviderPath = `${sourceRoot}/app/ai/fallback-ai.provider.ts`;

    if (includeFallbackProvider) {
      if (tree.exists(fallbackProviderPath)) {
        context.logger.info(`Skipping ${fallbackProviderPath} - file already exists.`);
      } else {
        tree.create(fallbackProviderPath, createFallbackProviderContent(activePreset));
        context.logger.info(`Created fallback AI provider at ${fallbackProviderPath}.`);
      }
    }

    const coreImportSymbols = ['provideAi'];
    const featureCalls: string[] = [];
    const additionalImports: AdditionalImportRuleSpec[] = [];

    if (includeBuiltInPrompt) {
      coreImportSymbols.push('withBuiltInPrompt');
      featureCalls.push('withBuiltInPrompt()');
    }

    if (includeFallbackProvider) {
      coreImportSymbols.push('withFallbackProvider');
      featureCalls.push('withFallbackProvider(() => createFallbackAiProvider())');
      additionalImports.push({
        importPath: (targetFilePath) =>
          computeRelativeImportPath(fallbackProviderPath, targetFilePath),
        importSymbols: ['createFallbackAiProvider'],
      });
    }

    if (includeNamedProvider) {
      const spec = PROVIDER_PRESET_SPECS[activePreset];
      coreImportSymbols.push('withProvider');
      featureCalls.push(`withProvider('${spec.id}', () => ${spec.callExpression})`);
      additionalImports.push({
        importPath: PROVIDERS_ENTRY_POINT,
        importSymbols: [spec.factoryImport],
      });
    }

    if (includeRoutingPolicy) {
      coreImportSymbols.push('withRoutingPolicy');
      featureCalls.push(`withRoutingPolicy('${routingPolicy}')`);
    }

    if (includeTaskPromptFallback) {
      featureCalls.push('withTaskPromptFallback()');
      additionalImports.push({
        importPath: TASKS_ENTRY_POINT,
        importSymbols: ['withTaskPromptFallback'],
      });
    }

    if (includeToolRegistry) {
      coreImportSymbols.push('withToolRegistry');
      featureCalls.push('withToolRegistry()');
    }

    if (includeWebMcp) {
      featureCalls.push('withWebMcpBridge()');
      additionalImports.push({
        importPath: WEBMCP_ENTRY_POINT,
        importSymbols: ['withWebMcpBridge'],
      });
    }

    const providerExpression =
      featureCalls.length > 0 ? `provideAi(${featureCalls.join(', ')})` : 'provideAi()';

    return chain([
      addRootProviderRule({
        project: options.project,
        importPath: PACKAGE_NAME,
        importSymbols: coreImportSymbols,
        additionalImports,
        providerExpression,
        alreadyConfiguredToken: 'provideAi',
      }),
      (updatedTree: Tree, updatedContext: SchematicContext) => {
        schedulePackageInstall(updatedContext, options.skipInstall, PACKAGE_NAME);

        updatedContext.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
        if (includeFallbackProvider) {
          updatedContext.logger.info(`  Fallback provider: ${fallbackProviderPath}`);
        }
        updatedContext.logger.info('  Next steps:');
        updatedContext.logger.info(
          '  1. Inject injectLanguageModel(), injectChat(), injectStructuredObject(), injectAiAgent(), or aiResource() in your components',
        );
        updatedContext.logger.info(
          '  2. Wire built-in streaming drivers from @angular-helpers/ai/providers with withProvider(), withFallbackProvider(), and withRoutingPolicy(), or scaffold a driver with: ng generate @angular-helpers/ai:ai-provider <name>',
        );
        updatedContext.logger.info(
          '  3. Use W3C task primitives from @angular-helpers/ai/tasks (with optional withTaskPromptFallback()) and scaffold tools with: ng generate @angular-helpers/ai:ai-tool <name>',
        );
        updatedContext.logger.info(
          '  4. Write deterministic TestBed specs with provideAiTesting() and AiTestingController from @angular-helpers/ai/testing',
        );

        return updatedTree;
      },
    ]);
  };
}
