import angularPlugin from '@angular-eslint/eslint-plugin';
import templatePlugin from '@angular-eslint/eslint-plugin-template';
import eslintCommentsPlugin from '@eslint-community/eslint-plugin-eslint-comments';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import boundariesPlugin from 'eslint-plugin-boundaries';
import prettierPlugin from 'eslint-plugin-prettier';
import rxjsXPlugin from 'eslint-plugin-rxjs-x';
import securityPlugin from 'eslint-plugin-security';
import simpleImportSortPlugin from 'eslint-plugin-simple-import-sort';
import sonarjsPlugin from 'eslint-plugin-sonarjs';
import unicornPlugin from 'eslint-plugin-unicorn';

import { scopedImportRestrictions } from './architecture/imports.mjs';
import actionOrientedHostEventHandlers from './rules/angular/action-oriented-host-event-handlers.js';
import angularSpecificFieldsBeforeMethods from './rules/angular/angular-specific-fields-before-methods.js';
import noLegacyAngularFormsImports from './rules/angular/no-legacy-angular-forms-imports.js';
import noUnownedDialogResult from './rules/angular/no-unowned-dialog-result.js';
import noUntrackedClockInComputed from './rules/angular/no-untracked-clock-in-computed.js';
import preferProtectedTemplateMembers from './rules/angular/prefer-protected-template-members.js';
import preferServiceDecoratorForRootSingletons from './rules/angular/prefer-service-decorator-for-root-singletons.js';
import readonlySignalAlias from './rules/angular/readonly-signal-alias.js';
import angularFileName from './rules/architecture/angular-file-name.js';
import componentTemplate from './rules/architecture/component-template.js';
import noFdUiKitSelfImport from './rules/architecture/no-fd-ui-kit-self-import.js';
import noHttpClientInPresentation from './rules/architecture/no-http-client-in-presentation.js';
import noLegacyTypeBucketFile from './rules/architecture/no-legacy-type-bucket-file.js';
import noNewApiImportInPresentation from './rules/architecture/no-new-api-import-in-presentation.js';
import noRootStatefulFeatureFacade from './rules/architecture/no-root-stateful-feature-facade.js';
import oneComponentPerFile from './rules/architecture/one-component-per-file.js';
import asyncFunctionSuffix from './rules/correctness/async-function-suffix.js';
import noComponentFileSuffix from './rules/correctness/no-component-file-suffix.js';
import noLocallyCaughtThrow from './rules/correctness/no-locally-caught-throw.js';
import noMojibake from './rules/correctness/no-mojibake.js';
import noStaticTranslatedOptions from './rules/localization/no-static-translated-options.js';
import noTranslatedSignalSnapshot from './rules/localization/no-translated-signal-snapshot.js';
import noUntranslatedLabel from './rules/localization/no-untranslated-label.js';
import requireDateDisplayPipe from './rules/localization/require-date-display-pipe.js';
import noUnconditionalSmoothScroll from './rules/motion/no-unconditional-smooth-scroll.js';
import noExpectInSubscribe from './rules/rxjs/no-expect-in-subscribe.js';
import noNestedSubscribe from './rules/rxjs/no-nested-subscribe.js';
import actionOrientedEventHandlers from './rules/templates/action-oriented-event-handlers.js';
import dashboardBlockLoading from './rules/templates/dashboard-block-loading.js';
import fdPageContainerStructure from './rules/templates/fd-page-container-structure.js';
import fdUiButtonAccessibleName from './rules/templates/fd-ui-button-accessible-name.js';
import fdUiCardActions from './rules/templates/fd-ui-card-actions.js';
import fdUiCardHeader from './rules/templates/fd-ui-card-header.js';
import fdUiCardStructure from './rules/templates/fd-ui-card-structure.js';
import fdUiDisabledReason from './rules/templates/fd-ui-disabled-reason.js';
import fdUiEmptyState from './rules/templates/fd-ui-empty-state.js';
import formRequiresFormRoot from './rules/templates/form-requires-form-root.js';
import nativeControlAccessibleName from './rules/templates/native-control-accessible-name.js';
import noIndexTrackForEditableRows from './rules/templates/no-index-track-for-editable-rows.js';
import noLabelWrappedControl from './rules/templates/no-label-wrapped-control.js';
import noPageThemeOverrides from './rules/templates/no-page-theme-overrides.js';
import noTemplateMethodCall from './rules/templates/no-template-method-call.js';
import noDuplicateSuiteTitle from './rules/testing/no-duplicate-suite-title.js';
import noFixedTestDelay from './rules/testing/no-fixed-test-delay.js';
import noNullableDomAssertion from './rules/testing/no-nullable-dom-assertion.js';
import noOptionalDomActionBeforeNegativeAssertion from './rules/testing/no-optional-dom-action-before-negative-assertion.js';
import noUncheckedEveryAssertion from './rules/testing/no-unchecked-every-assertion.js';
import noUnsafeWaitFor from './rules/testing/no-unsafe-wait-for.js';

