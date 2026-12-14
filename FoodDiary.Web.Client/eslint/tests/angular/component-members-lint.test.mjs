import { test } from 'node:test';

import parser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';

import actionOrientedHostEventHandlers from '../../rules/angular/action-oriented-host-event-handlers.js';
import angularSpecificFieldsBeforeMethods from '../../rules/angular/angular-specific-fields-before-methods.js';
import noLegacyAngularFormsImports from '../../rules/angular/no-legacy-angular-forms-imports.js';
import preferProtectedTemplateMembers from '../../rules/angular/prefer-protected-template-members.js';
import preferServiceDecorator from '../../rules/angular/prefer-service-decorator-for-root-singletons.js';

const tester = new RuleTester({ languageOptions: { parser } });

test('only recommends @Service for a simple root provider', () => {
    tester.run('prefer-service-decorator-for-root-singletons', preferServiceDecorator, {
        valid: [
            '@Service() class Preferences {}',
            '@Injectable() class EditorFacade {}',
            "@Injectable({ providedIn: 'platform' }) class PlatformService {}",
            "@Injectable({ providedIn: 'root', useFactory: factory }) class Settings {}",
        ],
        invalid: [
            {
                code: "@Injectable({ providedIn: 'root' }) class Preferences {}",
                errors: [{ messageId: 'preferService', column: 1 }],
            },
        ],
    });
});

test('fixes component internals while preserving public signal APIs and form contracts', () => {
    const fields = 'public id = input.required<string>(); public result = output(); public reset() {}';
    tester.run('prefer-protected-template-members', preferProtectedTemplateMembers, {
        valid: ['class Service { public refresh() {} }', '@Directive({}) class Menu { public focusFirstItem() {} }'],
        invalid: [
            {
                code: `@Component({}) class Picker implements FormValueControl { ${fields} public toggle() {} }`,
                output: `@Component({}) class Picker implements FormValueControl { ${fields} protected toggle() {} }`,
                errors: [{ messageId: 'preferProtected' }],
            },
        ],
    });
});

test('finds Angular field initializers after a method through TypeScript wrappers', () => {
    tester.run('angular-specific-fields-before-methods', angularSpecificFieldsBeforeMethods, {
        valid: ['class List { items = input(); submit() {} selection = signal(null); }'],
        invalid: [
            {
                code: 'class List { submit() {} service = inject(Api) as Api; }',
                errors: [{ messageId: 'angularFieldAfterMethod', data: { fieldKind: 'inject' } }],
            },
        ],
    });
});

test('checks the handler name only on host event keys', () => {
    tester.run('action-oriented-host-event-handlers', actionOrientedHostEventHandlers, {
        valid: ["@Directive({ host: { '(click)': 'openMenu()', '[title]': 'handleTitle()' } }) class Menu {}"],
        invalid: [
            {
                code: "@Directive({ host: { '(click)': 'handleClick($event)' } }) class Menu {}",
                errors: [{ messageId: 'genericHostEventHandler', data: { name: 'handleClick' } }],
            },
        ],
    });
});

test('keeps the Signal Forms entry point available', () => {
    tester.run('no-legacy-angular-forms-imports', noLegacyAngularFormsImports, {
        valid: ["import { form } from '@angular/forms/signals';"],
        invalid: [{ code: "import { FormControl } from '@angular/forms';", errors: [{ messageId: 'legacyAngularFormsImport' }] }],
    });
});
