import { globSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

import { clientRoot } from '../scopes.js';

export const pageLayoutTokens = [
    '--fd-layout-page-content-max-width',
    '--fd-layout-page-horizontal-padding',
    '--fd-layout-page-vertical-padding',
    '--fd-layout-page-section-spacing',
    '--fd-page-container-padding',
    '--fd-page-header-gap',
    '--fd-page-body-gap',
    '--fd-space-page-body-bottom-padding',
    '--fd-space-page-header-gap',
    '--fd-space-page-card-gap',
    '--fd-space-page-section-gap',
    '--fd-space-phone-page-card-gap',
    '--fd-space-phone-card-inset',
];

const relativeFile = file => relative(clientRoot, file).replaceAll('\\', '/');
const appPath = /^(?:projects\/fooddiary-admin\/)?src\/app\//;
const pagePath = /\/pages\//;
const unusedHooks = new Set(['--fd-icon-color', '--fd-segmented-toggle-gap', '--fd-text-page-title-size']);
let pageOwners;
let buttonProperties;

// Both static and lazy route imports identify page owners. Several features
// keep private widgets next to the page, including in the same directory.
function indexPageOwners() {
    const result = new Map();
    for (const root of ['src/app', 'projects/fooddiary-admin/src/app']) {
        const cwd = resolve(clientRoot, root);
        for (const file of globSync('**/pages/**/*.ts', { cwd })) {
            result.set(relativeFile(resolve(cwd, file)).slice(0, -3), false);
        }
        for (const file of globSync('**/*.routes.ts', { cwd })) {
            // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only route files enumerated under the two fixed application roots.
            const source = readFileSync(resolve(cwd, file), 'utf8');
            for (const [, target] of source.matchAll(/(?:from\s+|import\(\s*)['"](\.[^'"]*\/pages\/[^'"]+)['"]/g)) {
                result.set(relativeFile(resolve(cwd, dirname(file), target)), true);
            }
        }
    }
    return result;
}

export const isAppSource = file => Boolean(file && appPath.test(relativeFile(file)));

export function isPageSource(file) {
    const name = relativeFile(file);
    if (!pagePath.test(name)) {
        // Audit and bug reports share a page stylesheet. ProductListPage inherits its view.
        return (
            name === 'projects/fooddiary-admin/src/app/shared/admin-records.scss' ||
            /\/products\/components\/list\/product-list-base\/product-list-base\.(?:html|scss)$/.test(name)
        );
    }
    const owner = name.replace(/\.(?:html|s?css)$/, '');
    pageOwners ??= indexPageOwners();
    // Also check new files and SCSS partials that do not have a TypeScript owner.
    return pageOwners.get(owner) ?? true;
}

// Palette references are assembled at runtime. The theme defines their names,
// while sizing hooks may also be consumed directly by the button stylesheet.
function buttonTokens() {
    const folder = resolve(import.meta.dirname, '../../projects/fd-ui-kit/src/lib');
    const theme = readFileSync(resolve(folder, 'colors.scss'), 'utf8');
    const button = readFileSync(resolve(folder, 'button/fd-ui-button.scss'), 'utf8');
    return new Set([
        ...Array.from(theme.matchAll(/(--fd-button-[\w-]+)\s*:/g), match => match[1]),
        ...Array.from(button.matchAll(/var\((--fd-button-[\w-]+)\)/g), match => match[1]),
    ]);
}

export function themeViolation(property, isPage) {
    if (unusedHooks.has(property)) {
        return 'unused';
    }
    if (
        isPage &&
        (property === '--fd-page-actions-gap' ||
            pageLayoutTokens.includes(property) ||
            /^--fd-(?:space|size|radius|text|color|font|bg|border|shadow|transform|transition|layout)-/.test(property))
    ) {
        return 'theme';
    }
    if (property.startsWith('--fd-button-')) {
        buttonProperties ??= buttonTokens();
        if (!buttonProperties.has(property)) {
            return 'button';
        }
    }
    return null;
}

// CSS reads follow the same spelling as declarations. Reading the theme is always allowed.
export function invalidReference(value) {
    if (typeof value === 'string' && value.includes('--fd-')) {
        for (const [, name] of value.matchAll(/\bvar\(\s*(--fd-[\w-]+)\s*(?=[,)])/g)) {
            if (themeViolation(name, false)) {
                return name;
            }
        }
    }
    return null;
}
