/* eslint-disable @typescript-eslint/explicit-function-return-type -- Flat config values are inferred from JavaScript. */
import securityPlugin from 'eslint-plugin-security';

export const securityRecommendedRules = Object.fromEntries(
    Object.keys(securityPlugin.configs.recommended.rules).map(ruleName => [ruleName, 'error']),
);

const browserGlobals = ['window', 'document', 'navigator', 'localStorage', 'sessionStorage'];
const restrictBrowserGlobals = names => [
    'error',
    {
        checkGlobalObject: true,
        globals: names.map(name => ({
            name,
            message: 'Use injected DOCUMENT or a platform service and guard browser-only work for SSR.',
        })),
    },
];

export const restrictedGlobals = restrictBrowserGlobals(browserGlobals);

export const bootstrapGlobals = {
    // Bootstrap detects the browser shell before Angular creates its injector.
    files: ['src/app/app.config.ts'],
    rules: { 'no-restricted-globals': restrictBrowserGlobals(browserGlobals.filter(name => name !== 'window')) },
};
