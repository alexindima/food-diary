type PublicSeoLandingRouteDefinition = {
    path: string;
    titleKey: string;
    descriptionKey: string;
    baseKey: string;
    featureKeys: readonly string[];
    stepKeys: readonly string[];
    faqKeys: readonly string[];
    relatedPaths: readonly string[];
};

function seoPageKeys<Key extends string>(
    baseKey: Key,
): {
    readonly titleKey: `SEO.${Key}`;
    readonly descriptionKey: `SEO.${Key}_DESCRIPTION`;
    readonly baseKey: Key;
} {
    return {
        titleKey: `SEO.${baseKey}`,
        descriptionKey: `SEO.${baseKey}_DESCRIPTION`,
        baseKey,
    };
}

export const PUBLIC_SEO_LANDING_ROUTES = [
    {
        path: 'food-diary',
        titleKey: 'SEO.FOOD_DIARY_PAGE',
        descriptionKey: 'SEO.FOOD_DIARY_PAGE_DESCRIPTION',
        baseKey: 'NUTRITION_DIARY_PAGE',
        featureKeys: ['MEAL_LOGGING', 'CALORIES', 'PLANNING', 'PROGRESS', 'DIETOLOGIST', 'FASTING'],
        stepKeys: ['ACCOUNT', 'LOG', 'REVIEW'],
        faqKeys: ['APP_SCOPE', 'CALORIES', 'PLANNING', 'DIETOLOGIST'],
        relatedPaths: ['guides/how-to-keep-a-food-diary', 'calorie-counter', 'meal-tracker', 'nutrition-tracker'],
    },
    {
        path: 'calorie-counter',
        ...seoPageKeys('CALORIE_COUNTER_PAGE'),
        featureKeys: ['DAILY_LOG', 'MACROS', 'GOALS', 'RECIPES', 'PROGRESS', 'COACHING'],
        stepKeys: ['TARGETS', 'LOG', 'REVIEW'],
        faqKeys: ['SCOPE', 'MACROS', 'WEIGHT_LOSS', 'GOALS'],
        relatedPaths: ['guides/calories-in-homemade-meals', 'macro-tracker', 'protein-tracker', 'nutrition-tracker'],
    },
    {
        path: 'meal-planner',
        ...seoPageKeys('MEAL_PLANNER_PAGE'),
        featureKeys: ['WEEKLY_PLAN', 'RECIPES', 'SHOPPING', 'ROUTINE', 'ADJUSTMENTS', 'COACHING'],
        stepKeys: ['GOALS', 'BUILD', 'FOLLOW'],
        faqKeys: ['WEEK', 'SHOPPING', 'RECIPES', 'FLEXIBLE'],
        relatedPaths: ['nutrition-planner', 'meal-prep-planner', 'shopping-list-for-meal-planning', 'explore'],
    },
    {
        path: 'macro-tracker',
        ...seoPageKeys('MACRO_TRACKER_PAGE'),
        featureKeys: ['BALANCE', 'MEALS', 'GOALS', 'PATTERNS', 'RECIPES', 'COACHING'],
        stepKeys: ['TARGETS', 'TRACK', 'OPTIMIZE'],
        faqKeys: ['TRACKING', 'CALORIES', 'GOALS', 'BODY_COMPOSITION'],
        relatedPaths: ['protein-tracker', 'calorie-counter', 'nutrition-tracker', 'guides/calories-in-homemade-meals'],
    },
    {
        path: 'intermittent-fasting',
        ...seoPageKeys('INTERMITTENT_FASTING_PAGE'),
        featureKeys: ['WINDOWS', 'MEALS', 'CONSISTENCY', 'PROGRESS', 'FLEXIBILITY', 'COACHING'],
        stepKeys: ['SCHEDULE', 'TRACK', 'REVIEW'],
        faqKeys: ['TRACKER', 'CALORIES', 'SCHEDULE', 'RESULTS'],
        relatedPaths: ['meal-tracker', 'food-log', 'nutrition-planner'],
    },
    {
        path: 'meal-tracker',
        ...seoPageKeys('MEAL_TRACKER_PAGE'),
        featureKeys: ['QUICK_LOGGING', 'MEAL_HISTORY', 'RECIPES', 'NUTRITION_TOTALS', 'ROUTINE', 'PROGRESS'],
        stepKeys: ['START', 'LOG', 'REVIEW'],
        faqKeys: ['QUICK', 'CALORIES', 'HISTORY', 'RECIPES'],
        relatedPaths: ['food-log', 'nutrition-tracker', 'intermittent-fasting', 'food-diary'],
    },
    {
        path: 'weight-loss-app',
        ...seoPageKeys('WEIGHT_LOSS_APP_PAGE'),
        featureKeys: ['GOALS', 'CALORIES', 'MEALS', 'BODY_METRICS', 'WEEKLY_REVIEW', 'COACHING'],
        stepKeys: ['SETUP', 'FOLLOW', 'ADJUST'],
        faqKeys: ['WEIGHT_LOSS', 'GOALS', 'BODY', 'COACHING'],
        relatedPaths: ['weight-tracker', 'body-progress-tracker', 'nutrition-tracker', 'dietologist-collaboration'],
    },
    {
        path: 'dietologist-collaboration',
        ...seoPageKeys('DIETOLOGIST_COLLABORATION_PAGE'),
        featureKeys: ['INVITES', 'VISIBILITY', 'MEALS', 'PROGRESS', 'PLANS', 'WORKFLOW'],
        stepKeys: ['INVITE', 'SHARE', 'REVIEW'],
        faqKeys: ['INVITE', 'PRIVACY', 'SHARING', 'PLANS'],
        relatedPaths: ['food-diary', 'nutrition-planner', 'body-progress-tracker', 'privacy-policy'],
    },
    {
        path: 'nutrition-planner',
        ...seoPageKeys('NUTRITION_PLANNER_PAGE'),
        featureKeys: ['GOALS', 'MEAL_PLANS', 'SHOPPING', 'RECIPES', 'REVIEW', 'COACHING'],
        stepKeys: ['DEFINE', 'PLAN', 'REFINE'],
        faqKeys: ['PLANNER', 'GOALS', 'SHOPPING', 'ROUTINE'],
        relatedPaths: ['meal-planner', 'meal-prep-planner', 'nutrition-tracker', 'explore'],
    },
    {
        path: 'weight-tracker',
        ...seoPageKeys('WEIGHT_TRACKER_PAGE'),
        featureKeys: ['WEIGHT_HISTORY', 'PATTERNS', 'MEALS', 'GOALS', 'CHECK_INS', 'COACHING'],
        stepKeys: ['BASELINE', 'TRACK', 'REVIEW'],
        faqKeys: ['TRACKER', 'PROGRESS', 'MEALS', 'GOALS'],
        relatedPaths: ['body-progress-tracker', 'weight-loss-app', 'food-log'],
    },
    {
        path: 'body-progress-tracker',
        ...seoPageKeys('BODY_PROGRESS_TRACKER_PAGE'),
        featureKeys: ['METRICS', 'WAIST', 'WEIGHT', 'TRENDS', 'CHECK_INS', 'ROUTINE'],
        stepKeys: ['STARTING_POINT', 'LOG', 'COMPARE'],
        faqKeys: ['METRICS', 'WAIST', 'WEIGHT', 'TRENDS'],
        relatedPaths: ['weight-tracker', 'weight-loss-app', 'dietologist-collaboration'],
    },
    {
        path: 'shopping-list-for-meal-planning',
        ...seoPageKeys('SHOPPING_LIST_MEAL_PLANNER_PAGE'),
        featureKeys: ['PLANS', 'GROCERIES', 'RECIPES', 'REPEATABLE', 'ORGANIZED', 'WEEKLY_FLOW'],
        stepKeys: ['BUILD', 'EXPORT', 'FOLLOW'],
        faqKeys: ['SHOPPING', 'RECIPES', 'WEEK', 'FLOW'],
        relatedPaths: ['meal-planner', 'nutrition-planner', 'meal-prep-planner', 'explore'],
    },
    {
        path: 'nutrition-tracker',
        ...seoPageKeys('NUTRITION_TRACKER_PAGE'),
        featureKeys: ['MEALS', 'CALORIES', 'MACROS', 'GOALS', 'PROGRESS', 'PLANNING'],
        stepKeys: ['START', 'TRACK', 'REVIEW'],
        faqKeys: ['TRACKER', 'CALORIES', 'MACROS', 'PLANNING'],
        relatedPaths: ['meal-tracker', 'macro-tracker', 'calorie-counter', 'nutrition-planner'],
    },
    {
        path: 'food-log',
        ...seoPageKeys('FOOD_LOG_PAGE'),
        featureKeys: ['QUICK_ENTRIES', 'MEAL_HISTORY', 'NOTES', 'RECIPES', 'TOTALS', 'PROGRESS'],
        stepKeys: ['WRITE', 'REUSE', 'UNDERSTAND'],
        faqKeys: ['LOG', 'DIARY', 'CALORIES', 'HISTORY'],
        relatedPaths: ['food-diary', 'meal-tracker', 'nutrition-tracker', 'intermittent-fasting'],
    },
    {
        path: 'protein-tracker',
        ...seoPageKeys('PROTEIN_TRACKER_PAGE'),
        featureKeys: ['PROTEIN_TOTALS', 'MEALS', 'GOALS', 'RECIPES', 'TRENDS', 'MACROS'],
        stepKeys: ['SET_TARGET', 'LOG_MEALS', 'REVIEW'],
        faqKeys: ['PROTEIN', 'MACROS', 'CALORIES', 'RECIPES'],
        relatedPaths: ['macro-tracker', 'nutrition-tracker', 'explore'],
    },
    {
        path: 'meal-prep-planner',
        ...seoPageKeys('MEAL_PREP_PLANNER_PAGE'),
        featureKeys: ['WEEKLY_PREP', 'RECIPES', 'SHOPPING', 'REPEAT_MEALS', 'GOALS', 'ADJUSTMENTS'],
        stepKeys: ['CHOOSE', 'PREPARE', 'FOLLOW'],
        faqKeys: ['PREP', 'SHOPPING', 'RECIPES', 'FLEXIBLE'],
        relatedPaths: ['guides/calories-in-homemade-meals', 'meal-planner', 'shopping-list-for-meal-planning', 'explore'],
    },
] as const satisfies readonly PublicSeoLandingRouteDefinition[];

export type PublicSeoLandingRouteConfig = (typeof PUBLIC_SEO_LANDING_ROUTES)[number];
export type SeoPageSlug = PublicSeoLandingRouteConfig['path'];

export const PUBLIC_SEO_PATHS = new Set<string>(PUBLIC_SEO_LANDING_ROUTES.map(route => `/${route.path}`));

export const SEO_PAGE_LABEL_KEYS: Readonly<Record<string, string>> = {
    ...Object.fromEntries(PUBLIC_SEO_LANDING_ROUTES.map(route => [route.path, route.titleKey])),
    'guides/how-to-keep-a-food-diary': 'PUBLIC_SITE.FOOTER.HOW_TO_KEEP_A_FOOD_DIARY',
    'guides/calories-in-homemade-meals': 'PUBLIC_SITE.FOOTER.CALORIES_IN_HOMEMADE_MEALS',
    'privacy-policy': 'PUBLIC_SITE.FOOTER.PRIVACY_POLICY',
    explore: 'PUBLIC_SITE.FOOTER.EXPLORE',
};
