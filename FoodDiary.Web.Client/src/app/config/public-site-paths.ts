import { PUBLIC_SEO_PATHS } from './public-seo-landing-routes.config';

export const PUBLIC_INFORMATION_PAGES = [
    { path: 'pricing', baseKey: 'PUBLIC_PAGES.PRICING' },
    { path: 'ai-calorie-tracker', baseKey: 'PUBLIC_PAGES.AI' },
    { path: 'about', baseKey: 'PUBLIC_PAGES.ABOUT' },
    { path: 'contact', baseKey: 'PUBLIC_PAGES.CONTACT' },
    { path: 'guides/how-to-keep-a-food-diary', baseKey: 'PUBLIC_PAGES.DIARY_GUIDE' },
    { path: 'guides/calories-in-homemade-meals', baseKey: 'PUBLIC_PAGES.RECIPE_GUIDE' },
] as const;

const PRIVACY_POLICY_PATH = '/privacy-policy';
export const TERMS_OF_SERVICE_PATH = '/terms-of-service';
export const REFUND_POLICY_PATH = '/refund-policy';

export const PUBLIC_MARKETING_PATHS = new Set<string>([
    '/',
    PRIVACY_POLICY_PATH,
    TERMS_OF_SERVICE_PATH,
    REFUND_POLICY_PATH,
    ...PUBLIC_SEO_PATHS,
    ...PUBLIC_INFORMATION_PAGES.map(page => `/${page.path}`),
]);

export type PublicSiteLocale = 'en' | 'ru';
const RUSSIAN_PATH_PREFIX = '/ru';

export function stripQueryAndFragment(url: string): string {
    const end = url.search(/[?#]/u);
    return end < 0 ? url : url.slice(0, end);
}

export function stripPublicLocale(path: string): string {
    const pathname = stripQueryAndFragment(path).replace(/\/$/u, '');
    const normalized = pathname.length > 0 ? pathname : '/';
    return normalized === RUSSIAN_PATH_PREFIX
        ? '/'
        : normalized.startsWith(`${RUSSIAN_PATH_PREFIX}/`)
          ? normalized.slice(RUSSIAN_PATH_PREFIX.length)
          : normalized;
}

export function publicSiteLocale(path = '/'): PublicSiteLocale {
    const pathname = stripQueryAndFragment(path);
    return pathname === '/ru' || pathname.startsWith('/ru/') ? 'ru' : 'en';
}

export function localizedPublicPath(path: string, locale: PublicSiteLocale): string {
    const basePath = stripPublicLocale(path);
    return locale === 'ru' ? (basePath === '/' ? '/ru' : `/ru${basePath}`) : basePath;
}

export function publicNavigationLinks(locale: PublicSiteLocale): Array<{ path: string; label: string }> {
    return ['food-diary', 'meal-planner', 'explore', 'ai-calorie-tracker', 'pricing', 'about'].map(path => ({
        path: localizedPublicPath(`/${path}`, locale),
        label: `PUBLIC_SITE.NAV.${path.replaceAll('-', '_').toUpperCase()}`,
    }));
}

export function isPublicMarketingPath(path: string): boolean {
    return PUBLIC_MARKETING_PATHS.has(stripPublicLocale(path));
}

export function usesPublicSiteChrome(path: string, isAuthenticated: boolean): boolean {
    const basePath = stripPublicLocale(path);
    return PUBLIC_MARKETING_PATHS.has(basePath) && (basePath !== PRIVACY_POLICY_PATH || !isAuthenticated);
}
