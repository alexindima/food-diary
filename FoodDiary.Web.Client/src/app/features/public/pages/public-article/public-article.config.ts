import type { PUBLIC_INFORMATION_PAGES } from '../../../../config/public-site-paths';

export type PublicArticleKey = (typeof PUBLIC_INFORMATION_PAGES)[number]['baseKey'];

type ArticleLink = { key: string; path: string } & ({ photo: string; icon?: never } | { icon: string; photo?: never });

export type PublicArticlePreview =
    { kind: 'pricing' } | { kind: 'directory'; links: readonly ArticleLink[] } | { kind: 'example'; photo: string };

export const publicArticles = {
    'PUBLIC_PAGES.PRICING': {
        next: '/ai-calorie-tracker',
        preview: { kind: 'pricing' },
    },
    'PUBLIC_PAGES.AI': {
        next: '/pricing',
        preview: { kind: 'example', photo: 'products/chicken-avocado-salad' },
    },
    'PUBLIC_PAGES.ABOUT': {
        next: '/contact',
        preview: {
            kind: 'directory',
            links: [
                { key: 'SUPPORT', path: '/contact', icon: 'mail' },
                { key: 'RECIPE', path: '/guides/calories-in-homemade-meals', photo: 'meals/lunch-soup' },
                { key: 'DATA', path: '/privacy-policy', icon: 'lock' },
            ],
        },
    },
    'PUBLIC_PAGES.CONTACT': {
        next: '/about',
        preview: {
            kind: 'directory',
            links: [
                { key: 'PLANS', path: '/pricing', icon: 'calendar_month' },
                { key: 'REFUNDS', path: '/refund-policy', icon: 'payments' },
                { key: 'PRIVACY', path: '/privacy-policy', icon: 'lock' },
            ],
        },
    },
    'PUBLIC_PAGES.DIARY_GUIDE': {
        next: '/guides/calories-in-homemade-meals',
        preview: { kind: 'example', photo: 'products/greek-yogurt' },
    },
    'PUBLIC_PAGES.RECIPE_GUIDE': {
        next: '/guides/how-to-keep-a-food-diary',
        preview: { kind: 'calculator' },
    },
} as const satisfies Record<PublicArticleKey, { next: string; preview: PublicArticlePreview | { kind: 'calculator' } }>;
