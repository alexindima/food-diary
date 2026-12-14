import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';

import noStaticTranslatedOptions from '../../rules/localization/no-static-translated-options.js';
import noTranslatedSignalSnapshot from '../../rules/localization/no-translated-signal-snapshot.js';

const name = 'local/no-static-translated-options';

function lint(members) {
    const source = `
        import { computed, inject as use, signal as state } from '@angular/core';
        import { TranslateService as I18n } from '@ngx-translate/core';
        class Example {
            private readonly i18n = use(I18n);
            ${members}
        }
    `;
    const config = {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: {
            local: {
                rules: {
                    'no-static-translated-options': noStaticTranslatedOptions,
                    'no-translated-signal-snapshot': noTranslatedSignalSnapshot,
                },
            },
        },
        rules: { [name]: 'error', 'local/no-translated-signal-snapshot': 'error' },
    };
    return new Linter().verify(source, [config], { filename: 'example.ts' }).map(message => message.messageId);
}

test('one diagnostic per eager option list including mapped labels', () => {
    assert.deepEqual(
        lint(`
        options = [{ label: this.i18n.instant('ONE') }, { label: this.i18n.instant('TWO') }];
        typeOptions = types.map(key => ({ label: this.i18n.instant(key) }));
    `),
        ['staticOptions', 'staticOptions'],
    );
});

test('recognizes synchronous presentation builders in fields and constructors, including local inject aliases', () => {
    assert.deepEqual(
        lint(`
        units = buildUnitOptions(key => this.i18n.instant(key));
        rows = groups.map(item => formatItemMeta(item, key => this.i18n.instant(key)));
        constructor() {
            const text = use(I18n);
            const model = buildDetailViewModel(text.instant('UNKNOWN'));
            this.items = buildShoppingItems(model, key => text.instant(key));
            this.detail = buildMealDetailViewModel(data, key => this.i18n.instant(key));
        }
    `),
        Array(5).fill('staticOptions'),
    );
});

test('allows reactive builders, event handlers, other services and lazy callbacks', () => {
    assert.deepEqual(
        lint(`
        units = computed(() => buildUnitOptions(key => this.i18n.instant(key)));
        deferred = () => buildUnitOptions(key => this.i18n.instant(key));
        actions = createHandlers(key => this.i18n.instant(key));
        constructor() {
            const text = use(OtherService);
            this.rows = buildShoppingItems(data, key => text.instant(key));
            this.menu = computed(() => buildViewModel(this.i18n.instant('OK')));
        }
        notify() { return buildToastViewModel(this.i18n.instant('DONE')); }
    `),
        [],
    );
});

test('allows reactive lists, unrelated methods and deferred labels', () => {
    assert.deepEqual(
        lint(`
        localeOptions = computed(() => types.map(key => ({ label: this.i18n.instant(key) })));
        menuOptions = [{ label: () => this.i18n.instant('ONE') }];
        private readonly other = use(OtherService);
        otherOptions = [{ label: this.other.instant('ONE') }];
        notify() { return this.i18n.instant('SAVED'); }
    `),
        [],
    );
});

test('static option validation runs on application components', async () => {
    const config = await new ESLint().calculateConfigForFile('src/app/features/recipes/card.ts');
    assert.equal(config.rules[name]?.[0], 2);
});

test('reports only direct writes of translated strings to known signals', () => {
    assert.deepEqual(
        lint(`
       error=state('');
       key=state('');
       source=use(OtherService);
       label=computed(()=>this.i18n.instant(this.key()));
       save(){
           this.error.set(this.i18n.instant('FAILED',{ count:2 }));
           this.error.set(String(this.i18n.instant('FAILED')));
           this.error.set(translate ? this.i18n.instant(key) : key);
           this.error.set({errorMessage:this.i18n.instant('FAILED')});
           this.error.set({getMessage:()=>this.i18n.instant('FAILED')});
           this.key.set('FAILED');
           this.error.set(this.source.instant('FAILED'));
           this.other.set(this.i18n.instant('OK'));
       }
    `),
        ['snapshot', 'snapshot', 'snapshot', 'snapshot'],
    );
});
