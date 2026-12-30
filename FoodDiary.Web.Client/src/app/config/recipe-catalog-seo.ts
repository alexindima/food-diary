import { readPaginationPage } from '../shared/navigation/pagination-query.utils';
import { localizedPublicPath, publicSiteLocale, stripPublicLocale } from './public-site-paths';

const catalogFilters = ['search', 'category', 'sortBy', 'maxTotalTime', 'maxCalories', 'minProtein', 'saved', 'match', 'meal'];

type CatalogSeo = {
    canonical: string;
    page: number;
    filtered: boolean;
};

export function recipeCatalogSeo(path: string | undefined): CatalogSeo | null {
    if (path === undefined || stripPublicLocale(path) !== '/explore') {
        return null;
    }

    const query = new URLSearchParams(path.split('#', 1)[0]?.split('?')[1]);
    const language = query.get('language');
    const locale = publicSiteLocale(path);
    const filtered = (language !== null && language !== locale) || catalogFilters.some(key => query.has(key));
    const page = filtered ? 1 : readPaginationPage(query.get('page'));
    const base = localizedPublicPath('/explore', locale);
    return { canonical: page > 1 ? `${base}?page=${page}` : base, page, filtered };
}
