import assert from 'node:assert/strict';
import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';

import noStaticTranslatedOptions from '../eslint-rules/no-static-translated-options.js';

const name = 'local/no-static-translated-options';

function lint(members) {
    const source = `
        import { computed, inject as use } from '@angular/core';
        import { TranslateService as I18n } from '@ngx-translate/core';
        class Example {
            private readonly i18n = use(I18n);
            ${members}
        }
    `;
    const config = {
        files: ['**/*.ts'],
        languageOptions: { parser },
        plugins: { local: { rules: { 'no-static-translated-options': noStaticTranslatedOptions } } },
        rules: { [name]: 'error' },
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
