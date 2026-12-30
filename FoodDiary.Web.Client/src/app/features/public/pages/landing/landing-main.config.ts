import type { SeoPageSlug } from '../../../../config/public-seo-landing-routes.config';

export const LANDING_FAQ_ITEMS = [
    {
        questionKey: 'LANDING_FAQ.ITEMS.APP_SCOPE.QUESTION',
        answerKey: 'LANDING_FAQ.ITEMS.APP_SCOPE.ANSWER',
    },
    {
        questionKey: 'LANDING_FAQ.ITEMS.PLANNING.QUESTION',
        answerKey: 'LANDING_FAQ.ITEMS.PLANNING.ANSWER',
    },
    {
        questionKey: 'LANDING_FAQ.ITEMS.PROGRESS.QUESTION',
        answerKey: 'LANDING_FAQ.ITEMS.PROGRESS.ANSWER',
    },
    {
        questionKey: 'LANDING_FAQ.ITEMS.DIETOLOGIST.QUESTION',
        answerKey: 'LANDING_FAQ.ITEMS.DIETOLOGIST.ANSWER',
    },
    {
        questionKey: 'LANDING_FAQ.ITEMS.TRACKING.QUESTION',
        answerKey: 'LANDING_FAQ.ITEMS.TRACKING.ANSWER',
    },
    {
        questionKey: 'LANDING_FAQ.ITEMS.SAFETY.QUESTION',
        answerKey: 'LANDING_FAQ.ITEMS.SAFETY.ANSWER',
    },
] as const;

function topic(path: SeoPageSlug): { path: string; labelKey: string } {
    return { path: `/${path}`, labelKey: `LANDING_FAQ.TOPICS.${path.replaceAll('-', '_').toUpperCase()}` };
}

export const LANDING_SEO_GUIDES = [
    {
        titleKey: 'LANDING_FAQ.TOPICS.DIARY',
        links: [topic('food-diary'), topic('meal-tracker'), topic('food-log'), topic('intermittent-fasting')],
    },
    {
        titleKey: 'LANDING_FAQ.TOPICS.NUTRIENTS',
        links: [topic('calorie-counter'), topic('macro-tracker'), topic('protein-tracker'), topic('nutrition-tracker')],
    },
    {
        titleKey: 'LANDING_FAQ.TOPICS.PLANNING',
        links: [topic('nutrition-planner'), topic('meal-planner'), topic('meal-prep-planner'), topic('shopping-list-for-meal-planning')],
    },
    {
        titleKey: 'LANDING_FAQ.TOPICS.PROGRESS',
        links: [topic('weight-tracker'), topic('body-progress-tracker'), topic('weight-loss-app'), topic('dietologist-collaboration')],
    },
] as const;
