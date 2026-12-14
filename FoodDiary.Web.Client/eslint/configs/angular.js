import { angularImports } from '../architecture/angular.js';
import { angularObservableRules } from './rxjs.js';
import { restrictedSyntax } from './syntax.js';

export const angularConfig = {
    files: ['**/*.ts'],
    ignores: ['**/*.spec.ts', '**/*.stories.ts'],
    rules: {
        'local/angular-file-name': 'error',
        'local/component-template': 'error',
        'local/one-component-per-file': 'error',
        'local/no-root-stateful-feature-facade': 'error',
        '@angular-eslint/component-class-suffix': 'error',
        '@angular-eslint/component-selector': [
            'error',
            [
                { type: 'element', prefix: 'fd', style: 'kebab-case' },
                { type: 'attribute', prefix: 'fd', style: 'camelCase' },
            ],
        ],
        '@angular-eslint/computed-must-return': 'error',
        '@angular-eslint/consistent-component-styles': ['error', 'string'],
        '@angular-eslint/contextual-decorator': 'error',
        '@angular-eslint/reactive-context-must-read-signal': 'error',
        '@angular-eslint/sort-keys-in-type-decorator': 'error',
        ...angularObservableRules,
        '@angular-eslint/directive-class-suffix': 'error',
        '@angular-eslint/prefer-signals': 'error',
        '@angular-eslint/prefer-on-push-component-change-detection': 'error',
        '@angular-eslint/no-attribute-decorator': 'error',
        '@angular-eslint/no-duplicates-in-metadata-arrays': 'error',
        '@angular-eslint/no-lifecycle-call': 'error',
        '@angular-eslint/no-inputs-metadata-property': 'error',
        '@angular-eslint/no-pipe-impure': 'error',
        '@angular-eslint/no-outputs-metadata-property': 'error',
        '@angular-eslint/no-queries-metadata-property': 'error',
        '@angular-eslint/no-uncalled-signals': 'error',
        '@angular-eslint/use-injectable-provided-in': 'error',
        '@angular-eslint/no-async-lifecycle-method': 'error',
        '@angular-eslint/no-empty-lifecycle-method': 'error',
        '@angular-eslint/contextual-lifecycle': 'error',
        '@angular-eslint/require-lifecycle-on-prototype': 'error',
        '@angular-eslint/use-lifecycle-interface': 'error',
        '@angular-eslint/no-forward-ref': 'error',
        '@angular-eslint/no-implicit-take-until-destroyed': 'error',
        '@angular-eslint/no-input-rename': 'error',
        '@angular-eslint/no-output-native': 'error',
        '@angular-eslint/no-output-on-prefix': 'error',
        '@angular-eslint/no-output-rename': 'error',
        '@angular-eslint/inject-at-top': 'error',
        '@angular-eslint/prefer-inject': 'error',
        '@angular-eslint/prefer-output-emitter-ref': 'error',
        '@angular-eslint/prefer-output-readonly': 'error',
        '@angular-eslint/prefer-signal-model': 'error',
        '@angular-eslint/prefer-standalone': ['error', { allowExplicitStandalone: false }],
        '@angular-eslint/relative-url-prefix': 'error',
        '@angular-eslint/use-component-selector': 'error',
        '@angular-eslint/use-component-view-encapsulation': 'error',
        'local/action-oriented-host-event-handlers': 'error',
        'local/prefer-protected-template-members': 'error',
        'no-restricted-syntax': [
            'error',
            ...restrictedSyntax,
            {
                selector: 'Decorator[expression.callee.name="HostListener"]',
                message:
                    'Use the host metadata property or fromEvent() instead of @HostListener(). See: https://angular.dev/api/core/HostListener',
            },
            {
                selector: 'Decorator[expression.callee.name="HostBinding"]',
                message: 'Use the host metadata property instead of @HostBinding(). See: https://angular.dev/api/core/HostBinding',
            },
            {
                selector:
                    'ClassDeclaration[decorators.length>0] > ClassBody > MethodDefinition[kind="constructor"] > FunctionExpression > TSParameterProperty',
                message: 'Use inject() instead of constructor parameter DI in Angular-decorated classes.',
            },
            {
                selector: 'Decorator[expression.callee.name="Input"]',
                message: 'Use signal-based input() instead of @Input(). See: https://angular.dev/guide/signals/inputs',
            },
            {
                selector: 'Decorator[expression.callee.name="Output"]',
                message: 'Use output() instead of @Output(). See: https://angular.dev/guide/components/output-function',
            },
            {
                selector: 'Decorator[expression.callee.name="ViewChild"]',
                message: 'Use viewChild() signal query instead of @ViewChild(). See: https://angular.dev/guide/signals/queries',
            },
            {
                selector: 'Decorator[expression.callee.name="ViewChildren"]',
                message: 'Use viewChildren() signal query instead of @ViewChildren(). See: https://angular.dev/guide/signals/queries',
            },
            {
                selector: 'Decorator[expression.callee.name="ContentChild"]',
                message: 'Use contentChild() signal query instead of @ContentChild(). See: https://angular.dev/guide/signals/queries',
            },
            {
                selector: 'Decorator[expression.callee.name="NgModule"]',
                message: 'Use standalone components instead of NgModules.',
            },
            {
                selector: 'MethodDefinition[key.name="ngOnInit"]',
                message: 'Use constructor initialization, effect(), or computed() instead of ngOnInit.',
            },
            {
                selector: 'MethodDefinition[key.name="ngAfterViewInit"]',
                message: 'Use viewChild() with effect() and afterNextRender() instead of ngAfterViewInit.',
            },
            {
                selector: 'MethodDefinition[key.name="ngAfterViewChecked"]',
                message: 'Avoid ngAfterViewChecked. Use signal queries, effect(), or afterNextRender() for targeted post-render work.',
            },
            {
                selector: 'MethodDefinition[key.name="ngAfterContentInit"]',
                message: 'Avoid ngAfterContentInit. Use contentChild()/contentChildren() with effect() instead.',
            },
            {
                selector: 'MethodDefinition[key.name="ngAfterContentChecked"]',
                message: 'Avoid ngAfterContentChecked. Use signal queries and computed() instead of repeated content checks.',
            },
            {
                selector: 'MethodDefinition[key.name="ngDoCheck"]',
                message: 'Avoid ngDoCheck. Use signals, computed(), and explicit reactive state instead.',
            },
            {
                selector: 'MethodDefinition[key.name="ngOnDestroy"]',
                message: 'Use DestroyRef.onDestroy() instead of ngOnDestroy. See: https://angular.dev/api/core/DestroyRef',
            },
            {
                selector: 'TSClassImplements Identifier[name="OnInit"]',
                message: 'Use constructor initialization, effect(), or computed() instead of OnInit.',
            },
            {
                selector: 'TSClassImplements Identifier[name="AfterViewInit"]',
                message: 'Use viewChild() with effect() and afterNextRender() instead of AfterViewInit.',
            },
            {
                selector: 'TSClassImplements Identifier[name="AfterViewChecked"]',
                message: 'Avoid AfterViewChecked. Use signal queries, effect(), or afterNextRender() for targeted post-render work.',
            },
            {
                selector: 'TSClassImplements Identifier[name="AfterContentInit"]',
                message: 'Avoid AfterContentInit. Use contentChild()/contentChildren() with effect() instead.',
            },
            {
                selector: 'TSClassImplements Identifier[name="AfterContentChecked"]',
                message: 'Avoid AfterContentChecked. Use signal queries and computed() instead of repeated content checks.',
            },
            {
                selector: 'TSClassImplements Identifier[name="DoCheck"]',
                message: 'Avoid DoCheck. Use signals, computed(), and explicit reactive state instead.',
            },
            {
                selector: 'MethodDefinition[key.name="ngOnChanges"]',
                message: 'Use signal inputs with effect() or computed() instead of ngOnChanges.',
            },
            {
                selector: 'Decorator[expression.callee.name="ContentChildren"]',
                message: 'Use contentChildren() signal query instead of @ContentChildren(). See: https://angular.dev/guide/signals/queries',
            },
            {
                selector:
                    'Decorator[expression.callee.name="Component"] CallExpression[callee.name="Component"] > ObjectExpression > Property[key.name="template"]',
                message:
                    'Use templateUrl with a dedicated .html file instead of inline component templates. Specs may keep inline templates.',
            },
            {
                selector:
                    'Decorator[expression.callee.name="Component"] CallExpression[callee.name="Component"] > ObjectExpression > Property[key.name="styles"]',
                message: 'Use styleUrl for one .scss file or styleUrls for several. Specs may keep inline styles.',
            },
        ],
        ...angularImports,
    },
};
export const adminBootstrap = {
    // This bootstrap selector is also used by the admin index.html.
    files: ['projects/fooddiary-admin/src/app/app.ts'],
    rules: {
        '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'app', style: 'kebab-case' }],
    },
};
export const featureFacades = {
    files: [
        'src/app/components/shared/**/*.facade.ts',
        'src/app/features/**/*.facade.ts',
        'projects/fooddiary-admin/src/app/features/**/*.facade.ts',
    ],
    rules: {
        '@angular-eslint/use-injectable-provided-in': 'off',
    },
};
