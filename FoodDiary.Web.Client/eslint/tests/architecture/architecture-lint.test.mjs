import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';

import angularFileName from '../../rules/architecture/angular-file-name.js';
import componentTemplate from '../../rules/architecture/component-template.js';
import noRootStatefulFeatureFacade from '../../rules/architecture/no-root-stateful-feature-facade.js';
import oneComponentPerFile from '../../rules/architecture/one-component-per-file.js';

const rules = {
    'angular-file-name': angularFileName,
    'component-template': componentTemplate,
    'one-component-per-file': oneComponentPerFile,
    'no-root-stateful-feature-facade': noRootStatefulFeatureFacade,
};
const ruleSettings = Object.fromEntries(Object.keys(rules).map(id => [`local/${id}`, 'error']));
const injectAtTop = '@angular-eslint/inject-at-top';
const eslint = new ESLint();

function lint(filename, code) {
    const config = {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: { local: { rules } },
        rules: ruleSettings,
    };
    const results = new Linter().verify(code, [config], { filename });
    assert.equal(
        results.some(result => result.fatal),
        false,
        JSON.stringify(results),
    );
    return results.map(result => result.messageId);
}

test('runtime scopes enforce the architecture rules while specs and stories can define test hosts', async () => {
    const runtimeRules = [...Object.keys(ruleSettings), injectAtTop];
    for (const file of [
        'src/app/features/recipes/lib/public-catalog-favorites.facade.ts',
        'projects/fooddiary-admin/src/app/shared/table/admin-data-table-row.ts',
        'projects/fd-ui-kit/src/lib/button/fd-ui-button.ts',
    ]) {
        const config = await eslint.calculateConfigForFile(file);
        for (const rule of runtimeRules) {
            assert.equal(config.rules[rule]?.[0], 2, `${rule} in ${file}`);
        }
    }
    for (const file of ['src/app/features/meals/lib/meals.spec.ts', 'projects/fd-ui-kit/src/lib/button/fd-ui-button.stories.ts']) {
        const config = await eslint.calculateConfigForFile(file);
        for (const rule of runtimeRules) {
            assert.ok(!config?.rules[rule]?.[0], `${rule} in ${file}`);
        }
    }
});

test('inject() precedes component inputs and service fields even inside SDK initializers', async () => {
    const filename = 'src/app/features/explore/api/report.service.ts';
    const { plugins, rules, languageOptions } = await eslint.calculateConfigForFile(filename);
    const config = [
        { files: ['**/*.ts'], plugins, languageOptions: { parser: languageOptions.parser }, rules: { [injectAtTop]: rules[injectAtTop] } },
    ];
    const diagnostics = code => new Linter().verify(code, config, { filename }).map(message => message.ruleId);
    assert.deepEqual(diagnostics('@Component({}) class Page { id = input(); router = inject(Router); }'), [injectAtTop]);
    assert.deepEqual(diagnostics('@Component({}) class Page { router = inject(Router); id = input(); }'), []);

    const baseUrl = 'baseUrl = environment.apiUrls.reports;';
    const late = `@Service() class ReportService { ${baseUrl} sdk = connect(this.baseUrl, inject(HttpClient)); }`;
    const ordered = `@Service() class ReportService { http = inject(HttpClient); ${baseUrl} sdk = connect(this.baseUrl, this.http); }`;
    assert.deepEqual(diagnostics(late), [injectAtTop]);
    assert.deepEqual(diagnostics(ordered), []);
});

test('class and filename agree for facades, including the reverse check on a renamed class', () => {
    const path = 'src/app/features/recipes/lib/public-catalog-favorites.facade.ts';
    assert.deepEqual(lint(path, '@Injectable() export class PublicCatalogFavorites {}'), ['facadeClass']);
    assert.deepEqual(lint(path, '@Injectable() export class PublicCatalogFavoritesFacade {}'), []);
    assert.deepEqual(lint(path, '@Injectable() export class DifferentFacade {}'), ['fileName']);
    assert.deepEqual(lint(path.replace('.facade.ts', '.ts'), 'export class PublicCatalogFavoritesFacade {}'), ['fileName']);
});

test('service names map to kebab case without prescribing the role of framework error handlers', () => {
    const code = '@Service() export class RecipeReportDialogService {}';
    assert.deepEqual(lint('recipe-report.ts', code), ['fileName']);
    assert.deepEqual(lint('recipe-report-dialog.service.ts', code), []);
    assert.deepEqual(lint('api-client.service.ts', 'export class APIClientService {}'), []);
    assert.deepEqual(lint('error-handler.service.ts', '@Service() export class GlobalErrorHandler {}'), []);
});

test('only one component per file, including aliased and namespaced decorators, alongside ordinary helpers', () => {
    const source = `import { Component as View } from '@angular/core';
        import * as ng from '@angular/core';
        class Helper {}
        @View({templateUrl: './list.html'}) class ListComponent {}`;
    assert.deepEqual(lint('list.ts', source), []);
    assert.deepEqual(lint('list.ts', `${source} @ng.Component({templateUrl: './list.html'}) class RowComponent {}`), ['extraComponent']);
});

test('the component template must be a local literal with the same basename', () => {
    for (const metadata of ["templateUrl: '../list.html'", "templateUrl: './row.html'", 'templateUrl: path', "template: 'inline'", '']) {
        assert.deepEqual(lint('list.ts', `@Component({${metadata}}) class ListComponent {}`), ['adjacentTemplate']);
    }
    assert.deepEqual(lint('list.ts', "@Component({'templateUrl': './list.html'}) class ListComponent {}"), []);
});

test('the shared product list template exception is restricted to the exact page and URL pair', () => {
    const page = 'src/app/features/products/pages/list/product-list-page.ts';
    const code = `@Component({templateUrl: '../../components/list/product-list-base/product-list-base.html'})
        class ProductListPageComponent extends ProductListBaseComponent {}`;
    assert.deepEqual(lint(page, code), []);
    assert.deepEqual(lint(`projects/fooddiary-admin/${page}`, code), ['adjacentTemplate']);
    assert.deepEqual(lint(page.replace('/products/', '/recipes/'), code), ['adjacentTemplate']);
    assert.deepEqual(lint(page, code.replace('product-list-base.html', 'other.html')), ['adjacentTemplate']);
});

test('a stateful facade cannot get a root fallback through a misnamed file, class or aliased import', () => {
    const file = 'src/app/features/meals/lib/meal-list.facade.ts';
    const code = `import { Service as Root, linkedSignal as state } from '@angular/core';
        @Root() class MealListFacade { items = state(() => []); }`;
    assert.deepEqual(lint(file, code), ['rootStatefulFacade']);
    assert.deepEqual(lint(file, code.replace('MealListFacade', 'MealList')), ['facadeClass', 'rootStatefulFacade']);
    assert.deepEqual(lint(file.replace('.facade.', '.'), code).sort(), ['fileName', 'rootStatefulFacade']);
    assert.deepEqual(lint(file, code.replace('@Root()', "@Injectable({providedIn: 'root'})")), ['rootStatefulFacade']);
    assert.deepEqual(lint(file, code.replace('@Root()', '@Injectable()')), []);
});

test('state is detected on the owning class only, without treating computed or unrelated state as writable', () => {
    const file = 'src/app/features/meals/lib/meal-list.facade.ts';
    const code = `const local = signal(0); @Service() class MealListFacade { items = computed(() => local()); }`;
    assert.deepEqual(lint(file, code), []);
    assert.deepEqual(lint('src/app/shared/lib/meal-list.facade.ts', '@Service() class MealListFacade { items = signal([]); }'), []);
});
