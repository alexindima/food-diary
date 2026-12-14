import storybook from 'eslint-plugin-storybook';

import { adminImports } from './eslint/architecture/admin.js';
import { appBoundaries } from './eslint/architecture/boundaries.js';
import { clientImports } from './eslint/architecture/client.js';
import { uiKitImports, webMcpImports } from './eslint/architecture/libraries.js';
import { adminBootstrap, angularConfig, featureFacades } from './eslint/configs/angular.js';
import { baseConfig, directiveConfig, globalIgnores } from './eslint/configs/base.js';
import { localizedTemplateConfigs } from './eslint/configs/localization.js';
import { runtimeConfig } from './eslint/configs/runtime.js';
import { bootstrapGlobals } from './eslint/configs/security.js';
import { templateConfig } from './eslint/configs/templates.js';
import { testConfigs } from './eslint/configs/testing.js';
import { toolingConfigs } from './eslint/configs/tooling.js';
import { declarationFiles, typeScriptConfig, windowAugmentations } from './eslint/configs/typescript.js';

// Keep narrower overrides after their defaults. See eslint/AGENTS.md for the scope checks.
export default [
    globalIgnores,
    directiveConfig,
    ...toolingConfigs,
    baseConfig,
    typeScriptConfig,
    ...testConfigs,

    appBoundaries,
    declarationFiles,
    uiKitImports,
    windowAugmentations,
    runtimeConfig,
    bootstrapGlobals,
    angularConfig,
    adminBootstrap,

    ...clientImports,
    ...adminImports,
    templateConfig,
    ...localizedTemplateConfigs,
    ...webMcpImports,
    ...storybook.configs['flat/recommended'],
    featureFacades,
];
