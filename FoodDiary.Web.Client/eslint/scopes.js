import { resolve } from 'node:path';

export const clientRoot = resolve(import.meta.dirname, '..');

const buildDirectories = [
    '**/node_modules/**',
    '**/dist/**',
    '**/dist-admin/**',
    '**/dist-storybook/**',
    '**/coverage/**',
    '**/test-results/**',
    '**/playwright-report/**',
];
const generatedArtifacts = ['**/.angular/**', '**/*.min.js'];

export const buildIgnores = [...buildDirectories, ...generatedArtifacts];
export const workspaceIgnores = [
    'src/app/shared/api/sdk/generated/**',
    'projects/fooddiary-admin/src/app/shared/api/sdk/generated/**',
    ...buildDirectories,
    'output/playwright/**',
    'reports/lighthouse/**',
    ...generatedArtifacts,
];

export const clientFiles = 'src/app/**/*.ts';
export const adminFiles = 'projects/fooddiary-admin/src/app/**/*.ts';
export const appFiles = [clientFiles, adminFiles];
export const runtimeFiles = [clientFiles, 'projects/*/src/**/*.ts', 'projects/fd-api/**/*.ts'];
export const runtimeIgnores = ['**/*.spec.ts', '**/*.stories.ts', '**/testing/**', '**/*.d.ts', '**/generated/**'];
export const vitestFiles = ['src/**/*.spec.ts', 'projects/*/src/**/*.spec.ts'];
export const clientTemplates = 'src/app/**/*.html';
export const adminTemplates = 'projects/fooddiary-admin/src/app/**/*.html';