const localTsPlugin = {
    rules: {
        'no-duplicate-suite-title': noDuplicateSuiteTitle,
        'no-expect-in-subscribe': noExpectInSubscribe,
        'no-fixed-test-delay': noFixedTestDelay,
        'no-nullable-dom-assertion': noNullableDomAssertion,
        'no-optional-dom-action-before-negative-assertion': noOptionalDomActionBeforeNegativeAssertion,
        'no-static-translated-options': noStaticTranslatedOptions,
        'no-translated-signal-snapshot': noTranslatedSignalSnapshot,
        'no-unchecked-every-assertion': noUncheckedEveryAssertion,
        'no-unsafe-wait-for': noUnsafeWaitFor,
        'no-unowned-dialog-result': noUnownedDialogResult,
        'no-untracked-clock-in-computed': noUntrackedClockInComputed,
        'readonly-signal-alias': readonlySignalAlias,
        'no-unconditional-smooth-scroll': noUnconditionalSmoothScroll,
        'no-mojibake': noMojibake,
        'no-component-file-suffix': noComponentFileSuffix,
        'no-legacy-type-bucket-file': noLegacyTypeBucketFile,
        'angular-specific-fields-before-methods': angularSpecificFieldsBeforeMethods,
        'no-http-client-in-presentation': noHttpClientInPresentation,
        'no-new-api-import-in-presentation': noNewApiImportInPresentation,
        'no-fd-ui-kit-self-import': noFdUiKitSelfImport,
        'no-legacy-angular-forms-imports': noLegacyAngularFormsImports,
        'no-root-stateful-feature-facade': noRootStatefulFeatureFacade,
        'angular-file-name': angularFileName,
        'component-template': componentTemplate,
        'one-component-per-file': oneComponentPerFile,
        'prefer-protected-template-members': preferProtectedTemplateMembers,
        'action-oriented-host-event-handlers': actionOrientedHostEventHandlers,
        'async-function-suffix': asyncFunctionSuffix,
        'no-nested-subscribe': noNestedSubscribe,
        'prefer-service-decorator-for-root-singletons': preferServiceDecoratorForRootSingletons,
        'no-locally-caught-throw': noLocallyCaughtThrow,
    },
};

const localTemplatePlugin = {
    rules: {
        'no-index-track-for-editable-rows': noIndexTrackForEditableRows,
        'no-template-method-call': noTemplateMethodCall,
        'no-untranslated-label': noUntranslatedLabel,
        'require-date-display-pipe': requireDateDisplayPipe,
        'no-mojibake': noMojibake,
        'no-component-file-suffix': noComponentFileSuffix,
        'action-oriented-event-handlers': actionOrientedEventHandlers,
        'dashboard-block-loading': dashboardBlockLoading,
        'fd-page-container-structure': fdPageContainerStructure,
        'no-page-theme-overrides': noPageThemeOverrides,
        'fd-ui-card-actions': fdUiCardActions,
        'fd-ui-card-header': fdUiCardHeader,
        'fd-ui-card-structure': fdUiCardStructure,
        'form-requires-form-root': formRequiresFormRoot,
        'fd-ui-disabled-reason': fdUiDisabledReason,
        'fd-ui-empty-state': fdUiEmptyState,
        'no-label-wrapped-control': noLabelWrappedControl,
        'native-control-accessible-name': nativeControlAccessibleName,
        'fd-ui-button-accessible-name': fdUiButtonAccessibleName,
    },
};

export const directivePlugins = { 'eslint-comments': eslintCommentsPlugin };

export const scriptPlugins = {
    '@typescript-eslint': tsPlugin,
    '@angular-eslint': angularPlugin,
    prettier: prettierPlugin,
    'simple-import-sort': simpleImportSortPlugin,
    boundaries: boundariesPlugin,
    security: securityPlugin,
    sonarjs: sonarjsPlugin,
    'rxjs-x': rxjsXPlugin,
    unicorn: unicornPlugin,
    local: localTsPlugin,
    'scope-imports': scopedImportRestrictions,
};

export const templatePlugins = {
    '@angular-eslint/template': templatePlugin,
    local: localTemplatePlugin,
};
