/** @type {import('stylelint').Config} */
import { pageLayoutTokens } from './eslint/utils/page-theme.js';
import designTokenValues, { primitiveSpacing } from './stylelint-rules/design-token-values.js';
import disableCommentReason from './stylelint-rules/disable-comment-reason.js';
import noButtonPresetCopy from './stylelint-rules/no-button-preset-copy.js';
import noCardActionOverrides from './stylelint-rules/no-card-action-overrides.js';
import noComponentFileSuffix from './stylelint-rules/no-component-file-suffix.js';
import noDashboardLoadingOverlay from './stylelint-rules/no-dashboard-loading-overlay.js';
import noEmptyStateOverrides from './stylelint-rules/no-empty-state-overrides.js';
import noPageThemeOverrides from './stylelint-rules/no-page-theme-overrides.js';
import noSassUseAsWildcard from './stylelint-rules/no-sass-use-as-wildcard.js';
import noWidgetSurfaceCopy from './stylelint-rules/no-widget-surface-copy.js';
import reducedMotion from './stylelint-rules/reduced-motion.js';
import storybookSpacing, { storySyntax } from './stylelint-rules/storybook-spacing.js';

const componentRawColorProperties =
    '/^(?:color|background|background-color|border|border-color|border-top|border-right|border-bottom|border-left|box-shadow|text-shadow|outline|outline-color|fill|stroke)$/';

