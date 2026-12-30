import { getStringProperty, isRecord } from '../app/shared/lib/unknown-value.utils';
import { API_MAX_PAGE_NUMBER } from '../app/shared/navigation/pagination-query.utils';

const PAGE_SIZE = 50;
const REQUEST_TIMEOUT_MS = 8000;
const RECIPE_ID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu;
const BASE = 'https://fooddiary.club/explore/';
const NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';

const OK = 200;
const NOT_FOUND = 404;
const UNAVAILABLE = 503;
type Sitemap = { status: typeof OK; xml: string } | { status: typeof NOT_FOUND | typeof UNAVAILABLE };

function readPage(result: unknown, page: number): { total: number; data: unknown[] } {
    if (!isRecord(result) || result['page'] !== page || result['limit'] !== PAGE_SIZE) {
        throw new Error('Unexpected catalog page');
    }
    const total = result['totalPages'];
    const data = result['data'];
    if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 || total > API_MAX_PAGE_NUMBER) {
        throw new Error('Unsupported catalog page count');
    }
    if (!Array.isArray(data) || data.length > PAGE_SIZE) {
        throw new Error('Invalid catalog response');
    }
    return { total, data };
}

function pageIds(data: unknown[]): string[] {
    return data.map(item => {
        const id = getStringProperty(item, 'id');
        if (id === undefined || !RECIPE_ID.test(id)) {
            throw new Error('Invalid public recipe ID');
        }
        return id;
    });
}

function sitemapIndex(count: number): string {
    const entries = Array.from({ length: count }, (_, index) => `<sitemap><loc>${BASE}sitemap-${index + 1}.xml</loc></sitemap>`);
    return `${DECLARATION}<sitemapindex xmlns="${NS}">${entries.join('')}</sitemapindex>`;
}

// One anonymous, uncached public page per document. Never persist IDs across a visibility change.
export async function recipeSitemapAsync(apiOrigin: string, pageNumber?: string): Promise<Sitemap> {
    const page = pageNumber === undefined ? 1 : Number(pageNumber);
    if (!Number.isSafeInteger(page) || page < 1 || page > API_MAX_PAGE_NUMBER) {
        return { status: NOT_FOUND };
    }

    try {
        const endpoint = new URL('/api/v1/recipes/public', apiOrigin);
        endpoint.search = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) }).toString();
        const response = await fetch(endpoint, {
            credentials: 'omit',
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
            return { status: UNAVAILABLE };
        }
        const { total, data } = readPage(await response.json(), page);
        if (pageNumber === undefined) {
            return { status: OK, xml: sitemapIndex(total) };
        }
        if (page > total || data.length === 0) {
            return { status: NOT_FOUND };
        }
        const entries = pageIds(data).map(id => `<url><loc>${BASE}${id}</loc></url>`);
        return { status: OK, xml: `${DECLARATION}<urlset xmlns="${NS}">${entries.join('')}</urlset>` };
    } catch {
        return { status: UNAVAILABLE };
    }
}
