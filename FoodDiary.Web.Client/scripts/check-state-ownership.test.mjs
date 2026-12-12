import assert from 'node:assert/strict';
import test from 'node:test';

import { findStateOwnershipViolations } from './check-state-ownership.mjs';

test('accepts a stateful feature facade with Injectable and an explicit owner provider', () => {
    const violations = findStateOwnershipViolations([
        {
            path: 'src/app/features/meals/lib/meal-list.facade.ts',
            content: `@Injectable() export class MealListFacade { readonly items = signal([]); }`,
        },
        {
            path: 'src/app/features/meals/pages/meal-list.ts',
            content: `@Component({ providers: [MealListFacade] }) export class MealList {}`,
        },
    ]);

    assert.deepEqual(violations, []);
});

test('rejects a root-decorated stateful feature facade', () => {
    const violations = findStateOwnershipViolations([
        {
            path: 'src/app/features/meals/lib/meal-list.facade.ts',
            content: `@Service() export class MealListFacade { readonly items = signal([]); }`,
        },
        {
            path: 'src/app/features/meals/pages/meal-list.ts',
            content: `@Component({ providers: [MealListFacade] }) export class MealList {}`,
        },
    ]);

    assert.equal(violations.length, 1);
    assert.match(violations[0], /must use @Injectable/u);
});

test('rejects a stateful feature facade without an explicit owner provider', () => {
    const violations = findStateOwnershipViolations([
        {
            path: 'projects/fooddiary-admin/src/app/features/billing/lib/billing.facade.ts',
            content: `@Injectable() export class BillingFacade { readonly page = signal(1); }`,
        },
    ]);

    assert.equal(violations.length, 1);
    assert.match(violations[0], /needs an explicit/u);
});

for (const [file, className] of [
    ['public-catalog-favorites.facade.ts', 'PublicCatalogFavorites'],
    ['public-catalog-favorites.ts', 'PublicCatalogFavoritesFacade'],
    ['public-catalog-favorites.facade.ts', 'PublicCatalogFavoritesFacade'],
]) {
    test(`checks provider ownership for ${className} in ${file} independently of naming`, () => {
        const declaration = {
            path: `src/app/features/recipes/lib/${file}`,
            content: `@Injectable() export class ${className} { readonly items = signal([]); }`,
        };
        const owner = {
            path: 'src/app/features/recipes/pages/public-catalog/public-catalog.ts',
            content: `@Component({ providers: [${className}] }) export class PublicRecipeCatalogComponent {}`,
        };
        const violations = findStateOwnershipViolations([declaration, { ...owner, path: owner.path.replace('.ts', '.spec.ts') }]);
        assert.equal(violations.length, 1);
        assert.match(violations[0], /needs an explicit/u);
        assert.deepEqual(findStateOwnershipViolations([declaration, owner]), []);
    });
}

for (const content of [
    "import { Service, linkedSignal } from '@angular/core'; @Service() class MealListFacade { items = linkedSignal(() => []); }",
    "import { Service as Root, signal as state } from '@angular/core'; @Root() class MealListFacade { items = state([]); }",
    "import * as ng from '@angular/core'; @ng.Service() class MealListFacade { items = ng.linkedSignal(() => []); }",
]) {
    test(`recognizes writable Angular state in ${content}`, () => {
        const violations = findStateOwnershipViolations([{ path: 'src/app/features/meals/lib/meal-list.facade.ts', content }]);
        assert.equal(violations.length, 2);
        assert.match(violations[0], /must use @Injectable/u);
        assert.match(violations[1], /needs an explicit/u);
    });
}

test('accepts aliased non-root Angular decorators and ignores non-Angular signal imports', () => {
    const violations = findStateOwnershipViolations([
        {
            path: 'src/app/features/meals/lib/meal-list.facade.ts',
            content: `import { Injectable as Local, linkedSignal as state } from '@angular/core';
                @Local({ providedIn: null }) class MealListFacade { readonly items = state(() => []); }`,
        },
        {
            path: 'src/app/features/meals/pages/meal-list.ts',
            content: '@Component({ providers: [MealListFacade] }) class MealListComponent {}',
        },
        {
            path: 'src/app/features/meals/lib/meal-api.facade.ts',
            content: "import { signal } from './request'; @Service() class MealApiFacade { request = signal(); }",
        },
    ]);
    assert.deepEqual(violations, []);
});

for (const metadata of [
    "{ providedIn: 'root' }",
    "{ providedIn: 'platform' }",
    '{ providedIn: environmentScope }',
    '{ providedIn }',
    "{ ['providedIn']: 'root' }",
    '{ ...defaults }',
    'defaults',
]) {
    test(`rejects Injectable fallback metadata ${metadata} even with an explicit provider`, () => {
        const violations = findStateOwnershipViolations([
            {
                path: 'src/app/features/meals/lib/meal-list.facade.ts',
                content: `@Injectable(${metadata}) export class MealListFacade { readonly items = signal([]); }`,
            },
            {
                path: 'src/app/features/meals/pages/meal-list.ts',
                content: `@Component({ providers: [MealListFacade] }) export class MealList {}`,
            },
        ]);
        assert.equal(violations.length, 1);
        assert.match(violations[0], /must not declare a providedIn fallback/u);
    });
}

test('does not require component-local or root app services to be feature facade providers', () => {
    const violations = findStateOwnershipViolations([
        {
            path: 'src/app/services/auth.service.ts',
            content: `@Service() export class AuthService { readonly token = signal(null); }`,
        },
        {
            path: 'src/app/features/meals/lib/meal-api.facade.ts',
            content: `@Service() export class MealApiFacade { query() {} }`,
        },
    ]);

    assert.deepEqual(violations, []);
});
