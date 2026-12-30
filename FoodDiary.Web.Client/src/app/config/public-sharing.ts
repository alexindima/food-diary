import { publicSiteLocale, stripPublicLocale } from './public-site-paths';

const themes: Readonly<Partial<Record<string, string>>> = {
    '/refund-policy': 'refund',
    '/terms-of-service': 'terms',
    '/privacy-policy': 'privacy',
    '/pricing': 'pricing',
    '/': 'home',
    '/about': 'about',
    '/contact': 'contact',
    '/food-diary': 'diary',
    '/meal-tracker': 'snacks',
    '/food-log': 'journal',
    '/calorie-counter': 'calories',
    '/macro-tracker': 'macros',
    '/protein-tracker': 'protein',
    '/nutrition-tracker': 'daily',
    '/nutrition-planner': 'day-plan',
    '/meal-prep-planner': 'batch',
    '/meal-planner': 'planning',
    '/shopping-list-for-meal-planning': 'shopping',
    '/ai-calorie-tracker': 'recognition',
    '/weight-tracker': 'weight',
    '/body-progress-tracker': 'progress',
    '/weight-loss-app': 'week',
    '/guides/how-to-keep-a-food-diary': 'first-entry',
    '/guides/calories-in-homemade-meals': 'recipe-guide',
    '/explore': 'recipes',
    '/intermittent-fasting': 'timer',
    '/dietologist-collaboration': 'sharing',
};

export function publicPreviewImage(path: string): string {
    const theme = themes[stripPublicLocale(path)] ?? 'home';
    return `/assets/images/seo/${theme}-${publicSiteLocale(path)}.jpg`;
}

export function publicPageType(path: string): string {
    switch (path) {
        case '/about': {
            return 'AboutPage';
        }
        case '/contact': {
            return 'ContactPage';
        }
        case '/explore': {
            return 'CollectionPage';
        }
        default: {
            return 'WebPage';
        }
    }
}
