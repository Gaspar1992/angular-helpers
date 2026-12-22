import {
  type Rule,
  type Tree,
  apply,
  applyTemplates,
  filter,
  mergeWith,
  move,
  noop,
  SchematicsException,
  url,
} from '@angular-devkit/schematics';
import { normalize, strings } from '@angular-devkit/core';
import { getProjectSourceRoot } from '../utils/workspace.js';
import type { BrowserApiPreset, Schema } from './schema.js';

interface PresetConfig {
  injectFn: string | null;
  refPropName: string;
  description: string;
}

const API_PRESETS: Record<BrowserApiPreset, PresetConfig> = {
  custom: {
    injectFn: null,
    refPropName: 'state',
    description: 'SSR-safe, signal-based Browser Web API wrapper service',
  },
  geolocation: {
    injectFn: 'injectGeolocation',
    refPropName: 'geolocation',
    description: 'Signal-based Geolocation API wrapper service',
  },
  clipboard: {
    injectFn: 'injectClipboard',
    refPropName: 'clipboard',
    description: 'Signal-based Clipboard API wrapper service',
  },
  battery: {
    injectFn: 'injectBattery',
    refPropName: 'battery',
    description: 'Signal-based Battery Status API wrapper service',
  },
  notifications: {
    injectFn: 'injectNotifications',
    refPropName: 'notifications',
    description: 'Signal-based Notifications API wrapper service',
  },
  fullscreen: {
    injectFn: 'injectFullscreen',
    refPropName: 'fullscreen',
    description: 'Signal-based Fullscreen API wrapper service',
  },
  'wake-lock': {
    injectFn: 'injectWakeLock',
    refPropName: 'wakeLock',
    description: 'Signal-based Screen Wake Lock API wrapper service',
  },
  'web-share': {
    injectFn: 'injectWebShare',
    refPropName: 'webShare',
    description: 'Signal-based Web Share API wrapper service',
  },
};

const VALID_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

export function apiService(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid service name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const presetKey: BrowserApiPreset = options.api ?? 'custom';
    const preset = API_PRESETS[presetKey];
    if (!preset) {
      throw new SchematicsException(
        `Unknown api preset "${presetKey}". Allowed values: ${Object.keys(API_PRESETS).join(', ')}.`,
      );
    }

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path ? options.path.replace(/\/$/, '') : `${sourceRoot}/app/services`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const serviceFilePath = `${targetDir}/${dasherizedName}.service.ts`;

    if (tree.exists(serviceFilePath)) {
      throw new SchematicsException(`Service file "${serviceFilePath}" already exists.`);
    }

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        api: presetKey,
        injectFn: preset.injectFn,
        refPropName: preset.refPropName,
        description: preset.description,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