const rawColorValues = [/#[\dA-Fa-f]{3,8}\b/, /\brgba?\(/, /\bhsla?\(/];
const fdVarFallbackValue = /var\(--fd-[^),]+,\s*/;
const forbiddenSelectors = [/::ng-deep/];
const forbiddenFeatureSelectors = [...forbiddenSelectors, /\.fd-page-header(?:__|--|(?![\w-]))/];
const spacingProperties = '/^(?:row-gap$|column-gap$|(?:--(?:[\\w-]+-)?)?(?:gap|padding|margin)(?:-|$))/';
const disallowedProperties = ['float'];

// App styles consume the shared page layout. Only the named owners may change individual properties.
const pageLayoutRules = (...allowed) => ({
    'property-disallowed-list': [...disallowedProperties, ...pageLayoutTokens.filter(token => !allowed.includes(token))],
});

const baseValueRules = {
    '/^.*$/': [fdVarFallbackValue],
    animation: [/\ball\b/],
    transition: [/\ball\b/],
};

const restrictedValueRules = {
    ...baseValueRules,
    'z-index': [/^[1-9]\d{2,}$/],
    [componentRawColorProperties]: rawColorValues,
};

const viewportValueRules = {
    height: [/100vh/],
    position: [/fixed/],
    width: [/100vw/],
};

const componentValueRules = { ...restrictedValueRules, ...viewportValueRules };
const fixedPositionValueRules = { ...restrictedValueRules, height: viewportValueRules.height, width: viewportValueRules.width };
const stylesheetValueRules = { ...baseValueRules, ...viewportValueRules };

const withoutPrimitiveSpacing = (valueRules, properties = '/^.*$/') => ({
    'declaration-property-value-disallowed-list': {
        ...valueRules,
        [properties]: [...(valueRules[properties] ?? []), primitiveSpacing],
    },
});

// These selectors share geometry, while their siblings still own animation paths, plot coordinates or dial sizes.
const sharedGeometry = (...selectors) => ({
    'food-diary/design-token-values': [true, { sharedGeometrySelectors: selectors }],
});

// Components may use shared card spacing and a short list of geometry variables.
// Keep these exact names scoped to the owner so other widgets cannot reuse them.
const cardSpacing = (spacingVariables = [], checkInsets = false, extraPrefixes = []) => ({
    'food-diary/design-token-values': [
        true,
        { spacingTokenPrefixes: ['--fd-space-card-', ...extraPrefixes], spacingVariables, checkInsets },
    ],
});

export default {
    extends: ['stylelint-config-standard-scss'],
    ignoreFiles: ['coverage/**', 'dist/**/*.css', 'dist-admin/**/*.css', 'dist-storybook/**/*.css'],
    plugins: [
        designTokenValues,
        disableCommentReason,
        noButtonPresetCopy,
        noCardActionOverrides,
        noComponentFileSuffix,
        noDashboardLoadingOverlay,
        noEmptyStateOverrides,
        noPageThemeOverrides,
        noSassUseAsWildcard,
        noWidgetSurfaceCopy,
        reducedMotion,
        storybookSpacing,
    ],
    rules: {
        'alpha-value-notation': null,
        'at-rule-no-unknown': null,
        'at-rule-empty-line-before': null,
        'block-no-empty': true,
        'color-function-alias-notation': null,
        'color-function-notation': null,
        'color-hex-length': null,
        'color-named': 'never',
        'comment-word-disallowed-list': [
            ['TODO', 'FIXME', 'HACK', 'temporary', 'quick fix'],
            {
                severity: 'error',
            },
        ],
        'custom-property-empty-line-before': null,
        'custom-media-pattern': '^fd-[a-z0-9]+(?:-[a-z0-9]+)*$',
        'declaration-block-no-duplicate-custom-properties': null,
        'declaration-block-no-duplicate-properties': [
            true,
            {
                ignore: ['consecutive-duplicates-with-different-values'],
            },
        ],
        'declaration-block-no-redundant-longhand-properties': null,
        'declaration-no-important': true,
        'declaration-property-value-disallowed-list': componentValueRules,
        'declaration-property-value-keyword-no-deprecated': true,
        'font-family-no-duplicate-names': true,
        'font-family-no-missing-generic-family-keyword': true,
        'font-weight-notation': 'numeric',
        'function-url-quotes': 'always',
        'length-zero-no-unit': true,
        'max-nesting-depth': [
            4,
            {
                ignore: ['blockless-at-rules'],
            },
        ],
        'media-query-no-invalid': null,
        'media-feature-range-notation': 'prefix',
        'no-empty-source': null,
        'no-duplicate-selectors': true,
        'no-descending-specificity': null,
        'number-max-precision': 4,
        'nesting-selector-no-missing-scoping-root': null,
        'property-no-deprecated': true,
        'property-no-vendor-prefix': null,
        'property-disallowed-list': disallowedProperties,
        'rule-empty-line-before': null,
        'rule-selector-property-disallowed-list': {
            '/^.*$/': ['font'],
        },
        'scss/at-import-partial-extension-disallowed-list': ['scss'],
        'scss/load-no-partial-leading-underscore': true,
        'scss/dollar-variable-pattern': '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
        'scss/percent-placeholder-pattern': '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
        'scss/selector-no-redundant-nesting-selector': true,
        'selector-class-pattern': [
            '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:(?:__|--)[a-z0-9]+(?:-[a-z0-9]+)*)*$',
            {
                resolveNestedSelectors: true,
            },
        ],
        'selector-max-attribute': 2,
        'selector-max-combinators': 3,
        'selector-max-compound-selectors': 5,
        'selector-max-id': 0,
        'selector-max-specificity': '0,3,0',
        'selector-max-type': [
            2,
            {
                ignore: ['child', 'compounded'],
            },
        ],
        'selector-max-universal': 0,
        'selector-disallowed-list': forbiddenSelectors,
        'selector-not-notation': null,
        'selector-pseudo-class-no-unknown': true,
        'keyframes-name-pattern': '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
        'food-diary/design-token-values': true,
        'food-diary/disable-comment-reason': true,
        'food-diary/no-component-file-suffix': true,
        'food-diary/no-sass-use-as-wildcard': true,
        'food-diary/reduced-motion': true,
        'shorthand-property-no-redundant-values': true,
        'value-keyword-case': null,
        'declaration-empty-line-before': ['never'],
    },
    overrides: [
        {
            files: ['src/app/**/*.scss'],
            rules: { 'food-diary/no-card-action-overrides': true },
        },
        {
            files: ['src/app/**/*.scss', 'projects/fooddiary-admin/src/app/**/*.scss'],
            rules: { 'food-diary/no-empty-state-overrides': true },
        },
        {
            files: ['src/app/**/*.{css,scss}', 'projects/fooddiary-admin/src/app/**/*.{css,scss}'],
            rules: {
                'food-diary/no-page-theme-overrides': true,
                'food-diary/no-button-preset-copy': true,
                'food-diary/no-widget-surface-copy': true,
            },
        },
        {
            files: [
                'src/app/features/**/*.{css,scss}',
                'projects/fooddiary-admin/src/app/features/**/*.{css,scss}',
                'projects/fooddiary-admin/src/app/shared/admin-records.scss',
            ],
            rules: { 'selector-disallowed-list': forbiddenFeatureSelectors },
        },
        {
            // The dashboard shell aligns illustrated widgets with the shared phone card inset.
            files: ['src/app/features/dashboard/pages/_dashboard-shell.scss'],
            rules: {
                'food-diary/no-page-theme-overrides': [
                    true,
                    {
                        allow: [
                            '--fd-space-card-padding-x',
                            '--fd-space-card-padding-y',
                            '--fd-space-dashboard-card-inset',
                            '--fd-space-card-inset-x',
                            '--fd-space-card-inset-y',
                            '--fd-space-inline-alert-content-gap',
                        ],
                    },
                ],
            },
        },
        {
            // Only the nested calendar card consumes this mixin.
            files: ['src/app/features/cycle-tracking/pages/cycle-calendar-card/_layout.scss'],
            rules: { 'food-diary/no-page-theme-overrides': [true, { allow: ['--fd-space-card-content-gap'] }] },
        },
        {
            // The reader and its skeleton share a cover illustration.
            files: ['src/app/features/lessons/pages/detail/_lesson-reader-layout.scss'],
            rules: { 'food-diary/no-page-theme-overrides': [true, { allow: ['--fd-bg-card-surface'] }] },
        },
        {
            files: ['projects/fd-ui-kit/src/**/*.stories.{ts,html}'],
            customSyntax: storySyntax,
            rules: { 'food-diary/storybook-spacing': true },
        },
        {
            files: ['src/app/shell/app.scss'],
            rules: cardSpacing(
                [
                    '--shell-safe-bottom',
                    '--fd-layout-shell-mobile-nav-height',
                    '--fd-space-surface-padding',
                    '--fd-space-inline-alert-actions-gap',
                    '--fd-space-inline-alert-notice-padding',
                    '--fd-space-status-badge-padding',
                    '--fd-space-toast-viewport-inset',
                ],
                true,
            ),
        },
        {
            files: ['src/app/shell/sidebar/**/*.scss', 'projects/fd-ui-kit/src/lib/sidebar/**/*.scss'],
            rules: cardSpacing([], true, ['--fd-space-sidebar-']),
        },
        {
            // The upload field owns the crop dialog. Gallery tiles use card spacing only.
            files: ['src/app/components/shared/image-upload-field/**/*.scss'],
            rules: cardSpacing([], true, ['--fd-space-dialog-']),
        },
        {
            // Composite cards support nested property fallbacks and percentage-based illustration geometry.
            // Restrict spacing references everywhere, including action offsets and fallback values.
            files: ['src/app/components/shared/{entity-card,media-card}/**/*.scss'],
            rules: {
                'declaration-property-value-disallowed-list': {
                    ...componentValueRules,
                    '/^.*$/': [fdVarFallbackValue, /--fd-space-(?!card-)/],
                },
            },
        },
        {
            files: [
                'src/app/components/shared/ai-consent-dialog/**/*.scss',
                'src/app/components/shared/app-update-notice/**/*.scss',
                'src/app/components/shared/barcode-scanner/**/*.scss',
                'src/app/components/shared/confirm-delete-dialog/**/*.scss',
                'src/app/components/shared/error-state/**/*.scss',
                'src/app/components/shared/health-consent-dialog/**/*.scss',
                'src/app/components/shared/marketing-consent/**/*.scss',
                'src/app/components/shared/notifications-dialog/**/*.scss',
                'src/app/components/shared/pwa-install-{actions,banner,card}/**/*.scss',
                'src/app/components/shared/{skeleton,skeleton-card}/**/*.scss',
                'src/app/components/shared/unsaved-changes-dialog/**/*.scss',
            ],
            rules: {
                ...cardSpacing([], true),
                ...withoutPrimitiveSpacing(componentValueRules),
            },
        },
        {
            files: ['src/app/components/shared/error-state/error-state.scss'],
            rules: cardSpacing(['--fd-space-empty-state-padding'], true),
        },
        {
            files: ['src/app/components/shared/marketing-consent/marketing-consent.scss'],
            rules: cardSpacing(['--fd-space-toast-viewport-inset'], true),
        },
        {
            files: ['src/app/components/shared/notifications-dialog/notifications-dialog.scss'],
            rules: cardSpacing(['--fd-space-inline-alert-notice-padding'], true),
        },
        {
            files: ['src/app/components/shared/unsaved-changes-dialog/unsaved-changes-dialog.scss'],
            rules: cardSpacing(['--fd-space-dialog-padding'], true),
        },
        {
            files: ['src/app/components/shared/page-header/**/*.scss', 'src/app/components/shared/header-actions-overflow/**/*.scss'],
            rules: cardSpacing(
                ['--fd-page-actions-gap', '--fd-layout-page-horizontal-padding', '--fd-space-actions-gap', '--fd-space-sidebar-shell-gap'],
                true,
                ['--fd-space-page-header-'],
            ),
        },
        {
            files: [
                'src/app/components/shared/ai-input-bar/ai-input-bar.scss',
                'src/app/components/shared/ai-input-bar/ai-input-action-bar.scss',
            ],
            rules: cardSpacing(['--fd-space-dashboard-card-inset']),
        },
        {
            files: [
                'src/app/components/shared/day-nutrition-summary/**/*.scss',
                'src/app/components/shared/nutrition-weekly-trend-card/**/*.scss',
                'src/app/features/dashboard/components/hydration-card/**/*.scss',
                'src/app/features/dashboard/components/meal-timeline/**/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-cycle-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-meals-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-nutrition-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-summary-block/*.scss',
            ],
            rules: cardSpacing(),
        },
        {
            // Center the period switch inside its phone touch target.
            files: ['src/app/components/shared/nutrition-weekly-trend-card/_nutrition-trend-layout.scss'],
            rules: cardSpacing(['--range-inset']),
        },
        {
            files: ['src/app/components/shared/nutrition-weekly-trend-card/nutrition-weekly-trend-card.scss'],
            rules: cardSpacing(['--range-inset', '--back-offset', '--legend-inset']),
        },
        {
            // Keep nutrient surfaces compact within their larger touch targets.
            files: ['src/app/components/shared/nutrition-weekly-trend-card/nutrition-trend-day.scss'],
            rules: cardSpacing(['--metric-offset', '--surface-top', '--surface-bottom'], true),
        },
        {
            files: ['src/app/features/dashboard/pages/dashboard-sections/dashboard-nutrition-block/dashboard-nutrition-skeleton.scss'],
            rules: cardSpacing(['--metric-edge', '--metric-gap']),
        },
        {
            // The shared layout accounts for the space around a centered meal marker.
            files: ['src/app/features/dashboard/components/meal-timeline/_meal-timeline-layout.scss'],
            rules: cardSpacing(['--list-edge']),
        },
        {
            files: [
                'src/app/features/dashboard/components/meal-timeline/meal-timeline.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-meals-block/dashboard-meals-skeleton.scss',
            ],
            rules: cardSpacing(['--rail-gap']),
        },
        {
            // Align the favorite icon while preserving its larger touch target.
            files: ['src/app/features/dashboard/components/meal-timeline/meal-timeline-entry/meal-timeline-entry.scss'],
            rules: cardSpacing(['--favorite-offset', '--favorite-top']),
        },
        {
            // The portion input swaps its underline thickness and bottom padding on focus.
            files: ['src/app/features/dashboard/components/hydration-card/hydration-portion/hydration-portion.scss'],
            rules: cardSpacing(['--fd-border-width-emphasis', '--fd-border-width-strong']),
        },
        {
            files: ['src/app/components/shared/day-nutrition-summary/chart/*.scss'],
            rules: cardSpacing(['--chart-rows', '--ring-clearance', '--lane-separation', '--balance-offset', '--nutrient-edge']),
        },
        {
            files: ['src/app/features/dashboard/components/dashboard-setup-card/dashboard-setup-card.scss'],
            rules: cardSpacing(
                ['--fd-space-dashboard-column-gap', '--fd-size-control-touch', '--illustration-width', '--copy-clearance'],
                true,
            ),
        },
        {
            files: ['src/app/features/dashboard/**/*.scss'],
            rules: { 'selector-disallowed-list': [...forbiddenFeatureSelectors, /\.fd-ui-card(?![\w-])/] },
        },
        {
            files: [
                'src/app/features/**/*.scss',
                'src/app/components/shared/**/*{card,overview,chart,calendar}*.scss',
                'projects/fooddiary-admin/src/app/features/**/*.scss',
            ],
            rules: { 'food-diary/no-dashboard-loading-overlay': [true, { loadingOnly: true }] },
        },
        {
            files: ['src/app/features/dashboard/pages/*.scss'],
            rules: { 'food-diary/no-dashboard-loading-overlay': [true, { loadingOnly: false }] },
        },
        {
            files: ['src/app/features/dashboard/pages/dashboard.scss'],
            rules: cardSpacing(['--fd-space-dashboard-column-gap', '--fd-space-dashboard-aside-gap', '--fd-space-page-card-gap'], true),
        },
        {
            files: ['src/app/features/dashboard/pages/_dashboard-shell.scss'],
            rules: cardSpacing(
                [
                    '--fd-space-dashboard-grid-gap',
                    '--fd-space-dashboard-column-gap',
                    '--fd-space-dashboard-card-inset',
                    '--fd-space-phone-card-inset',
                    '--fd-space-page-card-gap',
                ],
                true,
            ),
        },
        {
            files: ['src/app/features/dashboard/components/dashboard-passkey-promotion/*.scss'],
            rules: cardSpacing(['--fd-space-dashboard-column-gap'], true),
        },
        {
            files: [
                'src/app/components/shared/dashboard-widget-frame/**/*.scss',
                'projects/fd-ui-kit/src/lib/card/fd-ui-card-heading.scss',
                'src/app/components/shared/meal-card/meal-thumbnail/*.scss',
                'src/app/components/shared/weekly-analysis-offer/*.scss',
                'src/app/features/dashboard/components/cycle-summary-card/**/*.scss',
                'src/app/features/dashboard/components/daily-advice-card/**/*.scss',
                'src/app/features/dashboard/components/tdee-insight-card/**/*.scss',
                'src/app/features/dashboard/components/weight-trend-card/**/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-advice-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-edit-hint/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-fasting-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-hydration-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-tdee-block/*.scss',
                'src/app/features/dashboard/pages/dashboard-sections/dashboard-trend-block/*.scss',
            ],
            rules: cardSpacing([], true),
        },
        {
            files: ['src/app/components/shared/weekly-analysis-offer/weekly-analysis-offer-dialog.scss'],
            rules: cardSpacing([], true, ['--fd-space-dialog-']),
        },
        {
            // Only the editor switch needs to center its thumb inside the track.
            files: ['src/app/features/dashboard/pages/dashboard-sections/dashboard-block/dashboard-block.scss'],
            rules: cardSpacing(['--switch-inset'], true),
        },
        {
            // The transparent edges of the calendar illustration overlap the setup row gaps.
            files: ['src/app/features/dashboard/components/cycle-summary-card/cycle-summary-card.scss'],
            rules: cardSpacing(['--illustration-offset'], true),
        },
        {
            // Center the floating label in the single-row editor.
            files: ['src/app/features/dashboard/components/cycle-summary-card/cycle-quick-check.scss'],
            rules: cardSpacing(['--label-center'], true),
        },
        {
            // Extend the goal panel's scroll area to include the card insets.
            files: ['src/app/features/dashboard/components/tdee-insight-card/tdee-insight-card.scss'],
            rules: cardSpacing(['--settings-offset'], true),
        },
        {
            // The energy ruler positions its ticks and interval with absolute insets.
            files: ['src/app/features/dashboard/components/tdee-insight-card/tdee-balance.scss'],
            rules: cardSpacing(),
        },
        {
            files: ['src/app/features/dashboard/components/dashboard-fasting-card/**/*.scss'],
            rules: cardSpacing(['--track-separation', '--button-inset'], true),
        },
        {
            // The link hit areas extend beyond the text alignment in the cover.
            files: ['src/app/features/profile/pages/user-manage-sections/profile-cover/profile-cover.scss'],
            rules: cardSpacing(['--link-padding', '--link-offset', '--link-divider-offset'], true),
        },
        {
            files: ['src/app/features/profile/pages/user-manage-sections/profile-cover/profile-completion.scss'],
            rules: cardSpacing(['--action-offset'], true),
        },
        {
            // Keep the measurement editor and its overview aligned across container sizes.
            files: ['src/app/features/profile/pages/user-manage-sections/comparison-widgets/profile-metrics.scss'],
            rules: cardSpacing(['--metric-item-padding', '--metric-item-offset', '--metrics-field-gap', '--fd-size-control-xxs']),
        },
        {
            files: ['src/app/features/profile/pages/user-manage-sections/comparison-widgets/user-manage-comparison-widgets.scss'],
            rules: cardSpacing(),
        },
        {
            files: [
                'src/app/features/profile/pages/user-manage/user-manage.scss',
                'src/app/features/profile/dialogs/**/*.scss',
                'src/app/features/profile/components/{account-deletion-offer,privacy-consent-row,privacy-cycle-settings,privacy-marketing-settings}/*.scss',
                'src/app/features/profile/pages/user-manage-sections/{appearance-samples,locale-choices,connected-devices,notifications-card,security-card,dietologist-*}/*.scss',
                'src/app/shared/ui/time-zone-picker/time-zone-picker.scss',
            ],
            rules: cardSpacing([], true),
        },
        {
            // The banner follows the page edges. The disclosure details align with the illustration column.
            files: ['src/app/features/profile/pages/privacy-settings/privacy-settings.scss'],
            rules: cardSpacing(['--fd-space-page-card-gap', '--fd-layout-page-horizontal-padding'], true),
        },
        {
            files: ['src/app/features/profile/components/privacy-consent-row/privacy-consent-row.scss'],
            rules: cardSpacing(['--consent-art'], true),
        },
        {
            // Indent session details by the width of their leading icon.
            files: ['src/app/features/profile/pages/user-manage-sections/security-card/user-manage-active-sessions.scss'],
            rules: cardSpacing(['--fd-size-icon-md'], true),
        },
        {
            files: [
                'src/app/components/shared/active-filters/**/*.scss',
                'src/app/components/shared/ai-input-bar/ai-photo-result/**/*.scss',
                'src/app/components/shared/client-task-list/**/*.scss',
                'src/app/components/shared/food-recognition-history/**/*.scss',
                'src/app/components/shared/image-gallery-editor/**/*.scss',
                'src/app/components/shared/meal-{details,satiety}-fields/**/*.scss',
                'src/app/components/shared/measurement-history/**/*.scss',
                'src/app/components/shared/measurement-history-{calendar,chart,overview}/**/*.scss',
                'src/app/components/shared/nutrient-badges/**/*.scss',
                'src/app/features/auth/**/*.scss',
                'src/app/features/cycle-tracking/**/*.scss',
                'src/app/features/dashboard/dialogs/dashboard-setup-dialog/**/*.scss',
                'src/app/features/dietologist/**/*.scss',
                'src/app/features/explore/dialogs/{recipe-comments-dialog,report-dialog}/**/*.scss',
                'src/app/features/fasting/**/*.scss',
                'src/app/features/gamification/**/*.scss',
                'src/app/features/goals/**/*.scss',
                'src/app/features/lessons/**/*.scss',
                'src/app/features/meal-plans/dialogs/**/*.scss',
                'src/app/features/meal-plans/pages/{builder,detail,list}/**/*.scss',
                'src/app/features/nutrition-assistant/**/*.scss',
                'src/app/features/premium/**/*.scss',
                'src/app/features/products/components/{detail,favorite-product-row,public-product-gallery}/**/*.scss',
                'src/app/features/products/dialogs/product-ai-recognition-dialog/**/*.scss',
                'src/app/features/products/dialogs/{product-favorites-picker,product-list-dialog,product-portion-dialog,public-product-preview}/**/*.scss',
                'src/app/features/products/{pages,components}/{list,manage}/**/*.scss',
                'src/app/features/recipes/{pages,components}/{list,manage}/**/*.scss',
                'src/app/features/recipes/components/{detail,favorite-recipe-row}/**/*.scss',
                'src/app/features/recipes/components/public-{card,gallery,ingredients,nutrition,steps}/**/*.scss',
                'src/app/features/recipes/dialogs/{catalog-portion,recipe-favorites-picker,recipe-select-dialog,recipe-weight}/**/*.scss',
                'src/app/features/recipes/pages/public-catalog/{public-catalog,catalog-balance}.scss',
                'src/app/features/recommendations/**/*.scss',
                'src/app/features/shopping-lists/**/*.scss',
                'src/app/features/statistics/**/*.scss',
                'src/app/features/waist-history/**/*.scss',
                'src/app/features/weekly-check-in/**/*.scss',
                'src/app/features/weight-history/**/*.scss',
                'src/app/shared/dialogs/item-select-dialog/**/*.scss',
                'src/app/shared/ui/favorites/**/*.scss',
            ],
            rules: cardSpacing([], true),
        },
        {
            // Account entry shares the panel inset. Only the page shell owns viewport gutters.
            files: ['src/app/features/auth/_auth-layout.scss'],
            rules: cardSpacing(['--fd-space-dialog-padding'], true),
        },
        {
            files: ['src/app/features/auth/pages/_auth-page.scss'],
            rules: cardSpacing(['--fd-layout-page-horizontal-padding'], true),
        },
        {
            // Keep the banner text clear of the illustration.
            files: [
                'src/app/features/auth/components/auth-banner/auth-banner.scss',
                'src/app/features/recommendations/components/plan-hero/plan-hero.scss',
            ],
            rules: cardSpacing(['--artwork-clearance'], true),
        },
        {
            // Only the reply field compensates for the space around its focus outline.
            files: ['src/app/features/recommendations/components/recommendation-thread/recommendation-thread.scss'],
            rules: cardSpacing(['--composer-offset'], true),
        },
        {
            // The dietologist pages own the outer gutters. Nested cards and dialogs use card spacing only.
            files: [
                'src/app/features/dietologist/pages/client-dashboard/client-dashboard.scss',
                'src/app/features/dietologist/pages/clients/dietologist-clients-page.scss',
                'src/app/features/dietologist/pages/invitation/dietologist-invitation-page.scss',
            ],
            rules: cardSpacing(['--fd-space-page-card-gap', '--fd-layout-page-horizontal-padding'], true),
        },
        {
            // Only the page layouts and grids of peer cards use the outer gap.
            files: [
                'src/app/components/shared/measurement-history/_layout.scss',
                'src/app/features/cycle-tracking/components/cycle-setup/cycle-setup.scss',
                'src/app/features/fasting/components/fasting-protocol-dialog/fasting-mode-cards.scss',
                'src/app/features/gamification/pages/gamification-page-sections/habit-path/gamification-habit-path.scss',
                'src/app/features/goals/pages/goals-page.scss',
                'src/app/features/goals/pages/goals-editor/goals-editor.scss',
                'src/app/features/lessons/pages/detail/lesson-detail-page.scss',
                'src/app/features/meal-plans/pages/detail/meal-plan-detail-page.scss',
                'src/app/features/meal-plans/pages/detail/plan-totals.scss',
                'src/app/features/premium/pages/premium-access/premium-access-page.scss',
                'src/app/features/products/pages/list/product-list-page.scss',
                'src/app/features/products/components/list/product-list-sections/product-list-groups/product-list-groups.scss',
                'src/app/features/products/components/manage/product-manage-form/product-manage-form.scss',
                'src/app/features/recipes/pages/list/recipe-list.scss',
                'src/app/features/recipes/components/list/recipe-list-sections/recipe-list-results/recipe-list-results.scss',
                'src/app/features/recipes/components/list/recipe-list-sections/recipe-list-results/_recipe-results.scss',
                'src/app/features/recipes/components/manage/recipe-manage/recipe-manage.scss',
                'src/app/features/recipes/components/manage/recipe-review/recipe-review.scss',
                'src/app/features/recipes/components/manage/recipe-steps-list/recipe-steps-list.scss',
                'src/app/features/recommendations/pages/recommendations-page/recommendations-page.scss',
                'src/app/features/shopping-lists/pages/shopping-list-page/_shopping-list-layout.scss',
                'src/app/features/shopping-lists/pages/shopping-list-page/shopping-list-page.scss',
                'src/app/features/statistics/pages/statistics.scss',
                'src/app/features/statistics/components/statistics-body-trend-card/statistics-body-trend-card.scss',
                'src/app/features/weekly-check-in/pages/weekly-check-in-page/weekly-check-in-page.scss',
            ],
            rules: cardSpacing(['--fd-space-page-card-gap'], true),
        },
        {
            // At narrow widths the plan selector keeps room for its suffix button.
            files: ['src/app/features/meal-plans/dialogs/recipe-plan/recipe-plan-picker.scss'],
            rules: cardSpacing(['--fd-size-control-sm'], true),
        },
        {
            // The catalog introduction leaves the right edge for the illustration.
            files: ['src/app/features/meal-plans/pages/list/meal-plans-list-page.scss'],
            rules: cardSpacing(['--illustration-width'], true),
        },
        {
            // The plan cover and bookmark need their own clearance alongside the standard empty state.
            files: ['src/app/features/meal-plans/pages/list/meal-plan-list-sections/meal-plan-list-content/meal-plan-list-content.scss'],
            rules: cardSpacing(['--cover-thread-inset', '--fd-size-control-compact', '--fd-space-empty-state-padding'], true),
        },
        {
            // Only the dialog shells can switch to the compact panel padding.
            files: [
                'src/app/features/dashboard/dialogs/dashboard-setup-dialog/dashboard-setup-dialog.scss',
                'src/app/features/products/components/detail/product-detail/product-detail.scss',
                'src/app/shared/dialogs/item-select-dialog/_picker-dialog.scss',
            ],
            rules: cardSpacing(['--fd-space-dialog-padding-sm'], true),
        },
        {
            // Keep the responsive macro layout and the meal card's inherited row and help offsets local to the badges.
            files: ['src/app/components/shared/nutrient-badges/nutrient-badges.scss'],
            rules: cardSpacing(['--row-spacing', '--help-offset', '--fluid-spacing'], true),
        },
        {
            // Reserve room for the unit suffix in the label review's two-column nutrient fields.
            files: ['src/app/features/products/dialogs/product-ai-recognition-dialog/product-ai-recognition-dialog.scss'],
            rules: cardSpacing(['--fd-size-control-xs'], true),
        },
        {
            // Reserve touch targets for the plan menu and the product table actions.
            files: [
                'src/app/features/meal-plans/pages/detail/meal-plan-detail-sections/meal-plan-detail-header/meal-plan-detail-header.scss',
                'src/app/features/products/components/list/product-catalog/product-catalog.scss',
            ],
            rules: cardSpacing(['--fd-size-control-touch'], true),
        },
        {
            // Leave room for the favorite or portion button overlaid on a recipe card.
            files: [
                'src/app/features/recipes/components/list/recipe-list-sections/recipe-list-results/recipe-library-card.scss',
                'src/app/features/recipes/components/public-card/public-card.scss',
            ],
            rules: cardSpacing(['--fd-size-control-md'], true),
        },
        {
            // The guest empty state uses landing section spacing. Both grids share the results template.
            files: ['src/app/features/recipes/pages/public-catalog/catalog-results.scss'],
            rules: cardSpacing(['--fd-space-page-card-gap', '--fd-landing-section-space-compact'], true),
        },
        {
            // The recipe detail page owns the container padding and the gap below the back link.
            files: ['src/app/features/recipes/pages/public-detail/public-detail.scss'],
            rules: cardSpacing(['--fd-space-page-card-gap', '--fd-page-container-padding'], true),
        },
        {
            // The journal lays out peer cards and mirrors the calendar grid in its loading state.
            files: ['src/app/features/cycle-tracking/pages/cycle-tracking-page.scss'],
            rules: cardSpacing(['--fd-space-page-card-gap', '--fd-space-calendar-grid-gap'], true),
        },
        {
            // Align the journal's control hit areas and position the flower within its reserved space.
            files: ['src/app/features/cycle-tracking/pages/cycle-journal-hero/cycle-journal-hero.scss'],
            rules: cardSpacing(
                ['--details-offset', '--details-start', '--settings-offset', '--illustration-offset', '--fd-size-control-sm'],
                true,
            ),
        },
        {
            // The episode editor uses the standard dialog footer.
            files: ['src/app/features/cycle-tracking/pages/cycle-episode-history/cycle-episode-history.scss'],
            rules: cardSpacing(['--fd-space-dialog-footer-padding-top'], true),
        },
        {
            // The welcome panel reserves room for the panorama below the introduction.
            files: ['src/app/features/fasting/pages/fasting-page/fasting-page.scss'],
            rules: cardSpacing(['--welcome-scenery'], true),
        },
        {
            // The timer and its placeholder share landscape height and clearance for the progress marker.
            files: ['src/app/features/fasting/components/fasting-redesign-preview/_fasting-layout.scss'],
            rules: cardSpacing(['--fd-space-page-card-gap', '--scenery-height', '--marker-clearance'], true),
        },
        {
            // Align the background with the landscape in the shared timer layout.
            files: ['src/app/features/fasting/components/fasting-redesign-preview/fasting-redesign-preview.scss'],
            rules: cardSpacing(['--fd-space-page-card-gap', '--scenery-top', '--scenery-bottom'], true),
        },
        {
            // Extend the history row's hit area while keeping its contents aligned with the heading.
            files: ['src/app/features/fasting/components/fasting-redesign-preview/fasting-redesign-history.scss'],
            rules: cardSpacing(['--row-offset', '--row-extension'], true),
        },
        {
            // The progress segments are separated by a single border.
            files: ['src/app/features/fasting/components/fasting-redesign-preview/fasting-redesign-cycle.scss'],
            rules: cardSpacing(['--fd-border-width-default'], true),
        },
        {
            // Indent the session summary past the left accent strip.
            files: ['src/app/features/fasting/components/fasting-history-item/fasting-history-item.scss'],
            rules: cardSpacing(['--accent-clearance'], true),
        },
        {
            // Attach the separator to the following history detail when text wraps.
            files: ['src/app/features/fasting/components/fasting-history-dialog/fasting-history-dialog.scss'],
            rules: cardSpacing(['--separator-offset'], true),
        },
        {
            // Compensate for the selector hit area and align helper text with its icon label.
            files: ['src/app/features/fasting/components/fasting-controls/fasting-controls.scss'],
            rules: cardSpacing(['--notice-offset', '--fd-size-icon-md'], true),
        },
        {
            // Keep the overview illustration clear of the metrics and align the editable values with their labels.
            files: ['src/app/components/shared/measurement-history-overview/measurement-history-overview.scss'],
            rules: cardSpacing(
                ['--illustration-clearance', '--illustration-position', '--metric-separation', '--value-offset', '--goal-offset'],
                true,
            ),
        },
        {
            // The calendar reserves six rows using the same gutter as the day grid.
            files: ['src/app/components/shared/measurement-history-calendar/measurement-history-calendar.scss'],
            rules: cardSpacing(['--calendar-gutter'], true),
        },
        {
            // Center the refresh indicator over the current trend.
            files: ['src/app/components/shared/measurement-history-chart/measurement-history-chart.scss'],
            rules: cardSpacing(['--refresh-center'], true),
        },
        {
            // Plot margins reserve space for axis labels in character units.
            files: ['src/app/components/shared/measurement-history-chart/measurement-history-plot.scss'],
            rules: cardSpacing(['--axis-start', '--axis-end'], true),
        },
        {
            // Position the loading placeholder over the trophy in the landscape illustration.
            files: ['src/app/features/gamification/pages/gamification-page-sections/habit-path/gamification-skeleton.scss'],
            rules: cardSpacing(['--trophy-inline-end'], true),
        },
        {
            // Wrapped amounts align with the checkbox label and leave the menu target clear.
            files: ['src/app/features/shopping-lists/pages/shopping-list-items-panel/shopping-list-items-panel.scss'],
            rules: cardSpacing(['--label-indent', '--label-offset', '--fd-size-control-touch'], true),
        },
        {
            // The recalculation sheet adds the device safe area to its bottom padding.
            files: ['src/app/features/goals/pages/goals-editor/goals-balance-actions.scss'],
            rules: cardSpacing(['--safe-area-bottom'], true),
        },
        {
            // Liquid fill follows the glass illustration's inner rim and base.
            files: ['src/app/features/goals/pages/goals-editor/goals-side-cards.scss'],
            rules: cardSpacing(['--glass-top', '--glass-bottom'], true),
        },
        {
            // The reader grid separates peer cards and reserves the illustration width beside the summary.
            files: ['src/app/features/lessons/pages/detail/_lesson-reader-layout.scss'],
            rules: cardSpacing(['--fd-space-page-card-gap', '--reader-art-width'], true),
        },
        {
            // The settings popover extends its anchor beyond the trigger.
            files: ['src/app/features/lessons/pages/detail/lesson-detail-sections/lesson-reader-settings/lesson-reader-settings.scss'],
            rules: cardSpacing(['--reader-extension', '--reader-offset-inline'], true),
        },
        {
            // The contents menu has a similar anchor. The sticky reading track splits the gap between cards.
            files: ['src/app/features/lessons/pages/detail/lesson-detail-sections/lesson-detail-content/lesson-detail-content.scss'],
            rules: cardSpacing(['--reader-extension', '--reader-offset-inline', '--reader-track-offset', '--reader-track-space'], true),
        },
        {
            files: ['src/styles/**/*.scss', 'projects/fd-ui-kit/src/lib/colors.scss'],
            rules: {
                'declaration-property-value-disallowed-list': stylesheetValueRules,
                'food-diary/design-token-values': null,
                'selector-max-specificity': null,
                'selector-max-universal': null,
            },
        },
        {
            files: [
                'src/app/shell/**/*.scss',
                'src/app/components/shared/ai-input-bar/ai-input-bar.scss',
                'src/app/components/shared/image-upload-field/image-upload-field.scss',
                'src/app/features/dashboard/pages/_dashboard-shell.scss',
            ],
            rules: { 'declaration-property-value-disallowed-list': fixedPositionValueRules },
        },
        {
            files: [
                'src/app/features/public/**/*.scss',
                'src/styles.scss',
                'projects/fooddiary-admin/src/styles.scss',
                'src/styles/design-tokens.scss',
                'src/styles/mixins.scss',
                'src/styles/utilities.scss',
                'src/styles/variables.scss',
                'projects/fd-tour/src/lib/**/*.scss',
                'projects/fd-ui-kit/src/lib/**/*.scss',
            ],
            rules: {
                'declaration-property-value-disallowed-list': restrictedValueRules,
                'max-nesting-depth': [
                    4,
                    {
                        ignore: ['blockless-at-rules'],
                    },
                ],
                'selector-max-type': null,
                'selector-max-universal': null,
            },
        },
        // Apply after the general stylesheet and public-page overrides to preserve their geometry rules.
        {
            files: [
                'projects/fooddiary-admin/src/**/*.{css,scss}',
                'src/app/components/shared/meal-card/**/*.{css,scss}',
                'src/app/features/meal-plans/components/diary-plan/**/*.{css,scss}',
                'src/app/features/meals/**/*.{css,scss}',
            ],
            rules: withoutPrimitiveSpacing(componentValueRules, spacingProperties),
        },
        {
            files: [
                'projects/fooddiary-admin/src/app/features/admin-billing/pages/admin-billing.scss',
                'src/app/features/meals/components/quick-meal-drawer/quick-meal-drawer.scss',
            ],
            rules: withoutPrimitiveSpacing(fixedPositionValueRules, spacingProperties),
        },
        {
            // Shared controls may use the base scale for geometry. colors.scss defines the token aliases.
            files: [
                'src/styles.scss',
                'projects/fooddiary-admin/src/styles.scss',
                'projects/fd-tour/src/lib/fd-tour-host.scss',
                'projects/fd-ui-kit/src/lib/**/!(colors).scss',
            ],
            rules: withoutPrimitiveSpacing(restrictedValueRules, spacingProperties),
        },
        {
            files: ['src/styles/{data-tables,notices,overlays,pills,progress,summary-surfaces,typography}.scss'],
            rules: withoutPrimitiveSpacing(stylesheetValueRules, spacingProperties),
        },
        {
            files: [
                'src/app/components/shared/meal-card/meal-card.scss',
                'src/app/features/meals/components/detail/meal-detail/meal-detail.scss',
                'src/app/features/meals/components/quick-meal-drawer/quick-meal-panel.scss',
                'src/app/features/meals/pages/list/diary-{summary,week}.scss',
                'src/app/features/meals/pages/list/meal-list-sections/meal-day-macros.scss',
                'src/app/features/cycle-tracking/pages/cycle-{calendar,history}-card/*.scss',
            ],
            rules: withoutPrimitiveSpacing(componentValueRules),
        },
        {
            files: [
                'src/styles.scss',
                'projects/fd-ui-kit/src/lib/bar-chart/fd-ui-bar-chart-{axis,surface}.scss',
                'projects/fd-ui-kit/src/lib/chart/_reference-label.scss',
                'projects/fd-ui-kit/src/lib/image-preview-dialog/fd-ui-image-preview-dialog.scss',
                'projects/fd-ui-kit/src/lib/pie-chart/fd-ui-pie-chart.scss',
                'projects/fd-ui-kit/src/lib/segmented-toggle/fd-ui-segmented-toggle.scss',
            ],
            rules: withoutPrimitiveSpacing(restrictedValueRules),
        },
        {
            files: ['src/app/features/meals/dialogs/photo-recognition-dialog/meal-photo-recognition-dialog.scss'],
            rules: sharedGeometry('.photo-ai-dialog__annotation-toggle', '.photo-ai-dialog__status'),
        },
        {
            files: ['projects/fd-ui-kit/src/lib/toast/fd-ui-toast-item.scss'],
            rules: sharedGeometry('.fd-ui-toast-host__progress'),
        },
        {
            files: ['projects/fd-ui-kit/src/lib/trend-chart/fd-ui-trend-chart.scss'],
            rules: sharedGeometry('.trend__reference-label', '.trend--dense .trend__column--missing .trend__value'),
        },
        {
            files: ['projects/fd-ui-kit/src/lib/line-chart/fd-ui-line-chart.scss'],
            rules: sharedGeometry('.fd-ui-line-chart__reference-label'),
        },
        {
            // Calendar labels and marker groups are positioned relative to the day cell.
            files: ['projects/fd-ui-kit/src/lib/calendar/fd-ui-calendar-week.scss'],
            rules: withoutPrimitiveSpacing(restrictedValueRules, '/^(?!(?:right|bottom)$)/'),
        },
        {
            files: ['src/app/**/*.{css,scss}', 'projects/fooddiary-admin/src/app/**/*.{css,scss}'],
            rules: pageLayoutRules(),
        },
        {
            files: ['src/app/shell/app.scss'],
            rules: pageLayoutRules('--fd-layout-page-horizontal-padding'),
        },
        {
            files: ['src/app/features/recipes/components/manage/recipe-manage/recipe-manage.scss'],
            rules: pageLayoutRules('--fd-layout-page-content-max-width'),
        },
        {
            files: ['src/app/features/recipes/pages/public-catalog/_catalog-guest.scss'],
            rules: pageLayoutRules(
                '--fd-layout-page-content-max-width',
                '--fd-layout-page-horizontal-padding',
                '--fd-layout-page-section-spacing',
                '--fd-page-container-padding',
                '--fd-page-header-gap',
            ),
        },
        {
            files: ['src/app/features/recipes/pages/public-detail/_detail-guest.scss'],
            rules: pageLayoutRules('--fd-layout-page-horizontal-padding', '--fd-layout-page-section-spacing'),
        },
        {
            files: [
                'src/app/components/shared/nutrition-editor/nutrition-editor.scss',
                'src/app/features/products/dialogs/product-ai-recognition-dialog/product-ai-recognition-dialog.scss',
            ],
            rules: { 'property-disallowed-list': [...disallowedProperties, ...pageLayoutTokens, primitiveSpacing] },
        },
        {
            files: ['src/app/features/public/**/*.scss'],
            rules: withoutPrimitiveSpacing(restrictedValueRules),
        },
        {
            files: ['projects/fd-ui-kit/src/lib/storybook-docs.scss', 'projects/fd-ui-kit/src/**/*.stories.scss'],
            rules: withoutPrimitiveSpacing(restrictedValueRules),
        },
        {
            files: ['src/styles/_public-showcase.scss'],
            rules: withoutPrimitiveSpacing(stylesheetValueRules),
        },
        {
            files: [
                'src/app/features/recipes/pages/public-{catalog,detail}/**/*.scss',
                'src/app/components/shared/{appearance-dialog,meals-preview}/**/*.scss',
            ],
            rules: withoutPrimitiveSpacing(componentValueRules),
        },
    ],
};
